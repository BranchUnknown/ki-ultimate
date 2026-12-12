'use strict';
// KI Ultimate's virtual filesystem (docs/packaging/VFS.md). The game asks the local server for URL paths as it always
// has (js/main.js, assets/..., /arcade/art/...); the server resolves each path through ordered layers, highest first:
//
//   development mode only:  loose project files (edit and reload, no package rebuilds)
//   1. enabled community mods            mods/<id>/ folders or mods/<id>.kipak  (user content, never managed)
//   2. official patch packages           packages/patch_<version>.kipak, newest first; may hold deletion markers
//   3. official base packages            packages/*.kipak listed in packages/packages.json
//   4. loose installation files          (release mode: whatever is not packaged, e.g. Custom Characters and Stages)
//   5. loose extracted files             ../ki-arcade/out (the /arcade/ URL space, as before)
//   6. locally extracted legacy packages ../ki-arcade/packages/*.kipak (made from out/ on the player's PC)
//
// A deletion marker in a patch hides the path in every layer below it. Paths are case-insensitive (exact match first).
// Only the game's own folders are reachable in the game namespace (same list as serve.ps1's Served), so neither a mod
// nor a package can expose tools/, docs/ or anything outside the installation. The C# server (tools/kipak/KIPak.cs)
// implements the same rules; test/kipak-vfs.js checks both.
const fs = require('node:fs'), path = require('node:path');
const K = require('./kipak'), semver = require('./semver');

const SERVED = ['index.html', 'netplay.html', 'css/', 'js/', 'img/', 'assets/', 'audio/', 'Stages/', 'Custom Characters and Stages/', 'video/'];
const ARCADE = 'arcade/';
// files a browser can run script from (SVG and XML documents included): a mod ships them only with the player's opt-in
const SCRIPT_EXT = /\.(js|mjs|cjs|html|htm|xhtml|xht|wasm|svg|svgz|xml|xsl|xslt)$/i;
// paths a mod may change that affect the simulation (online play will want to know); everything else is cosmetic
const GAMEPLAY = /^(js\/(engine|game|data|netplay)\/|arcade\/kinst2?_l\d+.*\.bin$|arcade\/.*\/(moves|records|hitboxes|frames)[^/]*\.(json|bin)$)/i;

function servedPath(vp) {
  if (vp.toLowerCase().startsWith(ARCADE)) return true;
  const l = vp.toLowerCase();
  return SERVED.some(s => s.endsWith('/') ? l.startsWith(s.toLowerCase()) : l === s.toLowerCase());
}
function readJson(file, fallback) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } }
// A link (symbolic link or junction) inside a loose layer is never followed: it could reach outside the layer.
// Folder answers are cached (cleared when the layers are rebuilt); the file itself is checked every time.
const linkFree = new Map();
function throughLinks(base, file) {
  try {
    if (fs.lstatSync(file).isSymbolicLink()) return true;
    for (let d = path.dirname(file); d.length > base.length; d = path.dirname(d)) {
      let free = linkFree.get(d);
      if (free === undefined) { free = !fs.lstatSync(d).isSymbolicLink(); if (linkFree.size > 50000) linkFree.clear(); linkFree.set(d, free); }
      if (!free) return true;
    }
    return false;
  } catch { return true; }
}

class LooseLayer {
  constructor(id, base, prefix, role) { this.id = id; this.kind = 'loose'; this.base = path.resolve(base); this.prefix = prefix; this.role = role; }
  lookup(vp) {
    const l = vp.toLowerCase();
    if (this.prefix && !l.startsWith(this.prefix)) return null;
    if (!this.prefix && !this.allArcade && l.startsWith(ARCADE)) return null;
    const rel = vp.slice(this.prefix.length);
    const file = path.resolve(this.base, rel);
    if (!file.startsWith(this.base + path.sep)) return null;
    let st; try { st = fs.statSync(file); } catch { return null; }
    if (!st.isFile() || throughLinks(this.base, file)) return null;
    return {layer: this, file, size: st.size, mtimeMs: st.mtimeMs};
  }
  list(prefix) {
    const out = [], l = prefix.toLowerCase();
    if (this.prefix && !(l.startsWith(this.prefix) || this.prefix.startsWith(l))) return out;
    if (!this.prefix && !this.allArcade && l.startsWith(ARCADE)) return out;
    const relPre = this.prefix && l.startsWith(this.prefix) ? prefix.slice(this.prefix.length) : '';
    const dir = path.resolve(this.base, relPre.includes('/') ? relPre.slice(0, relPre.lastIndexOf('/')) : '');
    if (!dir.startsWith(this.base)) return out;
    const walk = (d) => { let es; try { es = fs.readdirSync(d, {withFileTypes: true}); } catch { return; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.isFile()) { const vp = this.prefix + path.relative(this.base, p).split(path.sep).join('/'); if (vp.toLowerCase().startsWith(l)) out.push(vp); } } };
    walk(dir);
    return out;
  }
}
class PackageLayer {
  constructor(id, pkg, role, extra = {}) { this.id = id; this.kind = 'package'; this.pkg = pkg; this.role = role; Object.assign(this, extra); }
  lookup(vp) { const e = this.pkg.entry(vp); return e ? {layer: this, entry: e, size: e.size, deleted: e.deleted} : null; }
  list(prefix) { return this.pkg.list(prefix).filter(e => !e.deleted).map(e => e.path); }
  deletions(prefix) { return this.pkg.list(prefix).filter(e => e.deleted).map(e => e.path); }
}

/** Reads mods/mods.json and each enabled mod's mod.json; returns {mods: [...], warnings: [...]} in priority order. */
function loadMods(modsDir, gameVersion, modApi) {
  const warnings = [], mods = [];
  const cfg = readJson(path.join(modsDir, 'mods.json'), {enabled: []});
  const enabled = (Array.isArray(cfg.enabled) ? cfg.enabled : []).map((e, i) => typeof e === 'string' ? {id: e, order: i} : {...e, order: i});
  for (const want of enabled) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(want.id))) { warnings.push('Ignored a mod with an invalid id: ' + JSON.stringify(want.id)); continue; }
    const dir = path.join(modsDir, want.id), pakFile = path.join(modsDir, want.id + '.kipak');
    let source, meta, pkg = null;
    try {
      if (fs.existsSync(pakFile)) { pkg = K.openPackage(pakFile); meta = pkg.has('mod.json') ? JSON.parse(pkg.read('mod.json')) : pkg.meta; source = pakFile; }
      else if (fs.existsSync(path.join(dir, 'mod.json'))) { meta = readJson(path.join(dir, 'mod.json'), null); source = dir; }
      else { warnings.push(`Mod "${want.id}" is enabled but not installed in mods/.`); continue; }
    } catch (e) { warnings.push(`Mod "${want.id}" could not be opened: ${e.message}`); pkg?.close(); continue; }
    if (!meta || typeof meta !== 'object') { warnings.push(`Mod "${want.id}" has no valid mod.json.`); pkg?.close(); continue; }
    const mod = {id: want.id, name: meta.name || want.id, author: meta.author || '', version: meta.version || '0.0.0', description: meta.description || '',
      gameVersions: meta.gameVersions || '*', modApi: meta.modApi ?? 1, dependencies: meta.dependencies || {}, priority: Number(meta.priority) || 0,
      kind: meta.kind === 'gameplay' ? 'gameplay' : 'cosmetic', declaredScripts: !!meta.scripts, allowScripts: want.allowScripts === true,
      order: want.order, source, pkg, compatible: true, problems: []};
    if (gameVersion && !semver.satisfies(gameVersion, mod.gameVersions)) { mod.compatible = false; mod.problems.push(`made for KI Ultimate ${mod.gameVersions}, this is ${gameVersion}`); }
    if (modApi !== undefined && Number(mod.modApi) > modApi) { mod.compatible = false; mod.problems.push(`needs modding API ${mod.modApi}, this game has ${modApi}`); }
    mods.push(mod);
  }
  const byId = new Map(mods.map(m => [m.id, m]));
  for (const m of mods) for (const [dep, range] of Object.entries(m.dependencies)) {
    const d = byId.get(dep);
    if (!d) { m.compatible = false; m.problems.push(`needs mod "${dep}" (${range})`); }
    else if (!semver.satisfies(d.version, range)) { m.compatible = false; m.problems.push(`needs "${dep}" ${range}, found ${d.version}`); }
  }
  for (const m of mods) if (m.problems.length) warnings.push(`Mod "${m.id}" ${m.compatible ? 'warning' : 'may not work'}: ${m.problems.join('; ')}`);
  mods.sort((a, b) => b.priority - a.priority || a.order - b.order);
  return {mods, warnings};
}

class ModLayer {
  constructor(mod) { this.id = 'mod:' + mod.id; this.kind = 'mod'; this.role = 'mod'; this.mod = mod; this.refused = new Set(); this.loose = mod.pkg ? null : new LooseLayer(this.id, mod.source, '', 'mod'); if (this.loose) this.loose.allArcade = true; }
  allowed(vp) {
    if (vp.toLowerCase() === 'mod.json') return false;
    if (SCRIPT_EXT.test(vp) && !this.mod.allowScripts) { this.refused.add(vp); return false; }
    return true;
  }
  lookup(vp) {
    if (!this.allowed(vp)) return null;
    if (this.mod.pkg) { const e = this.mod.pkg.entry(vp); return e ? {layer: this, entry: e, size: e.size, deleted: e.deleted} : null; }
    // loose mod folders mirror the URL space, arcade/ included
    const file = path.resolve(this.mod.source, vp);
    if (!file.startsWith(path.resolve(this.mod.source) + path.sep)) return null;
    let st; try { st = fs.statSync(file); } catch { return null; }
    return st.isFile() && !throughLinks(path.resolve(this.mod.source), file) ? {layer: this, file, size: st.size, mtimeMs: st.mtimeMs} : null;
  }
  list(prefix) {
    const all = this.mod.pkg ? this.mod.pkg.list(prefix).filter(e => !e.deleted).map(e => e.path) : this.loose.list(prefix).filter(p => p.toLowerCase().startsWith(prefix.toLowerCase()));
    return all.filter(p => servedPath(p) && this.allowed(p));
  }
  /** Every path the mod overrides, and whether those touch gameplay or contain scripts. */
  summary() {
    const files = this.mod.pkg ? this.mod.pkg.entries.filter(e => !e.deleted).map(e => e.path) : this.loose.list('');
    const paths = files.filter(p => p.toLowerCase() !== 'mod.json');
    return {files: paths.length, scripts: paths.filter(p => SCRIPT_EXT.test(p)).length, gameplay: paths.filter(p => GAMEPLAY.test(p)).length};
  }
}

/**
 * createVfs({gameRoot, arcadeOut?, arcadePackages?, modsDir?, mode?, gameVersion?, modApi?})
 * mode: 'dev' | 'release'; default from KI_VFS_MODE, then packages/packages.json "mode", else 'dev'.
 */
function createVfs(options) {
  const gameRoot = path.resolve(options.gameRoot);
  const arcadeOut = path.resolve(options.arcadeOut || path.join(gameRoot, '../ki-arcade/out'));
  const arcadePackages = path.resolve(options.arcadePackages || path.join(arcadeOut, '../packages'));
  const packagesDir = path.resolve(options.packagesDir || path.join(gameRoot, 'packages'));
  const modsDir = path.resolve(options.modsDir || path.join(gameRoot, 'mods'));
  let state = null;
  function build() {
    const warnings = [], layers = [], opened = [];
    const official = readJson(path.join(packagesDir, 'packages.json'), null);
    const version = readJson(path.join(gameRoot, 'version.json'), {});
    const mode = options.mode || process.env.KI_VFS_MODE || official?.mode || 'dev';
    const gameVersion = options.gameVersion || version.version || null;
    const modApi = options.modApi ?? version.modApi ?? 1;
    const open = (file, role, extra) => {
      try { const pkg = K.openPackage(file); opened.push(pkg); return new PackageLayer(role + ':' + path.basename(file), pkg, role, extra); }
      catch (e) { warnings.push(`Package ${path.basename(file)} was not mounted: ${e.message}`); return null; }
    };
    if (mode === 'dev') layers.push(new LooseLayer('loose:dev', gameRoot, '', 'dev'));
    let mods = {mods: [], warnings: []};
    if (options.mods !== false && fs.existsSync(modsDir)) { mods = loadMods(modsDir, gameVersion, modApi); warnings.push(...mods.warnings); for (const m of mods.mods) { if (m.pkg) opened.push(m.pkg); layers.push(new ModLayer(m)); } }
    if (official && Array.isArray(official.packages)) {
      const list = official.packages.filter(p => p && typeof p.file === 'string' && /^[A-Za-z0-9._-]+\.kipak$/.test(p.file));
      const patches = list.filter(p => p.role === 'patch').sort((a, b) => semver.compare(b.version || '0.0.0', a.version || '0.0.0'));
      for (const p of patches) { const l = open(path.join(packagesDir, p.file), 'patch', {version: p.version}); if (l) layers.push(l); }
      for (const p of list.filter(p => p.role !== 'patch')) { const l = open(path.join(packagesDir, p.file), 'base', {}); if (l) layers.push(l); }
    }
    if (mode !== 'dev') layers.push(new LooseLayer('loose:install', gameRoot, '', 'install'));
    // extracted data: loose files first (a rebuild by setup is never hidden by an older package), then the packages
    // made from them (tools/kipak/pack-extracted.js), which serve whatever was removed from out/ after packing
    layers.push(new LooseLayer('loose:arcade', arcadeOut, ARCADE, 'extracted'));
    const local = readJson(path.join(arcadePackages, 'packages.json'), null);
    if (local && Array.isArray(local.packages)) for (const p of local.packages) {
      if (!p || typeof p.file !== 'string' || !/^[A-Za-z0-9._-]+\.kipak$/.test(p.file)) continue;
      const l = open(path.join(arcadePackages, p.file), 'extracted', {provenance: p.provenance}); if (l) layers.push(l);
    }
    linkFree.clear();
    return {mode, layers, opened, warnings, mods: mods.mods, gameVersion, cache: new Map(), stamp: stampOf()};
  }
  function stampOf() {
    const parts = [];
    for (const f of [path.join(packagesDir, 'packages.json'), path.join(arcadePackages, 'packages.json'), path.join(modsDir, 'mods.json')]) {
      try { const s = fs.statSync(f); parts.push(f + s.mtimeMs + ':' + s.size); } catch { parts.push(f + '-'); }
    }
    // a package replaced in place (same packages.json) must also remount
    for (const d of [packagesDir, arcadePackages]) {
      try { for (const n of fs.readdirSync(d).sort()) { if (!/\.kipak$/i.test(n)) continue; try { const s = fs.statSync(path.join(d, n)); parts.push(n + s.mtimeMs + ':' + s.size); } catch {} } } catch {}
    }
    try { for (const n of fs.readdirSync(modsDir).sort()) { try { const s = fs.statSync(path.join(modsDir, n)); parts.push(n + s.mtimeMs); } catch {} } } catch {}
    return parts.join('|');
  }
  function current() {
    if (!state) state = build();
    return state;
  }
  /** Re-reads package lists and mods when they changed (cheap stat check); call before serving a batch or on demand. */
  function refresh(force) {
    if (!state) { state = build(); return true; }
    if (!force && stampOf() === state.stamp) return false;
    close(); state = build(); return true;
  }
  function close() { if (state) for (const p of state.opened) try { p.close(); } catch {} state = null; }
  /** All candidates for a path, highest first, with what wins. */
  function which(vpath) {
    let vp; try { vp = K.normalizePath(vpath); } catch { return {path: vpath, allowed: false, winner: null, candidates: []}; }
    if (!servedPath(vp)) return {path: vp, allowed: false, winner: null, candidates: []};
    const s = current(), candidates = [];
    let winner = null, hidden = false;
    for (const layer of s.layers) {
      const hit = layer.lookup(vp);
      if (!hit) continue;
      candidates.push({layer: layer.id, role: layer.role, deleted: !!hit.deleted, size: hit.size, shadowed: winner !== null || hidden});
      if (winner === null && !hidden) { if (hit.deleted) hidden = true; else winner = hit; }
    }
    return {path: vp, allowed: true, winner, deletedBy: hidden && !winner ? candidates.find(c => c.deleted)?.layer : undefined, candidates};
  }
  /** The winning layer hit for a path, or null (missing, deleted, or outside the served folders). */
  function resolve(vpath) {
    const s = current();
    const key = vpath.toLowerCase();
    if (s.mode !== 'dev' && s.cache.has(key)) return s.cache.get(key);   // release: layers do not change under us
    const hit = which(vpath).winner;
    if (s.mode !== 'dev' && hit && hit.layer.kind !== 'loose' && !hit.file) { if (s.cache.size > 200000) s.cache.clear(); s.cache.set(key, hit); }
    return hit;
  }
  function exists(vpath) { return !!resolve(vpath); }
  function read(vpath) {
    const hit = resolve(vpath);
    if (!hit) { const e = new Error('Not found: ' + vpath); e.code = 'ENOENT'; throw e; }
    return hit.file ? fs.readFileSync(hit.file) : (hit.layer.pkg || hit.layer.mod.pkg).read(hit.entry);
  }
  function readText(vpath) { return read(vpath).toString('utf8'); }
  function readJsonFile(vpath) { return JSON.parse(readText(vpath)); }
  function readRange(vpath, start, end) {
    const hit = resolve(vpath);
    if (!hit) { const e = new Error('Not found: ' + vpath); e.code = 'ENOENT'; throw e; }
    if (hit.file) { const fd = fs.openSync(hit.file, 'r'); try { const b = Buffer.alloc(end - start + 1); fs.readSync(fd, b, 0, b.length, start); return b; } finally { fs.closeSync(fd); } }
    return (hit.layer.pkg || hit.layer.mod.pkg).readRange(hit.entry, start, end);
  }
  function stream(hit, start, end) {
    if (hit.file) return fs.createReadStream(hit.file, {start, end});
    return (hit.layer.pkg || hit.layer.mod.pkg).createReadStream(hit.entry, {start, end});
  }
  /** Enumerates a namespace: every visible path under prefix (deletions applied), sorted. */
  function list(prefix = '') {
    const s = current(), seen = new Map(), dead = new Set();
    for (const layer of s.layers) {
      for (const p of layer.list(prefix)) { const k = p.toLowerCase(); if (!seen.has(k) && !dead.has(k) && servedPath(p)) seen.set(k, p); }
      if (layer.deletions) for (const p of layer.deletions(prefix)) { const k = p.toLowerCase(); if (!seen.has(k)) dead.add(k); }
    }
    return [...seen.values()].sort();
  }
  function status() {
    const s = current();
    return {mode: s.mode, gameVersion: s.gameVersion, warnings: s.warnings,
      layers: s.layers.map(l => ({id: l.id, kind: l.kind, role: l.role, entries: l.pkg ? l.pkg.entries.length : l.mod?.pkg ? l.mod.pkg.entries.length : undefined,
        version: l.version || l.pkg?.meta?.version, provenance: l.provenance, base: l.base})),
      mods: s.mods.map(m => ({id: m.id, name: m.name, author: m.author, version: m.version, kind: m.kind, compatible: m.compatible, problems: m.problems,
        allowScripts: m.allowScripts, refusedScripts: [...(s.layers.find(l => l.mod === m)?.refused || [])].slice(0, 50),
        ...s.layers.find(l => l.mod === m)?.summary()}))};
  }
  return {resolve, which, exists, read, readText, readJson: readJsonFile, readRange, stream, list, status, refresh, close, servedPath, get mode() { return current().mode; }};
}

module.exports = {createVfs, loadMods, servedPath, SERVED, SCRIPT_EXT, GAMEPLAY};

#!/usr/bin/env node
'use strict';
// Builds a KI Ultimate release (docs/packaging/RELEASES.md): validated, allowlisted, deterministic KIPAK packages,
// a cumulative patch against the current base generation, a signed update manifest, an install image and a summary.
// It never uploads anything (tools/release/publish-release.js stages the hosting layout locally).
//
//   node tools/release/make-release.js --version 1.0.1 [--source ../ki-ultimate-public] [--channel stable|beta]
//        [--out dist/releases] [--previous auto|none|<version>] [--consolidate] [--notes notes.md] [--notes-es notas.md]
//        [--date 2026-12-09] [--build <id>] [--key <private key file>] [--base-url <url>] [--dry-run] [--no-git-filter]
//
// Signing key: --key or KI_RELEASE_SIGNING_KEY_FILE (Ed25519 PEM, outside the game folder). Without one the manifest
// is written unsigned (manifest.unsigned.json): installed games refuse it, so it can only be used for testing.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), vm = require('node:vm');
const {spawnSync} = require('node:child_process');
const K = require('../kipak/kipak'), semver = require('../kipak/semver'), signing = require('./signing');

const here = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2), flags = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2); flags[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; }
const log = (...a) => console.log(...a), fmt = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MiB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KiB' : n + ' B';
class ReleaseError extends Error {}
const fail = (m) => { throw new ReleaseError(m); };

function globToRegex(g) {
  let r = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*' && g[i + 1] === '*') { r += g[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += g[i + 2] === '/' ? 2 : 1; }
    else if (c === '*') r += '[^/]*'; else if (c === '?') r += '[^/]'; else r += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + r + '$');
}
/** Files .gitignore lets into the repository, as the installer decides (a throwaway git index, never the history). */
function gitVisible(source) {
  const tmp = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'ki-release-git-'));
  try {
    const init = spawnSync('git', ['init', '-q', '--bare', tmp], {encoding: 'utf8'});
    if (init.status !== 0) fail('git is needed to read .gitignore (or pass --no-git-filter): ' + (init.stderr || init.error));
    const r = spawnSync('git', ['--git-dir=' + tmp, '--work-tree=' + source, '-c', 'core.excludesFile=', '-c', 'core.quotePath=false', '-c', 'core.autocrlf=false', 'add', '-A', '-n', '--', '.'], {encoding: 'utf8', maxBuffer: 256 * 1048576});
    if (r.status !== 0) fail('git add -n failed: ' + r.stderr);
    return r.stdout.split(/\r?\n/).map(l => /^add '(.*)'$/.exec(l)?.[1]).filter(Boolean);
  } finally { fs.rmSync(tmp, {recursive: true, force: true}); }
}
function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, {withFileTypes: true})) { const p = path.join(dir, e.name); if (e.isDirectory()) { if (e.name !== '.git' && e.name !== 'node_modules') walk(p, base, out); } else if (e.isFile() || e.isSymbolicLink()) out.push(path.relative(base, p).split(path.sep).join('/')); }
  return out;
}
const sha = (file) => K.fileSha256(file);
/** The first path component of rel (or rel itself) that is a link, or null; also refuses anything that resolves outside the source. */
function linkIn(source, rel) {
  let p = source;
  for (const part of rel.split('/')) { p = path.join(p, part); let st; try { st = fs.lstatSync(p); } catch { return null; } if (st.isSymbolicLink()) return path.relative(source, p).split(path.sep).join('/'); }
  try { const real = fs.realpathSync.native(path.join(source, rel)), base = fs.realpathSync.native(source); if (!(real + path.sep).toLowerCase().startsWith(base.toLowerCase() + path.sep)) return rel; } catch {}
  return null;
}
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
function copyFile(from, to) { fs.mkdirSync(path.dirname(to), {recursive: true}); fs.copyFileSync(from, to); }

function main() {
  const version = flags.version; if (!version || !semver.valid(version)) fail('--version X.Y.Z is required (semantic version)');
  const channel = flags.channel || (semver.parse(version).pre.length ? 'beta' : 'stable');
  if (!['stable', 'beta'].includes(channel)) fail('--channel must be stable or beta');
  const source = path.resolve(flags.source || here), outRoot = path.resolve(flags.out || path.join(here, 'dist', 'releases'));
  const dry = !!flags['dry-run'];
  const allow = readJson(path.join(here, 'tools/release/distributable.json'), null) || fail('tools/release/distributable.json missing or invalid');
  const config = readJson(path.join(here, 'tools/release/release-config.json'), null) || fail('tools/release/release-config.json missing or invalid');
  const date = flags.date || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('--date must be YYYY-MM-DD');
  const outDir = path.join(outRoot, version);
  if (!dry && fs.existsSync(path.join(outDir, 'release.json'))) fail(`Release ${version} already exists in ${outDir} (versions are immutable; pick a new version)`);
  log(`KI Ultimate release ${version} (${channel})${dry ? ' [dry run]' : ''}\n  source  ${source}\n  output  ${outDir}`);
  // the signing key is checked (real location, outside the game, source and output folders) before anything is built
  const keyFile = flags.key || process.env.KI_RELEASE_SIGNING_KEY_FILE;
  const signingKey = keyFile && !dry ? signing.loadPrivateKey(keyFile, [here, source, outRoot]) : null;
  if (path.resolve(source) === here && fs.existsSync(path.join(here, '..', 'ki-ultimate-public'))) log('  note    building from the development tree; public releases are normally built with --source ../ki-ultimate-public');

  // 1. previous release (the base generation and what is already published)
  let previous = null;
  if (flags.previous !== 'none') {
    const versions = fs.existsSync(outRoot) ? fs.readdirSync(outRoot).filter(v => semver.valid(v) && fs.existsSync(path.join(outRoot, v, 'release.json'))) : [];
    const want = flags.previous && flags.previous !== 'auto' ? flags.previous : semver.max(versions.filter(v => semver.lt(v, version)));
    if (want) { previous = readJson(path.join(outRoot, want, 'release.json'), null); if (!previous) fail('Previous release ' + want + ' not found in ' + outRoot); }
    if (previous && !semver.gt(version, previous.version)) fail(`Version ${version} must be newer than the previous release ${previous.version}`);
  }
  log(`  previous ${previous ? previous.version + ' (base generation ' + previous.baseVersion + ')' : 'none: building a full base'}`);

  // 2. distributable files: .gitignore -> allowlist -> forbidden rules
  const visible = flags['no-git-filter'] ? walk(source) : gitVisible(source);
  const groups = allow.packages.map(g => ({...g, res: g.include.map(globToRegex), files: []}));
  const looseRes = allow.loose.include.map(globToRegex), loose = [], skipped = [];
  const forbidden = allow.forbidden.paths.map(p => new RegExp(p, 'i')), forbiddenContent = allow.forbidden.content.map(p => new RegExp(p));
  const problems = [];
  // custom packs ship only when their pack.json opts in ("distributable": true) and is not development-only
  const packOk = new Map();
  const packAllowed = (rel) => {
    const m = /^Custom Characters and Stages\/([^/]+)\//.exec(rel); if (!m) return true;
    if (!packOk.has(m[1])) {
      // a folder without pack.json is not a pack but a player drop-in folder (Narration, Sounds). The updater never
      // manages Custom Characters and Stages/ (its PROTECTED paths), so these are not release files at all: the
      // installers add them unmanaged (tools/release/stage-installer-image.js), and the player's edits stay theirs
      const pj = readJson(path.join(source, 'Custom Characters and Stages', m[1], 'pack.json'), null);
      packOk.set(m[1], pj === null ? 'drop-in' : pj.distributable === true && pj.developmentOnly !== true);
    }
    return packOk.get(m[1]);
  };
  for (const rel of visible.sort()) {
    const allowed = packAllowed(rel);
    if (!allowed || allowed === 'drop-in') { skipped.push(rel); continue; }
    const g = groups.find(g => g.res.some(r => r.test(rel)));
    const isLoose = !g && looseRes.some(r => r.test(rel));
    if (!g && !isLoose) { skipped.push(rel); continue; }
    const bad = forbidden.find(r => r.test(rel));
    if (bad) { problems.push(`forbidden file ${rel} (rule ${bad})`); continue; }
    // a link (symbolic link or junction) is never followed into a release: it could pull in any file on this PC
    const link = linkIn(source, rel);
    if (link) { problems.push(`link in the release input: ${link} (replace it with the real file or exclude it)`); continue; }
    (g ? g.files : loose).push(rel);
  }
  // private keys are refused in every file, binary ones included (a key renamed to .bin or .png is still a key)
  for (const rel of [...loose, ...groups.flatMap(g => g.files)]) {
    const file = path.join(source, rel); if (fs.statSync(file).size > 64 * 1048576) continue;
    if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(fs.readFileSync(file).toString('latin1'))) problems.push(`private key in ${rel}`);
  }
  // content scan for secrets in text files
  for (const rel of [...loose, ...groups.flatMap(g => g.files)]) {
    if (!/\.(js|json|ps1|bat|cmd|command|md|txt|html|css|py|cs|sh|yml|yaml|cfg|ini|env)$/i.test(rel)) continue;
    const file = path.join(source, rel); if (fs.statSync(file).size > 8 * 1048576) continue;
    const text = fs.readFileSync(file, 'utf8');
    for (const r of forbiddenContent) if (r.test(text)) problems.push(`possible secret in ${rel} (pattern ${r})`);
  }
  // 3. validation: required files, JavaScript parses, JSON parses
  for (const req of ['index.html', 'js/main.js', 'serve.ps1', 'tools/kipak/KIPak.cs', 'tools/kipak/vfs.js', 'tools/kipak/kipak.js', 'tools/updater/updater.js', 'tools/updater/update-config.json'])
    if (![...loose, ...groups.flatMap(g => g.files)].includes(req)) problems.push(`required file missing from the release: ${req}${path.resolve(source) !== here ? ' (sync it into ' + source + ')' : ''}`);
  let parsed = 0;
  for (const rel of groups.flatMap(g => g.files)) {
    const file = path.join(source, rel);
    if (/\.js$/i.test(rel)) { try { new vm.Script(fs.readFileSync(file, 'utf8'), {filename: rel}); parsed++; } catch (e) { if (!/import|export/.test(e.message)) problems.push(`JavaScript syntax error in ${rel}: ${e.message}`); } }
    else if (/\.json$/i.test(rel)) { try { JSON.parse(fs.readFileSync(file, 'utf8')); parsed++; } catch (e) { problems.push(`invalid JSON ${rel}: ${e.message}`); } }
  }
  if (problems.length) { log('\nRelease refused:'); for (const p of problems) log('  - ' + p); fail(problems.length + ' problem(s)'); }
  log(`  files   ${groups.reduce((a, g) => a + g.files.length, 0)} packaged, ${loose.length} loose, ${skipped.length} not distributable; ${parsed} scripts/tables parsed OK`);

  // 4. current content with hashes
  const content = new Map();   // virtual path -> {file, sha, size, group}
  for (const g of groups) for (const rel of g.files) { const file = path.join(source, rel); content.set(rel, {file, sha: sha(file), size: fs.statSync(file).size, group: g.name}); }
  const gameplayHash = crypto.createHash('sha256');
  for (const [p, c] of [...content].sort((a, b) => a[0] < b[0] ? -1 : 1)) if (config.gameplayPaths.some(g => p.startsWith(g))) gameplayHash.update(p + '\0' + c.sha + '\n');

  // 5. packages: a new base generation, or a cumulative patch against the current one
  const stage = path.join(outDir, 'install', 'ki-ultimate');
  if (!dry) { fs.rmSync(path.join(outDir), {recursive: true, force: true}); fs.mkdirSync(path.join(stage, 'packages'), {recursive: true}); }
  let baseVersion, basePackages, patch = null, changes = {added: [], changed: [], removed: []};
  if (previous) for (const [p, c] of content) { const old = previous.baseEntries[p]; if (!old) changes.added.push(p); else if (old !== c.sha) changes.changed.push(p); }
  if (previous) for (const p of Object.keys(previous.baseEntries)) if (!content.has(p)) changes.removed.push(p);
  const changedBytes = [...changes.added, ...changes.changed].reduce((a, p) => a + content.get(p).size, 0);
  const baseBytes = previous ? previous.basePackages.reduce((a, p) => a + p.size, 0) : 0;
  let consolidate = !previous || !!flags.consolidate;
  if (previous && !consolidate && baseBytes && changedBytes / baseBytes > config.consolidateWhenPatchOver) { consolidate = true; log(`  note    changes are ${(100 * changedBytes / baseBytes).toFixed(0)} % of the base: consolidating into a new base generation`); }
  const meta = (name, extra) => ({name, version, channel, product: config.product, ...extra});
  if (consolidate) {
    baseVersion = version; basePackages = [];
    for (const g of groups) {
      if (!g.files.length) continue;
      const file = `packages/${g.name}.kipak`, dest = path.join(stage, file);
      if (!dry) { const r = K.writePackage(dest, g.files.map(rel => ({path: rel, file: path.join(source, rel)})), meta(g.name, {kind: 'base', title: g.title})); basePackages.push({file, name: g.name, size: r.size, sha256: sha(dest), entries: r.entries}); log(`  package ${file}: ${r.entries} files, ${fmt(r.realBytes)} -> ${fmt(r.size)}`); }
      else basePackages.push({file, name: g.name, entries: g.files.length});
    }
  } else {
    baseVersion = previous.baseVersion; basePackages = previous.basePackages;
    for (const p of basePackages) if (!dry) copyFile(path.join(outRoot, previous.version, 'install', 'ki-ultimate', p.file), path.join(stage, p.file));
    const n = changes.added.length + changes.changed.length + changes.removed.length;
    if (n) {
      const file = `packages/patch_${version}.kipak`, dest = path.join(stage, file);
      const entries = [...changes.added, ...changes.changed].map(p => ({path: p, file: content.get(p).file})).concat(changes.removed.map(p => ({path: p, deleted: true})));
      const requires = basePackages.map(b => ({file: b.file, sha256: b.sha256}));
      if (!dry) { const r = K.writePackage(dest, entries, meta('patch_' + version, {kind: 'patch', patch: true, from: baseVersion, requires})); patch = {file, size: r.size, sha256: sha(dest), version, requires, entries: r.entries}; log(`  patch   ${file}: +${changes.added.length} ~${changes.changed.length} -${changes.removed.length}, ${fmt(r.size)} (cumulative since ${baseVersion})`); }
      else patch = {file, version, entries: n};
    } else log('  patch   none: packaged content is unchanged since ' + baseVersion);
  }
  // 6. generated managed files: packages/packages.json, version.json
  const packagesJson = {format: 1, mode: 'release', version, packages: [...basePackages.map(p => ({file: p.file.replace(/^packages\//, ''), role: 'base', sha256: p.sha256})), ...(patch ? [{file: patch.file.replace(/^packages\//, ''), role: 'patch', version, sha256: patch.sha256, requires: patch.requires?.map(r => r.file.replace(/^packages\//, ''))}] : [])]};
  const build = flags.build || `${date.replace(/-/g, '')}.${gameplayHash.copy().digest('hex').slice(0, 8)}`;
  const versionJson = {product: config.product, version, build, channel, releaseDate: date, modApi: config.modApi,
    online: {protocol: config.onlineProtocol, minProtocol: config.minOnlineProtocol, gameplayHash: gameplayHash.digest('hex').slice(0, 16)}, updater: config.updaterVersion};
  if (!dry) {
    fs.writeFileSync(path.join(stage, 'packages/packages.json'), JSON.stringify(packagesJson, null, 1) + '\n');
    fs.writeFileSync(path.join(stage, 'version.json'), JSON.stringify(versionJson, null, 1) + '\n');
    for (const rel of loose) copyFile(path.join(source, rel), path.join(stage, rel));
  }
  // 7. manifest: every managed file with its hash and an immutable URL (the version that first published those bytes)
  const managed = [];
  const add = (rel, role) => { const f = path.join(stage, rel); managed.push({path: rel, size: fs.statSync(f).size, sha256: sha(f), role}); };
  if (!dry) {
    for (const p of basePackages) add(p.file, 'package');
    if (patch) add(patch.file, 'patch');
    add('packages/packages.json', 'config'); add('version.json', 'config');
    for (const rel of loose) add(rel, 'file');
    const prevFiles = previous ? previous.files : {};
    for (const m of managed) {
      const old = prevFiles[m.path];
      m.url = old && old.sha256 === m.sha256 ? old.url : `${version}/${m.path.split('/').map(encodeURIComponent).join('/')}`;
      if (!(old && old.sha256 === m.sha256)) copyFile(path.join(stage, m.path), path.join(outDir, 'files', version, m.path));
    }
    if (patch) managed.find(m => m.path === patch.file).requires = patch.requires.map(r => r.file);
  }
  const notes = (f) => f ? fs.readFileSync(f, 'utf8') : null;
  // --notes-<lang> for any game language (es, it, fr, zh-Hans, ja, pt-BR, ru, de, ko): js/ui/updates.js shows the
  // player's language, else English
  const changelog = {en: notes(flags.notes) || `KI Ultimate ${version}.`};
  for (const [k, v] of Object.entries(flags)) { const m = /^notes-([a-z]{2}(?:-[A-Za-z]+)?)$/.exec(k); if (m && v) changelog[m[1]] = notes(v); }
  const expires = new Date(Date.parse(date) + config.manifestLifetimeDays * 86400000).toISOString().slice(0, 10);
  const signed = {schema: 1, product: config.product, channel, version, build, releaseDate: date, expires, minUpdaterVersion: config.minUpdaterVersion,
    minDirectUpgradeFrom: '0.0.0', online: versionJson.online, modApi: config.modApi, changelog, baseUrl: flags['base-url'] || config.baseUrl,
    baseVersion, files: managed.sort((a, b) => a.path < b.path ? -1 : 1), downloadSizeFull: managed.reduce((a, m) => a + m.size, 0)};
  // what someone on the previous version downloads
  const prevFiles = previous ? previous.files : {};
  const upgradeBytes = managed.filter(m => prevFiles[m.path]?.sha256 !== m.sha256).reduce((a, m) => a + m.size, 0);
  let envelope = null;
  if (!dry) {
    if (signingKey) {
      const key = signingKey;
      envelope = {signed, signatures: [signing.sign(signed, key)]};
      fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(envelope, null, 1) + '\n');
      log(`  signed  with key ${envelope.signatures[0].keyid}`);
    } else {
      fs.writeFileSync(path.join(outDir, 'manifest.unsigned.json'), JSON.stringify({signed, signatures: []}, null, 1) + '\n');
      log('  UNSIGNED: no signing key given (--key or KI_RELEASE_SIGNING_KEY_FILE); installed games will refuse this manifest');
    }
    // the installed copy of the manifest lets the updater and Repair know which files are managed
    fs.writeFileSync(path.join(stage, 'packages/installed-manifest.json'), JSON.stringify(envelope || {signed, signatures: []}, null, 1) + '\n');
    const files = {}; for (const m of managed) files[m.path] = {sha256: m.sha256, size: m.size, url: m.url};
    const baseEntries = {};
    if (consolidate) for (const [p, c] of content) baseEntries[p] = c.sha; else Object.assign(baseEntries, previous.baseEntries);
    fs.writeFileSync(path.join(outDir, 'release.json'), JSON.stringify({version, channel, date, build, baseVersion, basePackages, patch, files, baseEntries}, null, 0));
  }
  // 8. summary
  const summary = {version, channel, build, date, previous: previous?.version || null, baseVersion, consolidated: consolidate, signed: !!envelope, dryRun: dry,
    files: {packaged: content.size, loose: loose.length, notDistributable: skipped.length},
    packages: basePackages.map(p => ({file: p.file, size: p.size, entries: p.entries})), patch: patch && {file: patch.file, size: patch.size, entries: patch.entries},
    changesSinceBase: {added: changes.added.length, changed: changes.changed.length, removed: changes.removed.length},
    downloads: {fullInstall: signed.downloadSizeFull, upgradeFromPrevious: previous ? upgradeBytes : null}, online: versionJson.online};
  if (!dry) {
    fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 1) + '\n');
    fs.writeFileSync(path.join(outDir, 'summary.md'), [`# KI Ultimate ${version} (${channel})`, '', `Build ${build}, ${date}. ${envelope ? 'Manifest signed (' + envelope.signatures[0].keyid + ').' : '**Manifest NOT signed.**'}`, '',
      `| Package | Size | Files |`, `|---|---|---|`, ...basePackages.map(p => `| ${p.file} | ${fmt(p.size)} | ${p.entries} |`), ...(patch ? [`| ${patch.file} (cumulative since ${baseVersion}) | ${fmt(patch.size)} | ${patch.entries} |`] : []), '',
      `Changes since base ${baseVersion}: ${changes.added.length} added, ${changes.changed.length} changed, ${changes.removed.length} removed.`,
      `Full download ${fmt(signed.downloadSizeFull)}${previous ? `; upgrade from ${previous.version}: ${fmt(upgradeBytes)}` : ''}.`, `Loose managed files: ${loose.length}. Not distributable (skipped by the allowlist): ${skipped.length}.`,
      '', 'Publish order: upload `files/` first, then the manifest (tools/release/publish-release.js).', ''].join('\n'));
    fs.writeFileSync(path.join(outDir, 'not-distributable.txt'), skipped.join('\n') + '\n');
  }
  log('\n' + JSON.stringify(summary, null, 1));
  return summary;
}
if (require.main === module) { try { main(); } catch (e) { console.error('\nmake-release: ' + e.message); if (!(e instanceof ReleaseError)) console.error(e.stack); process.exitCode = 1; } }
module.exports = {globToRegex, gitVisible};

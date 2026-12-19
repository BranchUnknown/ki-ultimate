#!/usr/bin/env node
'use strict';
// KIPAK command-line tool (docs/packaging/TOOLS.md).
//
//   node tools/kipak/kipak-cli.js create <out.kipak> <folder> [--prefix arcade/] [--method auto|store|deflate|lz4|zstd]
//                                   [--name N] [--version V] [--kind K] [--list files.txt] [--exclude <regex>]
//   node tools/kipak/kipak-cli.js list <pkg> [prefix] [--long]
//   node tools/kipak/kipak-cli.js info <pkg>
//   node tools/kipak/kipak-cli.js extract <pkg> <virtual path> [out file]      (- for stdout)
//   node tools/kipak/kipak-cli.js extract-all <pkg> <out folder> [prefix]
//   node tools/kipak/kipak-cli.js verify <pkg> [...]
//   node tools/kipak/kipak-cli.js diff <old.kipak> <new.kipak>
//   node tools/kipak/kipak-cli.js patch <old.kipak> <new.kipak> <out.kipak> [--version V]   (adds, changes, deletion markers)
//   node tools/kipak/kipak-cli.js overrides <pkg low> <pkg higher> [...]          (which paths a higher package replaces)
//   node tools/kipak/kipak-cli.js which <virtual path> [--root <game folder>]     (which layer serves it, and what it shadows)
//   node tools/kipak/kipak-cli.js mount-status [--root <game folder>]
//
// Exit code 0 on success, 1 on failure (verify: any corrupt entry).
const fs = require('node:fs'), path = require('node:path');
const K = require('./kipak'), {createVfs} = require('./vfs');

const argv = process.argv.slice(2), cmd = argv.shift();
const flags = {}, pos = [];
for (let i = 0; i < argv.length; i++) { if (argv[i].startsWith('--')) { const k = argv[i].slice(2); flags[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; } else pos.push(argv[i]); }
const fmt = (n) => n >= 1048576 ? (n / 1048576).toFixed(1) + ' MiB' : n >= 1024 ? (n / 1024).toFixed(1) + ' KiB' : n + ' B';
const die = (m) => { console.error(m); process.exit(1); };

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, {withFileTypes: true}).sort((a, b) => a.name < b.name ? -1 : 1)) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, base, out); else if (e.isFile()) out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

function entriesDigest(pkg) { const m = new Map(); for (const e of pkg.entries) m.set(e.path, e); return m; }

/** Patch from old to new: entries added or changed in new, deletion markers for paths only in old. */
function makePatch(oldFile, newFile, outFile, meta) {
  const a = K.openPackage(oldFile), b = K.openPackage(newFile);
  try {
    const A = entriesDigest(a), B = entriesDigest(b), entries = [];
    let added = 0, changed = 0, removed = 0;
    for (const [p, e] of B) {
      if (e.deleted) continue;
      const old = A.get(p);
      if (old && !old.deleted && old.sha256.equals(e.sha256)) continue;
      entries.push({path: p, data: b.read(e), method: K.METHOD_NAME[e.method]});
      old ? changed++ : added++;
    }
    for (const [p, e] of A) if (!e.deleted && !B.has(p)) { entries.push({path: p, deleted: true}); removed++; }
    const r = K.writePackage(outFile, entries, {...meta, patch: true, from: a.meta.version, to: b.meta.version, base: a.meta.name});
    return {...r, added, changed, removed};
  } finally { a.close(); b.close(); }
}

const commands = {
  create() {
    const [out, folder] = pos; if (!out || !folder) die('usage: create <out.kipak> <folder>');
    const prefix = flags.prefix ? K.normalizePath(flags.prefix) + '/' : '';
    let files = flags.list ? fs.readFileSync(flags.list, 'utf8').split(/\r?\n/).filter(Boolean) : walk(folder);
    if (flags.exclude) { const re = new RegExp(flags.exclude); files = files.filter(f => !re.test(f)); }
    const t = Date.now();
    const r = K.writePackage(out, files.map(f => ({path: prefix + f, file: path.join(folder, f), method: flags.method || 'auto'})),
      {name: flags.name || path.basename(out, '.kipak'), version: flags.version || '0.0.0', kind: flags.kind || 'custom'});
    console.log(`${out}: ${r.entries} entries, ${fmt(r.realBytes)} -> ${fmt(r.size)} (${((Date.now() - t) / 1000).toFixed(1)} s)`);
  },
  list() {
    const pkg = K.openPackage(pos[0]);
    for (const e of pkg.list(pos[1] || '')) console.log(flags.long ? `${e.deleted ? 'DELETED' : K.METHOD_NAME[e.method].padEnd(7)} ${String(e.size).padStart(11)} ${String(e.stored).padStart(11)} ${e.sha256.toString('hex').slice(0, 16)} ${e.path}` : e.path);
    pkg.close();
  },
  info() {
    const pkg = K.openPackage(pos[0]), by = {};
    let real = 0, stored = 0, deleted = 0;
    for (const e of pkg.entries) { if (e.deleted) { deleted++; continue; } real += e.size; stored += e.stored; by[K.METHOD_NAME[e.method]] = (by[K.METHOD_NAME[e.method]] || 0) + 1; }
    console.log(JSON.stringify({file: pkg.file, formatVersion: pkg.version, fileSize: pkg.fileSize, entries: pkg.entries.length, deletionMarkers: deleted,
      realBytes: real, storedBytes: stored, methods: by, patch: !!(pkg.flags & K.FLAG_PATCH), meta: pkg.meta}, null, 1));
    pkg.close();
  },
  extract() {
    const pkg = K.openPackage(pos[0]); const data = pkg.read(pos[1], {verify: true});
    if (!pos[2] || pos[2] === '-') process.stdout.write(data); else { fs.mkdirSync(path.dirname(path.resolve(pos[2])), {recursive: true}); fs.writeFileSync(pos[2], data); }
    pkg.close();
  },
  'extract-all'() {
    const pkg = K.openPackage(pos[0]), out = path.resolve(pos[1]); let n = 0;
    for (const e of pkg.list(pos[2] || '')) {
      if (e.deleted) continue;
      const file = path.resolve(out, e.path);
      if (!file.startsWith(out + path.sep)) die('refusing to write outside the folder: ' + e.path);
      // never write through a symbolic link or junction below the output folder (it could point anywhere)
      for (let d = file; d.length > out.length; d = path.dirname(d)) { let l = null; try { l = fs.lstatSync(d); } catch {} if (l?.isSymbolicLink()) die('refusing to write through a link: ' + path.relative(out, d)); }
      fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, pkg.read(e, {verify: true})); n++;
    }
    console.log(`extracted ${n} files to ${out}`); pkg.close();
  },
  verify() {
    let bad = 0;
    for (const f of pos) {
      try {
        const pkg = K.openPackage(f), r = pkg.verify(); pkg.close();
        console.log(`${r.ok ? 'OK  ' : 'BAD '} ${f}: ${r.checked} entries${r.ok ? '' : ', ' + r.errors.length + ' errors'}`);
        for (const e of r.errors.slice(0, 20)) console.log('     ' + e);
        if (!r.ok) bad++;
      } catch (e) { console.log(`BAD  ${f}: ${e.message}`); bad++; }
    }
    process.exitCode = bad ? 1 : 0;
  },
  diff() {
    const a = K.openPackage(pos[0]), b = K.openPackage(pos[1]), A = entriesDigest(a), B = entriesDigest(b);
    let s = {added: 0, changed: 0, removed: 0, same: 0};
    for (const [p, e] of B) { const o = A.get(p); if (!o) { console.log('+ ' + p); s.added++; } else if (!o.sha256.equals(e.sha256) || o.deleted !== e.deleted) { console.log('M ' + p); s.changed++; } else s.same++; }
    for (const p of A.keys()) if (!B.has(p)) { console.log('- ' + p); s.removed++; }
    console.log(JSON.stringify(s)); a.close(); b.close();
  },
  patch() {
    const [a, b, out] = pos; if (!out) die('usage: patch <old.kipak> <new.kipak> <out.kipak>');
    const r = makePatch(a, b, out, {name: flags.name || path.basename(out, '.kipak'), version: flags.version || '0.0.0', kind: 'patch'});
    console.log(`${out}: +${r.added} ~${r.changed} -${r.removed}, ${fmt(r.size)}`);
  },
  overrides() {
    const pkgs = pos.map(f => K.openPackage(f)), owner = new Map();
    for (const pkg of pkgs) for (const e of pkg.entries) {
      const k = e.path.toLowerCase(), prev = owner.get(k);
      if (prev) console.log(`${e.deleted ? 'deletes ' : 'replaces'} ${e.path}  (${path.basename(prev)} -> ${path.basename(pkg.file)})`);
      owner.set(k, pkg.file);
    }
    pkgs.forEach(p => p.close());
  },
  which() {
    const vfs = createVfs({gameRoot: path.resolve(flags.root || path.join(__dirname, '../..'))});
    const w = vfs.which(pos[0] || '');
    console.log(JSON.stringify({path: w.path, allowed: w.allowed, source: w.winner?.layer.id || null, deletedBy: w.deletedBy, candidates: w.candidates}, null, 1));
    vfs.close();
  },
  'mount-status'() {
    const vfs = createVfs({gameRoot: path.resolve(flags.root || path.join(__dirname, '../..'))});
    console.log(JSON.stringify(vfs.status(), null, 1)); vfs.close();
  },
};
if (require.main === module) {
  if (!commands[cmd]) { console.log(fs.readFileSync(__filename, 'utf8').split('\n').filter(l => l.startsWith('//')).slice(0, 20).map(l => l.slice(3)).join('\n')); process.exit(cmd ? 1 : 0); }
  try { commands[cmd](); } catch (e) { die('kipak: ' + e.message); }
}
module.exports = {makePatch, walk};

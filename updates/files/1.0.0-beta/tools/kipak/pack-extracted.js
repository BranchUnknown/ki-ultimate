#!/usr/bin/env node
'use strict';
// Packs the data setup extracted from the player's own arcade files (../ki-arcade/out, served at /arcade/) into local
// KIPAK packages: ../ki-arcade/packages/*.kipak + packages.json with provenance. These packages are made on the
// player's PC from their own copies and are NEVER part of a release (docs/packaging/VFS.md, "Extracted content").
//
//   node tools/kipak/pack-extracted.js [--arcade ../ki-arcade] [--only arcade-ki1,arcade-audio] [--remove-loose]
//   node tools/kipak/pack-extracted.js --check        packages intact, and still identical to any loose copies
//
// Loose files in out/ always win over these packages, so a later rebuild is never hidden by a stale package.
// --remove-loose deletes each loose file only after its packaged copy has been read back and hash-checked; that is
// what saves the filesystem overhead (hundreds of thousands of small files). Without it nothing in out/ changes.
const fs = require('node:fs'), path = require('node:path');
const K = require('./kipak');
const here = path.resolve(__dirname, '../..');
const argv = process.argv.slice(2), flags = {};
for (let i = 0; i < argv.length; i++) if (argv[i].startsWith('--')) { const k = argv[i].slice(2); flags[k] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true; }
const arcade = path.resolve(flags.arcade || path.join(here, '../ki-arcade')), out = path.join(arcade, 'out'), dest = path.resolve(flags.dest || path.join(arcade, 'packages'));
// what the game reads; logs, decompiler listings and probes stay loose (never requested by the page)
const SKIP = /(\.log|\.c|\.tsv)$|(^|\/)ghidra|^emu\/|^[^/]+\.(js|png|txt)$/i;
const GROUPS = [
  {name: 'arcade-ki1-art', test: (p) => p.startsWith('art/kinst/')},
  {name: 'arcade-ki2-art', test: (p) => p.startsWith('art/kinst2/')},
  {name: 'arcade-shared-art', test: (p) => p.startsWith('art/')},
  {name: 'arcade-audio', test: (p) => p.startsWith('dcs/')},
  {name: 'arcade-programs', test: () => true},   // program images, attract snapshots (state/), script tables
];
function walk(dir, base = dir, outList = []) {
  let es; try { es = fs.readdirSync(dir, {withFileTypes: true}); } catch { return outList; }
  for (const e of es) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, base, outList); else if (e.isFile()) outList.push(path.relative(base, p).split(path.sep).join('/')); }
  return outList;
}
function provenance() {
  const inputs = {};
  for (const sub of ['roms', 'disk']) for (const f of walk(path.join(arcade, sub))) { try { const s = fs.statSync(path.join(arcade, sub, f)); inputs[sub + '/' + f] = {size: s.size, modified: s.mtime.toISOString()}; } catch {} }
  let manifest = null; try { manifest = K.fileSha256(path.join(here, 'tools/release/manifest.json')); } catch {}
  return {generatedBy: 'tools/kipak/pack-extracted.js', from: 'ki-arcade/out', builtFrom: inputs, dataManifestSha256: manifest, created: new Date().toISOString().slice(0, 10),
    regenerate: 'Run setup (tools/release/build-data.js), then node tools/kipak/pack-extracted.js'};
}
function check() {
  const list = JSON.parse(fs.readFileSync(path.join(dest, 'packages.json'), 'utf8'));
  let bad = 0, stale = 0, n = 0;
  for (const p of list.packages) {
    const file = path.join(dest, p.file);
    try {
      if (p.sha256 && K.fileSha256(file) !== p.sha256) { console.log('BAD   ' + p.file + ': file hash differs from packages.json'); bad++; continue; }
      const pkg = K.openPackage(file);
      for (const e of pkg.entries) {
        const loose = path.join(out, e.path.slice('arcade/'.length)); n++;
        if (fs.existsSync(loose) && fs.statSync(loose).size === e.size && K.sha256(fs.readFileSync(loose)).equals(e.sha256)) continue;
        if (fs.existsSync(loose)) { stale++; if (stale <= 10) console.log('STALE ' + e.path + ' (the loose copy is newer and wins; re-run pack-extracted)'); }
      }
      pkg.close(); console.log('OK    ' + p.file);
    } catch (e) { console.log('BAD   ' + p.file + ': ' + e.message); bad++; }
  }
  console.log(`${n} entries checked, ${stale} stale, ${bad} bad package(s)`);
  process.exitCode = bad ? 1 : 0;
}
function pack() {
  if (!fs.existsSync(out)) throw new Error('No extracted data at ' + out + ' (run setup first)');
  const only = flags.only ? new Set(String(flags.only).split(',')) : null;
  const files = walk(out).filter(p => !SKIP.test(p)).sort();
  const byGroup = new Map(GROUPS.map(g => [g.name, []]));
  for (const p of files) byGroup.get(GROUPS.find(g => g.test(p)).name).push(p);
  fs.mkdirSync(dest, {recursive: true});
  const existing = (() => { try { return JSON.parse(fs.readFileSync(path.join(dest, 'packages.json'), 'utf8')).packages; } catch { return []; } })();
  const prov = provenance(), entries = [];
  for (const g of GROUPS) {
    const list = byGroup.get(g.name);
    if (only && !only.has(g.name)) { const keep = existing.find(e => e.file === g.name + '.kipak'); if (keep) entries.push(keep); continue; }
    if (!list.length) continue;
    const file = path.join(dest, g.name + '.kipak'), t = Date.now();
    const r = K.writePackage(file, list.map(p => ({path: 'arcade/' + p, file: path.join(out, p)})), {name: g.name, kind: 'extracted', provenance: prov});
    console.log(`${g.name}.kipak: ${r.entries} files, ${(r.realBytes / 1048576).toFixed(0)} MB -> ${(r.size / 1048576).toFixed(0)} MB (${((Date.now() - t) / 1000).toFixed(0)} s)`);
    entries.push({file: g.name + '.kipak', sha256: K.fileSha256(file), entries: r.entries, provenance: prov});
    if (flags['remove-loose']) {
      const pkg = K.openPackage(file); let removed = 0;
      for (const e of pkg.entries) {
        const loose = path.join(out, e.path.slice('arcade/'.length));
        const data = pkg.read(e, {verify: true});   // read back from the package and hash-checked before the original goes
        if (K.sha256(fs.readFileSync(loose)).equals(e.sha256) && data.length === e.size) { fs.unlinkSync(loose); removed++; }
      }
      pkg.close(); console.log(`  removed ${removed} loose files now served from the package`);
    }
  }
  fs.writeFileSync(path.join(dest, 'packages.json'), JSON.stringify({format: 1, kind: 'extracted', packages: entries}, null, 1) + '\n');
}
try { flags.check ? check() : pack(); } catch (e) { console.error('pack-extracted: ' + e.message); process.exitCode = 1; }

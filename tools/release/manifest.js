#!/usr/bin/env node
'use strict';
// Manifest of the data that setup rebuilds (and the repository does not contain): one entry per folder with its file
// list, file count, byte total and a digest of every file's path, size and SHA-256, plus individual hashes for the
// key files (program images, disk images, boot ROMs).
//
//   node tools/release/manifest.js make     -> tools/release/manifest.json (from a complete build made by setup)
//   node tools/release/manifest.js verify   -> compares the local build with the manifest. A missing or extra file, or a
//        differing key file, is a problem (exit 1). Differing bytes in the other folders are only noted: PNG encoders,
//        Pillow versions and emulator timing change bytes without changing what the game shows.
//   node tools/release/manifest.js verify --detail <folder>   lists the files of one folder with their hashes
//
// Folders are relative to the repository root (this folder's parent) or to ../ki-arcade ("arcade:" prefix).
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const KU = path.resolve(__dirname, '..', '..'), ARC = path.resolve(KU, '..', 'ki-arcade');
const FILE = path.join(__dirname, 'manifest.json');

// Every folder the game or the setup pipeline needs.
const FOLDERS = [
  ['arcade:roms/kinst'], ['arcade:roms/kinst2'], ['arcade:disk'],
  ['arcade:out', { files: ['kinst_l15d.bin', 'kinst_l15d.blocks.json', 'kinst2_l14.bin', 'kinst2_l14.blocks.json'] }],
  ['arcade:out/state', { files: ['ki_attract700.gz', 'ki2_attract1300.gz', 'ki_cold_boot.gz', 'ki2_cold_boot.gz', 'ki2_fight_jago_maya.gz', 'ki2_fight_idle.gz', 'ki_after_start.gz', 'ki2_after_start.gz', ...[5, 6, 7, 8, 9, 13, 20].map(n => 'ki_fight_stage' + n + '.gz'), ...[1, 5, 6, 7, 8, 9, 10].map(n => 'ki2_fight_stage' + n + '.gz')] }],
  ['arcade:out/art/kinst/fighters'], ['arcade:out/art/kinst/fighters_4x'], ['arcade:out/art/kinst/fighters_c1'], ['arcade:out/art/kinst/fighters_c1_4x'],
  ['arcade:out/art/kinst/fighters_c2'], ['arcade:out/art/kinst/fighters_c2_4x'], ['arcade:out/art/kinst/fighters_c3'], ['arcade:out/art/kinst/fighters_c3_4x'],
  ['arcade:out/art/kinst/fighters_c4'], ['arcade:out/art/kinst/fighters_c4_4x'], ['arcade:out/art/kinst/fighters_c5'], ['arcade:out/art/kinst/fighters_c5_4x'],
  ['arcade:out/art/kinst/effects'], ['arcade:out/art/kinst/finishers'], ['arcade:out/art/kinst/assets'], ['arcade:out/art/kinst/stages'], ['arcade:out/art/kinst/stages3d'],
  // kinst/video record 80 (RLE N64 promo, 78_lba251767): a dev dump, unused; the gallery reads assets/stills/ki1/table-80
  ['arcade:out/art/kinst/video', { exclude: /^78_lba251767\// }], ['arcade:out/art/kinst/stage_actors'],
  ['arcade:out/art/kinst2/fighters'], ['arcade:out/art/kinst2/fighters_4x'], ['arcade:out/art/kinst2/fighters_c1'], ['arcade:out/art/kinst2/fighters_c1_4x'],
  ['arcade:out/art/kinst2/fighters_c2'], ['arcade:out/art/kinst2/fighters_c2_4x'], ['arcade:out/art/kinst2/fighters_c3'], ['arcade:out/art/kinst2/fighters_c3_4x'],
  ['arcade:out/art/kinst2/fighters_c4'], ['arcade:out/art/kinst2/fighters_c4_4x'], ['arcade:out/art/kinst2/fighters_c5'], ['arcade:out/art/kinst2/fighters_c5_4x'],
  ['arcade:out/art/kinst2/effects'], ['arcade:out/art/kinst2/finishers'], ['arcade:out/art/kinst2/assets'], ['arcade:out/art/kinst2/stages'], ['arcade:out/art/kinst2/stages3d'],
  ['arcade:out/art/kinst2/video'], ['arcade:out/art/kinst2/stage_actors'], ['arcade:out/art/kinst2/stage_particles'],
  ['arcade:out/art/native-additive'], ['arcade:out/art/portraits_4x'], ['arcade:out/art/stage_thumbs'],
  ['arcade:out/dcs/kinst/tracks'], ['arcade:out/dcs/kinst', { files: ['tracks.json', 'catalog.txt'] }],
  ['arcade:out/dcs/kinst2/tracks'], ['arcade:out/dcs/kinst2', { files: ['tracks.json', 'catalog.txt'] }],
  ['js/engine/gen', { files: ['ki1.js', 'ki2.js', 'ai-ki1.js', 'ai-ki2.js', 'ki1-humiliation-inputs.js', 'ki2-art-tables.js', 'ki2-stream-art.js'] }],
  ['js/data', { files: ['native-cross-blood.js', 'native-meter-art.js', 'native-meter-vectors.js', 'native-palette-overrides.js'] }],
  ['assets/stills'], ['assets/native-ki2-streams'], ['assets/native-blood'], ['assets/native-hit-effects'], ['assets/native-hud'], ['assets/native-palettes'],
  ['assets/ringouts'], ['img/ki1-select'], ['img/ki2-select'], ['img/Names'],
];
const KEY = ['arcade:out/kinst_l15d.bin', 'arcade:out/kinst2_l14.bin', 'arcade:disk/kinst.raw', 'arcade:disk/kinst2.raw', 'arcade:roms/kinst/ki-l15d.u98', 'arcade:roms/kinst2/ki2-l14.u98'];
// files inside the listed folders that are build by-products, not game data (skipped by both make and verify)
const SKIP = /(^|[\\/])(textures\.kipack\.tmp|.*\.log|.*\.tmp|Thumbs\.db)$/i;

const abs = (spec) => spec.startsWith('arcade:') ? path.join(ARC, spec.slice(7)) : path.join(KU, spec);
const sha = (p) => { const h = crypto.createHash('sha256'), fd = fs.openSync(p, 'r'), buf = Buffer.alloc(1 << 20); let n; while ((n = fs.readSync(fd, buf, 0, buf.length)) > 0) h.update(buf.subarray(0, n)); fs.closeSync(fd); return h.digest('hex'); };
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex');
function walk(dir, out = [], base = dir) { if (!fs.existsSync(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out, base); else if (!SKIP.test(p)) out.push(path.relative(base, p).replace(/\\/g, '/')); } return out; }
function digest(spec, o) {
  const dir = abs(spec); const files = (o.files ? o.files.filter(f => fs.existsSync(path.join(dir, f))) : walk(dir)).filter(f => !o.exclude || !o.exclude.test(f)).sort();
  const lines = []; let bytes = 0;
  for (const f of files) { const st = fs.statSync(path.join(dir, f)); bytes += st.size; lines.push(f + '\t' + st.size + '\t' + sha(path.join(dir, f))); }
  return { count: files.length, bytes, names: hash(files.join('\n')), digest: hash(lines.join('\n')), files, lines };
}
const few = (a) => a.slice(0, 4).join(', ') + (a.length > 4 ? ', ...' : '');
const mode = process.argv[2];
if (mode === 'make') {
  const onlyIx = process.argv.indexOf('--only'), only = onlyIx >= 0 ? process.argv[onlyIx + 1] : null;
  const m = only ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : { version: 2, made: new Date().toISOString(), folders: {}, files: {} };
  for (const [spec, o = {}] of FOLDERS) { if (only && spec !== only) continue; const d = digest(spec, o); m.folders[spec] = { count: d.count, bytes: d.bytes, names: d.names, digest: d.digest, list: d.files }; console.log(spec.padEnd(42), String(d.count).padStart(7), 'files', String(d.bytes).padStart(12), 'bytes'); }
  if (!only) for (const k of KEY) { const p = abs(k); m.files[k] = { size: fs.statSync(p).size, sha256: sha(p) }; }
  fs.writeFileSync(FILE, JSON.stringify(m, null, 0).replace(/\],"/g, '],\n"').replace(/\},"/g, '},\n"')); console.log('wrote', FILE);
} else if (mode === 'verify') {
  const m = JSON.parse(fs.readFileSync(FILE, 'utf8')); let bad = 0, warn = 0;
  const detail = process.argv.indexOf('--detail') >= 0 ? process.argv[process.argv.indexOf('--detail') + 1] : null;
  if (detail) { const o = (FOLDERS.find(f => f[0] === detail) || [])[1] || {}; for (const l of digest(detail, o).lines) console.log(l); process.exit(0); }
  for (const [spec, o = {}] of FOLDERS) {
    const want = m.folders[spec]; if (!want) continue;
    // Merged MAME archives may also contain ROMs for alternate board revisions.
    // Verify the required files only; those extra revisions are never loaded by KI Ultimate.
    const isRomSet = spec === 'arcade:roms/kinst' || spec === 'arcade:roms/kinst2';
    const got = digest(spec, isRomSet && want.list ? { ...o, files: want.list } : o);
    if (got.names !== want.names) {
      bad++; const have = new Set(got.files), exp = new Set(want.list || []);
      const missing = [...exp].filter(f => !have.has(f)), extra = got.files.filter(f => !exp.has(f));
      console.log('MISSING/EXTRA FILES ' + spec + ': ' + got.count + ' files, expected ' + want.count + (missing.length ? '; missing ' + missing.length + ' (' + few(missing) + ')' : '') + (extra.length ? '; extra ' + extra.length + ' (' + few(extra) + ')' : ''));
    } else if (got.digest !== want.digest) { warn++; console.log('ok ' + spec + ' (' + got.count + ' files; bytes differ from the reference build, which is fine)'); }
    else console.log('ok ' + spec + ' (' + got.count + ' files, identical)');
  }
  for (const [k, want] of Object.entries(m.files)) { const p = abs(k); if (!fs.existsSync(p)) { bad++; console.log('MISSING ' + k); continue; } const s = sha(p); if (s !== want.sha256) { bad++; console.log('HASH DIFFERS ' + k + ' (' + s + ', expected ' + want.sha256 + ')'); } else console.log('ok ' + k); }
  console.log(bad ? '\n' + bad + ' problem(s)' : '\nall ' + Object.keys(m.folders).length + ' folders verified' + (warn ? ' (' + warn + ' with different bytes from the reference build, which is expected)' : ''));
  process.exit(bad ? 1 : 0);
} else { console.log('usage: manifest.js make | verify [--detail <folder>]'); process.exit(2); }

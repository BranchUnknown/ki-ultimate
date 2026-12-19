'use strict';
// Compression benchmark over representative KI Ultimate assets (docs/packaging/AUDIT.md, "Compression").
//   node tools/kipak/bench-compression.js [--arcade ../ki-arcade/out] [--per 12]
// For each asset class it samples files deterministically (sorted, evenly spaced), then measures ratio and
// compress / decompress throughput for store, deflate 6/9, LZ4 and Zstandard 3/19. Every result is round-tripped.
const fs = require('node:fs'), path = require('node:path');
const K = require('./kipak');
const root = path.resolve(__dirname, '../..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : d; };
const arcade = path.resolve(root, arg('arcade', '../ki-arcade/out')), per = +arg('per', 12);
function walk(d, out = []) { let es; try { es = fs.readdirSync(d, {withFileTypes: true}); } catch { return out; } for (const e of es) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; }
function sample(files, n) { files.sort(); if (files.length <= n) return files; const s = []; for (let i = 0; i < n; i++) s.push(files[Math.floor(i * files.length / n)]); return s; }
const game = walk(path.join(root, 'js')).concat(walk(path.join(root, 'assets')), walk(path.join(root, 'audio')), walk(path.join(root, 'img')), walk(path.join(root, 'Stages')));
const arc = walk(path.join(arcade, 'art', 'kinst', 'fighters', '01_jago')).concat(walk(path.join(arcade, 'art', 'kinst2', 'stages')), walk(path.join(arcade, 'dcs')).slice(0, 4000));
const by = (list, re) => list.filter(f => re.test(f));
const classes = {
  'game JavaScript': sample(by(game, /\.js$/), per),
  'JSON tables': sample(by(game.concat(arc), /\.json$/), per),
  'PNG sprites/art': sample(by(game.concat(arc), /\.png$/), per * 4),
  'OGG audio': sample(by(game, /\.ogg$/), per),
  'WAV audio (DCS)': sample(by(arc, /\.wav$/), per),
  'binary tables (.bin)': sample(by(game.concat(arc), /\.bin$/), per),
  'gzip tables (.gz)': sample(by(game.concat(arc), /\.gz$/), Math.min(per, 6)),
  'texture bundles (.kipack)': sample(by(game.concat(arc), /\.kipack$/), Math.min(per, 4)),
};
const methods = [['store', K.METHOD.store], ['deflate-6', K.METHOD.deflate, 6], ['deflate-9', K.METHOD.deflate, 9], ['lz4', K.METHOD.lz4], ['zstd-3', K.METHOD.zstd, 3], ['zstd-19', K.METHOD.zstd, 19]];
const rows = [];
for (const [cls, files] of Object.entries(classes)) {
  if (!files.length) continue;
  const datas = files.map(f => fs.readFileSync(f)); const total = datas.reduce((a, b) => a + b.length, 0);
  for (const [name, m, level] of methods) {
    if (m === K.METHOD.zstd && !K.hasZstd) continue;
    let stored = 0, ct = 0, dt = 0;
    for (const d of datas) {
      let t = process.hrtime.bigint(); const c = K.compress(m, d, level); ct += Number(process.hrtime.bigint() - t);
      t = process.hrtime.bigint(); const back = K.decompress(m, c, d.length); dt += Number(process.hrtime.bigint() - t);
      if (!back.equals(d)) throw new Error('round trip failed: ' + name);
      stored += c.length;
    }
    rows.push({class: cls, files: files.length, MB: +(total / 1048576).toFixed(2), method: name, ratio: +(stored / total).toFixed(3),
      compressMBs: m ? +(total / 1048576 / (ct / 1e9)).toFixed(0) : null, decompressMBs: m ? +(total / 1048576 / (dt / 1e9)).toFixed(0) : null});
  }
}
console.table(rows);
if (process.argv.includes('--json')) console.log(JSON.stringify(rows));

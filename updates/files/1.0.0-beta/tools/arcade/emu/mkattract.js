// Boot a board from power-on and save the attract-mode state the game and the other tools start from:
//   node tools/emu/mkattract.js ki  700  out/state/ki_attract700.gz
//   node tools/emu/mkattract.js ki2 1300 out/state/ki2_attract1300.gz
// (run from the ki-arcade folder: roms/ and disk/ are found relative to this file)
const fs = require('fs'), path = require('path'); const { KInst } = require('./kinst.js');
const [G, N, out] = [process.argv[2] || 'ki', +(process.argv[3] || 700), process.argv[4]];
if (!out) { console.error('usage: mkattract.js ki|ki2 frames out.gz'); process.exit(2); }
const R = path.join(__dirname, '../..');
const k = new KInst(G === 'ki2' ? { rom: R + '/roms/kinst2/ki2-l14.u98', disk: R + '/disk/kinst2.raw', ki2: true }
                               : { rom: R + '/roms/kinst/ki-l15d.u98', disk: R + '/disk/kinst.raw' });
const t0 = Date.now();
for (let f = 0; f < N && !k.cpu.halt; f++) k.runFrame();
if (k.cpu.halt) { console.error('HALT', k.cpu.halt, 'frame', k.frame); process.exit(1); }
fs.mkdirSync(path.dirname(out), { recursive: true });
k.save(out);
console.log(G, N, 'frames ->', out, ((Date.now() - t0) / 1000).toFixed(1) + 's');

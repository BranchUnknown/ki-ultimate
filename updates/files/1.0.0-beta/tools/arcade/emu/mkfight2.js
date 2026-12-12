// Make a KI2 fight state from attract mode: coin, Start, pick, fight. Optional stage override.
//   node tools/emu/mkfight2.js out.gz [stage]
const fs = require('fs'); const { KInst, png } = require('./kinst.js'); const R = __dirname + '/../..';
const [out, stage] = [process.argv[2], process.argv[3]];
const k = new KInst({ rom: R + '/roms/kinst2/ki2-l14.u98', disk: R + '/disk/kinst2.raw', ki2: true }); k.load(R + '/out/state/ki2_attract1300.gz');
const ALL = 0xFFFFFFFF | 0;
if (stage !== undefined) k.cpu.trace = (pc) => { if ((pc >>> 0) === 0x88000724) { k.cpu.rl[2] = +stage; k.cpu.rh[2] = 0; } };   // fight setup: stage id in $v0
let f = 0;
const until = (n, inp) => { for (let i = 0; i < n; i++, f++) { k.in[0] = inp(i); k.in[1] = ALL; k.runFrame(); } };
until(20, () => ALL);
until(10, (i) => i < 6 ? ALL & ~0x800 : ALL);          // coin 1
until(30, () => ALL);
until(10, (i) => i < 6 ? ALL & ~0x800 : ALL);          // coin 2 (2 credits to start)
until(60, () => ALL);
until(10, (i) => i < 6 ? ALL & ~0x400 : ALL);          // start
until(240, () => ALL);
until(10, (i) => i < 6 ? ALL & ~0x1 : ALL);            // pick (QP)
let fight = 0;
for (let i = 0; i < 3000; i++, f++) {
  k.in[0] = (i % 90 < 4) ? ALL & ~0x1 : ALL; k.runFrame();
  if (k.rd8(0x887FC0B0) && k.rd8(0x887FC1B0) && k.rd16(0x887FC104) === 0x7800 && k.rd16(0x887FC204) === 0x7800) { if (++fight > 30) break; }
}
// a stage where the CPU lands a hit early never holds full health long: 30 frames is enough to be in the fight
// (120 missed stage 7, ran out the loop into attract mode and saved that). Never save a state that is not a fight.
if (fight <= 30) { console.error('mkfight2: no fight reached' + (stage !== undefined ? ' on stage ' + stage : '')); process.exit(1); }
console.log('frames', f, 'P1', k.rd8(0x887FC0B0), 'P2', k.rd8(0x887FC1B0), 'stage', k.rd8(0x887F5706), 'group', k.rd8(0x887F5704), 'credits', k.rd32(0x887FF124));
fs.writeFileSync(R + '/out/emu/mkfight2.png', png(k.screenshot(), 320, 240));
k.cpu.trace = null; k.save(R + '/out/state/' + out);

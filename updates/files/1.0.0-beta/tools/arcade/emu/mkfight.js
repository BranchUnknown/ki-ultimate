// Make a KI1 fight state with chosen characters: node tools/emu/mkfight.js p1type p2type out.gz [stage]
const fs = require('fs'); const { KInst, png } = require('./kinst.js'); const R = __dirname + '/../..';
const [p1, p2, out, stage] = [+process.argv[2], +process.argv[3], process.argv[4], process.argv[5]];
const k = new KInst({ rom: R + '/roms/kinst/ki-l15d.u98', disk: R + '/disk/kinst.raw' }); k.load(R + '/out/state/ki_attract700.gz');
k.wr32(0x8808f3e8, 4);
// stage override: the game picks the stage and loads it in one frame, so patch the id as the loaders read it
// (id 20 = $14 is Eyedol's lava bridge: LoadStageBackground loads its own data and turns it into stage 5 + $88034F3A = 1,
// so it is written once, at the first loader; any other id at both, as before)
let first = true;
if (stage !== undefined) k.cpu.trace = (pc) => { pc >>>= 0; if ((pc === 0x8800E188 || pc === 0x8800E1F4) && (first || +stage !== 20)) { k.wr8(0x88086238, +stage); first = false; } };
for (let f = 0; f < 1000; f++) {
  k.in[0] = (f >= 10 && f < 16) ? 0xFFFF & ~0x400 : (f >= 400 && f % 40 < 4) ? 0xFFFF & ~1 : 0xFFFF;
  if (f >= 420) { k.wr8(0x8808f5f0, p1 - 1); k.wr8(0x8808f5f4, p2 - 1); }   // select vars are type-1
  k.runFrame();
}
fs.writeFileSync(R + '/out/emu/mkfight.png', png(k.screenshot(), 320, 240));
console.log('P1 type', k.rd8(0x8808bc00), 'P2 type', k.rd8(0x8808bd00));
k.save(R + '/out/state/' + out);

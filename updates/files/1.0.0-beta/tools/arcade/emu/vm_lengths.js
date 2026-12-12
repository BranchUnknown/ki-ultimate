// Measure each fighter-script command's operand length by running its real handler on a synthetic step.
//   node tools/emu/vm_lengths.js ki|ki2  > out/<game>/vm_lengths.txt
const { KInst } = require('./kinst.js'); const R = __dirname + '/../..';
const G = process.argv[2] || 'ki';
const C = G === 'ki2'
  ? { rom: '/roms/kinst2/ki2-l14.u98', disk: '/disk/kinst2.raw', ki2: true, state: 'ki2_fight_idle.gz', n: 168,
      dispatch: 0x8800A52C, loop: 0x8800A54C, end: 0x8800A58C, fp: 0x887FC0B0, k1: 0x887F677C }
  : { rom: '/roms/kinst/ki-l15d.u98', disk: '/disk/kinst.raw', ki2: false, state: 'ki_fight_tj_idle.gz', n: 88,
      dispatch: 0x88006788, loop: 0x880067A8, end: 0x880067EC, fp: 0x8808BC00, k1: 0x88087280 };
const BUF = 0x880C0000 + (G === 'ki2' ? 0x200000 : 0), TGT = BUF + 0x8000;
const res = {};
for (const align of [0, 2]) for (let cmd = 0; cmd < C.n; cmd++) {
  const k = new KInst({ rom: R + C.rom, disk: R + C.disk, ki2: C.ki2 }); k.load(R + '/out/state/' + C.state);
  const a = BUF + align;
  for (let i = 0; i < 64; i++) k.wr8(BUF + i, 0x01);
  k.wr8(a, 0); k.wr8(a + 1, cmd);
  for (let i = 4; i < 32; i += 4) k.wr32(BUF + i, TGT | 0);
  for (let i = 0; i < 64; i += 2) { k.wr8(TGT + i, 1); k.wr8(TGT + i + 1, 1); }
  const c = k.cpu;
  c.rl[30] = C.fp | 0; c.rh[30] = -1; c.rl[27] = C.k1 | 0; c.rh[27] = -1; c.rl[28] = 0; c.rh[28] = 0;
  c.rl[5] = a | 0; c.rh[5] = -1; c.rl[4] = cmd; c.rh[4] = 0; c.rl[31] = 0x88000000 | 0; c.rh[31] = -1;
  c.pc = C.dispatch | 0; c.npc = (c.pc + 4) | 0;
  let out = 'timeout'; const lim = c.cycles + 200000;
  c.trace = (pc) => {
    const p = pc >>> 0;
    if (p === C.loop) { const a1 = c.rl[5] >>> 0; out = a1 === TGT ? 'GOTO' : (a1 >= TGT && a1 < TGT + 64) ? 'TGT+' + (a1 - TGT) : 'len ' + (a1 - a); c.halt = 'done'; }
    else if (p === C.end) { out = 'END'; c.halt = 'done'; }
  };
  while (!c.halt && c.cycles < lim) c.run(c.cycles + 1000);
  if (c.halt && c.halt !== 'done') out = 'HALT ' + c.halt;
  (res[cmd] = res[cmd] || [])[align / 2] = out;
}
for (let cmd = 0; cmd < C.n; cmd++) console.log(cmd.toString(16).padStart(2, '0'), res[cmd].join(' | '));

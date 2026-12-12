// KI2 stage backgrounds, rendered by the game's own renderer ($8802D4C0) inside the emulator.
//   node tools/emu/ki2bg.js [stage ...] [--every N]     -> out/art/kinst2/stages/NN/bg_KKK.png
// Stage block (table $88016A48: LBA, sectors) is copied to $88618000, the camera position k1 (0..$310,
// 8 per stored frame) is put in $k1 and the frame buffer in $k0, and the routine is called directly.
// Sub-positions (k1 & 7) are synthesised by the renderer (per-layer shifts), so only k1 % 8 == 0 is dumped.
const fs = require('fs'), path = require('path'); const { KInst, png } = require('./kinst.js'); const R = path.join(__dirname, '../..');
const args = process.argv.slice(2); let every = 1;
const ei = args.indexOf('--every'); if (ei >= 0) { every = +args[ei + 1]; args.splice(ei, 2); }
const prog = fs.readFileSync(R + '/out/kinst2_l14.bin'), fd = fs.openSync(R + '/disk/kinst2.raw', 'r');
const stages = args.length ? args.map(Number) : [0, 1, 3, 4, 10, 11, 12, 15];
const k = new KInst({ rom: R + '/roms/kinst2/ki2-l14.u98', disk: R + '/disk/kinst2.raw', ki2: true });
k.load(R + '/out/state/ki2_fight_jago_maya.gz');
k.cpu.timerIrq = false;                 // direct calls into the renderer: no timer interrupts in between
const snap = Buffer.from(k.ram2);                    // restore between stages
const MAGIC = 0x880090a8 | 0;                         // return address: a run of nops; stop when it is reached
function call(fn, regs) {
  const c = k.cpu;
  for (const [r, v] of Object.entries(regs)) { c.rl[+r] = v | 0; c.rh[+r] = (v | 0) >> 31; }
  c.rl[31] = MAGIC; c.pc = fn | 0; c.npc = (fn + 4) | 0;
  let done = false; c.trace = (pc) => { if ((pc | 0) === MAGIC) { done = true; c.halt = 'ret'; } };
  for (let guard = 0; !done && guard < 400; guard++) c.run(c.cycles + 100000);
  const h = c.halt; c.trace = null; c.halt = null; if (!done) c.halt = h;
  if (!done) throw new Error('renderer did not return: pc ' + (c.pc >>> 0).toString(16) + ' halt ' + c.halt + ' ra ' + (c.rl[31] >>> 0).toString(16));
}
for (const s of stages) {
  const lba = prog.readUInt32LE(0x16A48 + 16 * s), n = prog.readUInt32LE(0x16A48 + 16 * s + 4);
  if (!lba) continue;
  k.ram2.set(snap);
  const blk = Buffer.alloc(n * 512); fs.readSync(fd, blk, 0, blk.length, lba * 512);
  k.ram2.set(blk.subarray(0, 0xEE0 * 512), 0x618000);   // the loader ($880169A0) reads $EE0 sectors: up to $887F4000
  // per-stage renderer mode, as $88000BA4 -> $8802DD90 sets it: stage 0 -> 3 (sky at half rate, $887FF5D0),
  // 12 -> 4 ($887FF5D1), 4 -> 2, 11 -> 1, others 0 ($887FF5C0 = mode); effect counter $887FF624 at its end
  const mode = { 0: 3, 4: 2, 12: 4, 11: 1 }[s] || 0;
  k.wr8(0x887FF5C0, mode === 3 || mode === 4 ? 0 : mode); k.wr8(0x887FF5D0, mode === 3 ? 1 : 0); k.wr8(0x887FF5D1, mode === 4 ? 1 : 0);
  k.wr8(0x887FF624, 0x78); k.wr16(0x887FF5C8, 0x7A); k.wr32(0x887FF5C4, 0);
  const d = path.join(R, 'out/art/kinst2/stages', String(s).padStart(2, '0')); fs.mkdirSync(d, { recursive: true });
  let nf = 0, bad = 0;
  for (let cam = 0, i = 0; cam <= 0x310; cam += 8, i++) {
    if (i % every) continue;
    const cpuSave = { pc: k.cpu.pc, npc: k.cpu.npc, rl: k.cpu.rl.slice(), rh: k.cpu.rh.slice() };
    const ramSave = Buffer.from(k.ram2.subarray(0x7F4000));      // the renderer's variables
    try { call(0x8802D4C0, { 26: 0x80030000, 27: cam }); }      // k0 = frame buffer, k1 = camera
    catch (e) {                                                  // no stored frame for this camera position
      Object.assign(k.cpu, { pc: cpuSave.pc, npc: cpuSave.npc }); k.cpu.rl.set(cpuSave.rl); k.cpu.rh.set(cpuSave.rh);
      k.ram2.set(ramSave, 0x7F4000); k.cpu.halt = null; bad++; continue;
    }
    fs.writeFileSync(path.join(d, 'bg_' + String(i).padStart(3, '0') + '.png'), png(k.screenshot(0x30000), 320, 240));
    nf++;
  }
  console.log('stage', s, 'lba', lba, 'frames', nf, 'no frame', bad);
}

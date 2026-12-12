// KI1 format-3 (DCT, JPEG-like) image/video streams, decoded by the game's own code in the emulator:
// GfxDecode ($88031170, a1 = stream) returns the frame count, $88031250 decodes one frame into the frame
// buffer passed in $k0 (as $8802CD58 plays them: $k0 = $88100000 + n * $25800).
//   node tools/emu/ki1cmp.js <stream address hex> <name> [max frames]   -> out/art/kinst/video/<name>/fNNN.png
//   node tools/emu/ki1cmp.js --table [first] [last]                     every entry of the media table
// Media table $8803D560: 81 x 16 bytes (u32 LBA, u32 sectors, u32 flag, 0); 80 entries are format-3 streams
// (attract sequences, bios, endings, ...). Streams are read from the disk to $88100000 like the attract loader.
const fs = require('fs'), path = require('path'); const { KInst, png } = require('./kinst.js'); const R = path.join(__dirname, '../..');
// KI2 (first argument "ki2"): init $8802DF10, frame $8802DFF0, media table $8803C2A8 (31 entries), xBGR colours.
const KI2 = process.argv[2] === 'ki2'; if (KI2) process.argv.splice(2, 1);
const C = KI2 ? { rom: '/roms/kinst2/ki2-l14.u98', disk: '/disk/kinst2.raw', prog: '/out/kinst2_l14.bin', state: 'ki2_attract1300.gz', init: 0x8802DF10, frame: 0x8802DFF0, table: 0x3C2A8, count: 31, out: 'kinst2' }
             : { rom: '/roms/kinst/ki-l15d.u98', disk: '/disk/kinst.raw', prog: '/out/kinst_l15d.bin', state: 'ki_attract700.gz', init: 0x88031170, frame: 0x88031250, table: 0x3D560, count: 81, out: 'kinst' };
const [SRC, NAME, MAX] = [parseInt(process.argv[2], 16) | 0, process.argv[3] || 'video', +(process.argv[4] || 400)];
const k = new KInst({ rom: R + C.rom, disk: R + C.disk, ki2: KI2 });
k.load(R + '/out/state/' + C.state);
k.cpu.timerIrq = false;                 // direct calls into the decoder: no timer interrupts in between
const MAGIC = 0x88000ff0 | 0;
(function findNops() {                             // a run of nops in the program to return to
  for (let a = 0x88001000; a < 0x88030000; a += 4) if (!k.rd32(a) && !k.rd32(a + 4) && !k.rd32(a + 8) && !k.rd32(a + 12)) { globalThis.RET = a | 0; return; }
})();
function call(fn, regs) {
  const c = k.cpu;
  for (const [r, v] of Object.entries(regs)) { c.rl[+r] = v | 0; c.rh[+r] = (v | 0) >> 31; }
  c.rl[31] = RET; c.pc = fn | 0; c.npc = (fn + 4) | 0;
  let done = false; c.trace = (pc) => { if ((pc | 0) === RET) { done = true; c.halt = 'ret'; } };
  for (let g = 0; !done && g < 2000; g++) c.run(c.cycles + 100000);
  c.trace = null; c.halt = null;
  if (!done) throw new Error('no return from ' + (fn >>> 0).toString(16) + ' pc ' + (c.pc >>> 0).toString(16));
  return c.rl[2];
}
function decode(src, name, max) {
  k.wr32(0x88040DC8, 0x80030000);
  const n = call(C.init, { 4: 0, 5: src });
  const d = path.join(R, 'out/art', C.out, 'video', name); fs.mkdirSync(d, { recursive: true });
  let i = 0;
  const OUT = 0x88600000;                          // $k0 = destination (320 wide, 640-byte stride; 'VIM1' frames)
  for (; i < Math.min(n, max); i++) {
    const base = (OUT & 0x7FFFFF) >> 1;
    k.ram2_16.fill(0xFFFF, base, base + 320 * 240);   // sentinel (bit 15 is never set in a decoded pixel)
    call(C.frame, { 26: OUT });
    let W = 0, H = 0;                                  // frames are (w x h) <= 320 x 240, written top-left
    for (let y = 0; y < 240; y++) for (let x = 0; x < 320; x++) if (k.ram2_16[base + y * 320 + x] !== 0xFFFF) { if (x >= W) W = x + 1; if (y >= H) H = y + 1; }
    const px = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const v = k.ram2_16[base + y * 320 + x], j = y * W + x;
      const hi = ((v >> 10) & 31) * 255 / 31, lo = (v & 31) * 255 / 31;
      px[4 * j] = lo; px[4 * j + 1] = ((v >> 5) & 31) * 255 / 31; px[4 * j + 2] = hi; px[4 * j + 3] = 255;   // xBGR
    }
    if (W && H) fs.writeFileSync(path.join(d, 'f' + String(i).padStart(3, '0') + '.png'), png(px, W, H));
  }
  return [n, i];
}
if (process.argv[2] === '--table') {
  const prog = fs.readFileSync(R + C.prog), fd = fs.openSync(R + C.disk, 'r');
  const first = +(process.argv[3] || 0), last = +(process.argv[4] || C.count - 1);
  const snap = Buffer.from(k.ram2), cpu = { rl: k.cpu.rl.slice(), rh: k.cpu.rh.slice() };
  for (let e = first; e <= last; e++) {
    const o = C.table + 16 * e, lba = prog.readUInt32LE(o), cnt = prog.readUInt32LE(o + 4);
    const buf = Buffer.alloc(cnt * 512); fs.readSync(fd, buf, 0, buf.length, lba * 512);
    if (buf[0] !== 3) { console.log('entry', e, 'lba', lba, 'not format 3:', buf.subarray(0, 8).toString('hex')); continue; }
    k.ram2.set(snap); k.cpu.rl.set(cpu.rl); k.cpu.rh.set(cpu.rh);
    k.ram2.set(buf, 0x100000);
    try { const [n, w] = decode(0x88100000, String(e).padStart(2, '0') + '_lba' + lba, 2000); console.log('entry', e, 'lba', lba, 'frames', n, 'written', w); }
    catch (err) { console.log('entry', e, 'lba', lba, 'error', err.message); }
  }
  process.exit(0);
}
const [n, w] = decode(SRC, NAME, MAX);
console.log('frames', n, 'wrote', w);

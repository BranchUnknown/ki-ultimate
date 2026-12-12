// Start a fight on the translated board (no emulator): attract-mode state -> credit, Start, picks -> fight.
//   node test/board_fight.js ki|ki2 p1type p2type [frames]   (writes test/out/board_<game>.png)
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const A = path.join(__dirname, '..', '..', 'ki-arcade');
const { Board } = require('../js/engine/board.js');
const { png } = require(path.join(A, 'tools', 'emu', 'kinst.js'));
const G = process.argv[2] || 'ki', P1 = +(process.argv[3] || 1), P2 = +(process.argv[4] || 7), N = +(process.argv[5] || 1000);
const C = G === 'ki2'
  ? { game: 2, gen: 'ki2', bin: 'kinst2_l14.bin', disk: 'kinst2.raw', state: 'ki2_attract1300.gz', credits: 0x887FF124, free: 0x88036500, sel: [0x887FF438, 0x887FF43C] }
  : { game: 1, gen: 'ki1', bin: 'kinst_l15d.bin', disk: 'kinst.raw', state: 'ki_attract700.gz', credits: 0x8808F3E8, free: 0x8803A150, sel: [0x8808F5F0, 0x8808F5F4] };
const b = new Board(C.game, require('../js/engine/gen/' + C.gen + '.js'), fs.readFileSync(path.join(A, 'out', C.bin)));
// load an emulator save state
{
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(A, 'out', 'state', C.state))), n = raw.readUInt32LE(0), meta = JSON.parse(raw.slice(4, 4 + n).toString());
  b.m.ram.set(raw.slice(4 + n, 4 + n + 0x80000)); b.m.ram2.set(raw.slice(4 + n + 0x80000, 4 + n + 0x80000 + 0x800000));
  b.pc = meta.pc; b.m.rl.set(meta.rl); b.m.rh.set(meta.rh); [b.m.hiL, b.m.hiH, b.m.loL, b.m.loH] = meta.hi; b.m.cp0.set(meta.cp0); b.m.fi.set(meta.fi); b.m.fcsr = meta.fcsr;
  b.m.cyc = meta.cycles; b.frame = Math.floor(meta.cycles / Board.FRAME); b.ctrl.set(meta.ctrl);
  const i = meta.ide, ide = b.ide; ide.r.set(i.r); ide.status = i.status; ide.irq = i.irq; ide.bp = i.bp; ide.left = i.left; ide.mode = i.mode; ide.lba = i.lba; ide.H = i.H; ide.S = i.S; ide.buf = Uint8Array.from(i.buf);
  b.npc = meta.npc;
}
const fd = fs.openSync(path.join(A, 'disk', C.disk), 'r');
let reads = 0;
const cache = new Map();   // ASYNC=1: behave like the browser disk (a sector is missing until the shell loads its chunk)
b.provider = process.env.ASYNC
  ? { get(l) { const c = cache.get(l >> 8); return c ? c.subarray((l & 255) * 512, (l & 255) * 512 + 512) : null; },
      load(l) { const c = Buffer.alloc(256 * 512); fs.readSync(fd, c, 0, c.length, (l >> 8) * 256 * 512); cache.set(l >> 8, c); reads++; } }
  : { get(l) { const s = Buffer.alloc(512); fs.readSync(fd, s, 0, 512, l * 512); reads++; return s; } };
b.maxBlocks = 2e9; b.maxMs = 300000;     // KI1 special stages: a long texture pre-filter frame at load
b.m.wr32(C.credits, 4);   // (free-play flag alone hangs KI2 at $8802C2C4: credits stay an internal detail)
if (process.env.NOBLIT || process.env.STAGEONLY) b.m.skip([G === 'ki2' ? 0x88017BC8 : 0x880107A8]);   // no sprites: the stage alone
if (process.env.SKIPDRAW) b.m.skip(G === 'ki2' ? [0x88017BC8, 0x8802D4C0] : [0x880107A8, 0x8803108C, 0x88030D94, 0x88030CCC, 0x88030D10, 0x88030B9C]);
const t0 = Date.now(); const snd = [];
// K1TRACE=from-to: KI1 script commands run by P1 (dispatch $88033900)
let curF = 0; const K1T = process.env.K1TRACE ? process.env.K1TRACE.split('-').map(Number) : null;
if (K1T) { const m = b.m; for (let c = 0; c < 88; c++) { const h = m.rd32(0x88033900 + 4 * c) >>> 0, i = (h - 0x88000000) >>> 2, o = m.T[i]; if (!o || o.w) continue;
  const w = function () { if (curF >= K1T[0] && curF <= K1T[1] && (m.rl[30] >>> 0) === 0x8808BC00) console.log('f', curF, 'cmd', c.toString(16), 'at', (m.rl[5] >>> 0).toString(16), 'ultra', m.rd16(0x88089F12)); return o(); }; w.w = true; m.T[i] = w; } }
// KI1: start at 10, pick every 40 frames from 400. KI2 (needs coins): coin 20, coin 60, start 150, pick from 400
const inp = G === 'ki2'
  ? (f) => (f >= 20 && f < 26) || (f >= 60 && f < 66) ? 0xFFFF & ~0x800 : (f >= 150 && f < 156) ? 0xFFFF & ~0x400 : (f >= 400 && f % 90 < 4) ? 0xFFFF & ~1 : 0xFFFF
  : (f) => (f >= 10 && f < 16) ? 0xFFFF & ~0x400 : (f >= 400 && f % 40 < 4) ? 0xFFFF & ~1 : 0xFFFF;
for (let f = 0; f < N; f++) {
  b.m.in[0] = inp(f);
  // STAGE=n: force the stage (fill the vs-CPU and 2P stage tables, as js/engine/boot.js does)
  if (process.env.STAGE && f < 1200) { const st = +process.env.STAGE;
    if (G === 'ki2') { for (let i = 0; i < 11; i++) b.m.wr8(0x88016C40 + i, st); for (let i = 0; i < 44; i++) b.m.wr8(0x88000788 + i, st); }
    else { for (let i = 0; i < 44; i++) b.m.wr8(0x8800E528 + i, st); for (let i = 0; i < 32; i++) b.m.wr8(0x8800E4A4 + i, st); b.m.wr8(0x8808DC28, 0xFF); b.m.wr8(0x88086241, st); } }
  // NUDGE=n: P1 taps Right n times (every 12 frames from 300) on the select screen before the pick
  const NS = +(process.env.NSTART || 300); if (process.env.NUDGE && f >= NS && f < NS + 12 * +process.env.NUDGE && (f - NS) % 12 < 3) b.m.in[0] = 0xFFFF & ~0x200;
  // HOLD=bits (hex): P1 holds these from frame HOLDAT (default 1100); logs P1 x / move / +2E every 20 frames
  if (process.env.HOLD && f >= +(process.env.HOLDAT || 1100)) { b.m.in[0] = 0xFFFF & ~parseInt(process.env.HOLD, 16); const PB = G === 'ki2' ? 0x887FC0B0 : 0x8808BC00; if (process.env.CPU2) b.m.wr8(G === 'ki2' ? 0x887FF43F : 0x8808F5F7, 0xFF); if (f % 20 === 0) console.log('f', f, 'x', b.m.rd32(PB + 4) >> 8, 'move', b.m.rd8(PB + 0x1C), '+2E', b.m.rd16(PB + 0x2E).toString(16), 'anim', b.m.rd8(PB + 0x34), 'hp', b.m.rd16(PB + 0x54).toString(16)); }
  if (f >= +(process.env.SELAT || 420)) { b.m.wr8(C.sel[0], P1 - 1); b.m.wr8(C.sel[1], P2 - 1); }
  curF = f; const tf = Date.now(); let r; while ((r = b.runFrame()) === 'disk') { if (b.provider.load) b.provider.load(b.waiting); b.resume(); }
  if (process.env.WATCHU && f > 900) { const u = b.m.rd16(0x88089F12), ck = b.m.rd8(0x880884FA) * 10 + b.m.rd8(0x880884F9); const mv = b.m.rd8(0x8808BC1C); if (mv !== b.lmv) { b.lmv = mv; if (process.env.MV) console.log('frame', f, 'P1 move', mv.toString(16), 'ultra', u); }
    if (u !== b.lu) { console.log('frame', f, 'ultra', u, 'clock', ck, 'P1 move', b.m.rd8(0x8808BC1C).toString(16)); b.lu = u; } }
  if (f > 900 && process.env.WATCHU) { b.m.wr8(0x8808F5F7, 0xFF);
    // P1 (human): half circle back + MP every 60 frames: F DF D DB B (facing right), MP
    const k = (f - 900) % 60, seq = [0x200, 0x280, 0x80, 0x180, 0x100, 0x102];
    b.m.in[0] = k < 18 ? 0xFFFF & ~seq[Math.floor(k / 3)] : 0xFFFF; }
  if (process.env.SLOW && Date.now() - tf > 15) console.log('slow frame', f, Date.now() - tf, 'ms', 'pc', (b.pc >>> 0).toString(16), 'fallbacks', b.m.fallbacks.size);
  if (process.env.LOGSND && b.sound.length) snd.push(f + ':' + b.sound.map((x) => x.toString(16).padStart(2, '0')).join(''));
}
if (process.env.LOGSND) console.log(snd.slice(0, 80).join(' '));
const ms = (Date.now() - t0) / N;
const P = G === 'ki2' ? [0x887FC0B0, 0x887FC1B0] : [0x8808BC00, 0x8808BD00];
console.log(G, 'frames', N, 'ms/frame', ms.toFixed(2), 'sectors read', reads, 'fallbacks', b.m.fallbacks.size, 'P1 type', b.m.rd8(P[0]), 'P2 type', b.m.rd8(P[1]), 'hp', b.m.rd16(P[0] + 0x54).toString(16), b.m.rd16(P[1] + 0x54).toString(16), 'stage', b.m.rd8(G === 'ki2' ? 0x887F5706 : 0x88086238), 'flag', b.m.rd8(0x88086241));
// DUMP=lo-hi[:file]: write that RAM range at the end (e.g. KI1's shared effects block for cross-play)
if (process.env.DUMP) { const [r, file] = process.env.DUMP.split(':'), [lo, hi] = r.split('-').map((x) => parseInt(x, 16) >>> 0); const buf = Buffer.alloc(hi - lo); for (let a = lo; a < hi; a++) buf[a - lo] = b.m.rd8(a); fs.writeFileSync(file || path.join(__dirname, 'out', 'dump.bin'), buf); console.log('dumped', (hi - lo).toString(16), 'bytes'); }
if (process.env.HDR) for (const a of process.env.HDR.split(',')) { const x = parseInt(a, 16) >>> 0; console.log('HDR', a, 'ox', b.m.rd16(x) << 16 >> 16, 'oy', b.m.rd16(x + 2) << 16 >> 16, 'w', b.m.rd16(x + 4), 'h', b.m.rd16(x + 6)); }
// framebuffer (the arcade's own drawing) for a visual check
const out = new Uint8Array(320 * 240 * 4), vb = 0x30000 + (b.m.rd8(G === 'ki2' ? 0x887F56C0 : 0x88086200) & 1) * 0x28000;
for (let y = 0; y < 240; y++) for (let x = 0; x < 320; x++) { const v = b.m.r_16[(vb >> 1) + y * 320 + x], o = (y * 320 + x) * 4; out[o] = (v & 31) * 255 / 31; out[o + 1] = ((v >> 5) & 31) * 255 / 31; out[o + 2] = ((v >> 10) & 31) * 255 / 31; out[o + 3] = 255; }
fs.mkdirSync(path.join(__dirname, 'out'), { recursive: true });
// STAGEONLY=1 (stage-select thumbnails): no sprites, and the health-bar strip cropped off at 4:3 (rows 20-239, 293 px wide), scaled back to 320 x 240
let shot = out;
if (process.env.STAGEONLY) { const cx = 13.5, cy = 20, cw = 293, ch = 220; shot = new Uint8Array(320 * 240 * 4);
  for (let y = 0; y < 240; y++) for (let x = 0; x < 320; x++) { const sx = cx + (x + 0.5) * cw / 320 - 0.5, sy = cy + (y + 0.5) * ch / 240 - 0.5, x0 = Math.floor(sx), y0 = Math.floor(sy), fx = sx - x0, fy = sy - y0, o = (y * 320 + x) * 4;
    for (let k = 0; k < 3; k++) { const p = (xx, yy) => out[(Math.min(239, yy) * 320 + Math.min(319, xx)) * 4 + k];
      shot[o + k] = Math.round(p(x0, y0) * (1 - fx) * (1 - fy) + p(x0 + 1, y0) * fx * (1 - fy) + p(x0, y0 + 1) * (1 - fx) * fy + p(x0 + 1, y0 + 1) * fx * fy); }
    shot[o + 3] = 255; } }
fs.writeFileSync(process.env.OUT || path.join(__dirname, 'out', 'board_' + G + '.png'), png(shot, 320, 240));

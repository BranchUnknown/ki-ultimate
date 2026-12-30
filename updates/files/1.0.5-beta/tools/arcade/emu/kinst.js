// Killer Instinct / KI2 arcade board (Midway/Rare 1994-96) for headless analysis.
//   phys 0x00000000  512 KB RAM (framebuffers at 0x30000 / 0x58000, 320x240 x 16-bit RGB555)
//   phys 0x08000000  8 MB RAM (program at 0x88000000, bss above it)
//   phys 0x10000080  control: $80 P1 / $88 P2 inputs (active low), $90 sound status/ctrl, $98 sound data, $A0 DIP
//   phys 0x10000100  IDE task file, registers every 8 bytes; 0x10000170 alt status / device control
//   phys 0x1FC00000  512 KB boot ROM (self-unpacking program)
// No interrupts are taken: the game polls Cause.IP2 (vblank, 0x400) and Cause.IP3 (IDE, 0x800).
'use strict';
const fs = require('fs');
const { R4600 } = require('./r4600.js');

class IDE {
  constructor(fd, cyls, heads, secs) {
    this.fd = fd; this.C = cyls; this.H = heads; this.S = secs;
    this.r = new Uint8Array(8); this.status = 0x50; this.err = 0; this.irq = false;
    this.buf = new Uint8Array(512); this.bp = 512; this.left = 0; this.mode = 0; this.lba = 0;
    this.writes = new Map(); this.log = null; this.reads = 0;
  }
  curLBA() {
    const r = this.r;
    if (r[6] & 0x40) return ((r[6] & 15) << 24) | (r[5] << 16) | (r[4] << 8) | r[3];
    const cyl = r[4] | (r[5] << 8), head = r[6] & 15, sec = r[3];
    return (cyl * this.H + head) * this.S + (sec - 1);
  }
  setLBA(l) {
    const r = this.r;
    if (r[6] & 0x40) { r[3] = l & 255; r[4] = (l >> 8) & 255; r[5] = (l >> 16) & 255; r[6] = (r[6] & 0xF0) | ((l >> 24) & 15); return; }
    const sec = l % this.S + 1, t = Math.floor(l / this.S), head = t % this.H, cyl = Math.floor(t / this.H);
    r[3] = sec; r[4] = cyl & 255; r[5] = cyl >> 8; r[6] = (r[6] & 0xF0) | head;
  }
  readSector(l) {
    const w = this.writes.get(l);
    if (w) { this.buf.set(w); } else fs.readSync(this.fd, this.buf, 0, 512, l * 512);
    this.reads++;
    if (this.log) this.log(l);
  }
  command(c) {
    this.err = 0; const r = this.r;
    switch (c) {
      case 0xEC: {                                                // IDENTIFY
        const id = new Uint16Array(256);
        id[0] = 0x045A; id[1] = this.C; id[3] = this.H; id[4] = 512 * this.S; id[5] = 512; id[6] = this.S;
        const put = (o, s, n) => { s = s.padEnd(n * 2); for (let i = 0; i < n; i++) id[o + i] = (s.charCodeAt(2 * i) << 8) | s.charCodeAt(2 * i + 1); };
        put(10, '00000000000000000000', 10); put(23, '1.0', 4); put(27, 'ST9150AG', 20);
        id[47] = 1; id[49] = 0x0200; id[53] = 1; id[54] = this.C; id[55] = this.H; id[56] = this.S;
        const tot = this.C * this.H * this.S; id[57] = tot & 0xFFFF; id[58] = tot >>> 16; id[60] = tot & 0xFFFF; id[61] = tot >>> 16;
        this.buf = new Uint8Array(id.buffer.slice(0)); this.bp = 0; this.left = 0; this.mode = 1;
        this.status = 0x58; this.irq = true; break;
      }
      case 0x20: case 0x21: case 0xC4: {                          // READ SECTORS / READ MULTIPLE
        this.left = r[2] || 256; this.lba = this.curLBA(); this.mode = 1;
        this.readSector(this.lba); this.bp = 0; this.left--; this.status = 0x58; this.irq = true; break;
      }
      case 0x30: case 0x31: case 0xC5: {                          // WRITE SECTORS
        this.left = r[2] || 256; this.lba = this.curLBA(); this.mode = 2; this.bp = 0; this.status = 0x58; break;
      }
      case 0x91:                                                  // INITIALIZE DEVICE PARAMETERS: CHS translation from now on
        this.H = (r[6] & 15) + 1; this.S = r[2]; this.status = 0x50; this.irq = true; this.mode = 0; break;
      default:                                                    // 0x10 recal, 0xC6, 0xEF, 0x70 seek ...
        this.status = 0x50; this.irq = true; this.mode = 0;
    }
  }
  rd(reg) {
    if (reg === 0) {
      if (this.mode === 1 && this.bp < 512) {
        const v = this.buf[this.bp] | (this.buf[this.bp + 1] << 8); this.bp += 2;
        if (this.bp >= 512) {
          if (this.left > 0) { this.lba++; this.setLBA(this.lba); this.readSector(this.lba); this.bp = 0; this.left--; this.irq = true; }
          else { this.status = 0x50; this.mode = 0; this.setLBA(this.lba + 1); }
        }
        return v;
      }
      return 0;
    }
    if (reg === 1) return this.err;
    if (reg === 7) { this.irq = false; return this.status; }
    return this.r[reg];
  }
  wr(reg, v) {
    if (reg === 0) {
      if (this.mode === 2 && this.bp < 512) {
        this.buf[this.bp] = v & 255; this.buf[this.bp + 1] = (v >> 8) & 255; this.bp += 2;
        if (this.bp >= 512) {
          this.writes.set(this.lba, this.buf.slice()); this.irq = true;
          if (--this.left > 0) { this.lba++; this.bp = 0; } else { this.status = 0x50; this.mode = 0; this.setLBA(this.lba + 1); }
        }
      }
      return;
    }
    if (reg === 7) { this.command(v & 255); return; }
    this.r[reg] = v & 255;
  }
}

class KInst {
  constructor(opts) {
    this.rom = new Uint8Array(fs.readFileSync(opts.rom));
    this.ram = new Uint8Array(0x80000); this.ram32 = new Int32Array(this.ram.buffer); this.ram16 = new Uint16Array(this.ram.buffer);
    this.ram2 = new Uint8Array(0x800000); this.ram2_32 = new Int32Array(this.ram2.buffer); this.ram2_16 = new Uint16Array(this.ram2.buffer);
    this.rom32 = new Int32Array(this.rom.buffer, this.rom.byteOffset, this.rom.length >> 2);
    this.ki2 = !!opts.ki2;
    const geo = opts.ki2 ? [1463, 13, 47] : [419, 13, 47];
    this.ide = new IDE(fs.openSync(opts.disk, 'r'), ...geo);
    this.ctrl = new Uint32Array(8);
    this.in = [0xFFFF, 0xFFFF]; this.dip = opts.dip != null ? opts.dip : 0xFFFF; this.misc = 0xFFFF;
    this.soundLog = []; this.sndLatch = 0;
    this.videoBase = 0x30000;
    this.cpu = new R4600(this);
    this.FRAME = opts.frameCycles || 1666667; this.VBL = 5000;
    this.frame = 0; this.frameStart = 0;
    this.cpu.causeIP = () => {
      let ip = 0;
      if (this.cpu.cycles - this.frameStart < this.VBL) ip |= 0x400;
      if (this.ide.irq) ip |= 0x800;
      return ip;
    };
    this.watch = null;  // (phys, size, value, isWrite) for watched ranges
  }
  phys(a) {
    a >>>= 0;
    if (a >= 0x80000000 && a < 0xC0000000) return a & 0x1FFFFFFF;
    if (a < 0x1000) return 0x08090000 + a;
    return a;
  }
  fetch(a) {
    const p = this.phys(a);
    if (p >= 0x08000000 && p < 0x08800000) return this.ram2_32[(p - 0x08000000) >> 2];
    if (p >= 0x1FC00000 && p < 0x1FC80000) return this.rom32[(p - 0x1FC00000) >> 2];
    if (p < 0x80000) return this.ram32[p >> 2];
    this.cpu.halt = 'fetch from ' + (a >>> 0).toString(16); return 0;
  }
  io(p, n, v) {   // returns value on read (v === undefined)
    if (p >= 0x10000080 && p < 0x10000100) {
      let r = (p - 0x10000080) >> 3;
      if (this.ki2) r = [2, 4, 1, 0, 3, 5, 6, 7][r];   // KI2 board wires the same registers to other slots (as MAME's kinst2 control map)
      if (v === undefined) {
        switch (r) {
          case 0: return this.in[0];
          case 1: return this.in[1];
          case 2: return (this.misc & ~0) | 0x0002;          // sound ready bit
          case 3: return this.sndLatch;
          case 4: return this.dip;
          default: return 0xFFFF;
        }
      }
      const old = this.ctrl[r]; this.ctrl[r] = v;
      if (r === 0) { this.videoBase = (v & 4) ? 0x58000 : 0x30000; this.ctrl0Writes = (this.ctrl0Writes || 0) + 1; this.ctrl0Last = v; }
      if (r === 2 && !(old & 2) && (v & 2)) { this.soundLog.push(this.ctrl[3] & 0xFF); if (this.soundLog.length > 4096) this.soundLog.shift(); }
      return;
    }
    if (p >= 0x10000100 && p < 0x10000140) { const reg = (p - 0x10000100) >> 3; if (v === undefined) return this.ide.rd(reg); this.ide.wr(reg, v); return; }
    if (p >= 0x10000170 && p < 0x10000178) { if (v === undefined) return this.ide.status; return; }
    if (v === undefined) return 0;
  }
  rd32(a) {
    const p = this.phys(a);
    if (p >= 0x08000000 && p < 0x08800000) { if (this.watch) this.watch(p, 4, undefined); return this.ram2_32[(p - 0x08000000) >> 2]; }
    if (p < 0x80000) return this.ram32[p >> 2];
    if (p >= 0x1FC00000 && p < 0x1FC80000) return this.rom32[(p - 0x1FC00000) >> 2];
    return this.io(p, 4) | 0;
  }
  rd16(a) {
    const p = this.phys(a);
    if (p >= 0x08000000 && p < 0x08800000) return this.ram2_16[(p - 0x08000000) >> 1];
    if (p < 0x80000) return this.ram16[p >> 1];
    if (p >= 0x1FC00000 && p < 0x1FC80000) return this.rom[p - 0x1FC00000] | (this.rom[p - 0x1FC00000 + 1] << 8);
    return this.io(p, 2) & 0xFFFF;
  }
  rd8(a) {
    const p = this.phys(a);
    if (p >= 0x08000000 && p < 0x08800000) return this.ram2[p - 0x08000000];
    if (p < 0x80000) return this.ram[p];
    if (p >= 0x1FC00000 && p < 0x1FC80000) return this.rom[p - 0x1FC00000];
    return this.io(p, 1) & 0xFF;
  }
  wr32(a, v) {
    const p = this.phys(a);
    if (p >= 0x08000000 && p < 0x08800000) { if (this.watch) this.watch(p, 4, v); this.ram2_32[(p - 0x08000000) >> 2] = v; return; }
    if (p < 0x80000) { this.ram32[p >> 2] = v; return; }
    this.io(p, 4, v >>> 0);
  }
  wr16(a, v) {
    const p = this.phys(a);
    if (p >= 0x08000000 && p < 0x08800000) { if (this.watch) this.watch(p, 2, v); this.ram2_16[(p - 0x08000000) >> 1] = v; return; }
    if (p < 0x80000) { this.ram16[p >> 1] = v; return; }
    this.io(p, 2, v & 0xFFFF);
  }
  wr8(a, v) {
    const p = this.phys(a);
    if (p >= 0x08000000 && p < 0x08800000) { if (this.watch) this.watch(p, 1, v); this.ram2[p - 0x08000000] = v; return; }
    if (p < 0x80000) { this.ram[p] = v; return; }
    this.io(p, 1, v & 0xFF);
  }
  runFrame() {
    this.frameStart = this.frame * this.FRAME;
    this.cpu.run(this.frameStart + this.FRAME);
    this.frame++;
  }
  // 320x240 RGB555 -> RGBA
  screenshot(base) {
    const out = new Uint8Array(320 * 240 * 4), b = base != null ? base : this.videoBase;
    for (let y = 0; y < 240; y++) for (let x = 0; x < 320; x++) {
      const v = this.ram16[(b >> 1) + y * 320 + x];
      const o = (y * 320 + x) * 4;
      const hi = ((v >> 10) & 31) * 255 / 31, lo = (v & 31) * 255 / 31;      // both boards display xBGR (as MAME shows them)
      out[o] = lo; out[o + 1] = ((v >> 5) & 31) * 255 / 31; out[o + 2] = hi; out[o + 3] = 255;
    }
    return out;
  }
  // save states (CPU + RAM + board), so experiments can start from a point in the game
  save(file) {
    const c = this.cpu, ide = this.ide;
    const meta = { pc: c.pc, npc: c.npc, rl: [...c.rl], rh: [...c.rh], hi: [c.hiL, c.hiH, c.loL, c.loH], cp0: [...c.cp0], fi: [...c.fi], fcsr: c.fcsr, cycles: c.cycles, ip7: c.ip7, irqAt: isFinite(c.irqAt) ? c.irqAt : null,
      frame: this.frame, videoBase: this.videoBase, ctrl: [...this.ctrl],
      ide: { r: [...ide.r], status: ide.status, irq: ide.irq, bp: ide.bp, left: ide.left, mode: ide.mode, lba: ide.lba, H: ide.H, S: ide.S, buf: [...ide.buf] } };
    const m = Buffer.from(JSON.stringify(meta)), hdr = Buffer.alloc(4); hdr.writeUInt32LE(m.length);
    require('zlib'); fs.writeFileSync(file, require('zlib').gzipSync(Buffer.concat([hdr, m, Buffer.from(this.ram), Buffer.from(this.ram2)])));
  }
  load(file) {
    const b = require('zlib').gunzipSync(fs.readFileSync(file)), n = b.readUInt32LE(0), meta = JSON.parse(b.slice(4, 4 + n).toString());
    this.ram.set(b.slice(4 + n, 4 + n + 0x80000)); this.ram2.set(b.slice(4 + n + 0x80000, 4 + n + 0x80000 + 0x800000));
    const c = this.cpu; c.pc = meta.pc; c.npc = meta.npc; c.rl.set(meta.rl); c.rh.set(meta.rh); [c.hiL, c.hiH, c.loL, c.loH] = meta.hi;
    c.cp0.set(meta.cp0); c.fi.set(meta.fi); c.fcsr = meta.fcsr; c.cycles = meta.cycles; c.halt = null;
    // timer interrupt state (older states do not have it): re-arm from Compare, as if it was just written
    c.ip7 = !!meta.ip7;
    // (states saved before the timer existed have a stale Compare: the game re-arms it every period, so fire soon)
    { const count = (c.cycles >>> 1) | 0, d = ((c.cp0[11] - count) >>> 0) || 0x100000000;
      c.irqAt = meta.irqAt != null ? meta.irqAt : (d > 0x200000 ? c.cycles + 1000 : c.cycles + 2 * d); }
    this.frame = meta.frame; this.videoBase = meta.videoBase; this.ctrl.set(meta.ctrl);
    const i = meta.ide, ide = this.ide; ide.r.set(i.r); ide.status = i.status; ide.irq = i.irq; ide.bp = i.bp; ide.left = i.left; ide.mode = i.mode; ide.lba = i.lba; ide.H = i.H; ide.S = i.S; ide.buf = Uint8Array.from(i.buf);
  }
  // phys helpers for analysis
  r8(va) { return this.rd8(va); } r16(va) { return this.rd16(va); } r32(va) { return this.rd32(va); }
}

let crcTable;
function slowCrc(b) {
  if (!crcTable) { crcTable = new Uint32Array(256); for (let n = 0; n < 256; n++) { let k = n; for (let j = 0; j < 8; j++) k = k & 1 ? 0xEDB88320 ^ (k >>> 1) : k >>> 1; crcTable[n] = k >>> 0; } }
  let k = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) k = crcTable[(k ^ b[i]) & 255] ^ (k >>> 8); return (k ^ 0xFFFFFFFF) >>> 0;
}
function png(rgba, w, h) {
  const zlib = require('zlib');
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const crc = zlib.crc32 || slowCrc;                 // zlib.crc32: Node 20.15 / 22.2 on
  const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const q = Buffer.alloc(4); q.writeUInt32BE(crc(td)); return Buffer.concat([l, td, q]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', ih), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
}
module.exports = { KInst, png };

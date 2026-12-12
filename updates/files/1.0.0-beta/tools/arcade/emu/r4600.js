// Fast R4600 (MIPS III, little-endian) interpreter for the Killer Instinct arcade board.
// GPRs are split into 32-bit halves (rl/rh); 32-bit ops write rh = sign of rl. 64-bit ops go through BigInt
// (rare in KI code). FPU: FR=1 (32 x 64-bit FPRs), single and double, round-to-nearest.
// No TLB: kseg0/kseg1 map to physical; kuseg 0..0xFFF maps to 0x08090000 (the one TLB entry KI sets up).
'use strict';

const BIG32 = 0x100000000;
function mul32u(a, b) {            // unsigned 32x32 -> [lo, hi]
  a >>>= 0; b >>>= 0;
  const al = a & 0xFFFF, ah = a >>> 16, bl = b & 0xFFFF, bh = b >>> 16;
  const ll = al * bl, lh = al * bh, hl = ah * bl, hh = ah * bh;
  const mid = (ll >>> 16) + (lh & 0xFFFF) + (hl & 0xFFFF);
  const lo = ((mid & 0xFFFF) << 16) | (ll & 0xFFFF);
  const hi = hh + (lh >>> 16) + (hl >>> 16) + (mid >>> 16);
  return [lo | 0, hi | 0];
}
function mul32s(a, b) {
  let [lo, hi] = mul32u(a, b);
  if (a < 0) hi = (hi - b) | 0;
  if (b < 0) hi = (hi - a) | 0;
  return [lo, hi];
}

class R4600 {
  constructor(bus) {
    this.bus = bus;
    this.rl = new Int32Array(32); this.rh = new Int32Array(32);
    this.hiL = 0; this.hiH = 0; this.loL = 0; this.loH = 0;
    this.pc = 0xBFC00000 | 0; this.npc = (this.pc + 4) | 0;
    this.cp0 = new Int32Array(32);
    this.cp0[12] = 0x00400004; this.cp0[15] = 0x2020; // Status (BEV, ERL), PRId R4600
    const fb = new ArrayBuffer(32 * 8);
    this.fi = new Int32Array(fb); this.ff = new Float32Array(fb); this.fd = new Float64Array(fb);
    this.fcsr = 0;
    this.cycles = 0; this.halt = null;
    this.causeIP = () => 0;      // hardware interrupt lines -> Cause IP bits (bus provides)
    this.trace = null;
    // timer interrupt (IP7): Count = cycles / 2; Count == Compare raises IP7 until Compare is written.
    // The games use it for the coin switches (KI1 handler around $880266xx re-arms Compare = Count + $CB735).
    this.irqAt = Infinity; this.ip7 = false; this.timerIrq = true;
  }
  get64(i) { return (BigInt(this.rh[i]) << 32n) | BigInt(this.rl[i] >>> 0); }
  set64(i, v) { if (!i) return; this.rl[i] = Number(BigInt.asIntN(32, v)); this.rh[i] = Number(BigInt.asIntN(32, v >> 32n)); }
  set32(i, v) { if (!i) return; this.rl[i] = v | 0; this.rh[i] = (v | 0) >> 31; }
  cp0r(n) {
    if (n === 9) return (this.cycles >>> 1) | 0;                      // Count
    if (n === 13) return (this.cp0[13] & ~0xFC00) | this.causeIP() | (this.ip7 ? 0x8000 : 0);    // Cause
    return this.cp0[n];
  }
  roundW(x) {                                                           // per FCSR RM
    const rm = this.fcsr & 3;
    let r;
    if (rm === 0) { r = Math.round(x); if (Math.abs(x % 1) === 0.5 && (r & 1)) r -= 1; }
    else if (rm === 1) r = Math.trunc(x); else if (rm === 2) r = Math.ceil(x); else r = Math.floor(x);
    if (!(r >= -2147483648 && r <= 2147483647)) r = 0x7FFFFFFF;
    return r | 0;
  }
  // run until cycles >= limit (or halt). One cycle per instruction.
  run(limit) {
    const rl = this.rl, rh = this.rh, bus = this.bus, fi = this.fi, ff = this.ff, fd = this.fd;
    let pc = this.pc, npc = this.npc, cyc = this.cycles;
    while (cyc < limit) {
      if (cyc >= this.irqAt) { this.ip7 = true; this.irqAt = Infinity; }
      if (this.ip7 && this.timerIrq) {
        const st = this.cp0[12];
        if ((st & 0x8001) === 0x8001 && !(st & 6)) {               // IE, IM7, not EXL / ERL: take the interrupt
          const bd = npc !== ((pc + 4) | 0);                        // in the delay slot of a taken branch
          this.cp0[14] = bd ? (pc - 4) | 0 : pc;
          this.cp0[13] = (this.cp0[13] & ~0x8000007C) | (bd ? 0x80000000 : 0);   // ExcCode 0 (Int)
          this.cp0[12] = st | 2;
          pc = (st & 0x400000) ? (0xBFC00380 | 0) : (0x80000180 | 0); npc = (pc + 4) | 0;
        }
      }
      const w = bus.fetch(pc);
      const cur = pc; pc = npc; npc = (npc + 4) | 0; cyc++;
      const op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31;
      switch (op) {
        case 0: {
          const rd = (w >>> 11) & 31, sa = (w >>> 6) & 31;
          let v;
          switch (w & 63) {
            case 0: if (rd) { v = rl[rt] << sa; rl[rd] = v; rh[rd] = v >> 31; } break;
            case 2: if (rd) { v = rl[rt] >>> sa | 0; rl[rd] = v; rh[rd] = v >> 31; } break;
            case 3: if (rd) { v = rl[rt] >> sa; rl[rd] = v; rh[rd] = v >> 31; } break;
            case 4: if (rd) { v = rl[rt] << (rl[rs] & 31); rl[rd] = v; rh[rd] = v >> 31; } break;
            case 6: if (rd) { v = rl[rt] >>> (rl[rs] & 31) | 0; rl[rd] = v; rh[rd] = v >> 31; } break;
            case 7: if (rd) { v = rl[rt] >> (rl[rs] & 31); rl[rd] = v; rh[rd] = v >> 31; } break;
            case 8: npc = rl[rs]; break;                                          // jr
            case 9: { const t = rl[rs]; if (rd) { rl[rd] = (cur + 8) | 0; rh[rd] = rl[rd] >> 31; } npc = t; break; }  // jalr
            case 10: if (rl[rt] === 0 && rh[rt] === 0 && rd) { rl[rd] = rl[rs]; rh[rd] = rh[rs]; } break;   // movz
            case 11: if ((rl[rt] !== 0 || rh[rt] !== 0) && rd) { rl[rd] = rl[rs]; rh[rd] = rh[rs]; } break; // movn
            case 12: this.halt = 'syscall at ' + (cur >>> 0).toString(16); break;
            case 13: this.halt = 'break at ' + (cur >>> 0).toString(16); break;
            case 15: break;
            case 16: if (rd) { rl[rd] = this.hiL; rh[rd] = this.hiH; } break;
            case 17: this.hiL = rl[rs]; this.hiH = rh[rs]; break;
            case 18: if (rd) { rl[rd] = this.loL; rh[rd] = this.loH; } break;
            case 19: this.loL = rl[rs]; this.loH = rh[rs]; break;
            case 20: this.set64(rd, this.get64(rt) << BigInt(rl[rs] & 63)); break;
            case 22: this.set64(rd, BigInt.asUintN(64, this.get64(rt)) >> BigInt(rl[rs] & 63)); break;
            case 23: this.set64(rd, this.get64(rt) >> BigInt(rl[rs] & 63)); break;
            case 24: { const [l, h] = mul32s(rl[rs], rl[rt]); this.loL = l; this.loH = l >> 31; this.hiL = h; this.hiH = h >> 31; break; }
            case 25: { const [l, h] = mul32u(rl[rs], rl[rt]); this.loL = l; this.loH = l >> 31; this.hiL = h; this.hiH = h >> 31; break; }
            case 26: { const a = rl[rs], b = rl[rt]; if (b !== 0) { const q = (b === -1 && a === -2147483648) ? a : (a / b) | 0; const r = (b === -1) ? 0 : (a % b) | 0; this.loL = q; this.loH = q >> 31; this.hiL = r; this.hiH = r >> 31; } break; }
            case 27: { const a = rl[rs] >>> 0, b = rl[rt] >>> 0; if (b !== 0) { const q = Math.floor(a / b) | 0, r = (a % b) | 0; this.loL = q; this.loH = q >> 31; this.hiL = r; this.hiH = r >> 31; } break; }
            case 28: case 29: case 30: case 31: {
              const s = fn => fn ? BigInt.asUintN(64, this.get64(rs)) : this.get64(rs), t = fn => fn ? BigInt.asUintN(64, this.get64(rt)) : this.get64(rt);
              const uns = (w & 63) & 1, a = s(uns), b = t(uns);
              let lo, hi;
              if ((w & 63) < 30) { const p = a * b; lo = p; hi = p >> 64n; }
              else { if (b === 0n) break; lo = a / b; hi = a % b; }
              this.loL = Number(BigInt.asIntN(32, lo)); this.loH = Number(BigInt.asIntN(32, lo >> 32n));
              this.hiL = Number(BigInt.asIntN(32, hi)); this.hiH = Number(BigInt.asIntN(32, hi >> 32n)); break; }
            case 32: case 33: if (rd) { v = (rl[rs] + rl[rt]) | 0; rl[rd] = v; rh[rd] = v >> 31; } break;
            case 34: case 35: if (rd) { v = (rl[rs] - rl[rt]) | 0; rl[rd] = v; rh[rd] = v >> 31; } break;
            case 36: if (rd) { rl[rd] = rl[rs] & rl[rt]; rh[rd] = rh[rs] & rh[rt]; } break;
            case 37: if (rd) { rl[rd] = rl[rs] | rl[rt]; rh[rd] = rh[rs] | rh[rt]; } break;
            case 38: if (rd) { rl[rd] = rl[rs] ^ rl[rt]; rh[rd] = rh[rs] ^ rh[rt]; } break;
            case 39: if (rd) { rl[rd] = ~(rl[rs] | rl[rt]); rh[rd] = ~(rh[rs] | rh[rt]); } break;
            case 42: if (rd) { const lt = rh[rs] < rh[rt] || (rh[rs] === rh[rt] && (rl[rs] >>> 0) < (rl[rt] >>> 0)); rl[rd] = lt ? 1 : 0; rh[rd] = 0; } break;
            case 43: if (rd) { const a = rh[rs] >>> 0, b = rh[rt] >>> 0; const lt = a < b || (a === b && (rl[rs] >>> 0) < (rl[rt] >>> 0)); rl[rd] = lt ? 1 : 0; rh[rd] = 0; } break;
            case 44: case 45: this.set64(rd, this.get64(rs) + this.get64(rt)); break;
            case 46: case 47: this.set64(rd, this.get64(rs) - this.get64(rt)); break;
            case 52: break;                                                           // teq etc: ignore traps
            case 48: case 49: case 50: case 51: case 54: break;
            case 56: this.set64(rd, this.get64(rt) << BigInt(sa)); break;
            case 58: this.set64(rd, BigInt.asUintN(64, this.get64(rt)) >> BigInt(sa)); break;
            case 59: this.set64(rd, this.get64(rt) >> BigInt(sa)); break;
            case 60: if (rd) { rh[rd] = rl[rt] << sa; rl[rd] = 0; } break;            // dsll32
            case 62: if (rd) { v = rh[rt] >>> sa | 0; rl[rd] = v; rh[rd] = 0; if (sa === 0) { rl[rd] = rh[rt]; } } break;  // dsrl32
            case 63: if (rd) { v = rh[rt] >> sa; rl[rd] = v; rh[rd] = rh[rt] >> 31; } break;  // dsra32
            default: this.halt = 'special ' + (w & 63) + ' at ' + (cur >>> 0).toString(16);
          }
          break;
        }
        case 1: {
          const neg = rh[rs] < 0, off = ((w << 16) >> 14);
          switch (rt) {
            case 0: if (neg) npc = (cur + 4 + off) | 0; break;
            case 1: if (!neg) npc = (cur + 4 + off) | 0; break;
            case 2: if (neg) npc = (cur + 4 + off) | 0; else { pc = npc; npc = (npc + 4) | 0; } break;
            case 3: if (!neg) npc = (cur + 4 + off) | 0; else { pc = npc; npc = (npc + 4) | 0; } break;
            case 16: rl[31] = (cur + 8) | 0; rh[31] = rl[31] >> 31; if (neg) npc = (cur + 4 + off) | 0; break;
            case 17: rl[31] = (cur + 8) | 0; rh[31] = rl[31] >> 31; if (!neg) npc = (cur + 4 + off) | 0; break;
            default: break;                                                          // traps: ignore
          }
          break;
        }
        case 2: npc = ((cur + 4) & 0xF0000000) | ((w & 0x3FFFFFF) << 2); break;
        case 3: rl[31] = (cur + 8) | 0; rh[31] = rl[31] >> 31; npc = ((cur + 4) & 0xF0000000) | ((w & 0x3FFFFFF) << 2); break;
        case 4: if (rl[rs] === rl[rt] && rh[rs] === rh[rt]) npc = (cur + 4 + ((w << 16) >> 14)) | 0; break;
        case 5: if (rl[rs] !== rl[rt] || rh[rs] !== rh[rt]) npc = (cur + 4 + ((w << 16) >> 14)) | 0; break;
        case 6: if (rh[rs] < 0 || (rh[rs] === 0 && rl[rs] === 0)) npc = (cur + 4 + ((w << 16) >> 14)) | 0; break;
        case 7: if (!(rh[rs] < 0 || (rh[rs] === 0 && rl[rs] === 0))) npc = (cur + 4 + ((w << 16) >> 14)) | 0; break;
        case 20: if (rl[rs] === rl[rt] && rh[rs] === rh[rt]) npc = (cur + 4 + ((w << 16) >> 14)) | 0; else { pc = npc; npc = (npc + 4) | 0; } break;
        case 21: if (rl[rs] !== rl[rt] || rh[rs] !== rh[rt]) npc = (cur + 4 + ((w << 16) >> 14)) | 0; else { pc = npc; npc = (npc + 4) | 0; } break;
        case 22: if (rh[rs] < 0 || (rh[rs] === 0 && rl[rs] === 0)) npc = (cur + 4 + ((w << 16) >> 14)) | 0; else { pc = npc; npc = (npc + 4) | 0; } break;
        case 23: if (!(rh[rs] < 0 || (rh[rs] === 0 && rl[rs] === 0))) npc = (cur + 4 + ((w << 16) >> 14)) | 0; else { pc = npc; npc = (npc + 4) | 0; } break;
        case 8: case 9: if (rt) { const v = (rl[rs] + ((w << 16) >> 16)) | 0; rl[rt] = v; rh[rt] = v >> 31; } break;
        case 10: if (rt) { const im = (w << 16) >> 16, ih = im >> 31; rl[rt] = (rh[rs] < ih || (rh[rs] === ih && (rl[rs] >>> 0) < (im >>> 0))) ? 1 : 0; rh[rt] = 0; } break;
        case 11: if (rt) { const im = (w << 16) >> 16, ih = (im >> 31) >>> 0, a = rh[rs] >>> 0; rl[rt] = (a < ih || (a === ih && (rl[rs] >>> 0) < (im >>> 0))) ? 1 : 0; rh[rt] = 0; } break;
        case 12: if (rt) { rl[rt] = rl[rs] & (w & 0xFFFF); rh[rt] = 0; } break;
        case 13: if (rt) { rl[rt] = rl[rs] | (w & 0xFFFF); rh[rt] = rh[rs]; } break;
        case 14: if (rt) { rl[rt] = rl[rs] ^ (w & 0xFFFF); rh[rt] = rh[rs]; } break;
        case 15: if (rt) { rl[rt] = w << 16; rh[rt] = rl[rt] >> 31; } break;
        case 16: {                                                                    // COP0
          const rd = (w >>> 11) & 31;
          this.cycles = cyc;                                                          // live count for Cause/Count
          if (rs === 0) { if (rt) { rl[rt] = this.cp0r(rd); rh[rt] = rl[rt] >> 31; } }
          else if (rs === 1) { if (rt) { rl[rt] = this.cp0r(rd); rh[rt] = rl[rt] >> 31; } }
          else if (rs === 4 || rs === 5) {
            this.cp0[rd] = rl[rt];
            if (rd === 11) {                                                          // Compare: clear IP7, schedule the next
              this.ip7 = false;
              const count = (cyc >>> 1) | 0, d = ((rl[rt] - count) >>> 0) || 0x100000000;
              this.irqAt = cyc + 2 * d;
            }
            if (rd === 9) this.cp0[9] = 0;                                            // Count writes are ignored (derived)
          }
          else if (rs === 16 && (w & 63) === 24) { pc = this.cp0[14]; npc = (pc + 4) | 0; this.cp0[12] &= ~2; }
          break;
        }
        case 17: {                                                                    // COP1
          const fmt = rs, ft = rt, fs = (w >>> 11) & 31, fdn = (w >>> 6) & 31, fn = w & 63;
          if (fmt === 0) { if (rt) { rl[rt] = fi[fs * 2]; rh[rt] = rl[rt] >> 31; } break; }             // mfc1
          if (fmt === 1) { if (rt) { rl[rt] = fi[fs * 2]; rh[rt] = fi[fs * 2 + 1]; } break; }            // dmfc1
          if (fmt === 2) { if (rt) { rl[rt] = fs === 31 ? this.fcsr : (fs === 0 ? 0x2000 : 0); rh[rt] = rl[rt] >> 31; } break; }
          if (fmt === 4) { fi[fs * 2] = rl[rt]; break; }
          if (fmt === 5) { fi[fs * 2] = rl[rt]; fi[fs * 2 + 1] = rh[rt]; break; }
          if (fmt === 6) { if (fs === 31) this.fcsr = rl[rt]; break; }
          if (fmt === 8) {                                                            // bc1f/t(l)
            const c = (this.fcsr >>> 23) & 1, tf = rt & 1, lk = rt & 2;
            if (c === tf) npc = (cur + 4 + ((w << 16) >> 14)) | 0; else if (lk) { pc = npc; npc = (npc + 4) | 0; }
            break;
          }
          if (fmt === 16 || fmt === 17) {
            const S = fmt === 16;
            const a = S ? ff[fs * 2] : fd[fs], b = S ? ff[ft * 2] : fd[ft];
            const put = (x) => { if (S) { ff[fdn * 2] = x; } else fd[fdn] = x; };
            switch (fn) {
              case 0: put(a + b); break; case 1: put(a - b); break; case 2: put(a * b); break; case 3: put(a / b); break;
              case 4: put(Math.sqrt(a)); break; case 5: put(Math.abs(a)); break; case 6: put(a); break; case 7: put(-a); break;
              case 12: fi[fdn * 2] = this.roundW(Math.round(a)); break;
              case 13: fi[fdn * 2] = this.roundW(Math.trunc(a)); break;
              case 14: fi[fdn * 2] = this.roundW(Math.ceil(a)); break;
              case 15: fi[fdn * 2] = this.roundW(Math.floor(a)); break;
              case 32: ff[fdn * 2] = a; break; case 33: fd[fdn] = a; break;
              case 36: fi[fdn * 2] = this.roundW(a); break;
              default:
                if (fn >= 48) {
                  const un = isNaN(a) || isNaN(b), cc = fn & 15;
                  const r = ((cc & 4) && a < b) || ((cc & 2) && a === b) || ((cc & 1) && un);
                  this.fcsr = r ? (this.fcsr | 0x800000) : (this.fcsr & ~0x800000);
                } else this.halt = 'fpu fn ' + fn + ' at ' + (cur >>> 0).toString(16);
            }
            break;
          }
          if (fmt === 20) {                                                           // W
            const x = fi[fs * 2];
            if (fn === 32) ff[fdn * 2] = x; else if (fn === 33) fd[fdn] = x; else this.halt = 'fpu W fn ' + fn;
            break;
          }
          this.halt = 'cop1 fmt ' + fmt + ' at ' + (cur >>> 0).toString(16);
          break;
        }
        case 24: case 25: this.set64(rt, this.get64(rs) + BigInt((w << 16) >> 16)); break;
        case 26: case 27: {                                                           // ldl / ldr
          const a = (rl[rs] + ((w << 16) >> 16)) | 0, al = a & ~7, sh = a & 7;
          const mem = (BigInt(bus.rd32(al + 4) >>> 0) << 32n) | BigInt(bus.rd32(al) >>> 0), T = BigInt.asUintN(64, this.get64(rt));
          const M = (1n << 64n) - 1n;
          if (op === 26) { const s = BigInt((7 - sh) * 8); this.set64(rt, ((mem << s) & M) | (T & ((1n << s) - 1n))); }
          else { const s = BigInt(sh * 8); this.set64(rt, (mem >> s) | (T & (M ^ (M >> s)))); }
          break;
        }
        case 32: if (rt) { const v = (bus.rd8((rl[rs] + ((w << 16) >> 16)) | 0) << 24) >> 24; rl[rt] = v; rh[rt] = v >> 31; } else bus.rd8((rl[rs] + ((w << 16) >> 16)) | 0); break;
        case 33: { const v = (bus.rd16((rl[rs] + ((w << 16) >> 16)) | 0) << 16) >> 16; if (rt) { rl[rt] = v; rh[rt] = v >> 31; } break; }   // loads to $zero still hit the bus (IDE skips)
        case 35: { const v = bus.rd32((rl[rs] + ((w << 16) >> 16)) | 0); if (rt) { rl[rt] = v; rh[rt] = v >> 31; } break; }
        case 36: if (rt) { rl[rt] = bus.rd8((rl[rs] + ((w << 16) >> 16)) | 0); rh[rt] = 0; } else bus.rd8((rl[rs] + ((w << 16) >> 16)) | 0); break;
        case 37: { const v = bus.rd16((rl[rs] + ((w << 16) >> 16)) | 0); if (rt) { rl[rt] = v; rh[rt] = 0; } break; }
        case 39: { const v = bus.rd32((rl[rs] + ((w << 16) >> 16)) | 0); if (rt) { rl[rt] = v; rh[rt] = 0; } break; }
        case 34: case 38: {                                                           // lwl / lwr
          const a = (rl[rs] + ((w << 16) >> 16)) | 0, sh = a & 3, mem = bus.rd32(a & ~3) >>> 0, t = rl[rt] >>> 0;
          let v;
          if (op === 34) { const s = (3 - sh) * 8; v = s ? ((mem << s) | (t & ((1 << s) - 1))) : mem; }
          else { const s = sh * 8; v = s ? ((mem >>> s) | (t & ~(0xFFFFFFFF >>> s))) : mem; }
          if (rt) { rl[rt] = v | 0; rh[rt] = (v | 0) >> 31; }
          break;
        }
        case 40: bus.wr8((rl[rs] + ((w << 16) >> 16)) | 0, rl[rt] & 0xFF); break;
        case 41: bus.wr16((rl[rs] + ((w << 16) >> 16)) | 0, rl[rt] & 0xFFFF); break;
        case 43: bus.wr32((rl[rs] + ((w << 16) >> 16)) | 0, rl[rt]); break;
        case 42: case 46: {                                                           // swl / swr
          const a = (rl[rs] + ((w << 16) >> 16)) | 0, sh = a & 3, mem = bus.rd32(a & ~3) >>> 0, t = rl[rt] >>> 0;
          let v;
          if (op === 42) { const s = (3 - sh) * 8; v = s ? ((t >>> s) | (mem & ~(0xFFFFFFFF >>> s))) : t; }
          else { const s = sh * 8; v = s ? ((t << s) | (mem & ((1 << s) - 1))) : t; }
          bus.wr32(a & ~3, v | 0); break;
        }
        case 44: case 45: {                                                           // sdl / sdr
          const a = (rl[rs] + ((w << 16) >> 16)) | 0, al = a & ~7, sh = a & 7, M = (1n << 64n) - 1n;
          const mem = (BigInt(bus.rd32(al + 4) >>> 0) << 32n) | BigInt(bus.rd32(al) >>> 0), t = BigInt.asUintN(64, this.get64(rt));
          let v;
          if (op === 44) { const s = BigInt((7 - sh) * 8); v = (t >> s) | (mem & (M ^ (M >> s))); }
          else { const s = BigInt(sh * 8); v = ((t << s) & M) | (mem & ((1n << s) - 1n)); }
          bus.wr32(al, Number(BigInt.asIntN(32, v))); bus.wr32(al + 4, Number(BigInt.asIntN(32, v >> 32n))); break;
        }
        case 47: break;                                                               // cache
        case 49: fi[rt * 2] = bus.rd32((rl[rs] + ((w << 16) >> 16)) | 0); break;      // lwc1
        case 53: { const a = (rl[rs] + ((w << 16) >> 16)) | 0; fi[rt * 2] = bus.rd32(a); fi[rt * 2 + 1] = bus.rd32(a + 4); break; }
        case 55: { const a = (rl[rs] + ((w << 16) >> 16)) | 0; const l = bus.rd32(a), h = bus.rd32(a + 4); if (rt) { rl[rt] = l; rh[rt] = h; } break; }  // ld
        case 57: bus.wr32((rl[rs] + ((w << 16) >> 16)) | 0, fi[rt * 2]); break;      // swc1
        case 61: { const a = (rl[rs] + ((w << 16) >> 16)) | 0; bus.wr32(a, fi[rt * 2]); bus.wr32(a + 4, fi[rt * 2 + 1]); break; }
        case 63: { const a = (rl[rs] + ((w << 16) >> 16)) | 0; bus.wr32(a, rl[rt]); bus.wr32(a + 4, rh[rt]); break; }  // sd
        default: this.halt = 'op ' + op + ' at ' + (cur >>> 0).toString(16);
      }
      if (this.halt) { this.pc = cur; this.npc = pc; this.cycles = cyc; return; }
      if (this.trace) this.trace(cur);
    }
    this.pc = pc; this.npc = npc; this.cycles = cyc;
  }
}
module.exports = { R4600 };

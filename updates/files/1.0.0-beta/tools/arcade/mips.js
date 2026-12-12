// Minimal MIPS III (R4600, little-endian) interpreter, enough to run the KI boot ROM's unpacker
// and other self-contained code. 64-bit GPRs as BigInt. No TLB (kseg0/kseg1/kuseg map 1:1 to physical).
'use strict';
const M64 = (1n << 64n) - 1n;
const sx32 = (v) => BigInt.asIntN(32, v) & M64;          // sign-extend low 32 bits into 64
const s64 = (v) => BigInt.asIntN(64, v);
const u64 = (v) => v & M64;

class Mips {
  constructor() {
    this.r = new Array(32).fill(0n);
    this.hi = 0n; this.lo = 0n; this.pc = 0xBFC00000; this.cp0 = new Array(32).fill(0n);
    this.regions = [];        // {base, size, buf(Uint8Array), ro}
    this.io = null;           // (phys, size, value|undefined) -> value  for unmapped addresses
    this.steps = 0; this.delay = null; this.halt = null;
    this.onStore = null;
  }
  map(base, buf, ro = false) { this.regions.push({ base, size: buf.length, buf, ro }); }
  phys(a) {
    a >>>= 0;
    if (a >= 0x80000000 && a < 0xC0000000) return a & 0x1FFFFFFF;
    return a;
  }
  find(p, n) { for (const g of this.regions) if (p >= g.base && p + n <= g.base + g.size) return g; return null; }
  rd(a, n) {
    const p = this.phys(a), g = this.find(p, n);
    if (!g) { if (this.io) return BigInt(this.io(p, n)); return 0n; }
    const o = p - g.base, b = g.buf; let v = 0n;
    for (let i = n - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[o + i]);
    return v;
  }
  wr(a, n, v) {
    const p = this.phys(a), g = this.find(p, n);
    if (this.onStore) this.onStore(p, n, v);
    if (!g) { if (this.io) this.io(p, n, v); return; }
    if (g.ro) return;
    const o = p - g.base, b = g.buf;
    for (let i = 0; i < n; i++) { b[o + i] = Number(v & 0xFFn); v >>= 8n; }
  }
  rd32(a) { const p = this.phys(a), g = this.find(p, 4); if (!g) return Number(this.rd(a, 4)); const o = p - g.base, b = g.buf; return (b[o] | b[o + 1] << 8 | b[o + 2] << 16 | b[o + 3] << 24) >>> 0; }
  set(i, v) { if (i) this.r[i] = u64(v); }
  branch(cond, off) { if (cond) this.delay = (this.pc + 4 + (off << 2)) >>> 0; }   // not taken: the slot runs as an ordinary instruction
  likely(cond, off) { if (cond) this.branch(true, off); else { this.pc = (this.pc + 8) >>> 0; return true; } return false; }
  step() {
    const pc = this.pc, w = this.rd32(pc);
    const op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31, sa = (w >>> 6) & 31, fn = w & 63;
    const imm = w & 0xFFFF, simm = (imm << 16) >> 16;
    const R = this.r, S = R[rs], T = R[rt];
    const ea = () => (Number(S & 0xFFFFFFFFn) + simm) >>> 0;
    const inDelay = this.delay; this.delay = null;
    let skipNext = false;
    this.steps++;
    switch (op) {
      case 0: switch (fn) {
        case 0: this.set(rd, sx32(T << BigInt(sa))); break;                          // sll
        case 2: this.set(rd, sx32((T & 0xFFFFFFFFn) >> BigInt(sa))); break;          // srl
        case 3: this.set(rd, sx32(BigInt.asIntN(32, T) >> BigInt(sa))); break;      // sra
        case 4: this.set(rd, sx32(T << (S & 31n))); break;
        case 6: this.set(rd, sx32((T & 0xFFFFFFFFn) >> (S & 31n))); break;
        case 7: this.set(rd, sx32(BigInt.asIntN(32, T) >> (S & 31n))); break;
        case 8: this.delay = Number(S & 0xFFFFFFFFn); break;                         // jr
        case 9: this.delay = Number(S & 0xFFFFFFFFn); this.set(rd || 31, sx32(BigInt(pc + 8))); break;   // jalr
        case 12: this.halt = 'syscall'; return false;
        case 13: this.halt = 'break'; return false;
        case 15: break;                                                              // sync
        case 16: this.set(rd, this.hi); break; case 17: this.hi = S; break;
        case 18: this.set(rd, this.lo); break; case 19: this.lo = S; break;
        case 20: this.set(rd, T << (S & 63n)); break;                                // dsllv
        case 22: this.set(rd, u64(T) >> (S & 63n)); break;                           // dsrlv
        case 23: this.set(rd, s64(T) >> (S & 63n)); break;                           // dsrav
        case 24: case 25: {                                                          // mult/multu
          const a = fn === 24 ? BigInt.asIntN(32, S) : (S & 0xFFFFFFFFn), b = fn === 24 ? BigInt.asIntN(32, T) : (T & 0xFFFFFFFFn);
          const p = a * b; this.lo = sx32(p); this.hi = sx32(p >> 32n); break; }
        case 26: case 27: {                                                          // div/divu
          const a = fn === 26 ? BigInt.asIntN(32, S) : (S & 0xFFFFFFFFn), b = fn === 26 ? BigInt.asIntN(32, T) : (T & 0xFFFFFFFFn);
          if (b !== 0n) { this.lo = sx32(a / b); this.hi = sx32(a % b); } break; }
        case 28: case 29: { const a = fn === 28 ? s64(S) : u64(S), b = fn === 28 ? s64(T) : u64(T); const p = a * b; this.lo = u64(p); this.hi = u64(p >> 64n); break; }
        case 30: case 31: { const a = fn === 30 ? s64(S) : u64(S), b = fn === 30 ? s64(T) : u64(T); if (b !== 0n) { this.lo = u64(a / b); this.hi = u64(a % b); } break; }
        case 32: case 33: this.set(rd, sx32(S + T)); break;                          // add/addu
        case 34: case 35: this.set(rd, sx32(S - T)); break;                          // sub/subu
        case 36: this.set(rd, S & T); break; case 37: this.set(rd, S | T); break;
        case 38: this.set(rd, S ^ T); break; case 39: this.set(rd, ~(S | T)); break;
        case 42: this.set(rd, s64(S) < s64(T) ? 1n : 0n); break;
        case 43: this.set(rd, u64(S) < u64(T) ? 1n : 0n); break;
        case 44: case 45: this.set(rd, S + T); break;                                // dadd/daddu
        case 46: case 47: this.set(rd, S - T); break;
        case 56: this.set(rd, T << BigInt(sa)); break;                               // dsll
        case 58: this.set(rd, u64(T) >> BigInt(sa)); break;                          // dsrl
        case 59: this.set(rd, s64(T) >> BigInt(sa)); break;                          // dsra
        case 60: this.set(rd, T << BigInt(sa + 32)); break;                          // dsll32
        case 62: this.set(rd, u64(T) >> BigInt(sa + 32)); break;
        case 63: this.set(rd, s64(T) >> BigInt(sa + 32)); break;
        default: this.halt = 'special fn ' + fn; return false;
      } break;
      case 1: {                                                                       // regimm
        const v = s64(S);
        switch (rt) {
          case 0: this.branch(v < 0n, simm); break; case 1: this.branch(v >= 0n, simm); break;
          case 2: skipNext = this.likely(v < 0n, simm); break; case 3: skipNext = this.likely(v >= 0n, simm); break;
          case 16: this.set(31, sx32(BigInt(pc + 8))); this.branch(v < 0n, simm); break;
          case 17: this.set(31, sx32(BigInt(pc + 8))); this.branch(v >= 0n, simm); break;
          default: this.halt = 'regimm ' + rt; return false;
        } break; }
      case 2: case 3: if (op === 3) this.set(31, sx32(BigInt(pc + 8))); this.delay = (((pc + 4) & 0xF0000000) | ((w & 0x3FFFFFF) << 2)) >>> 0; break;
      case 4: this.branch(S === T, simm); break; case 5: this.branch(S !== T, simm); break;
      case 6: this.branch(s64(S) <= 0n, simm); break; case 7: this.branch(s64(S) > 0n, simm); break;
      case 20: skipNext = this.likely(S === T, simm); break; case 21: skipNext = this.likely(S !== T, simm); break;
      case 22: skipNext = this.likely(s64(S) <= 0n, simm); break; case 23: skipNext = this.likely(s64(S) > 0n, simm); break;
      case 8: case 9: this.set(rt, sx32(S + BigInt(simm))); break;                   // addi/addiu
      case 10: this.set(rt, s64(S) < BigInt(simm) ? 1n : 0n); break;
      case 11: this.set(rt, u64(S) < u64(BigInt(simm)) ? 1n : 0n); break;
      case 12: this.set(rt, S & BigInt(imm)); break; case 13: this.set(rt, S | BigInt(imm)); break;
      case 14: this.set(rt, S ^ BigInt(imm)); break;
      case 15: this.set(rt, sx32(BigInt(imm << 16))); break;                         // lui
      case 16: {                                                                      // cop0
        if (rs === 0) this.set(rt, sx32(this.cp0[rd])); else if (rs === 1) this.set(rt, this.cp0[rd]);
        else if (rs === 4 || rs === 5) this.cp0[rd] = T;
        else if (rs === 16 && fn === 24) { this.delay = Number(this.cp0[14] & 0xFFFFFFFFn); this.cp0[12] &= ~2n; skipNext = false; } // eret
        break; }
      case 17: break;                                                                 // cop1 ignored (ctc1/dmtc1 at boot)
      case 24: case 25: this.set(rt, S + BigInt(simm)); break;                        // daddi/daddiu
      case 26: case 27: {                                                             // ldl/ldr
        const a = ea(), al = a & ~7, sh = a & 7, mem = this.rd(al, 8);
        if (op === 26) { const s = BigInt((7 - sh) * 8); const mask = s === 0n ? 0n : ((1n << s) - 1n); this.set(rt, ((mem << s) & M64) | (T & mask)); }
        else { const s = BigInt(sh * 8); const keep = s === 0n ? 0n : (M64 ^ (M64 >> s)); this.set(rt, (mem >> s) | (T & keep)); }
        break; }
      case 32: this.set(rt, BigInt.asIntN(8, this.rd(ea(), 1)) & M64); break;
      case 33: this.set(rt, BigInt.asIntN(16, this.rd(ea(), 2)) & M64); break;
      case 35: this.set(rt, sx32(BigInt(this.rd32(ea())))); break;
      case 36: this.set(rt, this.rd(ea(), 1)); break;
      case 37: this.set(rt, this.rd(ea(), 2)); break;
      case 39: this.set(rt, BigInt(this.rd32(ea()))); break;                           // lwu
      case 34: case 38: {                                                              // lwl/lwr
        const a = ea(), al = a & ~3, sh = a & 3, mem = BigInt(this.rd32(al)), t32 = T & 0xFFFFFFFFn;
        let v;
        if (op === 34) { const s = BigInt((3 - sh) * 8); v = ((mem << s) & 0xFFFFFFFFn) | (t32 & ((1n << s) - 1n)); }
        else { const s = BigInt(sh * 8); v = (mem >> s) | (t32 & (0xFFFFFFFFn ^ (0xFFFFFFFFn >> s))); }
        this.set(rt, sx32(v)); break; }
      case 40: this.wr(ea(), 1, T & 0xFFn); break;
      case 41: this.wr(ea(), 2, T & 0xFFFFn); break;
      case 43: this.wr(ea(), 4, T & 0xFFFFFFFFn); break;
      case 63: this.wr(ea(), 8, u64(T)); break;                                        // sd
      case 55: this.set(rt, this.rd(ea(), 8)); break;                                  // ld
      case 42: case 46: {                                                              // swl/swr
        const a = ea(), al = a & ~3, sh = a & 3, mem = BigInt(this.rd32(al)), t32 = T & 0xFFFFFFFFn;
        let v;
        if (op === 42) { const s = BigInt((3 - sh) * 8); v = (t32 >> s) | (mem & (0xFFFFFFFFn ^ (0xFFFFFFFFn >> s))); }
        else { const s = BigInt(sh * 8); v = ((t32 << s) & 0xFFFFFFFFn) | (mem & ((1n << s) - 1n)); }
        this.wr(al, 4, v); break; }
      case 44: case 45: {                                                              // sdl/sdr
        const a = ea(), al = a & ~7, sh = a & 7, mem = this.rd(al, 8), t = u64(T);
        let v;
        if (op === 44) { const s = BigInt((7 - sh) * 8); v = (t >> s) | (mem & (M64 ^ (M64 >> s))); }
        else { const s = BigInt(sh * 8); v = ((t << s) & M64) | (mem & ((1n << s) - 1n)); }
        this.wr(al, 8, v); break; }
      case 47: break;                                                                  // cache
      case 49: case 53: case 57: case 61: break;                                       // lwc1/ldc1/swc1/sdc1: ignored
      default: this.halt = 'op ' + op + ' at ' + pc.toString(16); return false;
    }
    if (skipNext) return true;
    this.pc = inDelay != null ? inDelay : (pc + 4) >>> 0;
    if (inDelay != null) this.delay = null;   // a branch in the slot of a taken branch is dropped (the unpacker's tree walk relies on this)
    return true;
  }
}
module.exports = { Mips };

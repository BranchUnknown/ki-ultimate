// MIPS (R4600, little endian) -> JavaScript translator for the KI arcade programs.
//
//   node tools/recomp.js ki1|ki2 [out.js]      -> js/engine/gen/ki1.js | ki2.js
//
// Every basic block of the program's code becomes a JS function that runs its instructions and returns the next
// pc. Semantics are copied from ki-arcade/tools/emu/r4600.js (the interpreter that runs both games), so the
// translated code behaves exactly like the original: 64-bit registers as two Int32 halves (rl / rh), branch
// delay slots, likely-branches, HI/LO, the FPU. A run loop (js/engine/cpu.js) calls blocks until the routine
// returns; a jump to an address that is not a block start is handled by a small interpreter fallback.
// Each block also adds its instruction count to the cycle counter (Count, read by the games' random numbers).
'use strict';
const fs = require('fs'), path = require('path');
// watch: addresses whose instruction is followed by X.watch(pc), as the emulator's trace does (the stage builders record draw operations there); none in
// the game's own translation. Returns { source, blocks, instructions }.
function translate(G, watch = new Set()) {
const R = path.join(__dirname, '..', '..', 'ki-arcade');
const CFG = {
  ki1: { bin: 'out/kinst_l15d.bin', codeEnd: 0x33880, funcs: 'out/kinst/functions.tsv' },
  ki2: { bin: 'out/kinst2_l14.bin', codeEnd: 0x2FC00, funcs: 'out/kinst2/functions.tsv' },
}[G];
const BASE = 0x88000000 | 0;
const img = fs.readFileSync(path.join(R, CFG.bin));
const W = (a) => img.readInt32LE(((a | 0) - BASE) >>> 0);
const inCode = (a) => ((a - BASE) >>> 0) < CFG.codeEnd;
const hex = (a) => '0x' + (a >>> 0).toString(16);
const S16 = (w) => (w << 16) >> 16;

// ---------- leaders (block starts) ----------
const lead = new Set();
const isBranch = (w) => {
  const op = w >>> 26;
  if (op === 0) { const f = w & 63; return f === 8 || f === 9; }               // jr / jalr
  if (op === 1) { const rt = (w >>> 16) & 31; return [0, 1, 2, 3, 16, 17].includes(rt); }
  if (op === 2 || op === 3) return true;
  if (op >= 4 && op <= 7) return true;
  if (op >= 20 && op <= 23) return true;
  if (op === 17 && ((w >>> 21) & 31) === 8) return true;                         // bc1f / bc1t
  if (op === 16 && ((w >>> 21) & 31) === 16 && (w & 63) === 24) return true;    // eret
  return false;
};
for (const l of fs.readFileSync(path.join(R, CFG.funcs), 'utf8').split('\n').slice(1)) {
  const a = parseInt(l.split('\t')[0], 16); if (a && inCode(a)) lead.add(a | 0);
}
for (let a = BASE; inCode(a); a = (a + 4) | 0) {
  const w = W(a);
  if (!isBranch(w)) continue;
  lead.add((a + 8) | 0);                                    // after the delay slot (also jal / jalr return)
  const op = w >>> 26;
  if (op === 2 || op === 3) { const t = ((a + 4) & 0xF0000000) | ((w & 0x3FFFFFF) << 2); if (inCode(t)) lead.add(t | 0); }
  else if (op !== 0 && !(op === 16)) { const t = (a + 4 + (S16(w) << 2)) | 0; if (inCode(t)) lead.add(t); }
}
// jump tables: any word in the data area that points at code is a possible computed target
for (let o = CFG.codeEnd; o + 4 <= img.length; o += 4) { const v = img.readInt32LE(o); if (inCode(v) && (v & 3) === 0) lead.add(v); }
lead.add(BASE);
// computed jump targets seen at run time (test/lockstep_frame.js writes them)
const xl = path.join(__dirname, '..', 'js', 'engine', 'gen', G + '.leaders.json');
if (fs.existsSync(xl)) for (const a of JSON.parse(fs.readFileSync(xl, 'utf8'))) if (inCode(a)) lead.add(a | 0);

// ---------- one instruction -> JS ----------
const ld = (rs, w) => `((rl[${rs}] + ${S16(w)}) | 0)`;
const set32 = (rd, e) => rd ? `v = ${e}; rl[${rd}] = v; rh[${rd}] = v >> 31;` : '';
const stmt = (w, pc) => plain(w, pc) + (watch.has(pc >>> 0) ? ` X.watch(${hex(pc)});` : '');
function plain(w, pc) {
  const op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, rd = (w >>> 11) & 31, sa = (w >>> 6) & 31, imm = w & 0xFFFF, s = S16(w);
  switch (op) {
    case 0:
      switch (w & 63) {
        case 0: return w === 0 ? '' : set32(rd, `rl[${rt}] << ${sa}`);
        case 2: return set32(rd, `(rl[${rt}] >>> ${sa}) | 0`);
        case 3: return set32(rd, `rl[${rt}] >> ${sa}`);
        case 4: return set32(rd, `rl[${rt}] << (rl[${rs}] & 31)`);
        case 6: return set32(rd, `(rl[${rt}] >>> (rl[${rs}] & 31)) | 0`);
        case 7: return set32(rd, `rl[${rt}] >> (rl[${rs}] & 31)`);
        case 10: return rd ? `if (rl[${rt}] === 0 && rh[${rt}] === 0) { rl[${rd}] = rl[${rs}]; rh[${rd}] = rh[${rs}]; }` : '';
        case 11: return rd ? `if (rl[${rt}] !== 0 || rh[${rt}] !== 0) { rl[${rd}] = rl[${rs}]; rh[${rd}] = rh[${rs}]; }` : '';
        case 12: return `X.syscall(${hex(pc)});`;
        case 13: return `X.brk(${hex(pc)});`;
        case 15: return '';
        case 16: return rd ? `rl[${rd}] = X.hiL; rh[${rd}] = X.hiH;` : '';
        case 17: return `X.hiL = rl[${rs}]; X.hiH = rh[${rs}];`;
        case 18: return rd ? `rl[${rd}] = X.loL; rh[${rd}] = X.loH;` : '';
        case 19: return `X.loL = rl[${rs}]; X.loH = rh[${rs}];`;
        case 20: return `X.shl64(${rd}, rl[${rt}], rh[${rt}], rl[${rs}]);`;
        case 22: return `X.shr64(${rd}, rl[${rt}], rh[${rt}], rl[${rs}]);`;
        case 23: return `X.sar64(${rd}, rl[${rt}], rh[${rt}], rl[${rs}]);`;
        case 24: return `X.mult(rl[${rs}], rl[${rt}]);`;
        case 25: return `X.multu(rl[${rs}], rl[${rt}]);`;
        case 26: return `X.div(rl[${rs}], rl[${rt}]);`;
        case 27: return `X.divu(rl[${rs}], rl[${rt}]);`;
        case 28: case 29: case 30: case 31: return `X.dmd(${w & 63}, ${rs}, ${rt});`;
        case 32: case 33: return set32(rd, `(rl[${rs}] + rl[${rt}]) | 0`);
        case 34: case 35: return set32(rd, `(rl[${rs}] - rl[${rt}]) | 0`);
        case 36: return rd ? `rl[${rd}] = rl[${rs}] & rl[${rt}]; rh[${rd}] = rh[${rs}] & rh[${rt}];` : '';
        case 37: return rd ? `rl[${rd}] = rl[${rs}] | rl[${rt}]; rh[${rd}] = rh[${rs}] | rh[${rt}];` : '';
        case 38: return rd ? `rl[${rd}] = rl[${rs}] ^ rl[${rt}]; rh[${rd}] = rh[${rs}] ^ rh[${rt}];` : '';
        case 39: return rd ? `rl[${rd}] = ~(rl[${rs}] | rl[${rt}]); rh[${rd}] = ~(rh[${rs}] | rh[${rt}]);` : '';
        case 42: return rd ? `rl[${rd}] = (rh[${rs}] < rh[${rt}] || (rh[${rs}] === rh[${rt}] && (rl[${rs}] >>> 0) < (rl[${rt}] >>> 0))) ? 1 : 0; rh[${rd}] = 0;` : '';
        case 43: return rd ? `rl[${rd}] = ((rh[${rs}] >>> 0) < (rh[${rt}] >>> 0) || (rh[${rs}] === rh[${rt}] && (rl[${rs}] >>> 0) < (rl[${rt}] >>> 0))) ? 1 : 0; rh[${rd}] = 0;` : '';
        case 44: case 45: return `X.add64(${rd}, rl[${rs}], rh[${rs}], rl[${rt}], rh[${rt}]);`;
        case 46: case 47: return `X.sub64(${rd}, rl[${rs}], rh[${rs}], rl[${rt}], rh[${rt}]);`;
        case 48: case 49: case 50: case 51: case 52: case 54: return '';
        case 56: return `X.shl64(${rd}, rl[${rt}], rh[${rt}], ${sa});`;
        case 58: return `X.shr64(${rd}, rl[${rt}], rh[${rt}], ${sa});`;
        case 59: return `X.sar64(${rd}, rl[${rt}], rh[${rt}], ${sa});`;
        case 60: return rd ? `rh[${rd}] = rl[${rt}] << ${sa}; rl[${rd}] = 0;` : '';
        case 62: return rd ? (sa === 0 ? `rl[${rd}] = rh[${rt}]; rh[${rd}] = 0;` : `rl[${rd}] = (rh[${rt}] >>> ${sa}) | 0; rh[${rd}] = 0;`) : '';
        case 63: return rd ? `rl[${rd}] = rh[${rt}] >> ${sa}; rh[${rd}] = rh[${rt}] >> 31;` : '';
      }
      return `X.bad(${hex(pc)});`;
    case 8: case 9: return set32(rt, `(rl[${rs}] + ${s}) | 0`);
    case 10: return rt ? `rl[${rt}] = (rh[${rs}] < ${s >> 31} || (rh[${rs}] === ${s >> 31} && (rl[${rs}] >>> 0) < ${s >>> 0})) ? 1 : 0; rh[${rt}] = 0;` : '';
    case 11: return rt ? `rl[${rt}] = ((rh[${rs}] >>> 0) < ${(s >> 31) >>> 0} || ((rh[${rs}] >>> 0) === ${(s >> 31) >>> 0} && (rl[${rs}] >>> 0) < ${s >>> 0})) ? 1 : 0; rh[${rt}] = 0;` : '';
    case 12: return rt ? `rl[${rt}] = rl[${rs}] & ${imm}; rh[${rt}] = 0;` : '';
    case 13: return rt ? `rl[${rt}] = rl[${rs}] | ${imm}; rh[${rt}] = rh[${rs}];` : '';
    case 14: return rt ? `rl[${rt}] = rl[${rs}] ^ ${imm}; rh[${rt}] = rh[${rs}];` : '';
    case 15: return rt ? `rl[${rt}] = ${(imm << 16) | 0}; rh[${rt}] = ${((imm << 16) | 0) >> 31};` : '';
    case 16: {
      if (rs === 0 || rs === 1) return rt ? `rl[${rt}] = X.cp0r(${rd}, @ADJ@, ${hex(pc)}); rh[${rt}] = rl[${rt}] >> 31;` : '';   // @ADJ@: instructions left in the block
      if (rs === 4 || rs === 5) return `X.cp0w(${rd}, rl[${rt}]);`;
      return '';
    }
    case 17: return `X.cop1(${w | 0}, ${hex(pc)});`;
    case 24: case 25: return `X.add64(${rt}, rl[${rs}], rh[${rs}], ${s}, ${s >> 31});`;
    case 26: return `X.ldl(${rt}, ${ld(rs, w)});`;
    case 27: return `X.ldr(${rt}, ${ld(rs, w)});`;
    case 32: return rt ? `v = (M.r8(${ld(rs, w)}) << 24) >> 24; rl[${rt}] = v; rh[${rt}] = v >> 31;` : `M.r8(${ld(rs, w)});`;
    case 33: return rt ? `v = (M.r16(${ld(rs, w)}) << 16) >> 16; rl[${rt}] = v; rh[${rt}] = v >> 31;` : `M.r16(${ld(rs, w)});`;
    case 35: return rt ? `v = M.r32(${ld(rs, w)}); rl[${rt}] = v; rh[${rt}] = v >> 31;` : `M.r32(${ld(rs, w)});`;
    case 36: return rt ? `rl[${rt}] = M.r8(${ld(rs, w)}); rh[${rt}] = 0;` : `M.r8(${ld(rs, w)});`;
    case 37: return rt ? `rl[${rt}] = M.r16(${ld(rs, w)}); rh[${rt}] = 0;` : `M.r16(${ld(rs, w)});`;
    case 39: return rt ? `rl[${rt}] = M.r32(${ld(rs, w)}); rh[${rt}] = 0;` : `M.r32(${ld(rs, w)});`;
    case 34: case 38: return `X.lwlr(${op}, ${rt}, ${ld(rs, w)});`;
    case 40: return `M.w8(${ld(rs, w)}, rl[${rt}] & 0xFF);`;
    case 41: return `M.w16(${ld(rs, w)}, rl[${rt}] & 0xFFFF);`;
    case 43: return `M.w32(${ld(rs, w)}, rl[${rt}]);`;
    case 42: case 46: return `X.swlr(${op}, ${rt}, ${ld(rs, w)});`;
    case 44: case 45: return `X.sdlr(${op}, ${rt}, ${ld(rs, w)});`;
    case 47: return '';
    case 49: return `X.fi[${rt * 2}] = M.r32(${ld(rs, w)});`;
    case 53: return `v = ${ld(rs, w)}; X.fi[${rt * 2}] = M.r32(v); X.fi[${rt * 2 + 1}] = M.r32(v + 4);`;
    case 55: return `v = ${ld(rs, w)}; ` + (rt ? `rl[${rt}] = M.r32(v); rh[${rt}] = M.r32(v + 4);` : 'M.r32(v); M.r32(v + 4);');
    case 57: return `M.w32(${ld(rs, w)}, X.fi[${rt * 2}]);`;
    case 61: return `v = ${ld(rs, w)}; M.w32(v, X.fi[${rt * 2}]); M.w32(v + 4, X.fi[${rt * 2 + 1}]);`;
    case 63: return `v = ${ld(rs, w)}; M.w32(v, rl[${rt}]); M.w32(v + 4, rh[${rt}]);`;
  }
  return `X.bad(${hex(pc)});`;
}

// ---------- branch / jump -> JS ending (delay slot included) ----------
// returns code that ends the block with `return <next pc>` (the delay slot runs after the condition is read)
function ending(w, pc) {
  // a branch in the delay slot of a branch (KI2 does this): let the interpreter run it, as the emulator does
  if (isBranch(W(pc + 4))) return `X.cyc -= 2; return X.interp(${hex(pc)});`;
  const op = w >>> 26, rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, ds = stmt(W(pc + 4), pc + 4);
  const nt = (pc + 8) | 0, br = (pc + 4 + (S16(w) << 2)) | 0;
  const cond = (c, likely) => likely
    ? `if (${c}) { ${ds} return ${br}; } X.cyc--; return ${nt};`          // not taken: the delay slot is skipped
    : `c = ${c}; ${ds} return c ? ${br} : ${nt};`;
  const zero = (r) => `rl[${r}] === 0 && rh[${r}] === 0`;
  const eq = `rl[${rs}] === rl[${rt}] && rh[${rs}] === rh[${rt}]`;
  switch (op) {
    case 0:
      if ((w & 63) === 8) return `c = rl[${rs}]; ${ds} return c;`;
      { const rd = (w >>> 11) & 31; return `c = rl[${rs}]; ${rd ? `rl[${rd}] = ${nt}; rh[${rd}] = ${nt >> 31};` : ''} ${ds} return c;`; }
    case 1: {
      const neg = `rh[${rs}] < 0`;
      switch (rt) {
        case 0: return cond(neg, false); case 1: return cond(`!(${neg})`, false);
        case 2: return cond(neg, true); case 3: return cond(`!(${neg})`, true);
        case 16: return `rl[31] = ${nt}; rh[31] = ${nt >> 31}; ` + cond(neg, false);
        case 17: return `rl[31] = ${nt}; rh[31] = ${nt >> 31}; ` + cond(`!(${neg})`, false);
      }
      break;
    }
    case 2: case 3: {
      const t = ((pc + 4) & 0xF0000000) | ((w & 0x3FFFFFF) << 2);
      return (op === 3 ? `rl[31] = ${nt}; rh[31] = ${nt >> 31}; ` : '') + `${ds} return ${t | 0};`;
    }
    case 4: return cond(eq, false); case 5: return cond(`!(${eq})`, false);
    case 6: return cond(`rh[${rs}] < 0 || (${zero(rs)})`, false); case 7: return cond(`!(rh[${rs}] < 0 || (${zero(rs)}))`, false);
    case 20: return cond(eq, true); case 21: return cond(`!(${eq})`, true);
    case 22: return cond(`rh[${rs}] < 0 || (${zero(rs)})`, true); case 23: return cond(`!(rh[${rs}] < 0 || (${zero(rs)}))`, true);
    case 17: { const tf = rt & 1, lk = rt & 2; return cond(`((X.fcsr >>> 23) & 1) === ${tf}`, !!lk); }
    case 16: return `return X.eret();`;
  }
  return `X.bad(${hex(pc)}); return ${nt};`;
}

// ---------- blocks ----------
const leaders = [...lead].filter(inCode).sort((a, b) => (a >>> 0) - (b >>> 0));
const isLead = new Set(leaders);
let out = [];
out.push(`// GENERATED by tools/recomp.js from ${CFG.bin} - do not edit. ${leaders.length} blocks.`);
out.push(`(function () {\n'use strict';\nfunction make(X) {\nconst rl = X.rl, rh = X.rh, M = X.M; let v, c;\nconst T = new Array(${CFG.codeEnd >> 2});`);
let nblocks = 0, ninsn = 0;
for (const a0 of leaders) {
  let a = a0, body = [], n = 0, end = null;
  for (;;) {
    const w = W(a);
    if (isBranch(w)) { end = ending(w, a).replace('@ADJ@', '0'); n += 2; a = (a + 8) | 0; break; }
    // an unaligned doubleword access (ldl rt,k+7(rs) + ldr rt,k(rs), or sdl + sdr, either order) is one fused access
    const w2 = W((a + 4) | 0), op1 = w >>> 26, op2 = w2 >>> 26;
    if (!isLead.has((a + 4) | 0) && !watch.has((a + 4) >>> 0) && !watch.has(a >>> 0) && inCode((a + 4) | 0) && ((w ^ w2) & 0x03FF0000) === 0 && (((op1 === 26 && op2 === 27) || (op1 === 27 && op2 === 26)) || ((op1 === 44 && op2 === 45) || (op1 === 45 && op2 === 44)))) {
      const rs = (w >>> 21) & 31, rt = (w >>> 16) & 31, i1 = S16(w), i2 = S16(w2), lo = (op1 === 26 || op1 === 44) ? w2 : w;
      if ((op1 === 26 || op1 === 44 ? i1 - i2 : i2 - i1) === 7 && (rs !== rt || op1 >= 44)) {
        body.push(op1 < 44 ? `X.uld(${rt}, ${ld(rs, lo)});` : `X.usd(${rt}, ${ld(rs, lo)});`); n += 2; a = (a + 8) | 0;
        if (isLead.has(a) || !inCode(a) || n > 400) { end = `return ${a};`; break; }
        continue;
      }
    }
    body.push(stmt(w, a).replace('@ADJ@', '@ADJ' + n + '@')); n++; a = (a + 4) | 0;
    if (isLead.has(a) || !inCode(a) || n > 400) { end = `return ${a};`; break; }
  }
  ninsn += n;
  // Count reads: X.cyc already includes the whole block, so subtract the instructions after the read
  body = body.map((t) => t.replace(/@ADJ(\d+)@/g, (_, i) => String(n - (+i + 1))));
  out.push(`T[${((a0 - BASE) >>> 2)}] = function () { X.cyc += ${n}; ${body.filter(Boolean).join(' ')} ${end} };`);
  nblocks++;
}
out.push(`return T;\n}\nconst G = { make, base: ${BASE}, codeEnd: ${CFG.codeEnd} };\nif (typeof module !== 'undefined') module.exports = G; else globalThis.KIGen_${G} = G;\n})();`);
return { source: out.join('\n') + '\n', blocks: nblocks, instructions: ninsn };
}
module.exports = { translate };
if (require.main === module) {
  const G = process.argv[2] || 'ki1', dst = process.argv[3] || path.join(__dirname, '..', 'js', 'engine', 'gen', G + '.js'), t = translate(G);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.writeFileSync(dst, t.source);
  console.log(G, 'blocks', t.blocks, 'instructions', t.instructions, 'bytes', fs.statSync(dst).size, '->', dst);
}

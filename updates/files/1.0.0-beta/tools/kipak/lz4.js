'use strict';
// LZ4 *block* format (https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md), the standard format, written here
// because Node and the .NET Framework that serve.ps1 compiles against ship no LZ4. Compression is the reference
// "fast" greedy matcher (hash of 4 bytes, 64 KB window); decompression is bounds-checked against both buffers, so a
// malformed block throws instead of reading or writing out of range. tools/kipak/KIPak.cs has the C# decoder.
const MIN_MATCH = 4, LAST_LITERALS = 5, MF_LIMIT = 12, MAX_DISTANCE = 65535, HASH_BITS = 16;

function compressBound(n) { return n + Math.floor(n / 255) + 16; }

function compress(src) {
  const n = src.length, out = Buffer.allocUnsafe(compressBound(n));
  let op = 0, anchor = 0, ip = 0;
  const table = new Int32Array(1 << HASH_BITS).fill(-1);
  const hash = (i) => (Math.imul(src.readUInt32LE(i), 2654435761) >>> (32 - HASH_BITS));
  const writeLength = (len) => { while (len >= 255) { out[op++] = 255; len -= 255; } out[op++] = len; };
  const emit = (literalEnd, matchLen, offset) => {
    const litLen = literalEnd - anchor, token = op++;
    out[token] = (Math.min(litLen, 15) << 4) | (matchLen === null ? 0 : Math.min(matchLen - MIN_MATCH, 15));
    if (litLen >= 15) writeLength(litLen - 15);
    src.copy(out, op, anchor, literalEnd); op += litLen;
    if (matchLen === null) return;
    out[op++] = offset & 255; out[op++] = offset >> 8;
    if (matchLen - MIN_MATCH >= 15) writeLength(matchLen - MIN_MATCH - 15);
  };
  if (n >= MF_LIMIT + 1) {
    const matchLimit = n - LAST_LITERALS, scanLimit = n - MF_LIMIT;
    ip = 1;
    while (ip < scanLimit) {
      const h = hash(ip), ref = table[h]; table[h] = ip;
      if (ref < 0 || ip - ref > MAX_DISTANCE || src.readUInt32LE(ref) !== src.readUInt32LE(ip)) { ip++; continue; }
      let s = ip, r = ref;
      while (s > anchor && r > 0 && src[s - 1] === src[r - 1]) { s--; r--; }   // extend backwards into the literals
      let len = MIN_MATCH + (ip - s);
      while (s + len < matchLimit && src[s + len] === src[r + len]) len++;
      emit(s, len, s - r);
      ip = anchor = s + len;
      if (ip - 2 > 0 && ip - 2 < scanLimit) table[hash(ip - 2)] = ip - 2;
    }
  }
  emit(n, null, 0);   // last literals
  return out.subarray(0, op);
}

function decompress(src, size) {
  const out = Buffer.allocUnsafe(size);
  let ip = 0, op = 0;
  const fail = (why) => { throw new Error('Malformed LZ4 block: ' + why); };
  while (ip < src.length) {
    const token = src[ip++];
    let lit = token >> 4;
    if (lit === 15) { let b; do { if (ip >= src.length) fail('literal length'); b = src[ip++]; lit += b; } while (b === 255); }
    if (ip + lit > src.length || op + lit > size) fail('literals out of range');
    src.copy(out, op, ip, ip + lit); ip += lit; op += lit;
    if (ip === src.length) break;   // the last sequence has no match
    if (ip + 2 > src.length) fail('offset');
    const offset = src[ip] | (src[ip + 1] << 8); ip += 2;
    if (offset === 0 || offset > op) fail('offset out of range');
    let len = token & 15;
    if (len === 15) { let b; do { if (ip >= src.length) fail('match length'); b = src[ip++]; len += b; } while (b === 255); }
    len += MIN_MATCH;
    if (op + len > size) fail('match out of range');
    let m = op - offset;
    if (offset >= len) { out.copy(out, op, m, m + len); op += len; }
    else for (let i = 0; i < len; i++) out[op++] = out[m++];   // overlapping copy (run-length style)
  }
  if (op !== size) fail('size mismatch (' + op + ' != ' + size + ')');
  return out;
}

module.exports = {compress, decompress, compressBound};

'use strict';
// KIPAK (.kipak, magic "KIPK"): KI Ultimate's indexed asset archive. Specification: docs/packaging/KIPAK-FORMAT.md.
// This file is the reference implementation (writer, random-access reader, verifier); tools/kipak/KIPak.cs is the
// C# reader the Windows server (serve.ps1) uses, and test/kipak-format.js checks the two against each other.
//
//  * Little-endian, 128-byte header, then entry data, then the index (optionally deflated), sorted by path bytes.
//  * Each entry: normalised virtual path, absolute offset, stored and real size, method, CRC-32 and SHA-256 of the
//    real bytes. One entry is read without touching any other (no solid compression).
//  * Output depends only on the inputs (paths, bytes, method choice, metadata): no timestamps, sorted keys.
const fs = require('node:fs'), path = require('node:path'), zlib = require('node:zlib'), crypto = require('node:crypto');
const lz4 = require('./lz4');

const MAGIC = 0x4b50494b;            // "KIPK" read as u32 LE
const VERSION = 1, HEADER_SIZE = 128;
const METHOD = {store: 0, deflate: 1, lz4: 2, zstd: 3};
const METHOD_NAME = ['store', 'deflate', 'lz4', 'zstd'];
const FLAG_PATCH = 1, FLAG_HAS_DELETIONS = 2;
const ENTRY_DELETED = 1;
const MAX_PATH_BYTES = 1024, MAX_INDEX = 1 << 30, MAX_INFLATE = 1024 * 1048576;
// Already-compressed formats are stored: recompressing them costs time and saves (almost) nothing.
const PRECOMPRESSED = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ogg', '.mp3', '.mp4', '.webm', '.m4a', '.flac',
  '.gz', '.zip', '.7z', '.woff2', '.woff', '.kipack', '.kipak', '.avif', '.opus', '.br', '.zst', '.dds.gz']);
const STREAM_LIMIT = 64 * 1048576;   // larger entries are stored so they can be streamed in byte ranges

const hasZstd = typeof zlib.zstdCompressSync === 'function';
const crc32 = typeof zlib.crc32 === 'function' ? (b) => zlib.crc32(b) >>> 0 : (() => {
  const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
})();
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();

// ---- virtual paths ------------------------------------------------------------------------------------------------
// Forward slashes, no leading slash, no empty / "." / ".." segments, no backslash, NUL or control characters, NFC.
// Case is kept; lookups fall back to a case-insensitive match (the Windows server always behaved that way).
// Characters Windows does not allow in names, segments it would silently rewrite (a trailing dot or space) and device
// names (NUL, CON, COM1...) are refused too, so a path names the same file on every system.
const WIN_DEVICE = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9\xb9\xb2\xb3]|lpt[0-9\xb9\xb2\xb3])(\.|$)/i;
function normalizePath(p) {
  if (typeof p !== 'string') throw new Error('Virtual path must be a string');
  let s = p.normalize('NFC').replace(/^\/+/, '');
  if (!s || s.length > MAX_PATH_BYTES) throw new Error('Bad virtual path: ' + JSON.stringify(p));
  if (/[\\:*?"<>|\u0000-\u001f\u007f]/.test(s)) throw new Error('Bad virtual path: ' + JSON.stringify(p));
  for (const seg of s.split('/')) if (seg === '' || seg === '.' || seg === '..' || /[. ]$/.test(seg) || WIN_DEVICE.test(seg)) throw new Error('Bad virtual path: ' + JSON.stringify(p));
  if (Buffer.byteLength(s) > MAX_PATH_BYTES) throw new Error('Virtual path too long: ' + p);
  return s;
}
const foldPath = (p) => p.toLowerCase();

// ---- compression --------------------------------------------------------------------------------------------------
function compress(method, data, level) {
  switch (method) {
    case METHOD.store: return data;
    case METHOD.deflate: return zlib.deflateRawSync(data, {level: level ?? 9});
    case METHOD.lz4: return lz4.compress(data);
    case METHOD.zstd:
      if (!hasZstd) throw new Error('This Node.js has no Zstandard (needs Node 22.15+)');
      return zlib.zstdCompressSync(data, {params: {[zlib.constants.ZSTD_c_compressionLevel]: level ?? 19, [zlib.constants.ZSTD_c_checksumFlag]: 0}});
    default: throw new Error('Unknown compression method ' + method);
  }
}
function decompress(method, stored, size) {
  if (size > MAX_INFLATE && method !== METHOD.store) throw new Error('Entry too large to decompress in memory: ' + size);
  let out;
  switch (method) {
    case METHOD.store: out = stored; break;
    case METHOD.deflate: out = zlib.inflateRawSync(stored, {maxOutputLength: Math.max(1, size)}); break;
    case METHOD.lz4: out = lz4.decompress(stored, size); break;
    case METHOD.zstd:
      if (!hasZstd) throw new Error('This Node.js cannot read Zstandard entries (needs Node 22.15+)');
      out = zlib.zstdDecompressSync(stored, {maxOutputLength: Math.max(1, size)}); break;
    default: throw new Error('Unknown compression method ' + method);
  }
  if (out.length !== size) throw new Error('Decompressed size ' + out.length + ' != ' + size);
  return out;
}
function extOf(p) { const l = p.toLowerCase(); return l.endsWith('.dds.gz') ? '.dds.gz' : path.posix.extname(l); }
// "auto": store what is already compressed or too big to stream compressed; otherwise the given text / binary method,
// kept only when it saves at least 5 %.
function chooseMethod(vpath, size, policy) {
  const p = policy || {};
  if (size < (p.minSize ?? 64)) return METHOD.store;
  if (size > (p.streamLimit ?? STREAM_LIMIT)) return METHOD.store;
  const ext = extOf(vpath);
  if (PRECOMPRESSED.has(ext)) return METHOD.store;
  const text = /^\.(js|mjs|json|html|htm|css|txt|md|svg|obj|mtl|csv|tsv|xml|glsl|c|h|log)$/.test(ext);
  return METHOD[text ? (p.text || 'deflate') : (p.binary || 'deflate')];
}

// ---- writer -------------------------------------------------------------------------------------------------------
function stableStringify(v) {
  if (Array.isArray(v)) return '[' + v.map(stableStringify).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
function u64(buf, off, v) { buf.writeBigUInt64LE(BigInt(v), off); }

/**
 * Writes a package. entries: [{path, file?|data?, method?: 'auto'|'store'|..., deleted?: true}].
 * meta: JSON-able package metadata (name, version, kind, provenance, dependencies ...), stored in the index.
 * Returns {path, entries, size, sha256}.
 */
function writePackage(outFile, entries, meta = {}, options = {}) {
  const items = entries.map(e => ({...e, path: normalizePath(e.path)}));
  items.sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)));
  const seen = new Map();
  for (const e of items) {
    const k = foldPath(e.path);
    if (seen.has(k)) throw new Error('Duplicate path (paths differing only in case count as duplicates): ' + e.path + ' / ' + seen.get(k));
    seen.set(k, e.path);
  }
  const tmp = outFile + '.tmp-' + process.pid;
  const fd = fs.openSync(tmp, 'w');
  const index = [];
  let pos = HEADER_SIZE, deletions = 0, stats = {stored: 0, real: 0};
  const write = (buf) => { let o = 0; while (o < buf.length) o += fs.writeSync(fd, buf, o, buf.length - o, pos + o); pos += buf.length; };
  try {
    fs.writeSync(fd, Buffer.alloc(HEADER_SIZE), 0, HEADER_SIZE, 0);
    for (const e of items) {
      if (e.deleted) { index.push({path: e.path, method: 0, flags: ENTRY_DELETED, offset: 0, stored: 0, size: 0, crc: 0, sha: Buffer.alloc(32)}); deletions++; continue; }
      const data = e.data ?? fs.readFileSync(e.file);
      let method = e.method && e.method !== 'auto' ? METHOD[e.method] : chooseMethod(e.path, data.length, options.policy);
      if (method === undefined) throw new Error('Unknown method ' + e.method + ' for ' + e.path);
      let stored = compress(method, data, options.level?.[METHOD_NAME[method]]);
      if (method !== METHOD.store && (!e.method || e.method === 'auto') && stored.length > data.length * 0.95) { method = METHOD.store; stored = data; }
      const offset = pos; write(stored);
      index.push({path: e.path, method, flags: 0, offset, stored: stored.length, size: data.length, crc: crc32(data), sha: sha256(data)});
      stats.stored += stored.length; stats.real += data.length;
      options.onEntry?.(e.path, data.length, stored.length, METHOD_NAME[method]);
    }
    // index: u32 metaLength, meta JSON, then the entries
    const metaBuf = Buffer.from(stableStringify(meta));
    const parts = [Buffer.alloc(4)]; parts[0].writeUInt32LE(metaBuf.length, 0); parts.push(metaBuf);
    for (const x of index) {
      const p = Buffer.from(x.path), rec = Buffer.alloc(2 + p.length + 4 + 8 + 8 + 8 + 4 + 32);
      let o = 0; rec.writeUInt16LE(p.length, o); o += 2; p.copy(rec, o); o += p.length;
      rec[o++] = x.method; rec[o++] = x.flags; rec.writeUInt16LE(0, o); o += 2;
      u64(rec, o, x.offset); o += 8; u64(rec, o, x.stored); o += 8; u64(rec, o, x.size); o += 8;
      rec.writeUInt32LE(x.crc, o); o += 4; x.sha.copy(rec, o);
      parts.push(rec);
    }
    const indexRaw = Buffer.concat(parts);
    if (indexRaw.length > MAX_INDEX) throw new Error('Index too large');
    const indexDeflated = zlib.deflateRawSync(indexRaw, {level: 9});
    const indexMethod = !options.storeIndex && indexDeflated.length < indexRaw.length ? METHOD.deflate : METHOD.store;
    const indexStored = indexMethod === METHOD.deflate ? indexDeflated : indexRaw;
    const indexOffset = pos; write(indexStored);
    const h = Buffer.alloc(HEADER_SIZE);
    h.writeUInt32LE(MAGIC, 0); h.writeUInt16LE(VERSION, 4); h.writeUInt16LE(HEADER_SIZE, 6);
    h.writeUInt32LE((meta.patch ? FLAG_PATCH : 0) | (deletions ? FLAG_HAS_DELETIONS : 0), 8);
    h.writeUInt32LE(index.length, 12);
    u64(h, 16, indexOffset); u64(h, 24, indexStored.length); u64(h, 32, indexRaw.length);
    h.writeUInt32LE(indexMethod, 40); h.writeUInt32LE(0, 44);
    sha256(indexRaw).copy(h, 48);
    u64(h, 80, HEADER_SIZE); u64(h, 88, pos);   // data start, total file size
    fs.writeSync(fd, h, 0, HEADER_SIZE, 0);
    fs.fsyncSync(fd);
  } catch (e) { fs.closeSync(fd); try { fs.unlinkSync(tmp); } catch {} throw e; }
  fs.closeSync(fd);
  fs.renameSync(tmp, outFile);
  return {path: outFile, entries: index.length, deletions, size: pos, storedBytes: stats.stored, realBytes: stats.real};
}

// ---- reader -------------------------------------------------------------------------------------------------------
class KipakError extends Error {}
function readAt(fd, offset, length) {
  const b = Buffer.allocUnsafe(length); let o = 0;
  while (o < length) { const n = fs.readSync(fd, b, o, length - o, offset + o); if (n <= 0) throw new KipakError('Unexpected end of file'); o += n; }
  return b;
}

class Package {
  /** Opens and validates a package (header, index hash, every entry's bounds). The file stays open until close(). */
  constructor(file) {
    this.file = path.resolve(file);
    this.fd = fs.openSync(this.file, 'r');
    try { this._load(); } catch (e) { fs.closeSync(this.fd); this.fd = null; throw e instanceof KipakError ? e : new KipakError(path.basename(file) + ': ' + e.message); }
  }
  _load() {
    const fileSize = fs.fstatSync(this.fd).size, bad = (why) => { throw new KipakError(path.basename(this.file) + ': ' + why); };
    if (fileSize < HEADER_SIZE) bad('too small to be a KIPAK package');
    const h = readAt(this.fd, 0, HEADER_SIZE);
    if (h.readUInt32LE(0) !== MAGIC) bad('not a KIPAK package (bad magic)');
    this.version = h.readUInt16LE(4);
    if (this.version !== VERSION) bad('unsupported format version ' + this.version);
    const headerSize = h.readUInt16LE(6);
    if (headerSize < HEADER_SIZE || headerSize > fileSize) bad('bad header size');
    this.flags = h.readUInt32LE(8);
    const count = h.readUInt32LE(12);
    const indexOffset = Number(h.readBigUInt64LE(16)), indexStored = Number(h.readBigUInt64LE(24)), indexSize = Number(h.readBigUInt64LE(32));
    const indexMethod = h.readUInt32LE(40), indexSha = h.subarray(48, 80);
    const dataStart = Number(h.readBigUInt64LE(80)), declaredSize = Number(h.readBigUInt64LE(88));
    if (declaredSize !== fileSize) bad('file size ' + fileSize + ' != recorded ' + declaredSize + ' (truncated or appended to)');
    for (const v of [indexOffset, indexStored, indexSize, dataStart, declaredSize]) if (!Number.isSafeInteger(v)) bad('header value out of range');
    if (dataStart < headerSize || indexOffset < dataStart || indexStored > MAX_INDEX || indexSize > MAX_INDEX || indexStored > fileSize - indexOffset) bad('index out of bounds');
    if (indexMethod !== METHOD.store && indexMethod !== METHOD.deflate) bad('bad index method');
    const raw = indexMethod === METHOD.deflate ? zlib.inflateRawSync(readAt(this.fd, indexOffset, indexStored), {maxOutputLength: Math.max(1, indexSize)}) : readAt(this.fd, indexOffset, indexStored);
    if (raw.length !== indexSize || !sha256(raw).equals(indexSha)) bad('index is corrupt (hash mismatch)');
    let o = 0; const need = (n) => { if (o + n > raw.length) bad('index truncated'); };
    need(4); const metaLen = raw.readUInt32LE(0); o = 4; need(metaLen);
    try { this.meta = JSON.parse(raw.toString('utf8', o, o + metaLen) || '{}'); } catch { bad('bad metadata JSON'); }
    o += metaLen;
    this.entries = []; this.byPath = new Map(); this.byFold = new Map();
    let prev = null;
    for (let i = 0; i < count; i++) {
      need(2); const pl = raw.readUInt16LE(o); o += 2; need(pl + 64);
      const p = raw.toString('utf8', o, o + pl); o += pl;
      let norm; try { norm = normalizePath(p); } catch { bad('bad entry path ' + JSON.stringify(p)); }
      if (norm !== p) bad('entry path not normalised: ' + p);
      const e = {path: p, method: raw[o], flags: raw[o + 1]}; o += 4;
      e.offset = Number(raw.readBigUInt64LE(o)); o += 8; e.stored = Number(raw.readBigUInt64LE(o)); o += 8; e.size = Number(raw.readBigUInt64LE(o)); o += 8;
      e.crc = raw.readUInt32LE(o); o += 4; e.sha256 = raw.subarray(o, o + 32); o += 32;
      e.deleted = !!(e.flags & ENTRY_DELETED);
      if (!e.deleted) {
        if (e.method > 3) bad('unknown method ' + e.method + ' for ' + p);
        if (!Number.isSafeInteger(e.offset) || !Number.isSafeInteger(e.stored) || !Number.isSafeInteger(e.size)) bad('entry size out of range: ' + p);
        if (e.offset < dataStart || e.offset > indexOffset || e.stored > indexOffset - e.offset) bad('entry out of bounds: ' + p);
        if (e.method === METHOD.store && e.stored !== e.size) bad('stored entry size mismatch: ' + p);
      }
      const pb = Buffer.from(p);
      if (prev && Buffer.compare(prev, pb) >= 0) bad('index not sorted / duplicate path at ' + p);
      prev = pb;
      const fold = foldPath(p);
      if (this.byFold.has(fold)) bad('duplicate path (case-insensitive): ' + p);
      this.entries.push(e); this.byPath.set(p, e); this.byFold.set(fold, e);
    }
    if (o !== raw.length) bad('trailing bytes in index');
    this.fileSize = fileSize;
  }
  close() { if (this.fd !== null) { fs.closeSync(this.fd); this.fd = null; } }
  /** The entry for a virtual path (exact, then case-insensitive), or null. Deletion markers are returned as entries. */
  entry(p) { let n; try { n = normalizePath(p); } catch { return null; } return this.byPath.get(n) || this.byFold.get(foldPath(n)) || null; }
  has(p) { const e = this.entry(p); return !!e && !e.deleted; }
  /** Whole entry, decompressed and checked against its CRC-32 (and SHA-256 when verify is set). */
  read(p, {verify = false} = {}) {
    const e = typeof p === 'string' ? this.entry(p) : p;
    if (!e || e.deleted) throw new KipakError('Not in package: ' + p);
    if (e.size > MAX_INFLATE || e.stored > MAX_INFLATE) throw new KipakError('Entry too large to read whole (stream it instead): ' + e.path);
    const data = decompress(e.method, readAt(this.fd, e.offset, e.stored), e.size);
    if (crc32(data) !== e.crc) throw new KipakError('CRC mismatch (corrupt entry): ' + e.path);
    if (verify && !sha256(data).equals(e.sha256)) throw new KipakError('SHA-256 mismatch (corrupt entry): ' + e.path);
    return data;
  }
  /** Byte range of a stored entry without reading the rest (streaming, seeking); compressed entries are inflated. */
  readRange(p, start, end) {
    const e = typeof p === 'string' ? this.entry(p) : p;
    if (!e || e.deleted) throw new KipakError('Not in package: ' + p);
    if (start < 0 || end < start || end >= e.size) throw new KipakError('Range out of bounds');
    if (e.method === METHOD.store) return readAt(this.fd, e.offset + start, end - start + 1);
    return this.read(e).subarray(start, end + 1);
  }
  createReadStream(p, {start = 0, end} = {}) {
    const e = typeof p === 'string' ? this.entry(p) : p;
    if (e.method !== METHOD.store) { const {Readable} = require('node:stream'); return Readable.from([this.readRange(e, start, end ?? e.size - 1)]); }
    return fs.createReadStream(this.file, {start: e.offset + start, end: e.offset + (end ?? e.size - 1)});
  }
  list(prefix = '') { const pre = prefix.toLowerCase(); return this.entries.filter(e => e.path.toLowerCase().startsWith(pre)); }
  /** Reads every entry and checks sizes, CRC-32 and SHA-256. Returns {ok, checked, errors[]}. */
  verify(onProgress) {
    const errors = []; let checked = 0;
    for (const e of this.entries) {
      if (e.deleted) continue;
      try {
        const data = decompress(e.method, readAt(this.fd, e.offset, e.stored), e.size);
        if (crc32(data) !== e.crc) errors.push('CRC mismatch: ' + e.path);
        else if (!sha256(data).equals(e.sha256)) errors.push('SHA-256 mismatch: ' + e.path);
      } catch (err) { errors.push(e.path + ': ' + err.message); }
      checked++; onProgress?.(checked, this.entries.length);
    }
    return {ok: errors.length === 0, checked, errors};
  }
}
/** A gzip member around an entry's raw deflate bytes (RFC 1952), so a server can send it with Content-Encoding: gzip
 *  without recompressing. crc and size are the entry's CRC-32 and real size. */
function gzipHeader() { return Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 2, 255]); }
function gzipTrailer(crc, size) { const t = Buffer.alloc(8); t.writeUInt32LE(crc >>> 0, 0); t.writeUInt32LE(size % 0x100000000, 4); return t; }
function openPackage(file) { return new Package(file); }
function fileSha256(file) {
  const h = crypto.createHash('sha256'), fd = fs.openSync(file, 'r'), b = Buffer.allocUnsafe(1 << 20); let n, pos = 0;
  try { while ((n = fs.readSync(fd, b, 0, b.length, pos)) > 0) { h.update(b.subarray(0, n)); pos += n; } } finally { fs.closeSync(fd); }
  return h.digest('hex');
}

module.exports = {MAGIC, VERSION, HEADER_SIZE, METHOD, METHOD_NAME, FLAG_PATCH, FLAG_HAS_DELETIONS, PRECOMPRESSED, STREAM_LIMIT, hasZstd,
  normalizePath, foldPath, gzipHeader, gzipTrailer, chooseMethod, compress, decompress, crc32, sha256, fileSha256, stableStringify, writePackage, openPackage, Package, KipakError};

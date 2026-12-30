'use strict';
// The sounds of Killer Instinct (2013) without another program: which clips a sound event of a Wwise sound bank plays, and
// those clips as 16-bit WAVs.
// - Clips ("WEM"): RIFF with 16-bit PCM, PTADPCM (4 bits a sample) or Vorbis in Wwise's own packing. The Vorbis part is
//   written from the public specification (https://xiph.org/vorbis/doc/Vorbis_I_spec.html).
// - Banks: version 145 (Wwise 2022.1). Events start objects that choose, layer, delay, level and pitch the clips.
//
// Wwise leaves the Vorbis codebooks out of its clips and names them by number in the set of its encoder. CODEBOOKS, at the
// end, holds the 54 this game uses. They are data of aoTuV beta 6.03 (https://ao-yumi.github.io/aotuv_web/), Aoyumi's tuned
// version of libvorbis, under libvorbis's licence:
//   Copyright (c) 2002-2018 Xiph.org Foundation
//   Copyright (c) 2003-2018 Aoyumi
//   Redistribution and use in source and binary forms, with or without modification, are permitted provided that the
//   following conditions are met:
//   - Redistributions of source code must retain the above copyright notice, this list of conditions and the following
//     disclaimer.
//   - Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following
//     disclaimer in the documentation and/or other materials provided with the distribution.
//   - Neither the name of the Xiph.org Foundation nor the names of its contributors may be used to endorse or promote
//     products derived from this software without specific prior written permission.
//   THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES,
//   INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
//   DISCLAIMED. IN NO EVENT SHALL THE FOUNDATION OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL,
//   EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS
//   OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN
//   CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
//   SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
const fs = require('node:fs'), zlib = require('node:zlib');

// ---- Clips ----------------------------------------------------------------------------------------------------
const CODECS = {1: 'pcm', 0xFFFE: 'pcm', 0x8311: 'adpcm', 0xFFFF: 'vorbis'};
const clamp16 = v => v > 32767 ? 32767 : v < -32768 ? -32768 : v;

// The header of a clip, or of a 16-bit WAV. label: the name of the file it was made from. whole: false for the first moments of a streamed sound,
// which is all a bank holds of it (the whole of it is a file of its own).
function readWem(bytes) {
 if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WAVE') throw Error('not a sound clip');
 const found = {};
 let label, size = 0;
 for (let p = 12; p + 8 <= bytes.length;) {
  const tag = bytes.toString('latin1', p, p + 4), length = bytes.readUInt32LE(p + 4), body = bytes.subarray(p + 8, p + 8 + length);
  // 'adtl', 'labl', its size, a cue number, then the zero-terminated name
  if (tag === 'LIST' && body.length > 16 && body.toString('latin1', 0, 8) === 'adtllabl') label ??= body.toString('latin1', 16, 12 + body.readUInt32LE(8)).replace(/\0.*$/s, '');
  else found[tag] ??= body;
  if (tag === 'data') size = length;
  p += 8 + length + (length & 1);
 }
 const fmt = found['fmt '], data = found.data;
 if (!fmt || fmt.length < 16 || !data) throw Error('a clip without a header');
 const tag = fmt.readUInt16LE(0), codec = CODECS[tag], channels = fmt.readUInt16LE(2), align = fmt.readUInt16LE(12);
 if (!codec || !channels || codec === 'pcm' && fmt.readUInt16LE(14) !== 16 || codec === 'vorbis' && fmt.length !== 66) throw Error('sound format 0x' + tag.toString(16));
 return {codec, channels, align, fmt, data, whole: data.length === size, rate: fmt.readUInt32LE(4),
  mask: fmt.length < 24 ? 0 : fmt.length === 40 ? fmt.readUInt32LE(20) : fmt.readUInt32LE(20) >>> 12,   // (40: a WAV)
  ...(label && /^[a-z0-9 _.-]+$/i.test(label) && !label.startsWith('.') ? {label} : {}),
  samples: codec === 'vorbis' ? fmt.readUInt32LE(24) : Math.floor(size / align) * (codec === 'pcm' ? 1 : blockSamples(align, channels))};
}
// -> {rate, channels, mask, data}: 16-bit samples, those of one moment side by side
function decodeWem(bytes) {
 const wem = readWem(bytes), {codec, rate, channels, mask, align, samples, data} = wem;
 if (codec === 'pcm') return {rate, channels, mask, data: Int16Array.from({length: samples * channels}, (_, i) => data.readInt16LE(i * 2))};
 if (codec === 'adpcm') return {rate, channels, mask, data: decodeAdpcm(data, channels, align)};
 const parts = decodeVorbis(wem), out = new Int16Array(samples * channels);
 parts.forEach((part, c) => { for (let i = 0; i < samples; i++) out[i * channels + c] = clamp16(Math.trunc(Math.fround(part[i] * 32767))); });
 return {rate, channels, mask, data: out};
}

// PTADPCM: blocks with, for each channel, two whole samples, the step number and then two samples a byte. A sample goes on
// in a straight line from the two before it and adds a step; the step's size follows the steps before it.
const STEP = [-28, -20, -14, -10, -7, -5, -3, -1, 1, 3, 5, 7, 10, 14, 20, 28], GROWTH = [2, 2, 1, 1, 0, 0, 0, -1, -1, 0, 0, 0, 1, 1, 2, 2];
const STEPS = new Int32Array(256), NEXT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
 const size = Math.min(i >> 4, 11), code = i & 15;
 STEPS[i] = size ? STEP[code] * 2 ** (size - 1) : Math.trunc(STEP[code] / 2);
 NEXT[i] = Math.max(0, Math.min(11, size + GROWTH[code])) << 4;
}
const blockSamples = (align, channels) => 2 + (align / channels - 5) * 2;
function decodeAdpcm(data, channels, align) {
 const size = align / channels, per = blockSamples(align, channels), blocks = Math.floor(data.length / align), out = new Int16Array(blocks * per * channels);
 for (let block = 0; block < blocks; block++) for (let c = 0; c < channels; c++) {
  let p = block * align + c * size, o = block * per * channels + c, before = data.readInt16LE(p), last = data.readInt16LE(p + 2), step = (data[p + 4] & 15) << 4;
  const end = p + size;
  out[o] = before; out[o + channels] = last; o += 2 * channels;
  for (p += 5; p < end; p++) for (let shift = 0; shift < 8; shift += 4, o += channels) {
   const code = step + (data[p] >> shift & 15), sample = clamp16(STEPS[code] + 2 * last - before);
   step = NEXT[code]; before = last; last = out[o] = sample;
  }
 }
 return out;
}

// ---- Vorbis ---------------------------------------------------------------------------------------------------
const bitsFor = v => v ? 32 - Math.clz32(v) : 0;
class Bits {
 constructor(data) { this.data = data; this.at = 0; this.end = data.length * 8; }
 // Past the end everything reads as 0: a packet may stop early, and the rest of it is silence.
 get(n) {
  let v = 0;
  for (let got = 0; got < n;) {
   const take = Math.min(8 - (this.at & 7), n - got), byte = this.at < this.end ? this.data[this.at >> 3] : 0;
   v += (byte >> (this.at & 7) & (1 << take) - 1) * 2 ** got;
   got += take; this.at += take;
  }
  return v;
 }
 list(n, read) { return Array.from({length: n}, (_, i) => read(i)); }
 float() { const v = this.get(32), size = v % 2 ** 21 * 2 ** (Math.floor(v / 2 ** 21) % 1024 - 788); return v >= 2 ** 31 ? -size : size; }
}

// A codebook: numbers ("entries") as codes of different lengths, and for most a short run of values for each.
function readCodebook(r) {
 const dim = r.get(4), entries = r.get(14), lengths = new Uint8Array(entries);
 if (r.get(1)) {   // sorted by length
  for (let at = 0, length = r.get(5) + 1; at < entries; length++) {
   const n = r.get(bitsFor(entries - at));
   if (n > entries - at) throw Error('a damaged Vorbis codebook');
   lengths.fill(length, at, at += n);
  }
 } else {
  const bits = r.get(3), gaps = r.get(1);
  for (let i = 0; i < entries; i++) if (!gaps || r.get(1)) lengths[i] = r.get(bits) + 1;
 }
 return {dim, ...codeTable(lengths), ...(r.get(1) ? {values: readValues(r, dim, entries)} : {})};
}
// Every combination of a few values, the first of the run changing fastest
function readValues(r, dim, entries) {
 const lowest = r.float(), step = r.float(), bits = r.get(4) + 1, running = r.get(1);
 let count = 1;
 while ((count + 1) ** dim <= entries) count++;
 const steps = r.list(count, () => r.get(bits)), out = new Float32Array(entries * dim);
 for (let i = 0; i < entries; i++) for (let d = 0, rest = i, last = 0; d < dim; d++, rest = Math.floor(rest / count)) {
  const v = steps[rest % count] * step + lowest + last;
  out[i * dim + d] = v;
  if (running) last = v;
 }
 return out;
}
// Codes are given out in the order of the entries, each the first free one of its length. Those of up to 10 bits are looked
// up in a table (entry * 64 + length), longer ones bit by bit in a tree: >= 0 is the next node, else -2 - entry.
const QUICK = 10;
function codeTable(lengths) {
 const quick = new Int32Array(1 << QUICK).fill(-1), tree = [[-1, -1]], free = new Uint32Array(33);
 const put = (code, length, entry) => {
  if (length <= QUICK) {
   let first = 0;
   for (let i = 0; i < length; i++) first |= (code >>> length - 1 - i & 1) << i;
   for (let i = first; i < 1 << QUICK; i += 1 << length) quick[i] = entry * 64 + length;
   return;
  }
  let node = 0;
  for (let i = length - 1; i > 0; i--) {
   const bit = code >>> i & 1;
   if (tree[node][bit] < 0) { tree[node][bit] = tree.length; tree.push([-1, -1]); }
   node = tree[node][bit];
  }
  tree[node][code & 1] = -2 - entry;
 };
 const used = [...lengths.keys()].filter(i => lengths[i]);
 if (used.length === 1) { put(0, 1, used[0]); put(1, 1, used[0]); return {quick, tree}; }
 for (const entry of used) {
  const length = lengths[entry];
  let from = length;
  if (entry === used[0]) from = 0;
  else while (from && !free[from]) from--;
  if (!from && entry !== used[0]) throw Error('a damaged Vorbis codebook');
  const code = free[from];   // the free codes, one a length, written from the top of 32 bits
  free[from] = 0;
  for (let i = length; i > from; i--) free[i] = code + 2 ** (32 - i);
  put(code / 2 ** (32 - length), length, entry);
 }
 return {quick, tree};
}
// The next entry, or -1 at the end of the packet
function nextEntry(book, r) {
 const d = r.data, p = r.at >> 3, hit = book.quick[(d[p] | d[p + 1] << 8 | d[p + 2] << 16) >> (r.at & 7) & (1 << QUICK) - 1];
 if (hit >= 0) { r.at += hit & 63; return r.at > r.end ? -1 : hit >> 6; }
 for (let node = 0; r.at < r.end;) {
  node = book.tree[node][d[r.at >> 3] >> (r.at & 7) & 1]; r.at++;
  if (node < 0) return -2 - node;
 }
 return -1;
}

function readSetup(r, channels, bookOf) {
 const books = r.list(r.get(8) + 1, () => bookOf(r.get(10))), floors = r.list(r.get(6) + 1, () => readFloor(r));
 const residues = r.list(r.get(6) + 1, () => {
  const residue = {type: r.get(2), begin: r.get(24), end: r.get(24), size: r.get(24) + 1, kinds: r.get(6) + 1, book: books[r.get(8)]};
  const passes = r.list(residue.kinds, () => { const low = r.get(3); return low + (r.get(1) ? r.get(5) * 8 : 0); });
  return {...residue, passes: passes.map(bits => r.list(8, i => bits >> i & 1 ? books[r.get(8)] : null))};
 });
 const mappings = r.list(r.get(6) + 1, () => {
  const count = r.get(1) ? r.get(4) + 1 : 1, bits = bitsFor(channels - 1), coupling = r.get(1) ? r.list(r.get(8) + 1, () => [r.get(bits), r.get(bits)]) : [];
  if (r.get(2)) throw Error('a damaged Vorbis setup');
  const part = r.list(channels, () => count > 1 ? r.get(4) : 0);
  return {coupling, part, parts: r.list(count, () => { r.get(8); return {floor: floors[r.get(8)], residue: residues[r.get(8)]}; })};
 });
 const modes = r.list(r.get(6) + 1, () => ({long: r.get(1), mapping: mappings[r.get(8)]}));
 return {books, modes};
}
// The floor, a spectrum's rough shape: straight lines between points whose places (xs) the setup holds
function readFloor(r) {
 const classOf = r.list(r.get(5), () => r.get(4)), classes = r.list(Math.max(-1, ...classOf) + 1, () => {
  const size = r.get(3) + 1, bits = r.get(2), book = bits ? r.get(8) : -1;
  return {size, bits, book, books: r.list(1 << bits, () => r.get(8) - 1)};
 });
 const multiplier = r.get(2) + 1, bits = r.get(4), xs = [0, 1 << bits];
 for (const c of classOf) for (let i = 0; i < classes[c].size; i++) xs.push(r.get(bits));
 // each point is written as its distance from the line between its nearest neighbours of the points before it
 const near = xs.map((x, i) => {
  let low = 0, high = 1;
  for (let j = 0; j < i; j++) { if (xs[j] < x && xs[j] > xs[low]) low = j; if (xs[j] > x && xs[j] < xs[high]) high = j; }
  return [low, high];
 });
 return {parts: classOf.map(c => classes[c]), multiplier, xs, near, order: [...xs.keys()].sort((a, b) => xs[a] - xs[b]), range: [256, 128, 86, 64][multiplier - 1]};
}
function readFloorPoints(floor, r, books) {
 if (!r.get(1)) return null;   // this channel is silent
 const bits = bitsFor(floor.range - 1), ys = [r.get(bits), r.get(bits)];
 for (const part of floor.parts) {
  let choice = part.bits ? nextEntry(books[part.book], r) : 0;
  if (choice < 0) return null;
  for (let i = 0; i < part.size; i++, choice >>= part.bits) {
   const book = part.books[choice & (1 << part.bits) - 1], y = book < 0 ? 0 : nextEntry(books[book], r);
   if (y < 0) return null;
   ys.push(y);
  }
 }
 return ys;
}
const DECIBELS = Float32Array.from({length: 256}, (_, i) => 10 ** ((i - 255) * 7 / 256));
function applyFloor({xs, near, order, range, multiplier}, ys, spectrum) {
 const y = ys.slice(0, 2), used = xs.map((_, i) => i < 2);
 for (let i = 2; i < xs.length; i++) {
  const [low, high] = near[i], rise = y[high] - y[low], way = Math.floor(Math.abs(rise) * (xs[i] - xs[low]) / (xs[high] - xs[low]));
  const guess = rise < 0 ? y[low] - way : y[low] + way, above = range - guess, off = ys[i];
  if (!off) { y[i] = guess; continue; }
  used[low] = used[high] = used[i] = true;
  // near the edge of the range only one direction is left, otherwise odd is down and even is up
  if (off >= Math.min(above, guess) * 2) y[i] = above > guess ? off : guess - off + above - 1;
  else y[i] = off & 1 ? guess - (off + 1 >> 1) : guess + (off >> 1);
 }
 let from = 0;
 for (const i of order.slice(1)) if (used[i]) { drawLine(xs[from], y[from] * multiplier, xs[i], y[i] * multiplier, spectrum); from = i; }
 for (let x = xs[from]; x < spectrum.length; x++) spectrum[x] *= DECIBELS[y[from] * multiplier];
}
function drawLine(x0, y0, x1, y1, spectrum) {
 const rise = y1 - y0, way = x1 - x0, whole = Math.trunc(rise / way), extra = Math.abs(rise) - Math.abs(whole) * way, end = Math.min(x1, spectrum.length);
 for (let x = x0, y = y0, rest = 0; x < end; x++) {
  spectrum[x] *= DECIBELS[y];
  y += whole; rest += extra;
  if (rest >= way) { rest -= way; y += rise < 0 ? -1 : 1; }
 }
}
// The residue, a spectrum's fine detail: in up to 8 passes, each adding values to parts of it. Type 2 weaves the channels
// into one. spectra: null for a channel that is silent.
function readResidue({type, begin, end, size, kinds, book, passes}, r, spectra, half) {
 const woven = type === 2, count = woven ? 1 : spectra.length, all = woven ? half * spectra.length : half;
 const from = Math.min(begin, all), parts = Math.floor((Math.min(end, all) - from) / size), kind = spectra.map(() => new Uint8Array(parts + book.dim));
 for (let pass = 0; pass < 8; pass++) for (let part = 0; part < parts;) {
  if (!pass) for (let c = 0; c < count; c++) if (woven || spectra[c]) {
   let value = nextEntry(book, r);
   if (value < 0) return;
   for (let i = book.dim - 1; i >= 0; i--) { kind[c][part + i] = value % kinds; value = Math.floor(value / kinds); }
  }
  for (let i = 0; i < book.dim && part < parts; i++, part++) for (let c = 0; c < count; c++) {
   const values = (woven || spectra[c]) && passes[kind[c][part]][pass];
   if (values && !addValues(values, r, type, from + part * size, size, woven ? spectra : [spectra[c]])) return;
  }
 }
}
function addValues(book, r, type, from, size, spectra) {
 const {dim, values} = book, n = spectra.length, step = size / dim;
 for (let i = 0; i < size; i += dim) {
  const entry = nextEntry(book, r);
  if (entry < 0) return false;
  for (let d = 0; d < dim; d++) {
   const at = from + (type === 0 ? i / dim + d * step : i + d);
   if (n === 1) spectra[0][at] += values[entry * dim + d];
   else spectra[at % n][at / n | 0] += values[entry * dim + d];
  }
 }
 return true;
}
// Two channels kept as the louder one and a difference
function uncouple(a, b) {
 for (let i = 0; i < a.length; i++) {
  const most = a[i], off = b[i];
  if (most > 0) { if (off > 0) b[i] = most - off; else { b[i] = most; a[i] = most + off; } }
  else if (off > 0) b[i] = most + off; else { b[i] = most; a[i] = most - off; }
 }
}

// Spectrum -> samples (the inverse MDCT), by a complex Fourier transform of a quarter of the block's length
class Transform {
 constructor(block) {
  const m = this.m = block / 2, h = this.h = m / 2, table = (n, f) => Float64Array.from({length: n}, (_, i) => f(i));
  this.cos = table(h, i => Math.cos(Math.PI * (8 * i + 1) / (8 * m))); this.sin = table(h, i => Math.sin(Math.PI * (8 * i + 1) / (8 * m)));
  this.turnCos = table(h / 2, i => Math.cos(2 * Math.PI * i / h)); this.turnSin = table(h / 2, i => Math.sin(2 * Math.PI * i / h));
  this.place = Uint32Array.from({length: h}, (_, i) => { let v = 0; for (let bit = 1; bit < h; bit <<= 1) v = v << 1 | (i & bit ? 1 : 0); return v; });
  this.re = new Float64Array(h); this.im = new Float64Array(h); this.half = new Float64Array(m);
 }
 fourier() {
  const {re, im, h, turnCos, turnSin} = this;
  for (let half = 1; half < h; half <<= 1) for (let k = 0, step = h / (2 * half); k < half; k++) {
   const c = turnCos[k * step], s = turnSin[k * step];
   for (let i = k; i < h; i += 2 * half) {
    const j = i + half, x = re[j] * c + im[j] * s, y = im[j] * c - re[j] * s;
    re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y;
   }
  }
 }
 run(spectrum) {
  const {m, h, cos, sin, re, im, half, place} = this, out = new Float32Array(m * 2);
  for (let i = 0; i < h; i++) { const a = spectrum[2 * i], b = spectrum[m - 1 - 2 * i], j = place[i]; re[j] = a * cos[i] + b * sin[i]; im[j] = b * cos[i] - a * sin[i]; }
  this.fourier();
  for (let i = 0; i < h; i++) { half[2 * i] = re[i] * cos[i] + im[i] * sin[i]; half[m - 1 - 2 * i] = re[i] * sin[i] - im[i] * cos[i]; }
  for (let i = 0; i < h; i++) { out[i] = half[h + i]; out[h + i] = -half[m - 1 - i]; out[m + i] = -half[h - 1 - i]; out[m + h + i] = -half[i]; }
  return out;
 }
}
// Blocks fade into each other over half the shorter one's length
const fade = n => Float64Array.from({length: n}, (_, i) => Math.sin(Math.PI / 2 * Math.sin(Math.PI / 2 * (i + .5) / n) ** 2));
function shape(block, rise, fall) {
 const n = block.length, up = n / 4 - rise.length / 2, down = n * 3 / 4 - fall.length / 2;
 block.fill(0, 0, up); block.fill(0, down + fall.length);
 for (let i = 0; i < rise.length; i++) block[up + i] *= rise[i];
 for (let i = 0; i < fall.length; i++) block[down + i] *= fall[fall.length - 1 - i];
}
// One packet's spectra: floor times residue, null for a silent channel
function readSpectra(r, {coupling, part, parts}, books, half) {
 const spectra = part.map(() => new Float32Array(half)), points = part.map(p => readFloorPoints(parts[p].floor, r, books)), live = points.map(Boolean);
 for (const [a, b] of coupling) if (live[a] || live[b]) live[a] = live[b] = true;
 parts.forEach(({residue}, p) => {
  const mine = [...part.keys()].filter(c => part[c] === p);
  if (mine.some(c => live[c])) readResidue(residue, r, mine.map(c => live[c] || residue.type === 2 ? spectra[c] : null), half);
 });
 for (const [a, b] of coupling.toReversed()) uncouple(spectra[a], spectra[b]);
 return spectra.map((spectrum, c) => { if (!points[c]) return null; applyFloor(parts[part[c]].floor, points[c], spectrum); return spectrum; });
}
// Wwise's packets: two bytes of length, then a packet without the first bit and the window flags of the specification; the
// window follows from the packets before and after it.
function decodeVorbis({fmt, data, channels, samples}) {
 const packetAt = p => p + 2 <= data.length ? {start: p + 2, end: p + 2 + data.readUInt16LE(p)} : null, read = q => new Bits(data.subarray(q.start, q.end));
 const sizes = [1 << fmt[64], 1 << fmt[65]], {books, modes} = readSetup(read(packetAt(fmt.readUInt32LE(40))), channels, codebook), modeBits = bitsFor(modes.length - 1);
 const transforms = sizes.map(n => new Transform(n)), fades = sizes.map(n => fade(n / 2)), out = Array.from({length: channels}, () => new Float32Array(samples));
 const isLong = q => q && q.start < data.length ? modes[data[q.start] & (1 << modeBits) - 1].long : 0;
 let done = 0, before = null, wasLong = 0;
 for (let q = packetAt(fmt.readUInt32LE(44)), next; q && done < samples && q.end <= data.length; q = next) {
  next = packetAt(q.end);
  if (q.end === q.start) continue;
  const r = read(q), {long, mapping} = modes[r.get(modeBits)], n = sizes[long];
  const blocks = readSpectra(r, mapping, books, n / 2).map(spectrum => {
   if (!spectrum) return new Float32Array(n);
   const block = transforms[long].run(spectrum);
   shape(block, fades[long & wasLong], fades[long & isLong(next)]);
   return block;
  });
  if (before) done += join(before, blocks, out, done);
  before = blocks; wasLong = long;
 }
 return out;
}
// The second half of the block before over the first half of this one
function join(before, blocks, out, done) {
 const last = before[0].length, n = blocks[0].length, count = (last + n) / 4, a = last / 2, b = n / 2 - count;
 blocks.forEach((block, c) => {
  for (let i = 0; i < count && done + i < out[c].length; i++) out[c][done + i] = (a + i < last ? before[c][a + i] : 0) + (b + i >= 0 ? block[b + i] : 0);
 });
 return count;
}
let codebooks;
function codebook(id) {
 if (!codebooks) {
  const r = new Bits(zlib.inflateRawSync(Buffer.from(CODEBOOKS.data.replace(/\s+/g, ''), 'base64')));
  codebooks = new Map();
  for (const [first, last] of CODEBOOKS.numbers) for (let n = first; n <= last; n++) { codebooks.set(n, readCodebook(r)); r.at = r.at + 7 & ~7; }
 }
 if (!codebooks.has(id)) throw Error('Vorbis codebook ' + id);
 return codebooks.get(id);
}

// ---- Sounds ---------------------------------------------------------------------------------------------------
// {rate, channels, data} as a 16-bit WAV
function writeWav({rate, channels, data}) {
 const head = Buffer.alloc(44), size = data.length * 2;
 head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8, 'latin1'); head.writeUInt32LE(16, 16);
 head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * channels * 2, 28);
 head.writeUInt16LE(channels * 2, 32); head.writeUInt16LE(16, 34); head.write('data', 36, 'latin1'); head.writeUInt32LE(size, 40);
 return Buffer.concat([head, Buffer.from(data.buffer, data.byteOffset, size)]);
}
// What two loudspeakers play of a sound with more channels, as Wwise does it: the middle on both sides and the sides at
// the back on their own, 3 dB down, and nothing of the subwoofer's channel. null: a sound for the subwoofer alone.
const SPEAKERS = {1: [1, 0], 2: [0, 1], 4: [Math.SQRT1_2, Math.SQRT1_2], 8: [0, 0], 16: [Math.SQRT1_2, 0], 32: [0, Math.SQRT1_2], 512: [Math.SQRT1_2, 0], 1024: [0, Math.SQRT1_2]};
const USUAL = {3: 7, 4: 51, 5: 55, 6: 63};
function toStereo(sound) {
 const {channels, data} = sound, mask = sound.mask || USUAL[channels] || 0, places = [];
 for (let place = 1; place <= mask; place *= 2) if (mask & place) places.push(place);
 if (mask === 8) return null;
 if (channels <= 2 && !(mask & 8)) return sound;
 const wide = places.some(place => place !== 4 && place !== 8), count = data.length / channels, out = new Int16Array(count * (wide ? 2 : 1));
 for (let i = 0; i < count; i++) for (let side = 0; side < (wide ? 2 : 1); side++) {
  let sum = 0;
  for (let c = 0; c < channels; c++) sum += data[i * channels + c] * (wide ? SPEAKERS[places[c]]?.[side] ?? 0 : places[c] === 4 ? 1 : 0);
  out[wide ? i * 2 + side : i] = clamp16(Math.round(sum));
 }
 return {...sound, channels: wide ? 2 : 1, mask: wide ? 3 : 4, data: out};
}
// One channel at another speed. step: how far the reading moves on for each new sample. A new sample is made of the ones
// around its place (a windowed sinc), of more of them when the reading skips some.
function changeSpeed({channels, data}, channel, step) {
 const length = data.length / channels, at = i => i >= 0 && i < length ? data[i * channels + channel] : 0;
 if (Math.abs(step - 1) < 1e-6) return Float32Array.from({length}, (_, i) => at(i));
 const cut = Math.min(1, 1 / step), reach = Math.ceil(8 / cut), places = 512, weights = Array.from({length: places + 1}, (_, place) => Float32Array.from({length: reach * 2}, (_, k) => {
  const x = k - reach + 1 - place / places, angle = Math.PI * x * cut;
  return Math.abs(x) >= reach ? 0 : cut * (x ? Math.sin(angle) / angle : 1) * (0.5 + 0.5 * Math.cos(Math.PI * x / reach));
 }));
 return Float32Array.from({length: Math.floor(length / step)}, (_, i) => {
  const place = Math.floor(i * step), w = weights[Math.round((i * step - place) * places)];
  let sum = 0;
  for (let k = 0; k < w.length; k++) sum += w[k] * at(place - reach + 1 + k);
  return sum;
 });
}
// Sounds heard together, as one. parts: [{sound, start: seconds, level: dB, pitch: cents, pan: -100 left .. 100 right}].
// quieter: by how many dB the mix had to be turned down to fit into 16 bits.
function combine(parts) {
 const speeds = parts.map(({sound, pitch = 0}) => sound.rate * 2 ** (pitch / 1200));
 // a sound at another pitch is the same samples played faster or slower: that is only another number in the WAV
 if (parts.length === 1 && !parts[0].start && speeds[0] >= 8000 && speeds[0] <= 192000) return {...parts[0].sound, rate: Math.round(speeds[0]), quieter: 0};
 const rate = Math.min(96000, Math.round(Math.max(...speeds))), wide = parts.some(({sound, pan}) => sound.channels === 2 || pan), channels = wide ? 2 : 1;
 const tracks = parts.flatMap(({sound, start = 0, level = 0, pan = 0}, i) => Array.from({length: sound.channels}, (_, c) => {
  const gain = 10 ** (level / 20), angle = (pan / 100 + 1) * Math.PI / 4;
  // a mono sound beside a stereo one: 3 dB down on each side in the middle, as a player's own panning does it
  const gains = !wide ? [gain] : sound.channels === 2 ? [c ? 0 : gain, c ? gain : 0] : [gain * Math.cos(angle), gain * Math.sin(angle)];
  return {first: Math.round(start * rate), gains, samples: changeSpeed(sound, c, speeds[i] / rate)};
 }));
 const mix = new Float32Array(Math.max(...tracks.map(({first, samples}) => first + samples.length)) * channels);
 for (const {first, gains, samples} of tracks) gains.forEach((gain, side) => {
  if (gain > 1e-4) for (let i = 0; i < samples.length; i++) mix[(first + i) * channels + side] += samples[i] * gain;
 });
 const peak = mix.reduce((most, v) => Math.max(most, Math.abs(v)), 0), fit = peak > 32767 ? 32767 / peak : 1;
 return {rate, channels, data: Int16Array.from(mix, v => Math.round(v * fit)), quieter: -20 * Math.log10(fit)};
}

// ---- Banks ----------------------------------------------------------------------------------------------------
// Everything in a bank goes by number: the hash of its lower-case name (FNV-1).
function hashOf(name) {
 let h = 2166136261;
 for (const c of Buffer.from(name.toLowerCase())) h = (Math.imul(h, 16777619) ^ c) >>> 0;
 return h;
}
class Reader {
 constructor(data) { this.data = data; this.at = 0; }
 u8() { return this.data.readUInt8(this.at++); }
 u16() { this.at += 2; return this.data.readUInt16LE(this.at - 2); }
 u32() { this.at += 4; return this.data.readUInt32LE(this.at - 4); }
 s32() { this.at += 4; return this.data.readInt32LE(this.at - 4); }
 f32() { this.at += 4; return this.data.readFloatLE(this.at - 4); }
 count() { let v = 0, byte; do { byte = this.u8(); v = v * 128 + (byte & 127); } while (byte & 128); return v; }
 skip(n) { this.at += n; }
 list(n, read) { const out = []; for (let i = 0; i < n; i++) out.push(read(i)); return out; }
 ids() { return this.list(this.u32(), () => this.u32()); }
}
// The settings of an object that matter for how it sounds, by Wwise's numbers. A range is a random addition to the setting.
const SETTINGS = {0: 'volume', 2: 'pitch', 5: 'busVolume', 6: 'gain', 12: 'pan', 15: 'delay', 17: 'chance', 58: 'loop', 59: 'wait'};
const WHOLE = new Set([15, 16, 58]);   // milliseconds and counts; every other setting is a fraction
function readSettings(r, ranged) {
 const numbers = r.list(r.u8(), () => r.u8()), out = {};
 for (const number of numbers) {
  const read = () => WHOLE.has(number) ? r.s32() : r.f32(), value = ranged ? (read() + read()) / 2 : read();
  if (SETTINGS[number]) out[SETTINGS[number]] = value;
 }
 return out;
}
function readCurves(r) {
 r.list(r.u16(), () => { r.skip(6); r.count(); r.skip(5); r.skip(r.u16() * 12); });
}
// What every object that can be played starts with. "random" holds the middle of each range.
function readNode(r, node) {
 r.u8(); const effects = r.u8(); if (effects) r.skip(1 + effects * 7);
 r.u8(); r.skip(r.u8() * 6);
 r.u8(); node.bus = r.u32(); node.parent = r.u32(); r.u8();
 node.settings = readSettings(r, false); node.random = readSettings(r, true);
 const place = r.u8();
 if ((place & 3) === 3) { r.u8(); if (place >> 5 & 3) { r.skip(5); r.skip(r.u32() * 16); r.skip(r.u32() * 20); } }
 if (r.u8() & 8) r.skip(16);
 r.skip(10);   // the reflections bus, how many may play at once
 r.list(r.count(), () => { r.count(); r.skip(2); });
 r.list(r.count(), () => { r.skip(5); r.list(r.count(), () => r.skip(8)); });
 readCurves(r);
}
const SILENCE = 0x650002, PLAY = 0x0403;
const OBJECTS = {
 2(r, o) {
  o.kind = 'sound';
  const plugin = r.u32(); r.u8(); o.clip = r.u32(); r.skip(5);
  // a sound made by a plug-in instead of a clip: only silence matters (it is how the game delays a sound)
  if ((plugin & 15) === 2) { const size = r.u32(), end = r.at + size; delete o.clip; if (plugin === SILENCE) o.silence = r.f32(); r.at = end; }
  readNode(r, o);
 },
 3(r, o) { o.kind = 'action'; o.play = r.u16() === PLAY; o.target = r.u32(); r.u8(); o.settings = readSettings(r, false); o.random = readSettings(r, true); },
 4(r, o) { o.kind = 'event'; o.actions = r.list(r.count(), () => r.u32()); },
 5(r, o) {
  o.kind = 'list'; readNode(r, o);
  o.times = r.u16(); r.skip(4); o.gap = r.f32(); r.skip(10); o.change = r.u8(); r.u8(); o.ordered = r.u8() === 1; o.whole = !!(r.u8() & 8);
  r.ids(); o.items = r.list(r.u16(), () => ({id: r.u32(), weight: r.s32() / 50000}));
 },
 6(r, o) { o.kind = 'switch'; readNode(r, o); r.skip(5); o.normal = r.u32(); r.u8(); r.ids(); o.cases = new Map(r.list(r.u32(), () => [r.u32(), r.ids()])); },
 7(r, o) { o.kind = 'group'; readNode(r, o); o.children = r.ids(); },
 8(r, o) { o.kind = 'bus'; o.parent = r.u32(); if (!o.parent) r.u32(); o.settings = readSettings(r, false); },
 9(r, o) { o.kind = 'layers'; readNode(r, o); o.children = r.ids(); },
};
OBJECTS[18] = OBJECTS[8];
function readObjects(data) {
 const objects = new Map();
 for (let i = data.readUInt32LE(0), p = 4; i > 0; i--) {
  const type = data[p], end = p + 5 + data.readUInt32LE(p + 1), r = new Reader(data.subarray(p + 5, end)), id = r.u32(), object = {};
  if (end > data.length) throw Error('Invalid Wwise object length.');
  // an object that reads otherwise (another version of Wwise) plays nothing
  if (OBJECTS[type]) try { OBJECTS[type](r, object); objects.set(id, object); } catch { /* left out */ }
  p = end;
 }
 return objects;
}
// A bank: {objects, clips: numbers, clip(number): its bytes, head(number): readWem of it without the data}. The clips stay on
// the disk until they are asked for.
function readBank(file) {
 const found = {}, handle = fs.openSync(file, 'r');
 const read = (at, size, from = handle) => { const b = Buffer.alloc(size); if (fs.readSync(from, b, 0, size, at) !== size) throw Error('Truncated Wwise bank: ' + file); return b; };
 let objects, places;
 try {
  for (let p = 0, end = fs.fstatSync(handle).size; p + 8 <= end;) {
   const head = read(p, 8), size = head.readUInt32LE(4);
   if (size > end - p - 8) throw Error('Truncated Wwise bank: ' + file);
   found[head.toString('latin1', 0, 4)] = {at: p + 8, size};
   p += 8 + size;
  }
  objects = found.HIRC ? readObjects(read(found.HIRC.at, found.HIRC.size)) : new Map();
  const list = found.DIDX && found.DATA ? read(found.DIDX.at, found.DIDX.size) : Buffer.alloc(0);
  places = new Map(Array.from({length: Math.floor(list.length / 12)}, (_, i) => [list.readUInt32LE(i * 12), {at: found.DATA.at + list.readUInt32LE(i * 12 + 4), size: list.readUInt32LE(i * 12 + 8)}]));
 } finally { fs.closeSync(handle); }
 function clip(number) {
  const place = places.get(number);
  if (!place) return null;
  const from = fs.openSync(file, 'r');
  try { return read(place.at, place.size, from); } finally { fs.closeSync(from); }
 }
 const heads = new Map();
 function head(number) {
  if (!heads.has(number)) { let wem = null; try { const {data, ...rest} = readWem(clip(number)); wem = rest; } catch { /* no sound clip, or none here */ } heads.set(number, wem); }
  return heads.get(number);
 }
 return {file, objects, clips: [...places.keys()], clip, head, seconds: number => { const wem = head(number); return wem ? wem.samples / wem.rate : 0; }};
}

// ---- Events ---------------------------------------------------------------------------------------------------
// What an event plays: [{delay: seconds, takes: [{weight, parts}]}], one item for each thing that is heard together with
// the others, of whose takes one plays. A take's parts ([{clip, start: seconds, level: dB, pitch: cents, pan}]) sound
// together; none = that take is silent. null: the bank has no such event.
//   modes: names of states the fighter is in, for sounds that depend on one ("Instinct"); else the game's usual one plays.
//   buses: the objects of the init bank, which hold the volumes of the mix.
function playedBy(bank, name, {modes = [], buses} = {}) {
 const {objects} = bank, event = objects.get(hashOf(name.trim()));
 if (event?.kind !== 'event') return null;
 const states = modes.map(hashOf);

 // the settings of a sound and of everything it lies in add up, then come the volumes of the buses it runs through
 function settingsOf(sound) {
  const sum = {level: 0, pitch: 0, wait: 0};
  let bus = 0, pan;
  for (let o = sound, left = 32; o && left; o = objects.get(o.parent), left--) {
   for (const s of [o.settings, o.random]) { sum.level += (s.volume || 0) + (s.gain || 0); sum.pitch += s.pitch || 0; sum.wait += s.wait || 0; }
   pan ??= o.settings.pan; bus ||= o.bus;
  }
  for (let o = buses?.get(bus), left = 32; o && left; o = buses.get(o.parent), left--) sum.level += (o.settings.volume || 0) + (o.settings.busVolume || 0);
  return {...sum, pan: Math.abs(pan) >= 99 ? Math.sign(pan) * 100 : 0};   // (a little to one side: the engine pans the whole fighter)
 }
 const quiet = seconds => ({weight: 1, parts: [], seconds});
 function layersOf(id, left = 32) {
  const o = left && objects.get(id);
  if (!o) return [];
  if (o.kind === 'sound') {
   if (o.silence !== undefined) return [{delay: 0, takes: [quiet(o.silence)]}];
   if (!o.clip) return [];
   const {wait, ...how} = settingsOf(o);
   return [{delay: wait, takes: [{weight: 1, parts: [{clip: o.clip, start: 0, ...how}], seconds: bank.seconds(o.clip) / 2 ** (how.pitch / 1200)}]}];
  }
  const below = ids => ids.flatMap(id => layersOf(id, left - 1));
  if (o.kind === 'layers') return below(o.children);
  if (o.kind === 'switch') return below(o.cases.get(states.find(state => o.cases.has(state)) ?? o.normal) || []);
  if (o.kind !== 'list' || !o.items.length) return [];
  const items = o.items.map(({id, weight}) => ({weight: o.ordered ? 1 : weight, layers: layersOf(id, left - 1)}));
  return o.whole && o.ordered ? inTurn(items) : [oneOf(items)];
 }
 return event.actions.map(id => objects.get(id)).filter(action => action?.play).flatMap(({target, settings, random}) => {
  const later = Math.max(0, (settings.delay || 0) + (random.delay || 0)) / 1000, chance = (settings.chance ?? 100) / 100;
  return layersOf(target).map(({delay, takes}) => ({delay: delay + later, takes: chance < 1 ? [...shares(takes, chance), {...quiet(0), weight: 1 - chance}] : takes}));
 }).reduce(pairUp, []).filter(({takes}) => takes.some(({parts}) => parts.length));
}
// Weights that add up to "all"
function shares(takes, all = 1) {
 const sum = takes.reduce((n, {weight}) => n + weight, 0) || 1;
 return takes.map(take => ({...take, weight: take.weight / sum * all}));
}
const moved = (parts, by) => by ? parts.map(part => ({...part, start: part.start + by})) : parts;
// One of several things: each is a take. What it plays together becomes one: its first takes, its second takes, and so on.
function oneOf(items) {
 const takes = items.flatMap(({weight, layers}) => {
  const count = Math.max(1, ...layers.map(({takes}) => takes.length)), choice = layers.find(({takes}) => takes.length === count);
  const together = Array.from({length: count}, (_, i) => {
   const mine = layers.map(({delay, takes}) => ({delay, ...takes[i % takes.length]}));
   return {weight: choice?.takes[i].weight ?? 1, parts: mine.flatMap(({parts, delay}) => moved(parts, delay)), seconds: Math.max(0, ...mine.map(({seconds, delay}) => delay + seconds))};
  });
  return shares(together, weight);
 });
 // a wait that all of them share is the layer's own
 const wait = Math.min(...takes.flatMap(({parts}) => parts.map(({start}) => start))), delay = Number.isFinite(wait) ? wait : 0;
 return {delay, takes: takes.map(({weight, parts, seconds}) => ({weight, parts: moved(parts, -delay), seconds: Math.max(0, seconds - delay)}))};
}
// One after the other. Nearly always a silence and then the sound: a delay.
function inTurn(items) {
 let at = 0;
 return items.flatMap(({layers}) => {
  const from = at;
  at += Math.max(0, ...layers.map(({delay, takes}) => delay + Math.max(...takes.map(({seconds}) => seconds))));
  return layers.map(layer => ({...layer, delay: layer.delay + from}));
 });
}
// The left and the right half of a sound, kept as two mono clips: one stereo sound again
function pairUp(layers, layer) {
 const side = ({takes}) => takes.every(({parts}) => parts.length === 1) ? takes[0].parts[0].pan : 0;
 const other = side(layer) && layers.find(one => side(one) === -side(layer) && one.takes.length === layer.takes.length && Math.abs(one.delay - layer.delay) < 0.05);
 if (!other) return [...layers, layer];
 const delay = Math.min(other.delay, layer.delay), join = (take, i) => ({...take, parts: [...moved(take.parts, other.delay - delay), ...moved(layer.takes[i].parts, layer.delay - delay)]});
 return layers.map(one => one === other ? {delay, takes: other.takes.map(join)} : one);
}

// ---- The codebooks (see the top of the file): each as Wwise packs it, one after the other, deflated ---------------
const CODEBOOKS = {numbers: [[38, 49], [62, 76], [213, 224], [416, 430]], data: `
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
NY9Tc1LdLmEizEEy3awMXM1TRx6NWvxX`};

module.exports = {readWem, decodeWem, writeWav, toStereo, combine, hashOf, readObjects, readBank, playedBy};

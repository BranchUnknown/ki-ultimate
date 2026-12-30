'use strict';
// Writes FLAC, sound files without loss at a bit less than half the size of a WAV; every browser's decodeAudioData reads them.
// Only the simple part of the format (RFC 9639): fixed predictors, one Rice parameter for a block, left/side or mid/side for
// two channels. The better predictors would save 2 % more and take much longer.
const BLOCK = 4096;

const table = (bits, polynomial) => Uint16Array.from({length: 256}, (_, byte) => {
 let crc = byte << bits - 8;
 for (let i = 0; i < 8; i++) crc = crc & 1 << bits - 1 ? crc << 1 ^ polynomial : crc << 1;
 return crc & (1 << bits) - 1;
});
const CRC8 = table(8, 0x07), CRC16 = table(16, 0x8005);

// Bits into bytes, highest bit first. "ensure" makes room for a frame.
class Bits {
 constructor() { this.bytes = Buffer.alloc(1 << 16); this.at = 0; this.held = 0; this.count = 0; }
 ensure(more) { if (this.at + more > this.bytes.length) { const bytes = Buffer.alloc(Math.max(this.bytes.length * 2, this.at + more)); this.bytes.copy(bytes, 0, 0, this.at); this.bytes = bytes; } }
 put(value, bits) {   // up to 24 bits
  this.held = this.held << bits | value & (1 << bits) - 1; this.count += bits;
  while (this.count >= 8) { this.count -= 8; this.bytes[this.at++] = this.held >>> this.count; }
  this.held &= (1 << this.count) - 1;
 }
 zeros(n) { for (; n > 16; n -= 16) this.put(0, 16); this.put(0, n); }
 align() { if (this.count) this.put(0, 8 - this.count); }
}

// The predictor that leaves the least of a channel: {order, rest, sum}. What an order leaves is the difference of what the one before it left.
function predict(samples, scratch) {
 const n = samples.length;
 let best = {order: 0, sum: Infinity}, now = samples;
 for (let order = 0; order <= Math.min(4, n - 1); order++) {
  const next = scratch[order];
  let sum = 0;
  if (order) for (let i = n - 1; i >= order; i--) next[i] = now[i] - now[i - 1];
  else next.set(samples);
  for (let i = order; i < n; i++) sum += Math.abs(next[i]);
  if (sum < best.sum) best = {order, sum, rest: next};
  now = next;
 }
 return best;
}
// the bits a sample takes at the best parameter, about
const cost = (sum, n) => Math.max(1, Math.log2(sum / n + 1) + 2);

function writeChannel(bits, samples, {order, rest, sum}, width) {
 const n = samples.length, mean = sum / (n - order);
 if (order === 0 && samples.every(value => value === samples[0])) { bits.put(0, 8); bits.put(samples[0], width); return; }
 if (cost(sum, n) >= width) { bits.put(1 << 1, 8); for (const value of samples) bits.put(value, width); return; }
 const rice = Math.min(14, Math.max(0, Math.round(Math.log2(mean + 0.5)))), low = (1 << rice) - 1;
 bits.put(8 + order << 1, 8);
 for (let i = 0; i < order; i++) bits.put(samples[i], width);
 bits.put(0, 6); bits.put(rice, 4);
 for (let i = order; i < n; i++) {
  const value = rest[i] < 0 ? -2 * rest[i] - 1 : 2 * rest[i], over = value >>> rice;
  if (over + 1 + rice <= 24) bits.put(1 << rice | value & low, over + 1 + rice);
  else { bits.zeros(over); bits.put(1, 1); bits.put(value & low, rice); }
 }
}
function utf8(number) { return number < 0x80 ? [number] : number < 0x800 ? [0xC0 | number >> 6, 0x80 | number & 63] : [0xE0 | number >> 12, 0x80 | number >> 6 & 63, 0x80 | number & 63]; }

function writeFrame(bits, channels, number, scratch) {
 const n = channels[0].length, start = bits.at;
 let list = channels, widths = [16, 16], kind = channels.length - 1, plans = channels.map((channel, i) => predict(channel, scratch[i]));
 if (channels.length === 2) {
  const [left, right] = channels, side = left.map((value, i) => value - right[i]), mid = left.map((value, i) => value + right[i] >> 1);
  const more = [predict(side, scratch[2]), predict(mid, scratch[3])], [l, r, s, m] = [...plans, ...more].map(({sum}) => cost(sum, n));
  const least = Math.min(l + r, l + s, m + s);
  if (least === l + s && s < r) { list = [left, side]; plans = [plans[0], more[0]]; kind = 8; widths = [16, 17]; }
  else if (least === m + s && least < l + r) { list = [mid, side]; plans = [more[1], more[0]]; kind = 10; widths = [16, 17]; }
 }
 bits.ensure(n * channels.length * 24 + 64);
 // (block size as 16 bits at the end of the head; the rate is in the file's head)
 for (const byte of [0xFF, 0xF8, 0x70, kind << 4 | 4 << 1, ...utf8(number), n - 1 >> 8, n - 1 & 255]) bits.put(byte, 8);
 let crc = 0;
 for (let i = start; i < bits.at; i++) crc = CRC8[crc ^ bits.bytes[i]];
 bits.put(crc, 8);
 list.forEach((samples, i) => writeChannel(bits, samples, plans[i], widths[i]));
 bits.align();
 crc = 0;
 for (let i = start; i < bits.at; i++) crc = (crc << 8 ^ CRC16[crc >> 8 ^ bits.bytes[i]]) & 0xFFFF;
 bits.put(crc, 16);
}

// {rate, channels: 1 or 2, data: Int16Array, left and right in turn} -> the file
function writeFlac({rate, channels, data}) {
 const total = data.length / channels, bits = new Bits(), scratch = Array.from({length: 4}, () => Array.from({length: 5}, () => new Int32Array(BLOCK)));
 for (const byte of Buffer.from('fLaC')) bits.put(byte, 8);
 bits.put(0x80, 8); bits.put(34, 24);
 bits.put(BLOCK, 16); bits.put(BLOCK, 16); bits.put(0, 24); bits.put(0, 24);
 bits.put(rate, 20); bits.put(channels - 1, 3); bits.put(15, 5); bits.put(0, 4); bits.put(total >>> 16, 16); bits.put(total, 16);
 for (let i = 0; i < 16; i++) bits.put(0, 8);   // (no checksum of the whole)
 for (let at = 0, number = 0; at < total; at += BLOCK, number++) {
  const n = Math.min(BLOCK, total - at), split = Array.from({length: channels}, (_, c) => { const own = new Int32Array(n); for (let i = 0; i < n; i++) own[i] = data[(at + i) * channels + c]; return own; });
  writeFrame(bits, split, number, n === BLOCK ? scratch : scratch.map(list => list.map(own => own.subarray(0, n))));
 }
 return Buffer.from(bits.bytes.subarray(0, bits.at));
}

module.exports = {writeFlac};

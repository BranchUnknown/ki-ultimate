// Run the boot ROM's unpacker (MIPS-aware Huffman/MTF coder at $BFC006A8) and dump each block it writes.
//   node tools/unpack.js rom outprefix      -> outprefix.bin (block 1 at $88000000 onward, as loaded) + block list
const fs = require('fs'); const { Mips } = require('./mips.js');
const rom = new Uint8Array(fs.readFileSync(process.argv[2])), pre = process.argv[3];
const m = new Mips(); const ram = new Uint8Array(0x80000), ram2 = new Uint8Array(0x800000);
m.map(0x1FC00000, rom, true); m.map(0, ram); m.map(0x08000000, ram2);
const blocks = [];
// the per-block loop tests the size with `beqz $t2` right after reading size/dest (offset differs per ROM)
let BQ = -1; for (let o = 0x600; o < 0x900; o += 4) if ((rom[o + 3] << 8 | rom[o + 2]) === 0x1140) { BQ = 0x1FC00000 + o; break; }
while (!m.halt) {
  if ((m.pc & 0x1FFFFFFF) === BQ) blocks.push({ dest: Number(m.r[7] & 0xFFFFFFFFn), size: Number(m.r[10] & 0xFFFFFFFFn) });
  m.step();
  const p = m.pc & 0x1FFFFFFF; if (m.pc >= 0x80000000 && p >= 0x08000000 && p < 0x08800000) break;
  if (m.steps > 5e8) m.halt = 'too long';
}
console.log('halt', m.halt, 'entry', m.pc.toString(16), 'steps', m.steps);
let hi = 0; for (const b of blocks) { console.log('  block dest', b.dest.toString(16), 'size', b.size.toString(16)); if ((b.dest & 0x1FFFFFFF) >= 0x08000000) hi = Math.max(hi, (b.dest & 0x1FFFFFFF) + b.size); }
fs.writeFileSync(pre + '.bin', ram2.slice(0, hi - 0x08000000));
fs.writeFileSync(pre + '.blocks.json', JSON.stringify(blocks.map(b => ({ dest: '0x' + b.dest.toString(16), size: b.size }))));

#!/usr/bin/env python3
"""Killer Instinct (arcade, KI1 v1.5d) art extractor: fighter sprites straight from the hard-disk image.

Disk layout (found by tracing the game, see docs/art.md):
  palette bank   LBA 2730, 266 sectors, loaded at boot to $88090100; palette p = 128 x u16 xRGB1555 at p*256
                 (fighter costume palette = 6*(type-1) + costume + 1, table $8800265C; 0 is not a palette)
  fighter blocks table $8800D86C (12 bytes per type-1: lba, sectors, extra) -> loaded to $880B1400 / $88331000
  block          a sequence of animation chunks: u16 anim id, u16 frame count, u32 chunk size,
                 count x u32 frame offset (from the chunk start)
  frame          s16 x, s16 y (origin), u16 w, u16 h, then h rows stored bottom to top
  opaque rows    [row length incl. this byte] then segments [flags, skip, count, count pixel bytes]
                 pixel byte = byte offset into the palette (even), skip = transparent pixels before the segment
                 flags bits 1-2: blend one pixel left of the segment with the first pixel colour (1=25% 2=50% 3=75%)
                 flags bits 3-4 (>>3 & 3): same one pixel right of the segment with the last colour
                 (blitter $880107A8, row renderer $88010DC4, blend functions table $880356A4)
  additive rows  (draw mode $60, renderer $8801187C): [row length][skip] then run bytes (colour<<3 | n-1):
                 n pixels of ramp colour 0..31 ADDED (saturating) to the screen; a 0 byte is followed by a new skip.
                 Ramps: 14 x 32 colours, pointers at $88034714, chosen by actor +8E (set by the scripts per move).
usage: artdump.py [types...] [--costume N] [--out DIR]
outputs per frame: aAAA_fFFF.png (RGBA; additive frames coloured with ramp 0), aAAA_fFFF.add.png (additive
intensity map, value = colour*8) ; xaAAA_... for the block's second section ; meta.json ; ramps.json/png
"""
import sys, os, struct, json, zlib

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '..')
# KI2 (pass "kinst2"): same block / frame formats; fighter table $880162D0, palette bank LBA 400 (palette p at
# p*256, costume palette 6*(type-1)+costume+1 - Jago 1.., Maya 55..), additive ramps $88030DCC (19 ramps)
GAME = 'kinst2' if 'kinst2' in sys.argv else 'kinst'
if GAME in sys.argv: sys.argv.remove(GAME)
DISK = os.path.join(ROOT, 'disk', GAME + '.raw')
PROG = os.path.join(ROOT, 'out', {'kinst': 'kinst_l15d.bin', 'kinst2': 'kinst2_l14.bin'}[GAME])
NAMES = {'kinst': ['?', 'jago', 'tjcombo', 'spinal', 'thunder', 'glacius', 'fulgore', 'cinder', 'sabrewulf', 'orchid', 'riptor', 'eyedol'],
         'kinst2': ['?', 'jago', 'combo', 'spinal', 'tusk', 'glacius', 'fulgore', 'kimwu', 'sabrewulf', 'orchid', 'maya', 'gargos']}[GAME]
FIGHTERS = {'kinst': 0x8800D86C, 'kinst2': 0x880162D0}[GAME]
B = 0x88000000
PNG_SIG = bytes([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])

def _chunk(t, d):
    return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xFFFFFFFF)

def png(path, w, h, rgba):
    raw = b''.join(b'\0' + bytes(rgba[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    with open(path, 'wb') as f:
        f.write(PNG_SIG + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) +
                _chunk(b'IDAT', zlib.compress(raw, 9)) + _chunk(b'IEND', b''))

def gray(path, w, h, data):
    raw = b''.join(b'\0' + bytes(data[y * w:(y + 1) * w]) for y in range(h))
    with open(path, 'wb') as f:
        f.write(PNG_SIG + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 0, 0, 0, 0)) +
                _chunk(b'IDAT', zlib.compress(raw, 9)) + _chunk(b'IEND', b''))

class Disk:
    def __init__(self, path): self.f = open(path, 'rb')
    def read(self, lba, n): self.f.seek(lba * 512); return self.f.read(n * 512)

prog = open(PROG, 'rb').read()
def pw(a): return struct.unpack_from('<I', prog, a - B)[0]
disk = Disk(DISK)
PALBANK = disk.read(2730, 266) if GAME == 'kinst' else disk.read(400, 485)   # KI2 boot loads 485 sectors to $88090100

def rgb555(v):
    r, g, b = (v >> 10) & 31, (v >> 5) & 31, v & 31
    r, b = b, r                                  # both games store xBGR 1555 (red in the low bits; checked against MAME)
    return ((r << 3) | (r >> 2), (g << 3) | (g >> 2), (b << 3) | (b >> 2))

def palette(p):
    return [rgb555(struct.unpack_from('<H', PALBANK, p * 256 + 2 * i)[0]) for i in range(128)]

OPAQUE_ONLY = False          # --opaque-only: skip additive frames (costume runs; they do not use the costume)
RAMP_TABLE = {'kinst': 0x88034714, 'kinst2': 0x88030DCC}[GAME]
def ramp(i, pre=16):
    """additive ramp i: `pre` colours before the pointer (used while fading) then the 32 ramp colours"""
    p = pw(RAMP_TABLE + 4 * i) - 2 * pre
    return [rgb555(struct.unpack_from('<H', prog, p - B + 2 * k)[0]) for k in range(32 + pre)]
RAMPS = [ramp(i) for i in range({'kinst': 14, 'kinst2': 19}[GAME])]

def default_ramp(t):
    """the ramp a character's scripts select most often (SET_FIELD8 +8E), for colouring previews"""
    import collections, re
    f = os.path.join(ROOT, 'out', GAME, 'scripts_%d.txt' % t)
    if not os.path.exists(f): return 0
    c = collections.Counter(int(m.group(1)) for m in re.finditer(r'SET_FIELD(?:8|16)\s+142 (\d+)', open(f).read()))
    return c.most_common(1)[0][0] if c else 0

def costume_palette(t, c):
    if GAME == 'kinst2': return 6 * (t - 1) + c + 1
    return prog[0x8800265C + ((t - 1) * 8 + c) * 2 - B + 1]

MAXW, MAXH = 400, 320          # no real frame is larger; frame tables have trailing entries that point at other data

def decode_frame(blk, off, pal):
    x, y, w, h = struct.unpack_from('<hhHH', blk, off)
    if not (1 <= w <= MAXW and 1 <= h <= MAXH): raise ValueError('not a frame (%dx%d)' % (w, h))
    W = w + 2                                   # one extra pixel each side for the edge blends
    img = bytearray(W * h * 4); idx = bytearray(W * h); alpha = bytearray(W * h)
    p = off + 8
    def put(px, py, ci, a):
        if 0 <= px < W:
            o = (h - 1 - py) * W + px           # rows are stored bottom-up (origin at the feet)
            idx[o] = ci; alpha[o] = a
    for row in range(h):
        end = p + blk[p]; q = p + 1; cx = 1
        if end > len(blk) or blk[p] == 0: raise ValueError('bad row at %X' % p)
        while q < end:
            if q + 3 > end: raise ValueError('bad segment at %X' % q)
            fl, skip, n = blk[q], blk[q + 1], blk[q + 2]
            cx += skip
            if q + 3 + n > end: raise ValueError('segment crosses row boundary at %X' % q)
            if cx < 1 or cx + n > w + 1: raise ValueError('opaque run outside frame at %X' % q)
            pix = blk[q + 3:q + 3 + n]
            if any(v & 1 for v in pix): raise ValueError('unaligned palette pixel at %X' % q)
            if n:
                lb, rb = (fl >> 1) & 3, (fl >> 3) & 3
                if lb: put(cx - 1, row, pix[0] >> 1, lb)
                for i, v in enumerate(pix): put(cx + i, row, v >> 1, 4)
                if rb: put(cx + n, row, pix[-1] >> 1, rb)
            cx += n; q += 3 + n
        p = end
    for o in range(W * h):
        if alpha[o]:
            r, g, b = pal[idx[o]]
            img[o * 4:o * 4 + 4] = bytes((r, g, b, (alpha[o] * 255) // 4))
    return {'x': x, 'y': y, 'w': W, 'h': h}, img

def decode_additive(blk, off, rp=0):
    x, y, w, h = struct.unpack_from('<hhHH', blk, off)
    if not (1 <= w <= MAXW and 1 <= h <= MAXH): raise ValueError('not a frame (%dx%d)' % (w, h))
    img = bytearray(w * h * 4); imap = bytearray(w * h); p = off + 8
    for row in range(h):
        end = p + blk[p]
        if blk[p] < 1 or end > len(blk): raise ValueError('bad additive row at %X' % p)
        if blk[p] == 1: p = end; continue             # empty row
        q = p + 1; cx = blk[q]; q += 1
        while q < end:
            v = blk[q]; q += 1
            if v == 0:
                if q >= end: raise ValueError('bad skip at %X' % q)
                cx += blk[q]; q += 1; continue
            n = (v & 7) + 1; ci = v >> 3; r, g, b = RAMPS[rp][16 + ci]
            for i in range(n):
                if not (0 <= cx + i < w): raise ValueError('run outside frame at %X' % q)
                o = (h - 1 - row) * w + cx + i
                img[o * 4:o * 4 + 4] = bytes((r, g, b, 255)); imap[o] = ci * 8
            cx += n
        p = end
    return {'x': x, 'y': y, 'w': w, 'h': h, 'blend': 'add'}, img, imap

def chunks(blk, stop=0):
    """walk the animation chunks of a fighter block; stop = the second set's start (the table's extra offset):
    a chunk whose size runs past it must not skip the first second-set chunks (KI1 Cinder's walk / kick glows)"""
    o = 0; out = []
    while o + 8 <= len(blk):
        aid, n, size = struct.unpack_from('<HHI', blk, o)
        if size == 0 or n == 0 or n > 400 or o + size > len(blk) or size < 8 + 4 * n:
            # not a chunk header here: scan forward on 4-byte boundaries for the next plausible one
            o2 = o + 4; found = False
            while o2 + 8 <= len(blk):
                if stop and o < stop <= o2: o = stop; found = True; break   # never scan past the second set's start
                aid, n, size = struct.unpack_from('<HHI', blk, o2)
                if 0 < n <= 400 and 8 + 4 * n <= size and o2 + size <= len(blk):
                    offs = struct.unpack_from('<%dI' % n, blk, o2 + 8)
                    if all(8 + 4 * n <= f < size for f in offs): o = o2; found = True; break
                o2 += 4
            if not found: break
            continue
        offs = struct.unpack_from('<%dI' % n, blk, o + 8)
        out.append((o, aid, list(offs), size))
        if stop and o < stop < o + size: o = stop
        else: o += size
    return out

def dump_type(t, costume, outdir):
    lba, cnt, extra = struct.unpack_from('<III', prog, FIGHTERS - B + 12 * (t - 1))
    if GAME == 'kinst2': cnt = 0x1500           # the KI2 loader ($88016194) always reads $1500 sectors
    blk = disk.read(lba, cnt)
    pal = palette(costume_palette(t, costume)); rp = default_ramp(t)
    d = os.path.join(outdir, '%02d_%s' % (t, NAMES[t])); os.makedirs(d, exist_ok=True)
    meta = {'type': t, 'name': NAMES[t], 'lba': lba, 'sectors': cnt, 'extra': extra, 'costume': costume,
            'palette': costume_palette(t, costume), 'preview_ramp': rp, 'anims': []}
    nframes = 0; bad = 0; nadd = 0; done = {}
    for (co, aid, offs, size) in chunks(blk, extra):
        sect = 'x' if extra and co >= extra else ''          # second set at the table's extra offset
        a = {'chunk': co, 'id': aid, 'section': sect or 'main', 'frames': []}
        for fi, fo in enumerate(offs):
            off = co + fo; name = '%sa%03d_f%03d.png' % (sect, aid, fi)
            # unused slots of an animation point at (or just before) the end of their chunk / the block
            if fo >= size - 16 or off >= len(blk) - 64:
                a['frames'].append({'offset': off, 'empty': True}); continue
            if off in done:                                   # frame tables repeat offsets for held poses
                a['frames'].append(dict(done[off], same_as=done[off]['file'])); continue
            try:
                info, img = decode_frame(blk, off, pal)
            except (ValueError, IndexError, struct.error) as e:
                if OPAQUE_ONLY: continue
                try:
                    info, img, imap = decode_additive(blk, off, rp); nadd += 1
                    gray(os.path.join(d, name[:-4] + '.add.png'), info['w'], info['h'], imap)
                except (ValueError, IndexError, struct.error) as e2:
                    a['frames'].append({'offset': off, 'error': '%s / %s' % (e, e2)}); bad += 1; continue
            info['offset'] = off; info['file'] = name
            if info['w'] > 0 and info['h'] > 0: png(os.path.join(d, name), info['w'], info['h'], img)
            a['frames'].append(info); done[off] = info; nframes += 1
        meta['anims'].append(a)
    meta['frames'] = nframes; meta['bad_frames'] = bad; meta['additive_frames'] = nadd
    with open(os.path.join(d, 'meta.json'), 'w') as f: json.dump(meta, f, indent=1)
    return len(meta['anims']), nframes, bad, nadd

def dump_ramps(outdir):
    os.makedirs(outdir, exist_ok=True)
    json.dump({'note': 'additive ramps: entry 16 + colour (0..31); entries 0..15 precede the ramp and are used while '
               'fading (the game starts the ramp earlier by $880861FD & $3E bytes). Pixel value in *.add.png = colour*8.',
               'ramps': [[list(c) for c in r] for r in RAMPS]}, open(os.path.join(outdir, 'ramps.json'), 'w'), indent=0)
    w, h = 48, 14; img = bytearray(w * h * 4)
    for i, r in enumerate(RAMPS):
        for k, c in enumerate(r): img[(i * w + k) * 4:(i * w + k) * 4 + 4] = bytes((*c, 255))
    png(os.path.join(outdir, 'ramps.png'), w, h, img)

if __name__ == '__main__':
    args = sys.argv[1:]; costume = 0; outdir = os.path.join(ROOT, 'out', 'art', GAME, 'fighters')
    if '--costume' in args: i = args.index('--costume'); costume = int(args[i + 1]); del args[i:i + 2]
    if '--opaque-only' in args: args.remove('--opaque-only'); OPAQUE_ONLY = True
    if '--out' in args: i = args.index('--out'); outdir = args[i + 1]; del args[i:i + 2]
    types = [int(a) for a in args] or list(range(1, 12))
    dump_ramps(outdir)
    for t in types:
        na, nf, bad, nadd = dump_type(t, costume, outdir)
        print('type %2d %-10s anims %3d unique frames %4d (additive %4d) bad %d' % (t, NAMES[t], na, nf, nadd, bad))

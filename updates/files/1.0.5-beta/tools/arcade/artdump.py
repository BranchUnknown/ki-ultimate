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
import sys, os, re, struct, json, zlib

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

def rgba_png(w, h, rgba, level=9):
    raw = b''.join(b'\0' + bytes(rgba[y * w * 4:(y + 1) * w * 4]) for y in range(h))
    return (PNG_SIG + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 6, 0, 0, 0)) +
            _chunk(b'IDAT', zlib.compress(raw, level)) + _chunk(b'IEND', b''))

def write(path, data):
    with open(path, 'wb') as f: f.write(data)

def png(path, w, h, rgba): write(path, rgba_png(w, h, rgba))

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

COLOUR = bytes((v >> 1) + 1 for v in range(256))      # pixel byte -> colour + 1
EVEN = bytes(range(0, 256, 2))
FULL = [b'\4' * n for n in range(256)]

def decode_planes(blk, off):
    """an opaque frame without its palette: info, colour + 1 per pixel (0 = transparent), coverage per pixel (quarters)"""
    x, y, w, h = struct.unpack_from('<hhHH', blk, off)
    if not (1 <= w <= MAXW and 1 <= h <= MAXH): raise ValueError('not a frame (%dx%d)' % (w, h))
    W = w + 2                                   # one extra pixel each side for the edge blends
    index = bytearray(W * h); cover = bytearray(W * h); p = off + 8
    for row in range(h):
        end = p + blk[p]; q = p + 1
        at = (h - 1 - row) * W + 1; last = at + w      # rows are stored bottom-up (origin at the feet)
        if end > len(blk) or blk[p] == 0: raise ValueError('bad row at %X' % p)
        while q < end:
            if q + 3 > end: raise ValueError('bad segment at %X' % q)
            fl = blk[q]; n = blk[q + 2]; at += blk[q + 1]; stop = q + 3 + n
            if stop > end: raise ValueError('segment crosses row boundary at %X' % q)
            if at + n > last: raise ValueError('opaque run outside frame at %X' % q)
            if n:
                pix = blk[q + 3:stop]
                if pix.translate(None, EVEN): raise ValueError('unaligned palette pixel at %X' % q)
                run = pix.translate(COLOUR); lb, rb = (fl >> 1) & 3, (fl >> 3) & 3
                if lb: index[at - 1] = run[0]; cover[at - 1] = lb
                index[at:at + n] = run; cover[at:at + n] = FULL[n]
                if rb: index[at + n] = run[-1]; cover[at + n] = rb
            at += n; q = stop
        p = end
    return {'x': x, 'y': y, 'w': W, 'h': h}, index, cover

ALPHA = bytes(min(a, 4) * 255 // 4 for a in range(256))
def paint(index, cover, pal):
    """the RGBA pixels of decode_planes' output under a palette"""
    img = bytearray(len(index) * 4); img[3::4] = cover.translate(ALPHA)
    for k in range(3): img[k::4] = index.translate(bytes([0] + [c[k] for c in pal]).ljust(256, b'\0'))
    return img

def planes_rgba(r, g, b, a):
    img = bytearray(len(a) * 4); img[0::4] = r; img[1::4] = g; img[2::4] = b; img[3::4] = a
    return img

# the KI2 stream textures: R = colour * 2, G = coverage, A = 255, so a texture upload cannot corrupt edge colours
CODE = bytes([0] + [i * 2 for i in range(128)]).ljust(256, b'\0'); SHOWN = bytes(255 if i else 0 for i in range(256))
def index_rgba(index, cover): return planes_rgba(index.translate(CODE), cover.translate(ALPHA), bytes(len(index)), b'\xff' * len(index))
def glow_index_rgba(indices): return planes_rgba(bytes(indices), bytes(len(indices)), bytes(len(indices)), bytes(indices).translate(SHOWN))
def paint_all(index, cover, pal):
    """paint(), with the palette's colour 0 instead of black under the transparent pixels"""
    return planes_rgba(*(index.translate(bytes([pal[0][k]] + [c[k] for c in pal]).ljust(256, b'\0')) for k in range(3)), cover.translate(ALPHA))

def decode_frame(blk, off, pal):
    info, index, cover = decode_planes(blk, off)
    return info, paint(index, cover, pal)

EDGE = re.compile(b'[\1-\3]')
def frame_pngs(blk, off, pals):
    """decode_frame as finished PNG files, one per palette: (info, [bytes]). The pixels are the same under every palette, so
    they are decoded and compressed once, as an indexed PNG; the files differ only in the palette chunk. Its colours: 0
    transparent, 1-128 the palette, then one per (colour, coverage) of the blended edge pixels. A frame with more edge
    colours than 8 bits hold uses only the pairs it draws, or full-colour PNGs when those do not fit either."""
    info, index, cover = decode_planes(blk, off); w, h = info['w'], info['h']
    edges = {}; codes = bytearray(index)
    for m in EDGE.finditer(cover):
        o = m.start(); codes[o] = edges.setdefault((index[o], cover[o]), 129 + len(edges)) & 255
    if len(edges) <= 127: colours = [(0, 0)] + [(c, 4) for c in range(1, 129)] + list(edges)
    else:
        colours = sorted(set(zip(index, cover)))
        if len(colours) > 256: return info, [rgba_png(w, h, paint(index, cover, pal), 6) for pal in pals]
        code = {pair: i for i, pair in enumerate(colours)}; codes = bytes(map(code.__getitem__, zip(index, cover)))
    raw = b''.join(b'\0' + codes[y * w:(y + 1) * w] for y in range(h))
    head = PNG_SIG + _chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 3, 0, 0, 0))
    tail = _chunk(b'tRNS', bytes(ALPHA[a] for _, a in colours)) + _chunk(b'IDAT', zlib.compress(raw, 9)) + _chunk(b'IEND', b'')
    return info, [head + _chunk(b'PLTE', b''.join(bytes(pal[c - 1]) if c else b'\0\0\0' for c, _ in colours)) + tail for pal in pals]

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

def write_bundle(folder, images):
    """textures.kipack, as tools/build-texture-packs.py makes it: 'KITP', the index {file: [offset, size, type]}, the PNGs"""
    entries = {}; offset = 0
    for name in sorted(images): entries[name] = [offset, len(images[name]), 'image/png']; offset += len(images[name])
    header = json.dumps(entries, separators=(',', ':')).encode(); path = os.path.join(folder, 'textures.kipack')
    write(path + '.tmp', b'KITP' + struct.pack('<I', len(header)) + header + b''.join(images[name] for name in sorted(images)))
    os.replace(path + '.tmp', path)

def dump_costumes(t, targets):
    """one fighter in several costumes: targets = [(costume, folder, opaque only)]. The block is decoded once; returns
    (animations, frames, bad, additive) for each target"""
    lba, cnt, extra = struct.unpack_from('<III', prog, FIGHTERS - B + 12 * (t - 1))
    if GAME == 'kinst2': cnt = 0x1500           # the KI2 loader ($88016194) always reads $1500 sectors
    blk = disk.read(lba, cnt)
    pals = [palette(costume_palette(t, costume)) for costume, _, _ in targets]; rp = default_ramp(t)
    dirs = [os.path.join(outdir, '%02d_%s' % (t, NAMES[t])) for _, outdir, _ in targets]
    for d in dirs: os.makedirs(d, exist_ok=True)
    metas = [{'type': t, 'name': NAMES[t], 'lba': lba, 'sectors': cnt, 'extra': extra, 'costume': costume,
              'palette': costume_palette(t, costume), 'preview_ramp': rp, 'anims': [], 'frames': 0, 'bad_frames': 0,
              'additive_frames': 0} for costume, _, _ in targets]
    everyone = range(len(targets)); glowing = [i for i in everyone if not targets[i][2]]; done = {}; bundles = [{} for _ in targets]
    for (co, aid, offs, size) in chunks(blk, extra):
        sect = 'x' if extra and co >= extra else ''          # second set at the table's extra offset
        lists = [[] for _ in targets]
        for fi, fo in enumerate(offs):
            off = co + fo; name = '%sa%03d_f%03d.png' % (sect, aid, fi)
            # unused slots of an animation point at (or just before) the end of their chunk / the block
            if fo >= size - 16 or off >= len(blk) - 64:
                for frames in lists: frames.append({'offset': off, 'empty': True})
                continue
            if off in done:                                   # frame tables repeat offsets for held poses
                info, who = done[off]
                for i in who: lists[i].append(dict(info, same_as=info['file']))
                continue
            who = everyone
            try:
                info, images = frame_pngs(blk, off, pals)
            except (ValueError, IndexError, struct.error) as e:
                who = glowing                                 # glow frames: only the folders that are not opaque-only
                if not who: continue
                try:
                    info, img, imap = decode_additive(blk, off, rp); images = [rgba_png(info['w'], info['h'], img)] * len(targets)
                    for i in who: gray(os.path.join(dirs[i], name[:-4] + '.add.png'), info['w'], info['h'], imap); metas[i]['additive_frames'] += 1
                except (ValueError, IndexError, struct.error) as e2:
                    for i in who: lists[i].append({'offset': off, 'error': '%s / %s' % (e, e2)}); metas[i]['bad_frames'] += 1
                    continue
            info['offset'] = off; info['file'] = name; done[off] = info, who
            for i in who: write(os.path.join(dirs[i], name), images[i]); bundles[i][name] = images[i]; lists[i].append(info); metas[i]['frames'] += 1
        for meta, frames in zip(metas, lists): meta['anims'].append({'chunk': co, 'id': aid, 'section': sect or 'main', 'frames': frames})
    for d, meta, images in zip(dirs, metas, bundles):
        with open(os.path.join(d, 'meta.json'), 'w') as f: json.dump(meta, f, indent=1)
        write_bundle(d, images)                  # last: the bundle step keeps a bundle newer than its folder's files
    return [(len(m['anims']), m['frames'], m['bad_frames'], m['additive_frames']) for m in metas]

def dump_type(t, costume, outdir): return dump_costumes(t, [(costume, outdir, OPAQUE_ONLY)])[0]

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
    if '--costume' in args: i = args.index('--costume'); costume = args[i + 1]; del args[i:i + 2]
    if '--opaque-only' in args: args.remove('--opaque-only'); OPAQUE_ONLY = True
    if '--out' in args: i = args.index('--out'); outdir = args[i + 1]; del args[i:i + 2]
    types = [int(a) for a in args] or list(range(1, 12))
    # --costume all: <out> gets costume 0 with its glow frames, <out>_c1 ... <out>_c5 the opaque frames of the others
    targets = [(c, outdir + ('_c%d' % c if c else ''), c > 0) for c in range(6)] if costume == 'all' else [(int(costume), outdir, OPAQUE_ONLY)]
    if costume != 'all' or 1 in types:                       # the installer runs one fighter per process: one of them writes the ramps
        for _, folder, _ in targets: dump_ramps(folder)
    for t in types:
        na, nf, bad, nadd = dump_costumes(t, targets)[0]
        print('type %2d %-10s anims %3d unique frames %4d (additive %4d) bad %d' % (t, NAMES[t], na, nf, nadd, bad))

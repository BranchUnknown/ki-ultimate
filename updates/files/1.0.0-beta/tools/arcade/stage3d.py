#!/usr/bin/env python3
"""Images of the special (real-time 3D) stages: KI1 stage ids 5-9, KI2 6-10.

  python tools/stage3d.py [kinst|kinst2]      -> out/art/<game>/stages3d/NN/<addr>_<w>x<h>.png + index.json

A stage block is loaded whole at a fixed address and is a graph of absolute pointers (scene, meshes, ...).
Pointer targets that hold images are recognised by their header:
  raw   u16 w, u16 h, u32 ?, w*h x u16 RGB555 (little endian)            textures (64x64, 320x51, ...),
                                                                          sky panoramas (964x320)
  rle   u16 w, u16 h, runs [n][colour hi][colour lo] = n+1 pixels of RGB555 (big endian), exactly w*h
                                                                          animated sky frames (320x120)
Everything else in the block is reported as non-image regions (scene graph / geometry).
"""
import os, sys, struct, json, zlib
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
G = sys.argv[1] if len(sys.argv) > 1 else 'kinst'
PROG = {'kinst': 'out/kinst_l15d.bin', 'kinst2': 'out/kinst2_l14.bin'}[G]
DISK = {'kinst': 'disk/kinst.raw', 'kinst2': 'disk/kinst2.raw'}[G]
STAGE_TBL = {'kinst': 0x8800E22C, 'kinst2': None}[G]
SPECIAL = {'kinst': range(5, 10), 'kinst2': range(5, 10)}[G]
B = 0x88000000
prog = open(os.path.join(ROOT, PROG), 'rb').read()
disk = open(os.path.join(ROOT, DISK), 'rb')

def png(path, w, h, rgb):
    raw = b''.join(b'\0' + bytes(rgb[y * w * 3:(y + 1) * w * 3]) for y in range(h))
    ch = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + ch(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) +
                           ch(b'IDAT', zlib.compress(raw, 9)) + ch(b'IEND', b''))

def c555(v):
    r, g, b = (v >> 10 & 31) * 255 // 31, (v >> 5 & 31) * 255 // 31, (v & 31) * 255 // 31
    return (b, g, r)                                      # both games are xBGR (checked against MAME)

def as_raw(blk, o):
    """u16 w, u16 h, u32 0, then w*h RGB555 (the image may run over pointers into its own pixels)"""
    w, h, z = struct.unpack_from('<HHI', blk, o)
    if z != 0 or not (4 <= w <= 2048 and 1 <= h <= 1024) or o + 8 + 2 * w * h > len(blk): return None
    px = struct.unpack_from('<%dH' % (w * h), blk, o + 8)
    return w, h, [c for v in px for c in c555(v)], 8 + 2 * w * h

def as_rle(blk, o, room):
    w, h = struct.unpack_from('<HH', blk, o)
    if not (4 <= w <= 2048 and 1 <= h <= 1024): return None
    p, out, n = o + 4, [], w * h
    while len(out) < 3 * n:
        if p + 3 > len(blk): return None
        k = blk[p] + 1; c = c555(blk[p + 1] << 8 | blk[p + 2]); p += 3
        if len(out) // 3 + k > n:
            if len(out) // 3 + k > n + 256: return None
            k = n - len(out) // 3                  # the last run may overshoot the image (KI2 asset 24)
        out.extend(c * k)
    if p - o < room - 64: return None          # must use (about) the whole region
    return w, h, out, p - o

def as_chunk(blk, o, pal, d, load):
    """fighter-format animation chunk: u16 id, u16 n, u32 size, n x u32 frame offset; frames as fighters"""
    import artdump as A
    aid, n, size = struct.unpack_from('<HHI', blk, o)
    if not (0 < n <= 400 and 8 + 4 * n <= size and o + size <= len(blk)): return None
    offs = struct.unpack_from('<%dI' % n, blk, o + 8)
    if not all(8 + 4 * n <= f <= size for f in offs): return None
    frames, done = [], {}
    for i, f in enumerate(offs):
        if f >= size - 16: frames.append({'empty': True}); continue
        if f in done: frames.append(dict(done[f])); continue
        try:
            info, img = A.decode_frame(blk, o + f, pal)
        except (ValueError, IndexError, struct.error) as e:
            frames.append({'error': str(e)}); continue
        name = '%08X_a%03d_f%03d.png' % (load + o, aid, i)
        A.png(os.path.join(d, name), info['w'], info['h'], img); info['file'] = name
        frames.append(info); done[f] = info
    return {'addr': '%08X' % (load + o), 'anim': aid, 'frames': frames}, size

def stage_entry(s):
    if G == 'kinst':
        load, lba, cnt, _ = struct.unpack_from('<4I', prog, STAGE_TBL - B + 16 * s); return load, lba, cnt
    # KI2 table $88016A48: u32 LBA, u32 sectors, u32 LBA2, u32 flags; every stage block is loaded at
    # $88618000 (found in RAM in a fight state), at most $EE0 sectors (up to the variables at $887F4000)
    lba, cnt = struct.unpack_from('<2I', prog, 0x88016A48 - B + 16 * s)
    return 0x88618000, lba, min(cnt, 0xEE0)

def dump(s, load, lba, cnt, outdir):
    disk.seek(lba * 512); blk = disk.read(cnt * 512)
    N = len(blk) // 4; ws = struct.unpack_from('<%dI' % N, blk, 0)
    ptr = sorted(set(w - load for w in ws if load <= w < load + len(blk)) | {0})
    d = os.path.join(outdir, '%02d' % s); os.makedirs(d, exist_ok=True)
    idx = {'stage': s, 'load': '%08X' % load, 'lba': lba, 'sectors': cnt, 'palettes': [], 'images': [], 'chunks': [], 'other': []}
    room = lambda i: (ptr[i + 1] if i + 1 < len(ptr) else len(blk)) - ptr[i]
    # 256-byte regions = 128-colour palettes (sprite chunks use the first one)
    pals = [ptr[i] for i in range(len(ptr)) if room(i) == 256]
    import artdump as A
    pal = [A.rgb555(struct.unpack_from('<H', blk, pals[0] + 2 * k)[0]) for k in range(128)] if pals else [(k * 2, k * 2, k * 2) for k in range(128)]
    idx['palettes'] = ['%08X' % (load + x) for x in pals]
    cur = 0
    for i, o in enumerate(ptr):
        if o < cur or room(i) < 8: continue
        r = as_raw(blk, o)
        kind = 'raw'
        if r is None: r, kind = as_rle(blk, o, room(i)), 'rle'
        if r is not None:
            w, h, rgb, ln = r; name = '%08X_%dx%d.png' % (load + o, w, h)
            png(os.path.join(d, name), w, h, rgb); cur = o + ln
            idx['images'].append({'addr': '%08X' % (load + o), 'w': w, 'h': h, 'fmt': kind, 'file': name}); continue
        c = as_chunk(blk, o, pal, d, load)
        if c is not None:
            idx['chunks'].append(c[0]); cur = o + c[1]; continue
        if o not in pals: idx['other'].append(['%08X' % (load + o), room(i)])
    json.dump(idx, open(os.path.join(d, 'index.json'), 'w'), indent=1)
    big = sum(r for _, r in idx['other'])
    nf = sum(1 for c in idx['chunks'] for f in c['frames'] if 'file' in f)
    print('stage %d: %d images (%d raw, %d rle), %d sprite chunks (%d frames), %d palettes, %d other regions (%d bytes)' % (
        s, len(idx['images']), sum(i['fmt'] == 'raw' for i in idx['images']), sum(i['fmt'] == 'rle' for i in idx['images']),
        len(idx['chunks']), nf, len(pals), len(idx['other']), big))

if __name__ == '__main__':
    outdir = os.path.join(ROOT, 'out', 'art', G, 'stages3d')
    for s in SPECIAL:
        load, lba, cnt = stage_entry(s)
        dump(s, load, lba, cnt, outdir)

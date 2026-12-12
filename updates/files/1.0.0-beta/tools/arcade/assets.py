#!/usr/bin/env python3
"""Asset blocks with an offset table (HUD, fonts, portraits, screens) -> PNGs.

  python tools/assets.py [kinst|kinst2] [lba sectors] [--name NAME]   -> out/art/<game>/assets/<NAME>/

Block layout (KI1 LBA 110000, 4510 sectors, loaded at boot to $885A0000): u32 offsets from the block start,
ended by $FFFFFFFF (the loader adds the load address); the program uses them as $885A0000 + 4*i. Assets:
  raw image   u16 w, u16 h, u32 0, w*h RGB555                      portraits 44x46, HUD 320x35, ...
  rle image   u16 w, u16 h, runs [n][colour hi][colour lo] (n+1)   full screens 320x240
  palette     256 bytes (128 colours) - used by the sprite chunks that follow it
  sprite chunk (fighter format: u16 id, u16 n, u32 size, n x offset)   fonts, digits, HUD pieces
  'cmp?' font (big endian): u32 size, 'cmp_'/'cmp2'/'cmp3'/'cmp4', u32 n, n x u32 glyph offset (from +$C);
              glyph: s16 w, s16 h, rows ended by $FF: 0 = skip a pixel, 1..8 = one pixel of that intensity
              (8 solid, less = anti-aliased edge), -n then v = n pixels of intensity v (renderer $880227B8 draws
              the caller's colour with a darkened drop shadow 1 line down, 3 pixels right). -> grey alpha PNGs
  'bix2' image bank (big endian): u32 size, 'bix2', u32 n, n x u32 offset, each a raw image
"""
import os, sys, struct, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
G = 'kinst2' if 'kinst2' in sys.argv else 'kinst'
if G in sys.argv: sys.argv.remove(G)
REST = sys.argv[1:]
sys.argv = [sys.argv[0], G]                     # stage3d / artdump read the game from argv at import
import stage3d as S
import artdump as A
sys.argv = [sys.argv[0]] + REST

# KI1 character-select model chunks (anim id -> fighter type), matched by palette-index usage against the
# fighters' own frames and checked by eye
SELECT_MODEL = {11: 1, 12: 7, 13: 3, 14: 6, 15: 10, 16: 8, 17: 9, 18: 5, 19: 4, 20: 2, 21: 11}

def kifont(blk, o, room, d=None, idx=0):
    """KI2 bitmap font: u32 offsets (the first = 4 * glyph count), glyph: u8 w, u8 h, u8 dx, u8 dy, w*h
    intensities 0..4 (anti-aliased). Returns False if the data does not fit, else the PNG names written."""
    n4 = struct.unpack_from('<I', blk, o)[0]
    if n4 % 4 or not 8 <= n4 <= 1024: return False
    offs = struct.unpack_from('<%dI' % (n4 // 4), blk, o)
    if any(not (n4 <= x < room) for x in offs) or list(offs) != sorted(offs): return False
    for k, x in enumerate(offs):
        w, h = blk[o + x], blk[o + x + 1]
        nxt = offs[k + 1] if k + 1 < len(offs) else None
        if nxt is not None and nxt - x != 4 + w * h: return False
    if d is None: return True
    files = []
    for k, x in enumerate(offs):
        w, h = blk[o + x], blk[o + x + 1]
        px = bytes(min(255, v * 64) for v in blk[o + x + 4:o + x + 4 + w * h])
        f = '%02d_font_%02d_%dx%d.png' % (idx, k, w, h); A.gray(os.path.join(d, f), w, h, px); files.append(f)
    return files

def mask_rle(blk, o, room):
    """320x240 one-bit mask: runs [n][0][value 0/1] = n+1 pixels (KI2 boot asset 24); the last run overshoots"""
    N = 320 * 240; out = bytearray(N); p = o + 4; t = 0
    while t < N and p + 3 <= o + room:
        k = blk[p] + 1; v = blk[p + 2]
        if blk[p + 1] != 0 or v > 1: return None
        out[t:t + k] = bytes([255 * v]) * min(k, N - t); t += k; p += 3
    return bytes(out) if t >= N else None

def table(blk):
    offs = []
    for i in range(0, min(len(blk), 0x1000), 4):
        v = struct.unpack_from('<I', blk, i)[0]
        if v == 0xFFFFFFFF: break
        if not 4 <= v < len(blk): return None
        offs.append(v)
    return offs

def ki2_area():
    """KI2 assets: LBA 200000 (2 sectors) -> $880FFE00 = 256 absolute asset pointers. The pointers map
    linearly onto the disk: address $88380000 + x is LBA 200002 + x / 512 (the game loads pieces on demand,
    e.g. $88026xxx: sector = (ptr - table[0]) >> 9 + 200002; the boot loads two slices of it)"""
    base = 0x88380000
    S.disk.seek(200000 * 512); t = S.disk.read(1024)
    ptrs = [struct.unpack_from('<I', t, 4 * i)[0] for i in range(256)]
    top = max(p for p in ptrs if base <= p < 0x89000000)
    S.disk.seek(200002 * 512); mem = S.disk.read(top - base + 0x40000)
    return mem, [p - base if base <= p < base + len(mem) else None for p in ptrs]

def dump(lba, cnt, name):
    if G == 'kinst2' and lba is None:
        blk, offs = ki2_area(); lba, cnt = 200002, 0
    else:
        S.disk.seek(lba * 512); blk = S.disk.read(cnt * 512)
        offs = table(blk)
    valid = sorted(set(o for o in offs if o is not None))
    d = os.path.join(S.ROOT, 'out', 'art', G, 'assets', name); os.makedirs(d, exist_ok=True)
    idx = {'lba': lba, 'sectors': cnt, 'assets': []}
    pal = None
    for i, o in enumerate(offs):
        if o is None: idx['assets'].append({'index': i, 'kind': 'none'}); continue
        if G == 'kinst2' and lba == 200002 and o == valid[-1]:
            # the last pointer only ends the last (palette, select model) pair: entries 50-71 are 11 pairs that
            # $88027604 streams to $88340000 per character (index table $8803C53C; pair i = entries 50+2i .. 52+2i)
            idx['assets'].append({'index': i, 'offset': o, 'kind': 'end'}); continue
        nxt = [v for v in valid if v > o]; end = nxt[0] if nxt else len(blk)
        room = end - o; e = {'index': i, 'offset': o, 'size': room}
        if room == 256:
            pal = [A.rgb555(struct.unpack_from('<H', blk, o + 2 * k)[0]) for k in range(128)]
            e['kind'] = 'palette'
        elif room <= 8:
            e['kind'] = 'pad'
        elif blk[o + 4:o + 7] == b'cmp' or blk[o + 4:o + 8] == b'bix2':
            tag = blk[o + 4:o + 8].decode('latin1').rstrip(chr(0)); n = struct.unpack_from('>I', blk, o + 8)[0]
            go = struct.unpack_from('>%dI' % n, blk, o + 12)
            files = []
            for g, q in enumerate(go):
                if tag == 'bix2':
                    r = S.as_raw(blk, o + q)
                    if not r: files.append(None); continue
                    w, h, rgb, _ = r; f = '%02d_%s_%02d_%dx%d.png' % (i, tag, g, w, h); S.png(os.path.join(d, f), w, h, rgb)
                else:
                    w, h = struct.unpack_from('<hh', blk, o + q); p = o + q + 4; img = bytearray(w * h)
                    for y in range(h):
                        x = 0
                        while True:
                            b = blk[p] - 256 if blk[p] > 127 else blk[p]; p += 1
                            if b == -1: break
                            if b < 0: v = blk[p]; p += 1; n_ = -b
                            else: v, n_ = b, 1
                            for _ in range(n_):
                                if 0 <= x < w and v: img[y * w + x] = min(255, v * 32)
                                x += 1
                    f = '%02d_%s_%02d_%dx%d.png' % (i, tag, g, w, h); A.gray(os.path.join(d, f), w, h, bytes(img))
                files.append(f)
            e.update(kind='font' if tag != 'bix2' else 'image_bank', magic=tag, files=files)
        else:
            r = S.as_raw(blk, o)
            if r and r[3] <= room:
                w, h, rgb, _ = r; f = '%02d_%dx%d.png' % (i, w, h); S.png(os.path.join(d, f), w, h, rgb)
                e.update(kind='raw', w=w, h=h, file=f)
            else:
                r = S.as_rle(blk, o, room)
                if r:
                    w, h, rgb, _ = r; f = '%02d_%dx%d.png' % (i, w, h); S.png(os.path.join(d, f), w, h, rgb)
                    e.update(kind='rle', w=w, h=h, file=f)
                    if G == 'kinst2' and i == 24:      # select-screen overlay: colour 0 is see-through (the flames
                        rgba = bytearray()             # of asset 0 show there)
                        for k in range(w * h):
                            c = rgb[3 * k:3 * k + 3]; rgba += bytes(c) + bytes([0 if c == [0, 0, 0] else 255])
                        f2 = '%02d_%dx%d_alpha.png' % (i, w, h); A.png(os.path.join(d, f2), w, h, bytes(rgba)); e['file_alpha'] = f2
                else:
                    cp = pal or [(k * 2, k * 2, k * 2) for k in range(128)]
                    aid = struct.unpack_from('<H', blk, o)[0]
                    if G == 'kinst' and aid in SELECT_MODEL:  # character-select models: no palette in the block,
                        cp = A.palette(A.costume_palette(SELECT_MODEL[aid], 0))   # drawn with the fighter's costume palette
                    c = S.as_chunk(blk, o, cp, d, 0)
                    if c:
                        ch = c[0]
                        moved = {}
                        for fr in ch['frames']:            # name files by asset index (repeated frames share one)
                            if 'file' in fr:
                                old = fr['file']
                                if old not in moved:
                                    moved[old] = '%02d_%s' % (i, old.split('_', 1)[1])
                                    os.replace(os.path.join(d, old), os.path.join(d, moved[old]))
                                fr['file'] = moved[old]
                        e.update(kind='chunk', anim=ch['anim'], frames=ch['frames'], palette_known=pal is not None)
                    elif G == 'kinst2' and room in (73728, 13200):   # headerless RGB555 strips: 64 x 576 (24 x 64x24
                        w, h = (64, 576) if room == 73728 else (30, 220)   # frames), 30 x 220 (per-fighter icons)
                        px = struct.unpack_from('<%dH' % (w * h), blk, o)
                        rgb = [c for v in px for c in S.c555(v)]; f = '%02d_%dx%d.png' % (i, w, h); S.png(os.path.join(d, f), w, h, rgb)
                        e.update(kind='raw_strip', w=w, h=h, file=f)
                    elif G == 'kinst2' and room > 0x100 + 0x4B00 * 8 and (room - 0x100) % 0x4B00 < 0x200:
                        # 8-bit animation (KI2 asset 0, played by $8802C570 on the select screen): 128-colour palette
                        # (0x100 bytes), then frames of 160 x 120 bytes; a byte is the palette byte offset (colour =
                        # byte >> 1). $8802C5F8 doubles each frame to 320 x 240, averaging neighbours. 50 frames,
                        # each shown for two frames.
                        cp = [S.c555(struct.unpack_from('<H', blk, o + 2 * k)[0]) for k in range(128)]
                        n = (room - 0x100) // 0x4B00; files = []
                        for fr in range(n):
                            q = o + 0x100 + fr * 0x4B00
                            rgb = [c for b in blk[q:q + 0x4B00] for c in cp[b >> 1]]
                            f = '%02d_anim_%03d_160x120.png' % (i, fr); S.png(os.path.join(d, f), 160, 120, rgb); files.append(f)
                        e.update(kind='anim8', w=160, h=120, frames=n, files=files)
                    elif not any(blk[o:o + room]):
                        e['kind'] = 'buffer'                  # zero-filled: filled at run time or loaded later
                    elif G == 'kinst2' and room > 200 and kifont(blk, o, room):
                        files = kifont(blk, o, room, d, i); e.update(kind='font', magic='ki2-bitmap', files=files)
                    elif G == 'kinst2' and struct.unpack_from('<HH', blk, o) == (320, 240) and mask_rle(blk, o, room):
                        img = mask_rle(blk, o, room); f = '%02d_mask_320x240.png' % i; A.gray(os.path.join(d, f), 320, 240, img)
                        e.update(kind='mask', w=320, h=240, file=f)
                    else:
                        e['kind'] = 'unknown'; e['head'] = blk[o:o + 16].hex()
        idx['assets'].append(e)
    json.dump(idx, open(os.path.join(d, 'index.json'), 'w'), indent=1)
    from collections import Counter
    print(name, dict(Counter(a['kind'] for a in idx['assets'])))

if __name__ == '__main__':
    args = sys.argv[1:]; name = None
    if '--name' in args: i = args.index('--name'); name = args[i + 1]; del args[i:i + 2]
    lba, cnt = (int(args[0]), int(args[1])) if len(args) >= 2 else ((110000, 4510) if G == 'kinst' else (None, None))
    dump(lba, cnt, name or ('lba%d' % lba))

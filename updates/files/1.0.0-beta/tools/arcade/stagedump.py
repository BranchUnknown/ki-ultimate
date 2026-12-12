#!/usr/bin/env python3
"""KI1 stage backgrounds from the hard disk (renderer $88031004 / $8803108C).

Stage table $8800E22C, 16 bytes per stage id ($88086238): u32 load address, u32 LBA, u32 sectors, u8.
Stage block (relocated at load by $88030FE0, 122 words):
  (all header words are self-relative offsets)
  +0 u32 codebook offset (direct-colour RGB555 image, 320 pixels wide, in pages of 320x240 = $25800 bytes)
  +4 u32 frame count?   +8 u32 offsets of the background frames (one per camera position)
Frame: s16 a, s16 codebook page, then 80 x 60 block codes of 18 bits (32-bit LE words read MSB first);
       code = pixel index into the codebook page: the 4x4 block at that position is copied to the screen.
usage: stagedump.py [kinst2] [stage ids...] [--every N]
"""
import sys, os, struct
from PIL import Image
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..')
G = 'kinst2' if 'kinst2' in sys.argv else 'kinst'
if G in sys.argv: sys.argv.remove(G)
prog = open(os.path.join(ROOT, 'out', {'kinst': 'kinst_l15d.bin', 'kinst2': 'kinst2_l14.bin'}[G]), 'rb').read(); B = 0x88000000
disk = open(os.path.join(ROOT, 'disk', G + '.raw'), 'rb')

def stage_entry(i):
    if G == 'kinst2':                       # KI2 table $88016A48: u32 LBA, u32 sectors, u32 LBA2, u32 flags
        lba, cnt = struct.unpack_from('<II', prog, 0x88016A48 - B + 16 * i); return 0, lba, cnt
    dst, lba, cnt = struct.unpack_from('<III', prog, 0x8800E22C - B + 16 * i)
    return dst, lba, cnt

def load(i):
    dst, lba, cnt = stage_entry(i)
    disk.seek(lba * 512); return disk.read(cnt * 512)

def rgb555_to_rgb(a):
    a = a.astype(np.uint32)
    b, g, r = (a >> 10) & 31, (a >> 5) & 31, a & 31     # xBGR (checked against MAME)
    return np.dstack([(r << 3) | (r >> 2), (g << 3) | (g >> 2), (b << 3) | (b >> 2)]).astype(np.uint8)

def frames(blk):
    # the header words are self-relative: the loader ($88030FE0) adds each word's own address
    cb = struct.unpack_from('<I', blk, 0)[0]
    offs = []
    k = 2
    while k < 122:
        v = struct.unpack_from('<I', blk, 4 * k)[0] + 4 * k
        if not (8 <= v < len(blk)): break
        offs.append(v); k += 1
    return cb, offs

def decode(blk, cb, off):
    a, page = struct.unpack_from('<hh', blk, off)
    base = cb + page * 0x25800
    raw = np.frombuffer(blk, dtype='<u4', count=2701, offset=off + 4).astype(np.uint64)   # 10800 bytes + 1 word
    bits = np.arange(80 * 60, dtype=np.uint64) * 18
    wi = (bits // 32).astype(np.int64); sh = bits % 32
    pair = (raw[wi] << np.uint64(32)) | raw[wi + 1]
    codes = ((pair >> (np.uint64(64 - 18) - sh)) & np.uint64(0x3FFFF)).astype(np.int64)
    cbimg = np.frombuffer(blk, dtype='<u2', count=(len(blk) - base) // 2, offset=base)
    rr, cc = np.meshgrid(np.arange(4), np.arange(4), indexing='ij')
    idx = codes[:, None, None] + rr[None] * 320 + cc[None]            # 4800 x 4 x 4 codebook pixel indices
    idx = np.clip(idx, 0, len(cbimg) - 1)
    blocks = cbimg[idx].reshape(60, 80, 4, 4).transpose(0, 2, 1, 3).reshape(240, 320)
    return rgb555_to_rgb(blocks), a, page

def valid_frames(blk, cb, offs):
    """real background frames: header page 0..7 and the 10800 code bytes inside the block"""
    out = []
    for k, o in enumerate(offs):
        a, page = struct.unpack_from('<hh', blk, o)
        if a == 0 and 0 <= page < 8 and o > cb and o + 4 + 10804 <= len(blk) and cb + page * 0x25800 < len(blk): out.append((k, o))
    return out

if __name__ == '__main__':
    args = sys.argv[1:]; every = 1
    if '--every' in args: i = args.index('--every'); every = int(args[i + 1]); del args[i:i + 2]
    ids = [int(x) for x in args] or ([0, 1, 3, 4, 10, 11, 12, 15] if G == 'kinst2' else [0, 1, 2, 3, 4, 10, 11, 12, 13, 14, 15])
    for sid in ids:
        blk = load(sid); cb, offs = frames(blk)
        d = os.path.join(ROOT, 'out', 'art', G, 'stages', '%02d' % sid); os.makedirs(d, exist_ok=True)
        print('stage', sid, 'codebook', hex(cb), 'frames', len(offs))
        vf = valid_frames(blk, cb, offs)
        for k, o in vf[::every]:
            img, a, page = decode(blk, cb, o)
            Image.fromarray(img).save(os.path.join(d, 'bg_%03d.png' % k))
        print('   valid frames', len(vf))

#!/usr/bin/env python3
"""Geometry of the KI1 real-time 3D stages (ids 6-9) -> Wavefront OBJ.

  python tools/stage3dobj.py [stage ...]     -> out/art/kinst/stages3d/NN/scene.obj + scene.mtl

Scene block (loaded at $88610000, absolute pointers):
  +2C   vertex array: u32 n, n x (f32 x, y, z)
  BSP   node  (24 bytes): u32 0, s32 a, s32 b, s32 d, front, back       axis-aligned split planes
        leaf  u32 1, u32 0, u32 0, u32 n, n x group
        group f32 nx, ny, nz, d (plane), u32 k, k x polygon
  polygon kind 0 (48 bytes): u32 0, u32 colour (RGB555), u32 0, u32 0, 4 x vertex index, ...   flat
          kind 2 (60 bytes): u32 2, u32 texture, u32 flags, 4 x vertex index, 4 x 0, 4 x shade
          kind 1 (80 bytes): u32 1, u32 texture, u32 flags, 4 x vertex index, 4 x 0, 9 words (shade, ...)
  Block layout (all four stages): +$A000 sky frames, +$A020 sprite chunks, +$A040 animated object frames,
  +$A100 four cloud strips, +$A180 sky panorama then the textures: texture t = image at +$A184 + 4t.
Kind 1 quads carry texel UVs (64x64 textures, 4 mip levels chosen by depth); kind 2 quads are Gouraud-shaded
through one of 20 colour ramps built at stage init (captured by tools/emu/stage3d_runtime.js -> runtime.json);
flags bit 0 / bit 4: animated (counters in records at +1C / +20).
"""
import os, sys, struct, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import stage3d as S

def scene(s):
    load, lba, cnt = S.stage_entry(s)
    S.disk.seek(lba * 512); blk = S.disk.read(cnt * 512)
    P = lambda x: load <= x < load + len(blk)
    w = lambda o: struct.unpack_from('<I', blk, o)[0]
    vp = w(0x2C) - load; n = w(vp)
    V = [struct.unpack_from('<3f', blk, vp + 4 + 12 * i) for i in range(n)]
    polys, seen = [], set()
    def poly(o):
        # kind 0 (48 bytes): flat colour +4 ($18C6 = animated, ramp 0 entry 32), vertices +10..+1C
        # kind 1 (80 bytes): texture +4, vertices +0C..+18, texel UVs per vertex +2C..+48 (64x64), light +4C
        # kind 2 (60 bytes): shading ramp +4, vertices +0C..+18, shade per vertex +2C..+38 (ramp entry shade*8)
        k = w(o)
        if k == 0:
            idx = struct.unpack_from('<4I', blk, o + 16); polys.append(('c%04X' % (w(o + 4) & 0x7FFF), idx, None))
        elif k == 1:
            idx = struct.unpack_from('<4I', blk, o + 12); uv = struct.unpack_from('<8i', blk, o + 0x2C)
            polys.append(('t%d' % w(o + 4), idx, [(uv[2 * i] / 64, 1 - uv[2 * i + 1] / 64) for i in range(4)]))
        elif k == 2:
            idx = struct.unpack_from('<4I', blk, o + 12); sh = struct.unpack_from('<4i', blk, o + 0x2C)
            polys.append(('r%d_%d' % (w(o + 4), round(sum(sh) / 4)), idx, None))
    def walk(o, depth=0):
        if o in seen or depth > 64 or o + 24 > len(blk): return
        seen.add(o); k = w(o)
        if k == 0 and P(w(o + 16)) and P(w(o + 20)):                    # BSP node
            walk(w(o + 16) - load, depth + 1); walk(w(o + 20) - load, depth + 1)
        elif k == 1 and w(o + 4) == 0 and w(o + 8) == 0 and 0 < w(o + 12) < 64:  # leaf
            for g in range(w(o + 12)):
                go = w(o + 16 + 4 * g) - load; kk = w(go + 16)
                if not 0 < kk < 256: continue
                for j in range(kk):
                    po = w(go + 20 + 4 * j)
                    if P(po): poly(po - load)
    for i in range(0, 0x60, 4):
        x = w(i)
        if P(x): walk(x - load)
        if P(x) and P(w(x - load)):
            for j in range(0, 32, 4):
                y = w(x - load + j)
                if P(y): walk(y - load)
    # texture t = the image at block + $A184 + 4t (+$A180 = sky panorama)
    tex = {}
    for t in range(32):
        a = w(0xA184 + 4 * t)
        if P(a): tex[t] = '%08X' % a
    return V, polys, tex

def write(s):
    V, polys, texaddr = scene(s)
    d = os.path.join(S.ROOT, 'out', 'art', 'kinst', 'stages3d', '%02d' % s)
    idx = json.load(open(os.path.join(d, 'index.json')))
    byaddr = {i['addr']: i['file'] for i in idx['images']}
    rt = json.load(open(os.path.join(d, 'runtime.json'))) if os.path.exists(os.path.join(d, 'runtime.json')) else None
    def bgr(v): return ((v & 31) / 31, (v >> 5 & 31) / 31, (v >> 10 & 31) / 31)   # xBGR
    mats = sorted(set(m for m, _, _ in polys))
    with open(os.path.join(d, 'scene.mtl'), 'w') as f:
        for m in mats:
            f.write('newmtl %s\n' % m)
            if m[0] == 'c':
                v = int(m[1:], 16)
                if v == 0x18C6 and rt: v = rt['ramps'][0][32]                  # animated colour: its first value
                f.write('Kd %.3f %.3f %.3f\n' % bgr(v))
            elif m[0] == 'r':
                t, sh = map(int, m[1:].split('_'))
                v = rt['ramps'][t][min(127, sh * 8)] if rt and t < 20 else 0x3DEF
                f.write('Kd %.3f %.3f %.3f\n' % bgr(v))
                if t >= 20: f.write('# shading ramp %d is an animated program table ($88035A20)\n' % t)
            else:
                t = int(m[1:]); f.write('Kd 1 1 1\n')
                a_ = texaddr.get(t)
                if byaddr.get(a_): f.write('map_Kd %s\n' % byaddr[a_])
                else: f.write('# texture %d: %s (not an extracted image)\n' % (t, a_ or 'none'))
    nvt = 0
    with open(os.path.join(d, 'scene.obj'), 'w') as f:
        f.write('# KI1 stage %d (tools/stage3dobj.py); %d vertices, %d quads\nmtllib scene.mtl\n' % (s, len(V), len(polys)))
        for v in V: f.write('v %.4f %.4f %.4f\n' % v)
        for m in mats:
            f.write('usemtl %s\n' % m)
            for mm, q, uv in polys:
                if mm != m or max(q) >= len(V): continue
                if uv:
                    for u, vv in uv: f.write('vt %.4f %.4f\n' % (u, vv))
                    f.write('f ' + ' '.join('%d/%d' % (q[i] + 1, nvt + i + 1) for i in range(4)) + '\n'); nvt += 4
                else: f.write('f ' + ' '.join('%d' % (q[i] + 1) for i in range(4)) + '\n')
    print('stage %d: %d vertices, %d quads, materials %d (%d textured quads)' % (s, len(V), len(polys), len(mats), sum(1 for p in polys if p[2])))

if __name__ == '__main__':
    for s in ([int(a) for a in sys.argv[1:]] or [6, 7, 8, 9]): write(s)

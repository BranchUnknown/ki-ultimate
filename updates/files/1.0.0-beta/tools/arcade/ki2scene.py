#!/usr/bin/env python3
"""KI2 real-time 3D stage scenes (stage ids 6-8, renderer $8801C468) -> Wavefront OBJ.

  python tools/ki2scene.py [stage ...]     -> out/art/kinst2/stages3d/NN/scene.obj (+ scene_faces.json)

Block loaded at $88618000 (table $88016A48). Header: 7 absolute pointers:
  P0  vertices: u32 n, n x (s32 x, y, z)             integers; y is up (negative = above the floor?)
  P1  edges:    u16 n, n x (u16 a, u16 b)            vertex index pairs
  P2  faces:    u16 n, per face: u16 k, k x u16 edge, k x u16 direction (1 = a->b, 0 = b->a),
                attributes: type 0 -> 4 x u16, types 1 / 2 -> 6 x s16 (attr 0 = type):
                  type 0: flat colour (attr 1, xBGR; filler $8801DFC4)
                  type 1: floor / ceiling (horizontal plane, filler $8801DDA4): attr 1 texture, attr 2 flags (bit 0
                          swap u/v as (u, v) -> (-v, u), bit 1 negate both), attr 3 which of the three plane heights
                          (P4 +14/+18/+1C; per-scanline tables $887D0000 / $887D1800 / $887D3000), attr 4 / 5 u / v
                          offset. Texel (u, v) = (-x - attr4, z + attr5), one texel per world unit at mip level 0,
                          wrapping; the level comes per scanline from the distance.
                          attr 1 = -1 marks where the fighters are drawn in the depth order, -2 a stored value
                  type 2: wall (vertical plane, perspective-correct; $8801D834 sets up 1/z, $8801D914 fills):
                          attr 1 texture (always mip level 0, 64 x 64), attr 2 != 0 flips v, attr 3 horizontal scale,
                          attr 4 u offset. N = normal of the first two edges (x part if the wall faces x, else z);
                          u = 32 * attr3 * d / N + attr4 with d the distance along the wall from its first vertex
                          (z for x-facing walls, x otherwise); v = height below the top edge * 320 * 240 / 65536
                          (~1.17 texels per world unit).
  Textures: pointer table at $88620000 (block +$8000), mip chains: u16 n, n x u16 byte offset of each level, then
  the levels (level 0 = 2^(n-1) square: n = 7 -> 64 x 64 ... 1 x 1, n = 8 -> 128 x 128), xBGR 1555. Entries
  without a mip header are plain images (64 x 128). Entry 15 ($8862003C) = 80-frame animated sky (160 x 60).
  P3  BSP nodes, 4 x s16: plane (face) index, two children, leaf flag (-1 = draw the face; traversal $8801CB0C,
      face drawing $8801CD44)
  P4  scene settings ($8801E1F0 copies them): f32 camera distance (150 / 170 / 220), s32 x3 camera start
      (x, y, z) -> $887FEB84.., s32 sky mode -> $887FEB28 (0 panorama, 1 scroll, 2 / 3 rotating, 4+ animated
      sky), s32 x3 the three floor heights -> $887FEB10/14/18
  P5  object groups (-> $887FEB90), 8 bytes: count, a sort byte, then object indices; face byte +12 (runtime)
      selects the group drawn right after that face ($8801FEC0)
  P6  objects (-> $887FEB94), 36 bytes: s32 x, y, z, 12 runtime bytes, u32 +18 visible, s8 +1C behaviour
      (handler table $88032148, -1 none), +1D sprite set (low 6 bits; bits 6-7 draw mode), +1E frame, +1F flip,
      +20 counter; drawn as scaled sprites at their projected position (sets: 12-byte records at $88620040)
"""
import os, sys, struct, json
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
prog = open(os.path.join(ROOT, 'out', 'kinst2_l14.bin'), 'rb').read(); B = 0x88000000
disk = open(os.path.join(ROOT, 'disk', 'kinst2.raw'), 'rb')
LOAD = 0x88618000

def scene(s):
    lba, cnt = struct.unpack_from('<II', prog, 0x88016A48 - B + 16 * s)
    disk.seek(lba * 512); blk = disk.read(min(cnt, 0xEE0) * 512)
    P = [x - LOAD for x in struct.unpack_from('<7I', blk, 0)]
    nv = struct.unpack_from('<I', blk, P[0])[0]
    V = [struct.unpack_from('<3i', blk, P[0] + 4 + 12 * i) for i in range(nv)]
    ne = struct.unpack_from('<H', blk, P[1])[0]
    E = [struct.unpack_from('<2H', blk, P[1] + 2 + 4 * i) for i in range(ne)]
    nf = struct.unpack_from('<H', blk, P[2])[0]; o = P[2] + 2; F = []
    for _ in range(nf):
        k = struct.unpack_from('<H', blk, o)[0]; o += 2
        edges = struct.unpack_from('<%dH' % k, blk, o); o += 2 * k
        dirs = struct.unpack_from('<%dH' % k, blk, o); o += 2 * k
        t = struct.unpack_from('<h', blk, o)[0]; L = 4 if t == 0 else 6      # type 0: 4 attributes, 1 / 2: 6
        attr = struct.unpack_from('<%dh' % L, blk, o); o += 2 * L
        loop = []
        for e, dr in zip(edges, dirs):
            a, b = E[e] if e < len(E) else (0, 0)
            loop.append(a if dr else b)
        F.append({'verts': loop, 'edges': list(edges), 'dirs': list(dirs), 'attr': list(attr)})
    assert o <= P[3], 'face table overruns'
    tex = []; to = 0x88620000 - LOAD
    for i in range(64):
        v = struct.unpack_from('<I', blk, to + 4 * i)[0]
        if not LOAD <= v < LOAD + len(blk): break
        tex.append(v - LOAD)
    T = []
    for i, a in enumerate(tex):
        n = struct.unpack_from('<H', blk, a)[0]
        offs = struct.unpack_from('<%dH' % n, blk, a + 2) if 5 <= n <= 9 else ()
        if offs and offs[0] == 2 + 2 * n and offs[1] == offs[0] + 2 * (1 << (n - 1)) ** 2:
            w = 1 << (n - 1); T.append((a + offs[0], w, w, True))         # mip chain: level 0
        else:
            size = (tex[i + 1] - a) if i + 1 < len(tex) else 16384
            w = int((size // 4) ** 0.5); T.append((a, w, 2 * w, False))   # plain image
    nobj = 0; P5, P6 = P[5], P[6]; groups = []
    for g in range((P6 - P5) // 8):
        c = blk[P5 + 8 * g]
        if c == 0xFF or c > 6: break
        idx = list(blk[P5 + 8 * g + 2:P5 + 8 * g + 2 + c]); groups.append(idx); nobj = max([nobj] + [i + 1 for i in idx])
    O = []
    for i in range(nobj):
        o = P6 + 36 * i; x, y, z = struct.unpack_from('<3i', blk, o)
        O.append({'x': x, 'y': y, 'z': z, 'visible': struct.unpack_from('<I', blk, o + 0x18)[0], 'behaviour': struct.unpack_from('<b', blk, o + 0x1C)[0],
                  'set': blk[o + 0x1D] & 0x3F, 'mode': blk[o + 0x1D] >> 6, 'frame': blk[o + 0x1E], 'flip': blk[o + 0x1F]})
    cam = struct.unpack_from('<f3ii3i', blk, P[4])
    S = {'camera_distance': cam[0], 'camera_start': cam[1:4], 'sky_mode': cam[4], 'floor_heights': cam[5:8], 'groups': groups}
    return V, E, F, blk, T, O, S

def uvs(V, fc):
    """Texel coordinates per face vertex (before wrapping), see the type 1 / 2 rules above."""
    a = fc['attr']; P_ = [V[v] for v in fc['verts']]
    if a[0] == 1:
        out = []
        for x, y, z in P_:
            u, v = -x - a[4], z + a[5]
            if a[2] & 1: u, v = -v, u
            if a[2] & 2: u, v = -u, -v
            out.append((u, v))
        return out
    q = [p for i, p in enumerate(P_) if p != P_[i - 1]] or P_            # drop repeated vertices
    n = len(q)
    e1 = [q[1 % n][i] - q[0][i] for i in range(3)]; e2 = [q[2 % n][i] - q[1 % n][i] for i in range(3)]
    nx = e1[1] * e2[2] - e1[2] * e2[1]; nz = e1[0] * e2[1] - e1[1] * e2[0]
    ytop = min(p[1] for p in P_); k = 320 * 240 / 65536
    out = []
    for x, y, z in P_:
        if nz == 0: u = 32 * a[3] * (z - q[0][2]) / (nx or 1) + a[4]
        else: u = 32 * a[3] * (x - q[0][0]) / -nz + a[4]
        v = (y - ytop) * k
        out.append((u, -v if a[2] else v))
    return out

def write(s):
    V, E, F, blk, T, O, S = scene(s)
    d = os.path.join(ROOT, 'out', 'art', 'kinst2', 'stages3d', '%02d' % s); os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, 'scene.obj'), 'w') as f:
        f.write('# KI2 stage %d (tools/ki2scene.py): %d vertices, %d edges, %d faces\n' % (s, len(V), len(E), len(F)))
        for x, y, z in V: f.write('v %d %d %d\n' % (x, -y, z))      # flip y so up is +y
        mats = {}
        for fc in F:
            t, a1 = fc['attr'][0], fc['attr'][1]
            m = ('flat_%04X' % (a1 & 0x7FFF)) if t == 0 else ('fighters_layer' if t == 1 and a1 < 0 else 'type%d_tex%d' % (t, a1))
            mats.setdefault(m, []).append(fc)
        from PIL import Image
        import numpy as np
        tfiles = {}
        for i, (a, w, h, mip) in enumerate(T):
            px = np.frombuffer(blk, dtype='<u2', count=w * h, offset=a).astype(np.uint32)
            rgb = np.dstack([(px & 31) * 255 // 31, (px >> 5 & 31) * 255 // 31, (px >> 10 & 31) * 255 // 31]).reshape(h, w, 3).astype(np.uint8)
            fn = ('tex_%02d_%dx%d.png' if mip else 'img_%02d_%dx%d.png') % (i, w, h); Image.fromarray(rgb).save(os.path.join(d, fn)); tfiles[i] = (fn, w, h)
        with open(os.path.join(d, 'scene.mtl'), 'w') as mf:
            for m in mats:
                mf.write('newmtl %s\n' % m)
                if m.startswith('flat_'):
                    v = int(m[5:], 16); mf.write('Kd %.3f %.3f %.3f\n' % ((v & 31) / 31, (v >> 5 & 31) / 31, (v >> 10 & 31) / 31))
                elif m.startswith('type') and int(m.split('tex')[1]) in tfiles:
                    mf.write('Kd 1 1 1\nmap_Kd %s\n' % tfiles[int(m.split('tex')[1])][0])
                else: mf.write('Kd 0.6 0.6 0.6\n# %s\n' % m)
        f.write('mtllib scene.mtl\n')
        for m, fs in sorted(mats.items()):
            f.write('g %s\nusemtl %s\n' % (m, m))
            for fc in fs:
                t = m.split('tex')[1] if m.startswith('type') else None
                if t is not None and int(t) in tfiles:
                    _, tw, th = tfiles[int(t)]
                    for u, v in uvs(V, fc): f.write('vt %.4f %.4f\n' % (u / tw, 1 - v / tw))
                    k = len(fc['verts']); f.write('f ' + ' '.join('%d/%d' % (v + 1, -k + i) for i, v in enumerate(fc['verts'])) + '\n')
                else: f.write('f ' + ' '.join(str(v + 1) for v in fc['verts']) + '\n')
        if O:
            f.write('g objects\n')
            for ob in O: f.write('v %d %d %d\n' % (ob['x'], -ob['y'], ob['z']))
            f.write('p ' + ' '.join(str(i - len(O)) for i in range(len(O))) + '\n')
    json.dump(F, open(os.path.join(d, 'scene_faces.json'), 'w'), indent=0)
    json.dump({'settings': S, 'objects': O}, open(os.path.join(d, 'scene_objects.json'), 'w'), indent=1)
    print('stage %d: %d vertices, %d edges, %d faces, attribute groups %d' % (s, len(V), len(E), len(F), len(set((fc['attr'][0], fc['attr'][1]) for fc in F))))

if __name__ == '__main__':
    for s in ([int(a) for a in sys.argv[1:]] or [6, 7, 8]): write(s)

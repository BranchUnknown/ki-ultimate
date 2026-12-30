"""The game's meshes: corners, triangles, materials and the bones they hang on.

  u32 kind (1), version (0x15), size of the head H, number of blocks; from 0x3C on 0x50 bytes per block: its place (from
  H + 12) and size, and at +0x14 how many pointers are inside it. Blocks: 0 records, 1 texts, 2 triangles (u16),
  3 positions, 4 the rest of a corner, 5 only in meshes with bones.
  Two tables turn places into pointers: u32 count at 0x10, place at 0x24 (+ 12), 16 bytes each {block, target, 0, place}:
  from block 0 into another block; and count at 0x14, place at 0x2C (+ 12), {target, place}: inside block 0, then block 1.

Records in block 0: at 0x160 a pointer to the bones {count, +8 -> names, +0x28 number of palettes, +0x30 -> their sizes,
+0x38 -> the palettes}; at 0x1A8 -> the material names, 0x1B0 -> the objects, 0x1C0 u16 materials, u16 objects.
An object (0x140 bytes): +0x28 -> the material number of every piece (u64), +0x30 -> its pieces, +0x60 number of pieces.
A piece (0x1B0 bytes): at +0x68 format, first index, triangles, corners; +0x90 -> stride and place in blocks 3 and 4.

A corner is 20 bytes in block 3 (three floats, normal and tangent as 4 bytes each) and in block 4: the picture coordinates,
bone numbers and weights. The format's bits 4 to 7 say how many bones pull at a corner; they are kept as 2 or 4 bytes."""
import struct

import numpy as np

OBJECT, PIECE = 0x140, 0x1B0


class MeshError(ValueError):
    pass


class Records:
    """The blocks of a mesh file and the pointers of the first two."""

    def __init__(self, blob):
        if len(blob) < 0x200 or struct.unpack_from("<2I", blob, 0) != (1, 0x15):
            raise MeshError("a mesh of a kind this reader does not know")
        head, blocks, far, near = struct.unpack_from("<4I", blob, 8)
        far_at, near_at = (struct.unpack_from("<I", blob, at)[0] + 12 for at in (0x24, 0x2C))
        rows = [struct.unpack_from("<6I", blob, 0x3C + 0x50 * i) for i in range(blocks)]
        if blocks < 5 or any(head + 12 + row[0] + row[1] > len(blob) for row in rows):
            raise MeshError("a mesh with blocks this reader does not know")
        self.blob, self.starts, self.sizes = blob, [head + 12 + row[0] for row in rows], [row[1] for row in rows]
        pairs = np.frombuffer(blob, "<u4", 2 * near, near_at).reshape(-1, 2).tolist()
        self.inside = {place: target for target, place in pairs[:rows[0][5]]}
        self.texts = {place: target for target, place in pairs[rows[0][5]:rows[0][5] + rows[1][5]]}
        self.outside = {place: target for _, target, _, place in np.frombuffer(blob, "<u4", 4 * far, far_at).reshape(-1, 4).tolist()}

    def numbers(self, at, count, kind="I"):
        return struct.unpack_from(f"<{count}{kind}", self.blob, self.starts[0] + at)

    def text(self, block, at):
        at += self.starts[block]
        return self.blob[at:self.blob.index(b"\0", at)].decode("latin-1")

    def bones(self):
        """The bone name behind every number a corner may use."""
        at = self.inside.get(0x160)
        if at is None or not self.numbers(at + 0x28, 1)[0]:
            return []
        names, sizes, palettes = (self.inside[at + offset] for offset in (8, 0x30, 0x38))
        palette = self.numbers(self.inside[palettes], self.numbers(sizes, 1)[0])
        return [self.text(0, self.inside[names + 8 * bone]) for bone in palette]

    def materials(self):
        names = self.outside.get(0x1A8, 0)
        return [self.text(1, self.texts[names + 8 * i]) for i in range(self.numbers(0x1C0, 1, "H")[0])]

    def pieces(self):
        """(material number, format, first index, triangles, corners, streams) of all pieces, in the order of the triangles."""
        out = []
        for i in range(self.numbers(0x1C2, 1, "H")[0]):
            at = self.inside[0x1B0] + OBJECT * i
            count = self.numbers(at + 0x60, 1)[0]
            if not count:
                continue
            materials = self.numbers(self.inside[at + 0x28], count, "Q")
            for j, material in enumerate(materials):
                piece = self.inside[at + 0x30] + PIECE * j
                streams = self.inside[piece + 0x90]
                out.append((material, *self.numbers(piece + 0x68, 4), self.numbers(streams, 2) + self.numbers(streams + 0x28, 2)))
        return sorted(out, key=lambda piece: piece[2])


def _directions(raw):
    out = (raw[:, :3].astype(np.float32) - 128) / 127
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-6)


def _picture_places(raw):
    """Picture coordinates: two floats or two 16-bit numbers. Two pairs of 16-bit numbers are as long as two floats, and
    nothing in the file tells them apart. Read as floats they give nonsense, though."""
    if raw.shape[1] >= 8:
        floats = raw[:, :8].copy().view("<f4")
        size = np.abs(floats)
        if ((size == 0) | (size > 1e-5) & (size < 64)).all(1).mean() > 0.5:
            return floats
    return raw[:, :4].copy().view("<i2") / 32767.0


class Mesh:
    """positions, normals, places (on the picture), joints (numbers in .bones) and weights have one row per corner; parts is
    a list of (material name, corner numbers of its triangles)."""

    def __init__(self, blob):
        records = Records(blob)
        pieces, names = records.pieces(), records.materials()
        corners = sum(piece[4] for piece in pieces)
        self.bones, self.parts = records.bones(), []
        self.positions, self.normals = np.zeros((corners, 3), np.float32), np.zeros((corners, 3), np.float32)
        self.places = np.zeros((corners, 2), np.float32)
        self.joints, self.weights = np.zeros((corners, 4), np.uint16), np.zeros((corners, 4), np.float32)
        first = 0
        for material, form, index, triangles, count, streams in pieces:
            self._corners(records, slice(first, first + count), form, count, streams)
            numbers = np.frombuffer(blob, "<u2", 3 * triangles, records.starts[2] + 2 * index).astype(np.uint32) + first
            self.parts.append((names[material] if material < len(names) else "", numbers))
            first += count
        self.weights /= np.maximum(self.weights.sum(1, keepdims=True), 1e-6)

    def _corners(self, records, rows, form, count, streams):
        stride, place, more, more_at = streams
        pulls = bin(form >> 4 & 15).count("1")
        pulls = 4 if pulls > 2 else 2 if pulls else 0
        if stride != 20 or more < 4 + 2 * pulls:
            raise MeshError(f"corners of a kind this reader does not know ({stride}, {more})")
        one, two = (np.frombuffer(records.blob, np.uint8, size * count, records.starts[block] + at).reshape(count, size)
                    for block, size, at in ((3, stride, place), (4, more, more_at)))
        self.positions[rows], self.normals[rows] = one[:, :12].copy().view("<f4"), _directions(one[:, 12:])
        at = more - 2 * pulls
        self.places[rows] = _picture_places(two[:, :at])
        self.joints[rows, :pulls], self.weights[rows, :pulls] = two[:, at:at + pulls], two[:, at + pulls:]

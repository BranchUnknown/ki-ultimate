"""Skeletons and animations from the game's Havok files (packfile hk_2014, 64-bit, little endian), read with numpy.
Written from the layout of the files alone; it holds no code of a converter.

A packfile has a section table; the "__data__" section holds the objects and, behind them, three tables that say which
places in it are pointers: local (place, target), global (place, section, target) and virtual (object, section, class name).
A Havok array is a pointer, a count and a capacity: 16 bytes.

A spline clip is cut into blocks of up to 256 frames. In a block every track has four mask bytes (how it is packed, then
which parts of position, rotation and scale stand still or move), and behind them its values: a still part is stored once,
a moving one as a B-spline whose control points are squeezed into 8 or 16 bits (positions) or 4 to 16 bytes (rotations)."""
import struct

import numpy as np

MAGIC = (0x57E0E057, 0x10C0C010)
FRAME = 1 / 60
# How a rotation is packed: (bytes, alignment)
TURNS = {0: (4, 4), 1: (5, 1), 2: (6, 2), 3: (3, 1), 4: (2, 2), 5: (16, 4)}


class HavokError(ValueError):
    pass


class Packfile:
    """The objects of one Havok file and the pointers between them. Every offset counts from the data section."""

    def __init__(self, blob):
        if len(blob) < 0x100 or struct.unpack_from("<2I", blob, 0) != MAGIC:
            raise HavokError("not a Havok packfile")
        if blob[0x10] != 8 or blob[0x11] != 1:
            raise HavokError("a Havok file for another kind of machine")
        self.blob, sections = blob, {}
        first = 0x40 + struct.unpack_from("<H", blob, 0x3E)[0]
        for i in range(struct.unpack_from("<I", blob, 0x14)[0]):
            at = first + i * 0x40
            sections[blob[at:at + 19].split(b"\0")[0]] = struct.unpack_from("<7I", blob, at + 20)
        if b"__data__" not in sections or b"__classnames__" not in sections:
            raise HavokError("a Havok file without data")
        self.start, local, far, virtual, exports = sections[b"__data__"][:5]
        names = self._class_names(*sections[b"__classnames__"][:2])
        self.local = {place: target for place, target in self._table(local, far, 2)}
        self.far = {place: target for place, _, target in self._table(far, virtual, 3)}
        self.objects = [(place, names.get(name, "")) for place, _, name in self._table(virtual, exports, 3)]

    def _class_names(self, start, size):
        names, at = {}, start
        while at + 5 < start + size and struct.unpack_from("<I", self.blob, at)[0] != 0xFFFFFFFF:
            end = self.blob.index(b"\0", at + 5)
            names[at + 5 - start] = self.blob[at + 5:end].decode("latin-1")
            at = end + 1
        return names

    def _table(self, start, end, width):
        rows = np.frombuffer(self.blob, "<u4", (end - start) // 4 // width * width, self.start + start).reshape(-1, width)
        return rows[rows[:, 0] != 0xFFFFFFFF].tolist()

    def find(self, name):
        """The place of the first object of a class, or None."""
        return next((place for place, kind in self.objects if kind == name), None)

    def number(self, at, kind="i"):
        return struct.unpack_from("<" + kind, self.blob, self.start + at)[0]

    def array(self, at, kind, width=1):
        """The items of a Havok array as numpy rows of "width" values."""
        count, target = max(0, self.number(at + 8)), self.local.get(at)
        if not count or target is None:
            return np.zeros((0, width), kind)
        return np.frombuffer(self.blob, kind, count * width, self.start + target).reshape(count, width)

    def text(self, at):
        target = self.local.get(at)
        if target is None:
            return ""
        at = self.start + target
        return self.blob[at:self.blob.index(b"\0", at)].decode("latin-1")


class Skeleton:
    """Bone names, parents (-1 for a root) and the rest pose: positions, rotations (x, y, z, w) and scales."""

    def __init__(self, blob):
        file = Packfile(blob)
        at = file.find("hkaSkeleton")
        if at is None:
            raise HavokError("no skeleton in the file")
        bones = file.local.get(at + 0x28)
        self.names = [file.text(bones + 16 * i) for i in range(len(file.array(at + 0x28, "u1", 16)))]
        self.parents = file.array(at + 0x18, "<i2")[:, 0].tolist()
        pose = file.array(at + 0x38, "<f4", 12).astype(np.float64)
        self.positions, self.rotations, self.scales = pose[:, :3], pose[:, 4:8], pose[:, 8:11]


def basis(knots, degree, points, times):
    """Many B-splines at once (one row of knots and one number of points each; short rows are filled up with their last
    knot). For every spline and time: the weights of the degree + 1 control points that count there, and the number of the
    first of them."""
    rows, knots, points = np.arange(len(knots))[:, None], knots.astype(np.float64), np.asarray(points)[:, None]
    times = np.clip(times, knots[:, degree, None], knots[rows, points])
    apart = rows * 1024.0   # knots are bytes: moved this far apart, one search does for all rows
    span = np.searchsorted((knots + apart).ravel(), (times + apart).ravel(), side="right").reshape(times.shape)
    span = np.clip(span - rows * knots.shape[1] - 1, degree, points - 1)
    weights = np.zeros(times.shape + (degree + 1,))
    weights[..., 0] = 1
    for order in range(1, degree + 1):
        carried = np.zeros(times.shape)
        for i in range(order):
            right, left = knots[rows, span + i + 1], knots[rows, span + i + 1 - order]
            share = np.divide(weights[..., i], right - left, out=np.zeros(times.shape), where=right != left)
            weights[..., i] = carried + (right - times) * share
            carried = (times - left) * share
        weights[..., order] = carried
    return weights, span - degree


def _largest_left_out(three, index, negative):
    """Quaternions of which the largest part was not stored: it follows from the other three."""
    rows, out = np.arange(len(three)), np.zeros((len(three), 4))
    left_out = np.sqrt(np.maximum(0, 1 - (three * three).sum(1)))
    out[rows, index] = np.where(negative, -left_out, left_out)
    for i in range(3):
        out[rows, np.where(i < index, i, i + 1)] = three[:, i]
    return out


def _polar(words):
    """32-bit rotations: a 10-bit real part, 18 bits for a direction on a spiral and four signs."""
    real = 1 - ((words >> 18 & 1023) / 1023) ** 2
    place = (words & 0x3FFFF).astype(np.float64)
    ring = np.floor(np.sqrt(place))
    around = np.where(ring > 0, np.pi / 4 * (place - ring * ring) / np.maximum(ring, 1), 0)
    down, size = ring * (np.pi / 2 / 511), np.sqrt(np.maximum(0, 1 - real * real))
    out = np.stack([np.sin(down) * np.cos(around) * size, np.sin(down) * np.sin(around) * size, np.cos(down) * size, real], 1)
    return np.where(words[:, None] >> np.arange(28, 32) & 1, -out, out)


def rotations(raw, kind):
    """Unpacks rotations: raw bytes (one row each) to quaternions."""
    if kind == 0:
        return _polar(raw.copy().view("<u4")[:, 0].astype(np.int64))
    if kind == 1:
        word = (raw.astype(np.int64) << np.arange(0, 40, 8)).sum(1)
        three = (np.stack([word & 4095, word >> 12 & 4095, word >> 24 & 4095], 1) - 2047) * 0.000345436
        return _largest_left_out(three, word >> 36 & 3, word >> 38 & 1)
    if kind == 2:
        words = raw.copy().view("<u2").astype(np.int64)
        three = ((words & 0x7FFF) - 16383) * 0.000043161
        return _largest_left_out(three, words[:, 1] >> 14 & 2 | words[:, 0] >> 15, words[:, 2] >> 15)
    if kind == 5:
        return raw.copy().view("<f4").astype(np.float64)
    raise HavokError(f"rotations packed in a way this reader does not know ({kind})")


class _Block:
    """What moves and what stands still in one block. Parts packed alike are worked out together: that makes it quick."""

    def __init__(self, blob, base):
        self.blob, self.base, self.splines, self.still = blob, base, {}, {}
        self.bytes = np.frombuffer(blob, np.uint8)

    def knots(self, at):
        """Reads the head of a spline; returns its number of points, its degree and the place of its knots."""
        points, degree = struct.unpack_from("<HB", self.blob, at)
        return points + 1, degree, at + 3

    def aligned(self, at, size):
        return at + -(at - self.base) % size

    def vector(self, at, packed, mask, still, name, track):
        """One position or scale; returns the place behind it. "still" gets the parts that do not move."""
        if mask & 0xF0:
            points, degree, knots = self.knots(at)
            at, moving, low, high = self.aligned(knots + points + degree + 1, 4), [], [], []
            for axis in range(3):
                if mask >> 4 + axis & 1:
                    a, b = struct.unpack_from("<2f", self.blob, at)
                    moving.append(axis), low.append(a), high.append(b)
                    at += 8
                elif mask >> axis & 1:
                    still[axis] = struct.unpack_from("<f", self.blob, at)[0]
                    at += 4
            size = 2 if packed else 1
            self.splines.setdefault((name, (size, tuple(moving)), degree), []).append((track, points, knots, at, low, high))
            at += points * len(moving) * size
        else:
            for axis in range(3):
                if mask >> axis & 1:
                    still[axis] = struct.unpack_from("<f", self.blob, at)[0]
                    at += 4
        return self.aligned(at, 4)

    def turn(self, at, kind, mask, track):
        """One rotation; returns the place behind it."""
        if mask:
            size, align = TURNS.get(kind, (0, 1))
            if not size:
                raise HavokError(f"rotations packed in a way this reader does not know ({kind})")
            if mask & 0xF0:
                points, degree, knots = self.knots(at)
                at = self.aligned(knots + points + degree + 1, align)
                self.splines.setdefault(("rotation", kind, degree), []).append((track, points, knots, at))
                at += points * size
            else:
                at = self.aligned(at, align)
                self.still.setdefault(kind, []).append((track, at))
                at += size
        return self.aligned(at, 4)

    def pick(self, places, size):
        """The bytes at many places: (places, size). What a short one has too many of is not used."""
        return self.bytes[np.minimum(np.array(places)[:, None] + np.arange(size), len(self.bytes) - 1)]

    def work_out(self, out, rows, frames):
        """Writes all parts that need more than one number into the poses "rows" of "out"."""
        for kind, members in self.still.items():
            tracks, places = zip(*members)
            out["rotation"][rows, tracks] = rotations(self.pick(places, TURNS[kind][0]), kind)
        for (name, kind, degree), members in self.splines.items():
            tracks, points, knots, places = zip(*(member[:4] for member in members))
            most, ends = max(points), np.array(points)[:, None] + degree
            places_of_knots = np.minimum(np.arange(most + degree + 1), ends) + np.array(knots)[:, None]
            weights, first = basis(self.bytes[places_of_knots], degree, points, frames)
            if name == "rotation":
                size = TURNS[kind][0]
                values = rotations(self.pick(places, most * size).reshape(-1, size), kind).reshape(len(members), most, 4)
            else:
                size, moving = kind
                raw = self.pick(places, most * len(moving) * size)
                values = (raw.view("<u2") / 65535 if size == 2 else raw / 255).reshape(len(members), most, len(moving))
                low, high = (np.array([member[i] for member in members])[:, None] for i in (4, 5))
                values = low + values * (high - low)
            result, line = np.zeros(first.shape + values.shape[2:]), np.arange(len(members))[:, None]
            for i in range(degree + 1):
                result += values[line, first + i] * weights[..., i, None]
            result = np.swapaxes(result, 0, 1)
            if name == "rotation":
                out[name][rows, tracks] = result
            else:
                for i, axis in enumerate(moving):
                    out[name][rows, tracks, axis] = result[..., i]


class Clip:
    """One animation: its track names, the bones the file numbers them to, its length and its values at any time."""

    def __init__(self, blob):
        self.file = file = Packfile(blob)
        self.at, self.packed = file.find("hkaSplineCompressedAnimation"), True
        if self.at is None:
            self.at, self.packed = file.find("hkaInterleavedUncompressedAnimation"), False
        binding = file.find("hkaAnimationBinding")
        if self.at is None or binding is None:
            raise HavokError("no animation in the file")
        self.duration, self.count = file.number(self.at + 0x14, "f"), file.number(self.at + 0x18)
        notes = file.local.get(self.at + 0x28)
        named = len(file.array(self.at + 0x28, "u1", 24))
        self.tracks = [file.text(notes + 24 * i).split(":")[-1] if i < named else "" for i in range(self.count)]
        self.bones = file.array(binding + 0x20, "<i2")[:, 0].tolist() or list(range(self.count))
        self.additive = file.blob[file.start + binding + 0x50] != 0
        if self.packed:
            self.frames, self.step = file.number(self.at + 0x38), file.number(self.at + 0x50, "f")
        else:
            self.frames = file.number(self.at + 0x40) // max(1, self.count)
            self.step = self.duration / max(1, self.frames - 1)
        motion = file.find("hkaDefaultAnimatedReferenceFrame")
        # The way the whole body goes: x, y, z and a turn around the up axis, from the start of the clip to its end.
        self.motion = None if motion is None else file.array(motion + 0x48, "<f4", 4).astype(np.float64)

    def times(self):
        """The clip's 60 Hz moments in seconds; a clip that ends between two of them keeps its own end."""
        last = self.duration / FRAME
        whole = int(last + 1e-3)
        times = np.arange(whole + 1) * FRAME
        return np.append(times, self.duration) if last - whole > 1e-3 else times

    def sample(self, times):
        """(positions, rotations, scales) of all tracks at the given seconds: arrays (times, tracks, 3 / 4 / 3)."""
        frames = np.asarray(times, np.float64) / self.step if self.step > 0 else np.zeros(len(times))
        near = np.rint(frames)
        frames = np.where(np.abs(frames - near) < 1e-3, near, frames)
        return self.at_frames(frames)

    def at_frames(self, frames):
        positions, turns, scales = (self._splines if self.packed else self._rows)(frames)
        turns /= np.maximum(np.linalg.norm(turns, axis=-1, keepdims=True), 1e-9)
        return positions, turns, scales

    def _rows(self, frames):
        """Uncompressed clips hold one full pose per frame; between two frames the pose goes over in a straight line."""
        rows = self.file.array(self.at + 0x38, "<f4", 12).astype(np.float64).reshape(self.frames, self.count, 12)
        low = np.clip(np.floor(frames).astype(int), 0, self.frames - 1)
        high, share = np.minimum(low + 1, self.frames - 1), np.clip(frames - low, 0, 1)[:, None, None]
        a, b = rows[low], rows[high].copy()
        b[..., 4:8] *= np.where((a[..., 4:8] * b[..., 4:8]).sum(-1, keepdims=True) < 0, -1, 1)
        out = a + (b - a) * share
        return out[..., :3], out[..., 4:8], out[..., 8:11]

    def _splines(self, frames):
        blocks, longest, masks = (self.file.number(self.at + offset) for offset in (0x3C, 0x40, 0x44))
        out = {"position": np.zeros((len(frames), self.count, 3)), "rotation": np.zeros((len(frames), self.count, 4)),
               "scale": np.ones((len(frames), self.count, 3))}
        out["rotation"][..., 3] = 1
        starts = self.file.array(self.at + 0x58, "<u4")[:, 0].tolist()
        base = self.file.start + self.file.local[self.at + 0x98]
        block = np.clip((frames / (longest - 1)).astype(int), 0, blocks - 1)
        for number in np.unique(block).tolist():
            rows = np.nonzero(block == number)[0]
            self._block(base, base + starts[number], masks, out, slice(rows[0], rows[-1] + 1), frames[rows] - number * (longest - 1))
        return out["position"], out["rotation"], out["scale"]

    def _block(self, base, start, masks, out, rows, frames):
        blob, at, block = self.file.blob, start + masks, _Block(self.file.blob, base)
        for track in range(self.count):
            packed, position, rotation, scale = blob[start + 4 * track:start + 4 * track + 4]
            for name, how, mask, fresh in (("position", packed & 3, position, [0.0] * 3), ("rotation", packed >> 2 & 15, rotation, None),
                                           ("scale", packed >> 6, scale, [1.0] * 3)):
                if fresh is None:
                    at = block.turn(at, how, mask, track)
                elif mask:
                    at = block.vector(at, how, mask, fresh, name, track)
                    out[name][rows, track] = fresh
                else:
                    at = block.aligned(at, 4)
        block.work_out(out, rows, frames)


def turned(rotation, turn):
    """Rotations carried around the up axis by "turn" radians each."""
    sin, cos = np.sin(turn / 2), np.cos(turn / 2)
    x, y, z, w = np.moveaxis(rotation, -1, 0)
    return np.stack([cos * x + sin * z, cos * y + sin * w, cos * z - sin * x, cos * w - sin * y], -1)


def path(clip, times):
    """The way of the whole body at the given seconds: (positions, turns), or None for a clip that stays in place."""
    if clip.motion is None or not len(clip.motion):
        return None
    place = np.asarray(times, np.float64) / max(clip.duration, 1e-9) * (len(clip.motion) - 1)
    known = np.arange(len(clip.motion))
    way = np.stack([np.interp(place, known, clip.motion[:, i]) for i in range(4)], 1)
    return way[:, :3], way[:, 3]

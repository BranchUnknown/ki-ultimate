"""The game's textures as .dds files: the pixels stay as they are, only the head is another one.

A texture file: u32 kind (3), version (8), head size, number of records + 1; from 0x8C on a record of 0x50 bytes per
picture (place and size, counted from head size + 12). At the start of the data: width, height, depth, mip levels (u16
from 0x14), then frames and the pixel format."""
import struct

# The pixel format's number -> how a DDS head says it.
FORMATS = {0x0: ("rgba", None), 0x1: ("fourcc", b"DXT1"), 0x5: ("fourcc", b"DXT5"), 0x6: ("fourcc", b"ATI2"),
           0x7: ("dx10", 95), 0xB: ("grey", None), 0xD: ("dx10", 10)}


def dds_head(width, height, depth, mips, kind, cube, size):
    """The 128 (or 148) bytes in front of the pixels. "size" is that of the largest picture."""
    way, value = kind
    flags = 0x1007 | (0x20000 if mips > 1 else 0) | (0x800000 if depth > 1 else 0) | (0x8 if way in ("rgba", "grey") else 0x80000)
    if way == "rgba":
        size, pixels = width * 4, struct.pack("<II4s5I", 32, 0x41, b"\0\0\0\0", 32, 0xFF, 0xFF00, 0xFF0000, 0xFF000000)
    elif way == "grey":
        size, pixels = width, struct.pack("<II4s5I", 32, 0x20000, b"\0\0\0\0", 8, 0xFF, 0, 0, 0)
    else:
        pixels = struct.pack("<II4s5I", 32, 0x4, value if way == "fourcc" else b"DX10", 0, 0, 0, 0, 0)
    caps = 0x1000 | (0x400008 if mips > 1 else 0) | (0x8 if cube or depth > 1 else 0)
    head = b"DDS " + struct.pack("<7I44x", 124, flags, height, width, size, depth if depth > 1 else 0, mips)
    head += pixels + struct.pack("<5I", caps, (0xFE00 if cube else 0) | (0x200000 if depth > 1 else 0), 0, 0, 0)
    if way == "dx10":
        head += struct.pack("<5I", value, 4 if depth > 1 else 3, 0x4 if cube else 0, 1, 0)
    return head


def to_dds(blob):
    """The .dds files of a texture (one per frame of a moving one), or None for a kind this reader does not know."""
    if len(blob) < 0x10 or struct.unpack_from("<2I", blob, 0) != (3, 8):
        return None
    size, records = struct.unpack_from("<2I", blob, 8)
    base, records = size + 12, records - 1
    if records < 1 or len(blob) < max(base + 0x28, 0x8C + 0x50 * records):
        return None
    width, height, depth, mips = struct.unpack_from("<4H", blob, base + 0x14)
    code = struct.unpack_from("<I", blob, base + 0x24)[0]
    kind, cube = FORMATS.get(code >> 16 & 0xFF), code >> 8 & 0xFF == 0
    if kind is None or not mips or records % mips:
        return None
    places = [struct.unpack_from("<2I", blob, 0x8C + 0x50 * i) for i in range(records)]
    if any(base + at + length > len(blob) for at, length in places):
        return None
    pictures = records // mips
    # Either all sizes of the first picture come first, or the largest size of every picture.
    by_picture = mips == 1 or pictures == 1 or places[1][1] < places[0][1]
    faces = 6 if cube and pictures % 6 == 0 else 1
    head = dds_head(width, height, depth, mips, kind, faces == 6, places[0][1])

    def pixels(picture, mip):
        at, length = places[picture * mips + mip if by_picture else mip * pictures + picture]
        return blob[base + at:base + at + length]

    return [head + b"".join(pixels(first + face, mip) for face in range(faces) for mip in range(mips)) for first in range(0, pictures, faces)]

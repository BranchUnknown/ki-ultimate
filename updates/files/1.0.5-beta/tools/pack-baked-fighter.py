"""Encode the pictures of tools/bake-santa-jago-sprites.js: lossless WebP at arcade-style RGB555 precision.

Width and height (4 bytes each) and the RGBA pixels come in, the length (4 bytes) and the WebP file go out, one after another.
"""
from io import BytesIO
import struct
import sys

from PIL import Image


COLOR = [round(round(i * 31 / 255) * 255 / 31) for i in range(256)]
RGBA = COLOR * 3 + list(range(256))


def webp(image):
    stream = BytesIO()
    # (method 1: the files are as small as with 3, in half the time)
    image.point(RGBA).save(stream, "WEBP", lossless=True, method=1)
    return stream.getvalue()


if __name__ == "__main__":
    source, target = sys.stdin.buffer, sys.stdout.buffer
    while head := source.read(8):
        size = struct.unpack("<2I", head)
        encoded = webp(Image.frombytes("RGBA", size, source.read(size[0] * size[1] * 4)))
        target.write(struct.pack("<I", len(encoded)) + encoded)
        target.flush()

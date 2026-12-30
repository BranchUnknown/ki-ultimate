"""Writes .glb files (glTF 2.0): one JSON text and one long block of numbers and pictures."""
import json
import struct

import numpy as np

TYPES = {"f4": 5126, "u4": 5125, "u2": 5123, "i2": 5122}
SHAPES = {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4", 16: "MAT4"}
CORNERS, TRIANGLES = 34962, 34963   # what a block of numbers is for


class Glb:
    def __init__(self):
        self.blocks, self.size = [], 0
        self.data = {"asset": {"version": "2.0", "generator": "KI Ultimate game reader"}, "scene": 0,
                     **{name: [] for name in ("scenes", "nodes", "skins", "meshes", "materials", "textures", "images", "animations", "accessors", "bufferViews")}}

    def add(self, kind, item):
        """Adds a mesh, a material ... and returns its number."""
        self.data[kind].append(item)
        return len(self.data[kind]) - 1

    def view(self, raw, target=None):
        view = {"buffer": 0, "byteOffset": self.size, "byteLength": len(raw), **({"target": target} if target else {})}
        raw += b"\0" * (-len(raw) % 4)
        self.blocks.append(raw)
        self.size += len(raw)
        return self.add("bufferViews", view)

    def numbers(self, rows, target=None, view=None, offset=0, limits=False):
        """Adds a numpy array, one row per item. With "view" its bytes are already there, at "offset"."""
        kind = {"bufferView": self.view(rows.tobytes(), target) if view is None else view, **({"byteOffset": offset} if offset else {}),
                "componentType": TYPES[rows.dtype.str[1:]], "count": len(rows), "type": SHAPES[rows.shape[1]]}
        if limits:
            kind["min"], kind["max"] = rows.min(0).tolist(), rows.max(0).tolist()
        if rows.dtype == np.int16:
            kind["normalized"] = True
        return self.add("accessors", kind)

    def save(self, path):
        data = {name: value for name, value in self.data.items() if value != []}
        text = json.dumps({**data, "buffers": [{"byteLength": self.size}]}, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
        text += b" " * (-len(text) % 4)
        with open(path, "wb") as file:
            file.write(struct.pack("<4s2I", b"glTF", 2, 28 + len(text) + self.size))
            file.write(struct.pack("<I4s", len(text), b"JSON") + text)
            file.write(struct.pack("<I4s", self.size, b"BIN\0"))
            file.writelines(self.blocks)

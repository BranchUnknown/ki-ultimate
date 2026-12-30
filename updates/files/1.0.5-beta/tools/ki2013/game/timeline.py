"""A fighter's move timelines (gameinfo/scriptdata/s_<fighter>): for every move its length and what happens on which frame.

  "EIFF", flags, version, size, "TEVT", flags, version, size, 5, 0, then the number of timelines
  a timeline: name, length in frames, number of events
  an event:   class (HitboxProps, PlaySoundProps ...), two GUIDs, number of properties
  a property: name, size of the value + 4, value
A text is a u32 length and its letters. A value does not say what it is: see value()."""
import struct


def value(raw):
    """One byte is a flag; four are a whole number or, when that would be huge, a fraction; the rest is text."""
    if len(raw) == 1:
        return raw[0]
    if len(raw) == 4:
        whole = struct.unpack("<I", raw)[0]
        if whole < 0x100000:
            return whole
        part = struct.unpack("<f", raw)[0]
        return round(part, 5) if 1e-6 < abs(part) < 1e7 else struct.unpack("<i", raw)[0]
    if len(raw) > 4 and struct.unpack_from("<I", raw)[0] == len(raw) - 4:
        return raw[4:].decode("latin-1")
    return raw.hex()


def read(blob):
    """[{"name", "frames", "events": [{"class", "props"}]}], in the order of the file."""
    if blob[:4] != b"EIFF" or blob[16:20] != b"TEVT":
        raise ValueError("not a file of move timelines")
    at = 0x28

    def number():
        nonlocal at
        at += 4
        return struct.unpack_from("<I", blob, at - 4)[0]

    def text():
        nonlocal at
        size = number()
        if at + size > len(blob):
            raise ValueError("a file of move timelines that ends too early")
        at += size
        return blob[at - size:at].decode("latin-1")

    def event():
        nonlocal at
        kind, props = text(), {}
        text(), text()
        for _ in range(number()):
            name, size = text().strip(), number() - 4
            props[name] = value(blob[at:at + size])
            at += size
        return {"class": kind, "props": props}

    def line():
        name, frames = text(), number()
        return {"name": name, "frames": frames, "events": [event() for _ in range(number())]}

    return [line() for _ in range(number())]

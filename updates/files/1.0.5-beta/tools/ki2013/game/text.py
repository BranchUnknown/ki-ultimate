"""The game's words: gameinfo/strings/strings is the English table, strings_ger, strings_fra ... are the other languages.

A table: u32 version (1), number of texts, place of the list (16), place of the texts; the list has a pair of u32 per
text: CRC-32 of its key in small letters, and where it begins. Texts are UTF-8 and end with a zero byte."""
import struct
import zlib


class Texts:
    def __init__(self, blob):
        version, count, start, self.texts = struct.unpack_from("<4I", blob, 0)
        if version != 1 or start + 8 * count > len(blob):
            raise ValueError("not a table of texts")
        numbers = struct.unpack_from(f"<{2 * count}I", blob, start)
        self.blob, self.places = blob, dict(zip(numbers[::2], numbers[1::2]))

    def get(self, key):
        """The text of a key, or None."""
        place = self.places.get(zlib.crc32(key.strip().lower().encode("utf-8")))
        if place is None:
            return None
        start = self.texts + place
        return self.blob[start:self.blob.index(b"\0", start)].decode("utf-8", "replace")

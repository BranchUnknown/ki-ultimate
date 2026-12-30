"""The game's archives: PAK/DX11/*.pak, "PAK_" version 4, little endian.

  header 28 bytes: "PAK_", version, update level (0 = as released), kind, entry count, name count, group count
  groups: hash, n, n, n hashes. In an update (kind 2) every group list has a head of its own: hash, k, then the k groups
          and k pairs of numbers. Kind 1 has four more bytes behind the groups.
  names:  hash, length, text
  entries, 262 bytes each: name[240] (what stands behind its end is left over), flags u32, offset u64, size u32, type u16, id u32

Files come from several archives. The same name in an archive with a higher update level replaces the older file; an entry
without content replaces nothing."""
import re
import struct
from contextlib import contextmanager
from pathlib import Path

HEAD, ROW = 28, 262
MESH, MATERIAL, TEXTURE, TABLE, XML, TEXT, SKELETON, CLIP, INIT, BANK, TIMELINE, SOUNDS = (
    0x2, 0x3, 0x4, 0x9, 0x15, 0x1A, 0x1C, 0x1D, 0x20, 0x21, 0x34, 0x36)


class GameError(Exception):
    """A problem the player can read and do something about."""


def damaged(path):
    return GameError(f"The game file {Path(path).name} is damaged. Let the store repair the game.")


@contextmanager
def reading(path):
    """Around everything that reads a file of the game: what Windows says when that fails, as a sentence for the player."""
    try:
        yield
    except OSError as error:
        raise GameError(f"The game file {Path(path).name} cannot be read ({error.strerror or error}). Close the game, let the store finish or repair it, and try again.") from error


def plain(name):
    """One spelling for a name from an archive, a table or a material."""
    return re.sub(r"\\+", r"\\", name.strip().lower().replace("/", "\\"))


def _table_start(file, end, kind, names, groups):
    """Where the entries begin. Everything before them only has to be stepped over."""
    at = HEAD

    def numbers(count):
        """The next numbers of the file; the place moves on behind them."""
        nonlocal at
        if at + 4 * count > end:
            raise damaged(file.name)
        file.seek(at)
        raw = file.read(4 * count)
        at += len(raw)
        return struct.unpack(f"<{count}I", raw)

    for _ in range(groups):
        inner = numbers(2)[1] if kind == 2 else 1
        for _ in range(inner):
            size = numbers(3)[1]
            at += 4 * size
        at += 8 * inner if kind == 2 else 0
    at += 4 if kind == 1 else 0
    if names:   # one read instead of thousands: a name is at most a few hundred bytes long
        file.seek(at)
        block, inside = file.read(min(names * 520, end)), 0
        for _ in range(names):
            if inside + 8 > len(block):
                raise damaged(file.name)
            inside += 8 + struct.unpack_from("<I", block, inside + 4)[0]
        at += inside
    return at


class Entry:
    __slots__ = ("name", "type", "offset", "size", "pak", "level")

    def __init__(self, name, kind, offset, size, pak, level):
        self.name, self.type, self.offset, self.size, self.pak, self.level = name, kind, offset, size, pak, level


def read_directory(path):
    """All entries of one archive, names in the plain spelling."""
    with reading(path), open(path, "rb") as file:
        size = path.stat().st_size
        head = file.read(HEAD)
        if len(head) < HEAD or head[:4] != b"PAK_":
            raise GameError(f"The game file {path.name} is not an archive this tool knows.")
        version, level, kind, count, names, groups = struct.unpack_from("<6I", head, 4)
        if version != 4:
            raise GameError(f"The game file {path.name} has a newer format (version {version}) than this tool knows.")
        if not count:
            return []
        start = _table_start(file, size, kind, names, groups)
        if start + count * ROW > size:
            raise damaged(path)
        file.seek(start)
        rows = file.read(count * ROW)
    entries = []
    for at in range(0, len(rows), ROW):
        _, offset, length, kind, _ = struct.unpack_from("<IQIHI", rows, at + 240)
        name = rows[at:at + 240].split(b"\0", 1)[0]
        if not name or offset + length > size:
            raise damaged(path)
        entries.append(Entry(plain(name.decode("latin-1")), kind, offset, length, path, level))
    return entries


class Game:
    """The files of an installed game. Archives are only opened when somebody asks for what is in them."""

    def __init__(self, folder):
        folder = Path(folder)
        places = [folder / "PAK" / "DX11", folder / "Content" / "PAK" / "DX11", folder]
        self.paks = next((place for place in places if (place / "GLOBAL.pak").is_file()), None)
        if self.paks is None:
            raise GameError(f"Killer Instinct is not in {folder}: PAK/DX11/GLOBAL.pak is missing there.")
        self.content = self.paks.parent.parent
        self.files, self.opened, self.handles = {}, set(), {}

    def archives(self, pattern):
        """The archives whose name (without .pak) fits a pattern, upper or lower case."""
        return sorted((path for path in self.paks.glob("*.pak") if re.fullmatch(pattern, path.stem, re.I)), key=lambda path: path.name.lower())

    def open(self, pattern):
        for path in self.archives(pattern):
            if path in self.opened:
                continue
            self.opened.add(path)
            for entry in read_directory(path):
                key = (entry.name, entry.type)
                known = self.files.get(key)
                if entry.size and (known is None or entry.level >= known.level):
                    self.files[key] = entry

    def find(self, name, kind):
        return self.files.get((plain(name), kind))

    def under(self, folder, *kinds):
        """All files below a folder, optionally only some types."""
        start = plain(folder).rstrip("\\") + "\\"
        return [entry for (name, kind), entry in self.files.items() if name.startswith(start) and (not kinds or kind in kinds)]

    def read(self, entry):
        with reading(entry.pak):
            file = self.handles.get(entry.pak) or self.handles.setdefault(entry.pak, open(entry.pak, "rb"))
            file.seek(entry.offset)
            data = file.read(entry.size)
        if len(data) != entry.size:
            raise damaged(entry.pak)
        return data

    def read_all(self, entries):
        """The content of many files, read in the order they lie on the disk."""
        content = {}
        for entry in sorted(entries, key=lambda entry: (str(entry.pak), entry.offset)):
            content[entry.name, entry.type] = self.read(entry)
        return [content[entry.name, entry.type] for entry in entries]

    def get(self, name, kind):
        """The content of a file, or None when the game has no such file."""
        entry = self.find(name, kind)
        return None if entry is None else self.read(entry)

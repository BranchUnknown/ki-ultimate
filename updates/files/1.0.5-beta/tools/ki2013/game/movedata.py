"""movedata/<fighter>.json: every move with its timeline, its row of the game's own frame data and the clip it plays.

Which clip a move plays only stands in the game's locked scripts. So the clip is looked for: by the words of the move's
name in the clip's path, then by length. "match" says how it was found: "name+length", or "name" when the lengths differ
(the move may play a part of a clip it shares, or the clip may be the wrong one)."""
import csv
import io
import re

# Words of a move name -> the words clip names use for them.
WORDS = {"stnd": ["standing"], "crch": ["crouching"], "jmp": ["jumping"], "p": ["punch"], "k": ["kick"], "cl": ["close"],
         "spc": ["specials"], "shdw": ["shadow"], "cmd": ["commandattacks"], "lnk": ["linkers", "linker"],
         "autodbl": ["autodoubles", "autodouble", "auto"], "dsh": ["dash", "dashf", "dashb"], "fwd": ["dashf", "f"],
         "bck": ["dashb", "b"], "air": ["jumping", "air", "inair"]}
NO_WORD = re.compile(r"atk\d*|begin|end|react|\d+")


class Candidate:
    """A clip a move may play: its path below the fighter's folder, its length in frames and the words in it."""

    def __init__(self, path, frames):
        *folders, name = path.split("/")
        self.path, self.frames = path, frames
        self.stem = re.sub(r"(_[rl])?_\d+(_[a-z0-9]+)?$", lambda found: found.group(2) or "", name)
        self.parts = [part for part in self.stem.split("_") if part]
        self.words = {*folders, *self.stem.split("_"), self.stem}
        self.text = "/".join([*folders, self.stem])
        self.found = {}

    def finds(self, word):
        """The clip's word for a word of the move's name, or None. Moves share their words: each is looked for once."""
        if word not in self.found:
            forms = WORDS.get(word, [word])
            self.found[word] = next((form for form in forms if form in self.words or len(form) >= 5 and form in self.text), None)
        return self.found[word]


def words_of(move):
    words = [word for word in move.lower().split("_")[1:] if word]
    if words and re.fullmatch(r"end\d", words[0]):
        words[0] = "enders"
    return [word for word in words if not NO_WORD.fullmatch(word)]


def points(words, frames, clip):
    """How well a clip fits, or None: the share of the move's words it has, less for words only the clip has."""
    forms = [clip.finds(word) for word in words]
    used = {form for form in forms if form}
    if not used:
        return None
    hits = sum(form is not None for form in forms)
    if hits / len(words) < 0.75 and not any(form and word not in WORDS and len(word) >= 5 for word, form in zip(words, forms)):
        return None
    spare = sum(1 for part in clip.parts if not any(part in form for form in used))
    return hits / len(words) - 0.1 * spare + (0.05 if clip.frames == frames else 0)


def match(move, frames, clips):
    """The clip of a move as it stands in the export, or None."""
    words = words_of(move)
    scored = [(score, clip) for clip in clips if words and (score := points(words, frames, clip)) is not None]
    if not scored:
        return None
    scored.sort(key=lambda pair: -pair[0])
    best, clip = scored[0]
    return {"path": clip.path, "frames": clip.frames, "match": "name+length" if clip.frames == frames else "name",
            "other_candidates": [other.path for score, other in scored[1:] if abs(score - best) < 1e-9]}


# What the columns after a move's name hold, in the same order in every table. One fighter's table comes without its line of headings.
HEADINGS = ["Hit Location", "Damage", "Hit Reaction Frames", "Block Reaction Frames", "Impact Frame", "Active Frames", "Recovery after Impact Frame",
            "Frame Advantage on Hit", "Frame Advantage on Block", "Recovery", "Special Characteristics", "Lookup Name"]


def frame_data(blob):
    """The game's frame data table: {move in small letters: {column: text}}."""
    rows = list(csv.reader(io.StringIO(blob.decode("latin-1"), newline=""))) if blob else []
    headed = bool(rows) and "damage" in [cell.strip().lower() for cell in rows[0]]
    columns = [name.strip() for name in rows[0][1:] if name.strip()] if headed else HEADINGS
    return {row[0].strip().lower(): dict(zip(columns, (cell.strip() for cell in row[1:]))) for row in rows[headed:] if row and row[0].strip()}


def table(timelines, rows, clips):
    """All moves; rows of the frame data without a timeline (mostly things a move throws) come last."""
    moves = [{"move": line["name"], "frames": line["frames"], "frame_data": rows.get(line["name"].lower()),
              "animation": match(line["name"], line["frames"], clips), "events": line["events"]} for line in timelines]
    known = {line["name"].lower() for line in timelines}
    return moves + [{"move": name, "frames": None, "frame_data": row, "animation": None, "events": []}
                    for name, row in rows.items() if name not in known]

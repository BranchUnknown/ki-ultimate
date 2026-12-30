"""Materials (.mat): which shader a material uses and which pictures it puts on the mesh. Only the names are read."""
import re

from pak import MATERIAL, plain

PLAIN = ("white", "black", "gray", "grey", "flat")   # pictures of one colour that every material may use


def names(blob):
    """(shader, [picture names]). The names stand in the file as text, the material's own name last."""
    words = [word.group().decode("latin-1") for word in re.finditer(rb"[a-zA-Z_][\x21-\x7e]{3,}(?=\x00)", blob)]
    words = [word for word in words if "/" in word or word in PLAIN]
    if not words:
        return None, []
    return words[0], words[1:-1] if len(words) > 2 else words[1:]


def _numbered(name):
    return [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", name)]


class Materials:
    def __init__(self, game):
        self.game, self.known = game, {entry.name for entry in game.under("characters", MATERIAL)}

    def find(self, name):
        """The file of a material a mesh names. "blank_x" is a stand-in for x."""
        folder, _, last = plain(name).rpartition("\\")
        for wanted in ([last[6:]] if last.startswith("blank_") else []) + [last]:
            if self.game.find(f"{folder}\\{wanted}", MATERIAL):
                return f"{folder}\\{wanted}"
        return None

    def read(self, name):
        """(file name, shader, pictures) of a material, or None. One without a picture of its own gets it from its first
        colour, as the game does it."""
        found = self.find(name)
        if found is None:
            return None
        shader, pictures = names(self.game.get(found, MATERIAL))
        if not pictures or "/" not in pictures[0]:
            for other in sorted((entry for entry in self.known if entry.startswith(found + "_var")), key=_numbered):
                its_shader, its_pictures = names(self.game.get(other, MATERIAL))
                if its_pictures and "/" in its_pictures[0]:
                    return other, its_shader, its_pictures
        return found, shader, pictures

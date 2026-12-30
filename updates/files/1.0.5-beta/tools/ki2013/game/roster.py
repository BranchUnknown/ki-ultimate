"""Which fighters are in an installed game, and what the game itself calls them."""
import re

from pak import MESH, SKELETON, TEXT, TIMELINE, XML
from text import Texts

# (the game keeps Shadow Jago's body in another folder than his moves)
BODY = {"shago": "shadowjago"}


def body_of(fighter):
    folder = BODY.get(fighter, fighter)
    return f"characters/{folder}/{folder}"


def fighters(game):
    """The ids of all fighters this copy of the game has everything of."""
    ids = [match.group(1) for name, kind in game.files if kind == TIMELINE and (match := re.fullmatch(r"gameinfo\\scriptdata\\s_(\w+)", name))]
    return sorted(id for id in ids if game.find(body_of(id), MESH) and game.find(body_of(id), SKELETON))


def display_names(game):
    """{id in small letters: name}. The store's list has an item for every fighter whose name is a key of the text table."""
    texts, items, names = game.get("gameinfo/strings/strings", TEXT), game.get("gameinfo/fightstoreitems", XML), {}
    if not texts or not items:
        return names
    texts = Texts(texts)
    for item in re.findall(r"<Item\b([^>]*)>", items.decode("utf-8", "replace")):
        values = dict(re.findall(r'(\w+)\s*=\s*"([^"]*)"', item))
        key, id = values.get("name", ""), values.get("id", "").lower()
        # (Shadow Jago's id has a second item, an old costume of Jago's)
        if key.upper().startswith("FIGHT_STORE_PREMIUM_") and (id not in names or key.upper().endswith("_" + id.upper())):
            names[id] = texts.get(key) or names.get(id)
    return names

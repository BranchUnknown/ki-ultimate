"""Reads one fighter out of an installed copy of Killer Instinct (2013), into a folder tools/import-character.js reads.
    python export_fighter.py --game "<...>/Content" --list
    python export_fighter.py --game "<...>/Content" --fighter sadira --out "<new folder>" [--parts mesh1,mesh2]
--list ends with one line of JSON: [{"id": "sadira", "name": "Sadira"}, ...].
--fighter prints "EXPORT <percent> <what it does>" and at last "EXPORTED <model>". The folder then holds
  gltf/<fighter>.glb           skeleton, default costume and all clips; <fighter>_props.glb: the same with --parts put on
  movedata/<fighter>.json      all moves: timeline, frame data, clip
  gameinfo/                    the game's tables for the fighter, text.json: the English words of his command list, and
                               impacteffects/: what hits look and sound like
  audio/, wwise_events.csv     the sound banks his moves use, and what is in them
  characters/                  the pictures of his other colors
Nothing is changed in the game's folder."""
import argparse
import errno
import json
import sys
import traceback

from pak import Game, GameError
from roster import display_names, fighters


def sentence(error):
    """What went wrong, in one sentence for the player. What only helps the maker of this tool goes to the other output."""
    if isinstance(error, GameError):
        return str(error)
    print(f"Trouble: {type(error).__name__}: {error} at " + " < ".join(f"{step.name}:{step.lineno}" for step in traceback.extract_tb(error.__traceback__)[:-6:-1]), flush=True)
    if isinstance(error, MemoryError):
        return "This PC ran out of memory. Close other programs and try again."
    if isinstance(error, ImportError):
        return f"Python needs {error.name or 'numpy and Pillow'} for this: python -m pip install numpy pillow"
    if isinstance(error, OSError):   # (trouble with the game's own files is a GameError already)
        if error.errno == errno.ENOSPC or getattr(error, "winerror", None) in (39, 112):
            return "The drive is full. Reading a fighter needs about 1 GB of free space."
        return f"The new files cannot be written ({error.strerror or error}). Check that the folder is not write-protected."
    return "The game's files for this fighter are damaged or newer than this tool. Let the store repair the game and try again."


def main():
    for stream in (sys.stdout, sys.stderr):   # (names are not always in the letters of the PC's own code page)
        stream.reconfigure(encoding="utf-8", errors="replace")
    arguments = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    arguments.add_argument("--game", required=True, help="the game's Content folder")
    arguments.add_argument("--list", action="store_true", help="only list the fighters")
    arguments.add_argument("--fighter", help="a fighter's id from the list")
    arguments.add_argument("--out", help="the new folder for the export")
    arguments.add_argument("--parts", default="", help="more of the fighter's meshes for a second model, with commas between them")
    options = arguments.parse_args()
    game = Game(options.game)
    game.open(".*")
    if options.list:
        names = display_names(game)
        print(json.dumps([{"id": id, "name": names.get(id) or id.title()} for id in fighters(game)]))
        return
    if not options.fighter or not options.out:
        arguments.error("--fighter and --out belong together")
    fighter = options.fighter.lower()
    if fighter not in fighters(game):
        raise GameError(f"{options.fighter} is not in your copy of the game. Start the game once and let it finish installing all fighters.")
    from fighter import Export   # (the list needs neither numpy nor Pillow)
    Export(game, fighter, options.out, [part for part in options.parts.lower().split(",") if part]).run()


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.exit(sentence(error))

"""Writes everything about one fighter into a new folder: see export_fighter.py for what goes where."""
import json
import re
from pathlib import Path

import hkx
import movedata
import sound
import texture
import timeline
from accessories import default_parts
from material import Materials
from mesh import Mesh, MeshError
from model import Model
from pak import BANK, CLIP, INIT, MESH, SKELETON, SOUNDS, TABLE, TEXT, TEXTURE, TIMELINE, XML, GameError, plain, reading
from roster import body_of, fighters
from text import Texts

TABLES = "gameinfo/scriptdata"
IMPACTS = "gameinfo/charactereffects/impacteffects"
SHARED = ("defaultcombostun", "defaultdamagescaling", "charevents", "globalinputmotions", "a_base", "b_base")
ENDINGS = {TABLE: ".csv", XML: ".xml"}


def say(percent, words):
    print(f"EXPORT {percent} {words}", flush=True)


def in_folder_order(name, spelling):
    """The files of a folder before those of the folders in it, each by name: the order Windows lists them in."""
    *folders, file = name.split("/")
    return [(1, folder.upper()) for folder in folders] + [(0, spelling(file + ".glb"))]


class Export:
    def __init__(self, game, fighter, out, parts):
        self.game, self.fighter, self.out, self.parts = game, fighter, Path(out), parts

    def write(self, name, content):
        path = self.out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))
        return path

    def run(self):
        say(2, "Reading the tables")
        self.tables()
        say(4, "Reading the moves")
        clips = self.clips()
        moves = self.moves(clips)
        say(8, "Reading the body")
        model = self.body()
        for i, (name, clip) in enumerate(clips.items()):
            if i % 10 == 0:
                say(20 + 60 * i // len(clips), "Reading the animations")
            model.add_clip(name, clip)
        say(80, "Writing the model")
        (self.out / "gltf").mkdir(parents=True, exist_ok=True)
        path = self.out / "gltf" / f"{self.fighter}.glb"
        model.glb.save(path)
        if self.parts:
            self.wear(model, [(f"{body_of(self.fighter).rpartition('/')[0]}/altcostume/{part}", None) for part in self.parts])
            model.glb.save(path.with_name(f"{self.fighter}_props.glb"))
        for trouble in model.pictures.trouble:
            print(f"Left out the picture {trouble}", flush=True)
        say(88, "Reading the sounds")
        self.sounds(sound.cues_of(moves) | self.impacts())
        say(95, "Reading the other colors")
        self.colors(model)
        print(f"EXPORTED {path}", flush=True)

    def tables(self):
        own = re.compile(rf"(?:framedata\\ki_|[a-z]{{1,2}}_)?{self.fighter}(?:_\w+)?|{self.fighter}[a-z]+")
        for entry in self.game.under(TABLES, *ENDINGS):
            name = entry.name.split("\\", 2)[2]
            if name in SHARED or own.fullmatch(name):
                self.write(entry.name.replace("\\", "/") + ENDINGS[entry.type], self.game.read(entry))
        for name in ("gameinfo/shadowmeter", f"gameinfo/accessories/{self.fighter}accessories"):
            if (content := self.game.get(name, XML)) is not None:
                self.write(name + ".xml", content)
        commands, texts = self.game.get(f"{TABLES}/{self.fighter}commandlist", XML), self.game.get("gameinfo/strings/strings", TEXT)
        if commands and texts:
            commands, texts = re.sub(r"<!--.*?-->", "", commands.decode("latin-1"), flags=re.S), Texts(texts)
            keys = sorted(set(re.findall(r'\b(?:name|command|desc)\s*=\s*"([^"]+)"', commands)))
            words = {key: words for key in keys if (words := texts.get(key)) is not None}
            self.write("gameinfo/text.json", json.dumps(words, ensure_ascii=False, indent=1))

    def impacts(self):
        """What a hit of his looks and sounds like, what he does when he is hit, and what all kinds of bodies do: the files of
        gameinfo/charactereffects/impacteffects without those of another fighter. Returns the sound events in them."""
        others, cues = tuple(id for id in fighters(self.game) if id != self.fighter), set()
        for entry in self.game.under(IMPACTS, XML):
            folder, _, name = entry.name[len(IMPACTS) + 1:].rpartition("\\")
            if folder == "surfaceeffects" or name.startswith(others):   # (surfaceeffects: dust under the feet)
                continue
            content = self.game.read(entry)
            self.write("/".join(filter(None, ("gameinfo/impacteffects", folder, name + ".xml"))), content)
            words = re.sub(r"<!--.*?-->", "", content.decode("latin-1"), flags=re.S)
            cues |= {cue.strip().lower() for cue in re.findall(r'\bSoundFXID\s*=\s*"([^"]+)"', words)}
        return cues

    def clips(self):
        """{name: clip} of all animations: his moves, then his scenes as "cinematic/...". Cameras are none of his."""
        found = {}
        for start, place in (("", "gameplay"), ("cinematic/", "cinematic")):
            folder = f"animation\\{place}\\characters\\{self.fighter}\\"
            files = {entry.name[len(folder):].replace("\\", "/"): entry for entry in self.game.under(folder, CLIP) if "cinematiccamera" not in entry.name.rpartition("\\")[2]}
            names = sorted(files, key=lambda name: in_folder_order(name, str.lower))
            for name, blob in zip(names, self.game.read_all([files[name] for name in names])):
                try:
                    found[start + name] = hkx.Clip(blob)
                except hkx.HavokError as error:
                    print(f"Left out the animation {name}: {error}", flush=True)
        return found

    def moves(self, clips):
        """Writes movedata/<fighter>.json and gives it back."""
        lengths = {name: round(60 * clip.duration) for name, clip in clips.items() if not name.startswith("cinematic/")}
        candidates = [movedata.Candidate(name, lengths[name]) for name in sorted(lengths, key=lambda name: in_folder_order(name, str.upper))]
        rows = movedata.frame_data(self.game.get(f"{TABLES}/framedata/ki_{self.fighter}_frameandmove_datax", TABLE))
        moves = movedata.table(timeline.read(self.game.get(f"{TABLES}/s_{self.fighter}", TIMELINE)), rows, candidates)
        self.write(f"movedata/{self.fighter}.json", json.dumps(moves))
        return moves

    def body(self):
        name = body_of(self.fighter)
        built = Model(self.game, hkx.Skeleton(self.game.get(name, SKELETON)), Materials(self.game))
        parts = self.game.get(f"gameinfo/accessories/{self.fighter}accessories", XML)
        self.wear(built, [(name, None)] + (default_parts(parts, name.rpartition("/")[2]) if parts else []))
        if not built.corners:
            raise GameError(f"The body of {self.fighter} is not in your copy of the game. Let the store finish or repair the installation.")
        return built

    def wear(self, built, parts):
        """Puts meshes on the model: (name, the bone a stiff one hangs on or None)."""
        for name, bone in parts:
            blob = self.game.get(name, MESH)
            try:
                trouble = "it is not in this copy of the game" if blob is None else built.add_mesh(plain(name).rpartition("\\")[2], Mesh(blob), bone)
            except MeshError as error:
                trouble = str(error)
            if trouble:
                print(f"Left out the part {name}: {trouble}", flush=True)

    def sounds(self, cues):
        """Writes the banks and clips that hold these sound events, and the list of all events."""
        listed = next((entry for (name, kind), entry in self.game.files.items() if kind == SOUNDS and name.endswith("\\soundbanksinfo")), None)
        if not listed:
            print("Left out the sounds: the game's list of them is missing", flush=True)
            return
        folder, sounds = listed.name.rpartition("\\")[0], sound.Sounds(self.game.read(listed))
        banks = sounds.used(cues)
        target = "audio/wwise/generatedsoundbanks/windows2022/"
        for name, file, kind in [(bank, bank.lower(), BANK) for bank in banks] + [("shell", "Shell", BANK), ("init", "init", INIT)]:
            content = self.game.get(f"{folder}\\{name}", kind)
            # A dozen other fighters lend him a cry or two for the scenes in which they throw him: not their whole banks
            if content and name.lower().startswith("char_") and len(banks[name]) < sounds.held.get(name, 0) / 4:
                content = sound.with_only(content, banks[name])
            if content:
                self.write(f"{target}{file}.bnk", content)
        for clip in sorted(set().union(*banks.values()) & sounds.streamed):
            path = self.game.content / folder.upper().replace("\\", "/") / "MEDIA" / f"{clip}.wem"
            if path.is_file():
                with reading(path):
                    content = path.read_bytes()
                self.write(f"audio/streamed/{clip}.wem", content)
        sounds.write(self.out / "wwise_events.csv")

    def colors(self, built):
        """The pictures on the model and what they look like in his other colors: <picture>_variation2 and so on. (Some are
        called _var_2 or _v2, and Sadira's lose "_nomask" on the way.)"""
        worn = {plain(name).rpartition("\\")[2] for (name, use), made in built.pictures.done.items() if made and use != "normal"}
        for entry in self.game.under("characters", TEXTURE):
            _, *folder, name = entry.name.split("\\")
            other = re.fullmatch(r"(.+)_(?:variation|var|v)_?\d+", name)
            if len(folder) == 1 and (name in worn or other and {other[1], other[1].replace("_nomask", "")} & worn):
                files = texture.to_dds(self.game.read(entry)) or []
                for file in files[:1]:
                    self.write(f"characters/{folder[0]}/{name}.dds", file)

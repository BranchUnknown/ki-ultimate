"""The game's sounds (Wwise): which banks hold the sounds a fighter's moves play, and which clips lie beside the archives.

audio/wwise/generatedsoundbanks/windows2022/soundbanksinfo is the XML list of all banks with their clips and sound events.
A bank holds its clips itself, of long ones only the beginning: the whole clip is then AUDIO/WWISE/.../MEDIA/<number>.wem."""
import csv
import re
import struct
import xml.etree.ElementTree as ElementTree


def cues_of(moves):
    """The names of the sound events in a fighter's moves. The game does not tell capital and small letters apart, and some
    of its names end in a space."""
    return {str(event["props"].get("Cue Name", "")).strip().lower() for move in moves for event in move["events"] if event["class"] == "PlaySoundProps"}


def with_only(bank, clips):
    """A bank without the clips nobody asked for; everything else in it stays. A bank is a row of chunks (four letters, size,
    content): DIDX lists number, place and size of the clips, DATA behind it holds them."""
    out, at, listed = [], 0, []
    while at + 8 <= len(bank):
        name, size = struct.unpack_from("<4sI", bank, at)
        content, at = bank[at + 8:at + 8 + size], at + 8 + size
        if name == b"DIDX":
            listed, place = [], 0
            for clip, old, length in struct.iter_unpack("<3I", content):
                if str(clip) in clips:
                    listed.append((old, length, struct.pack("<3I", clip, place, length)))
                    place += length + -length % 16
            content = b"".join(row for _, _, row in listed)
        elif name == b"DATA":
            content = b"".join(content[old:old + length] + b"\0" * (-length % 16) for old, length, _ in listed)
        out.append(struct.pack("<4sI", name, len(content)) + content)
    return b"".join(out)


class Sounds:
    def __init__(self, blob):
        self.names, self.held, self.streamed, self.events = {}, {}, set(), []
        for bank in ElementTree.fromstring(blob).iter("SoundBank"):
            name = bank.findtext("ShortName")
            for clip in bank.iterfind("Media/File"):
                self.names[clip.get("Id")] = clip.findtext("ShortName")
                self.held[name] = self.held.get(name, 0) + 1
                if clip.get("Streaming") == "true":
                    self.streamed.add(clip.get("Id"))
            for event in bank.iterfind("Events/Event"):
                clips = list(dict.fromkeys(clip.get("Id") for clip in event.iter("MediaRef")))
                self.events.append((event.get("Id"), event.get("Name"), name, clips))

    def write(self, path):
        """The list of all sound events, for people and for the importer's messages."""
        with open(path, "w", newline="", encoding="utf-8") as file:
            table = csv.writer(file)
            table.writerow(["event_id", "event_name", "bank", "sounds", "wav_names"])
            table.writerows([number, name, bank, len(clips), " | ".join(self.names.get(clip, clip) for clip in clips)] for number, name, bank, clips in self.events)

    def used(self, cues):
        """{bank: numbers of the clips these events play from it}. Sounds of the stages and the music are not a fighter's."""
        banks = {}
        for _, name, bank, clips in self.events:
            if name.lower() in cues and re.match("char_|global", bank, re.I):
                banks.setdefault(bank, set()).update(clips)
        return banks

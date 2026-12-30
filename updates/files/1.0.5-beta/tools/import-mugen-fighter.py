"""Import original or authorized WinMUGEN SFF v1/AIR sprites into an Ultimate fighter pack."""
import argparse
from io import BytesIO
import json
import os
from pathlib import Path
import re
import struct
import time
from tempfile import TemporaryDirectory
from shutil import copyfileobj
from zipfile import ZipFile, BadZipFile

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
# KI_PACK_ROOT: another folder for the packs, as in tools/character-packs.js. An import moves the finished pack into place from there itself
PACKS = Path(os.environ.get("KI_PACK_ROOT") or ROOT / "Custom Characters and Stages")
BASES = "combo fulgore gargos glacius jago kimwu maya orchid sabrewulf spinal tusk".split()
POSES = {"walk": 20, "back": 21, "crouch": 11, "jump": 41, "hit": 5000, "block": 130}
BUTTONS = dict(zip(("QP", "MP", "FP", "QK", "MK", "FK"), (200, 210, 220, 230, 240, 250)))
DIRECTIONS = {"U", "UF", "F", "DF", "D", "DB", "B", "UB"}
MUGEN_BUTTONS = dict(zip("xyzabc", BUTTONS))
PAIRS = {"PP": "PP", "KK": "KK"}  # any two punches / any two kicks pressed together


def text(path):
    raw = path.read_bytes()
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1252", errors="replace")


def sections(path):
    name, fields = None, []
    for line in text(path).splitlines():
        line = line.split(";", 1)[0].strip()
        if line.startswith("[") and line.endswith("]"):
            if name is not None:
                yield name, fields
            name, fields = line[1:-1].strip(), []
        elif name is not None and "=" in line:
            key, value = line.split("=", 1)
            fields.append((key.strip().lower(), value.strip()))
    if name is not None:
        yield name, fields


def character_files(definition):
    values = {(name.lower(), key): value.strip('"')
              for name, fields in sections(definition) for key, value in fields}
    folder = definition.parent.resolve()

    def asset(key, optional=False):
        value = values.get(("files", key))
        if not value:
            if optional:
                return None
            raise ValueError(f"The DEF [Files] section needs {key}.")
        result = (folder / value.replace("\\", "/")).resolve()
        if not result.is_relative_to(folder) or not result.is_file():
            if optional:
                return None
            raise ValueError(f"Could not find {value} inside the character folder.")
        return result

    name = values.get(("info", "displayname")) or values.get(("info", "name")) or definition.stem
    preferred = re.findall(r"\d+", values.get(("info", "pal.defaults"), ""))
    palette_slots = dict.fromkeys([*preferred, *(str(slot) for slot in range(1, 13))])
    palettes = list(dict.fromkeys(file for slot in palette_slots if (file := asset(f"pal{slot}", optional=True))))
    state_keys = [key for section, key in values if section == "files" and re.fullmatch(r"st\d*", key)]
    scripts = list(dict.fromkeys(file for key in ["cmd", *state_keys, "cns"]
                                 if (file := asset(key, optional=True))))
    return name, asset("sprite"), asset("anim"), palettes, scripts, asset("sound", optional=True)


def read_act(path):
    raw = path.read_bytes()
    if len(raw) not in (768, 772):
        raise ValueError(f"ACT palette {path.name} must contain 256 RGB colors.")
    # WinMUGEN ACT files store RGB triplets from index 255 down to index 0.
    return b"".join(raw[i:i+3] for i in range(765, -1, -3))


def extract_snd(path, stage):
    raw = path.read_bytes()
    if len(raw) < 24 or raw[:12] != b"ElecbyteSnd\0":
        raise ValueError(f"{path.name} has no MUGEN SND header.")
    count, offset = struct.unpack_from("<II", raw, 16)
    clips = {}
    for index in range(count):
        if not 24 <= offset <= len(raw)-16:
            raise ValueError(f"Invalid SND entry {index} in {path.name}.")
        following, size, group, sample = struct.unpack_from("<IIii", raw, offset)
        end = offset+16+size
        if end > len(raw) or (index+1 < count and not end <= following <= len(raw)-16):
            raise ValueError(f"Invalid SND audio length at entry {index} in {path.name}.")
        audio = raw[offset+16:end]
        if audio[:4] == b"RIFF" and audio[8:12] == b"WAVE" and (group, sample) not in clips:
            clip = f"sounds/{group}-{sample}.wav"
            dest = stage / clip
            dest.parent.mkdir(exist_ok=True)
            dest.write_bytes(audio)
            clips[group, sample] = clip
        offset = following
    print(f"Extracted {len(clips)} WAV samples from {path.name}.", flush=True)
    return clips


def read_sprites(path, external_palette=None):
    raw = path.read_bytes()
    if len(raw) < 512 or raw[:12] != b"ElecbyteSpr\0":
        raise ValueError("The sprite file has no MUGEN SFF header.")
    if raw[15] == 2:
        return render_sprites(*read_sprites_v2(raw), external_palette)
    if raw[15] != 1:
        raise ValueError("This importer supports MUGEN SFF v1 and v2. This sprite file uses a different SFF version.")
    count, offset = struct.unpack_from("<II", raw, 20)
    sprites, images, previous_palette = {}, [], None
    for index in range(count):
        if not 512 <= offset <= len(raw)-32:
            raise ValueError(f"Invalid SFF sprite header at index {index}.")
        following, size, x, y, group, number, link, shared = struct.unpack_from("<IIhhHHHB", raw, offset)
        if following and not offset+32 <= following <= len(raw):
            raise ValueError(f"Invalid next SFF sprite offset at index {index}.")
        if size:
            end = following or offset+32+size
            if not offset+160 <= end <= len(raw):
                raise ValueError(f"Invalid SFF sprite payload at index {index}.")
            pcx = raw[offset+32:end]
            palette = previous_palette if shared else None
            if palette is None:
                # Some encoders place padding between the palette and the next header.
                marker = pcx.rfind(b"\x0c", 128, len(pcx)-768)
                if marker >= 128:
                    palette = pcx[marker+1:marker+769]
                    pcx = pcx[:marker+769]
                elif external_palette is None or images:
                    raise ValueError(f"SFF sprite {group},{number} has no readable palette.")
            if shared or palette is None:
                pcx += b"\x0c" + (palette or external_palette)
            with Image.open(BytesIO(pcx), formats=["PCX"]) as source:
                if source.mode not in ("P", "L"):
                    raise ValueError(f"SFF sprite {group},{number} is not an indexed PCX.")
                indexed = Image.frombytes("P", source.size, source.tobytes())
            palette = palette or external_palette
        else:
            if link >= len(images):
                raise ValueError(f"Invalid linked SFF sprite at index {index}.")
            indexed, palette = images[link]
        images.append((indexed, palette))
        previous_palette = palette
        sprites.setdefault((group, number), (indexed, palette, x, y))
        offset = following
    if not images:
        raise ValueError("The SFF has no sprites.")
    base_palette = sprites.get((0, 0), (None, images[0][1]))[1]
    return render_sprites(sprites, base_palette, external_palette)


def render_sprites(sprites, base_palette, external_palette):
    """Converts (indexed, palette, x, y) entries to RGBA. Sprites drawn with the character's
    own palette take the selected ACT instead; true-colour sprites (palette None) stay as they are."""
    rendered = {}
    for key, (indexed, palette, x, y) in sprites.items():
        if palette is None:
            sprites[key] = (indexed, x, y)
            continue
        if external_palette is not None and palette == base_palette:
            palette = external_palette
        cache_key = (id(indexed), palette)
        if cache_key not in rendered:
            indexed.putpalette(palette)
            indexed.info["transparency"] = 0
            rendered[cache_key] = indexed.convert("RGBA")
        sprites[key] = (rendered[cache_key], x, y)
    return sprites


def rle8_decode(data, size):
    out, index = bytearray(), 0
    while index < len(data) and len(out) < size:
        value = data[index]
        index += 1
        if value & 0xC0 == 0x40 and index < len(data):
            out += bytes([data[index]]) * (value & 0x3F)
            index += 1
        else:
            out.append(value)
    return bytes(out[:size].ljust(size, b"\0"))


def rle5_decode(data, size):
    out, index = bytearray(), 0
    while index+1 < len(data) and len(out) < size:
        run, length = data[index], data[index+1] & 0x7F
        color = 0
        index += 2
        if data[index-1] & 0x80:
            color = data[index]
            index += 1
        out += bytes([color]) * (run+1)
        for _ in range(length):
            if index >= len(data):
                break
            value = data[index]
            index += 1
            out += bytes([value & 0x1F]) * ((value >> 5)+1)
    return bytes(out[:size].ljust(size, b"\0"))


def lz5_decode(data, size):
    """MUGEN 1.0 LZ5: control bytes select between short colour runs and back references."""
    out = bytearray(size)
    if not data:
        return bytes(out)
    last = len(data)-1
    index, written = 0, 0
    control, bit, recycled, recycled_bits = data[0], 0, 0, 0
    if len(data) > 1:
        index = 1
    while written < size:
        value = data[index]
        if index < last:
            index += 1
        if control & (1 << bit):
            if value & 0x3F == 0:
                distance = ((value << 2) | data[index]) + 1
                if index < last:
                    index += 1
                count = data[index]+2
                if index < last:
                    index += 1
            else:
                recycled |= (value & 0xC0) >> recycled_bits
                recycled_bits += 2
                count = value & 0x3F
                if recycled_bits < 8:
                    distance = data[index]+1
                    if index < last:
                        index += 1
                else:
                    distance = recycled+1
                    recycled, recycled_bits = 0, 0
            while True:
                if written < size:
                    out[written] = out[written-distance] if written >= distance else 0
                    written += 1
                count -= 1
                if count < 0:
                    break
        else:
            if value & 0xE0 == 0:
                count = data[index]+8
                if index < last:
                    index += 1
            else:
                count = value >> 5
                value &= 0x1F
            while count > 0 and written < size:
                out[written] = value
                written += 1
                count -= 1
        bit += 1
        if bit >= 8:
            control, bit = data[index], 0
            if index < last:
                index += 1
    return bytes(out)


def read_sprites_v2(raw):
    """MUGEN 1.0 SFF v2: indexed sprites (raw, RLE8, RLE5, LZ5 or PNG) and a palette table."""
    sprite_offset, sprite_count, palette_offset, palette_count, ldata, _, tdata, _ = struct.unpack_from("<8I", raw, 0x24)
    if sprite_offset+sprite_count*28 > len(raw) or palette_offset+palette_count*16 > len(raw):
        raise ValueError("Invalid SFF v2 sprite or palette table.")
    palettes = []
    for index in range(palette_count):
        _, _, colors, link, offset, length = struct.unpack_from("<HHHHII", raw, palette_offset+index*16)
        if not length and link < len(palettes):
            palettes.append(palettes[link])
            continue
        data = raw[ldata+offset:ldata+offset+length]
        rgb = b"".join(data[i:i+3] for i in range(0, min(len(data), colors*4), 4))
        palettes.append(rgb.ljust(768, b"\0")[:768])
    if not palettes:
        raise ValueError("The SFF v2 file has no palettes.")
    sprites, images = {}, []
    for index in range(sprite_count):
        group, number, width, height, x, y, link, form, _, offset, length, palette_index, flags = struct.unpack_from(
            "<HHHHhhHBBIIHH", raw, sprite_offset+index*28)
        palette = palettes[palette_index] if palette_index < len(palettes) else palettes[0]
        if not length:
            if link >= len(images):
                raise ValueError(f"Invalid linked SFF v2 sprite at index {index}.")
            indexed, linked_palette = images[link]
            entry = (indexed, linked_palette)
        else:
            start = (tdata if flags & 1 else ldata)+offset
            data = raw[start:start+length]
            pixels = width*height
            if form == 0:
                indexed = Image.frombytes("P", (width, height), data[:pixels].ljust(pixels, b"\0"))
            elif form in (2, 3, 4):
                decoder = {2: rle8_decode, 3: rle5_decode, 4: lz5_decode}[form]
                indexed = Image.frombytes("P", (width, height), decoder(data[4:], pixels))
            elif form in (10, 11, 12):
                with Image.open(BytesIO(data[4:]), formats=["PNG"]) as source:
                    if form == 10 and source.mode == "P":
                        indexed = Image.frombytes("P", source.size, source.tobytes())
                    else:
                        indexed, palette = source.convert("RGBA"), None
            else:
                raise ValueError(f"SFF v2 sprite {group},{number} uses unsupported format {form}.")
            entry = (indexed, palette)
        images.append(entry)
        sprites.setdefault((group, number), (*entry, x, y))
    if not sprites:
        raise ValueError("The SFF has no sprites.")
    return sprites, palettes[0]


def read_actions(path):
    actions = {}
    action = None
    persistent, temporary = {}, {}
    boxes = None
    for lineno, line in enumerate(text(path).splitlines(), 1):
        line = line.split(";", 1)[0].strip()
        if not line:
            continue
        section = re.fullmatch(r"\[\s*Begin\s+Action\s+(-?\d+)\s*\]", line, re.I)
        if section:
            action = actions[int(section[1])] = []
            persistent, temporary = {}, {}
            boxes = None
            continue
        if action is None:
            continue
        count = re.fullmatch(r"Clsn([12])(Default)?\s*:\s*\d+", line, re.I)
        if count:
            group = persistent if count[2] else temporary
            boxes = group[int(count[1])] = []
            continue
        box = re.fullmatch(r"Clsn[12]\s*\[\s*\d+\s*\]\s*=\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)", line, re.I)
        if box:
            if boxes is None:
                raise ValueError(f'AIR collision box on line {lineno} has no Clsn declaration.')
            boxes.append(tuple(map(int, box.groups())))
            continue
        fields = [value.strip() for value in line.split(",")]
        if len(fields) < 5 or not re.fullmatch(r"-?\d+", fields[0]):
            continue
        try:
            group, number, x, y, ticks = map(int, fields[:5])
        except ValueError as error:
            raise ValueError(f"Invalid AIR frame on line {lineno}.") from error
        flags = fields[5].upper() if len(fields) > 5 else ""
        collision = {kind: temporary.get(kind, persistent.get(kind, []))[:] for kind in (1, 2)}
        if ticks:
            action.append((group, number, x, y, ticks, flags, collision))
        temporary = {}
        boxes = None
    return actions


def write_json(path, value, *, editable=False):
    path.write_text(json.dumps(value, indent=2 if editable else None,
                               separators=None if editable else (",", ":"))+"\n", encoding="utf-8")


def command_input(expression):
    steps = [part.strip() for part in expression.split(",")]
    # Two punches (x+y, y+z...) or two kicks become the PP / KK pair tokens.
    pair = sorted(part.strip() for part in steps[-1].split("+")) if "+" in steps[-1] else None
    if pair and len(pair) == 2 and pair[0] != pair[1] and all(button in MUGEN_BUTTONS for button in pair):
        group = {"xyz": "PP", "abc": "KK"}
        token = next((name for letters, name in group.items() if all(button in letters for button in pair)), None)
        if token is None:
            return None
        steps[-1] = token
    elif not 1 <= len(steps) <= 9 or steps[-1] not in MUGEN_BUTTONS:
        return None
    # A leading un-timed release is common on quarter-circle motions.
    if len(steps) > 1:
        steps[0] = steps[0].removeprefix("~")
    if any(step not in DIRECTIONS for step in steps[:-1]):
        return None
    return [*steps[:-1], PAIRS.get(steps[-1]) or MUGEN_BUTTONS[steps[-1]]]


def has_hitboxes(frames):
    for frame in frames:
        if frame[-1][1]:
            return True
        if frame[4] < 0:
            break
    return False


def entry_tick(trigger, frames):
    trigger = trigger.strip()
    if re.fullmatch(r"!\s*time", trigger, re.I):
        return 1
    elapsed = re.fullmatch(r"animelemtime\s*\(\s*(\d+)\s*\)\s*=\s*(\d+)", trigger, re.I)
    if elapsed:
        trigger = f"animelem = {elapsed[1]}, = {elapsed[2]}"
    match = re.fullmatch(r"(time|animelem)\s*=\s*(\d+)(?:\s*,\s*=\s*(\d+))?", trigger, re.I)
    if not match:
        return None
    number = int(match[2])
    if match[1].lower() == "time":
        return number+1 if match[3] is None else None
    if not 1 <= number <= len(frames):
        return None
    return 1+sum(max(1, frame[4]) for frame in frames[:number-1])+int(match[3] or 0)


def source_damage(value, life):
    match = re.match(r"(?:(\d+)\s*(?:,|$)|ceil\s*\(\s*(\d+)\s*\*\s*fvar\s*\(\s*0\s*\)\s*\))", value, re.I)
    # Scaled damage such as ceil(ifelse(fvar(11)*23<7, 7, fvar(11)*23)) uses the authored
    # factor: the variable is a damage multiplier that starts at 1.
    scaled = re.search(r"fvar\s*\(\s*\d+\s*\)\s*\*\s*(\d+(?:\.\d+)?)", value, re.I)
    amount = int(match[1] or match[2]) if match else float(scaled[1]) if scaled else None
    return max(1, min(120, round(amount*120/life))) if amount else None


def split_arguments(text_):
    depth, parts, current = 0, [], ""
    for char in text_:
        if char == "," and depth == 0:
            parts.append(current)
            current = ""
            continue
        depth += (char == "(") - (char == ")")
        current += char
    return [*parts, current]


def number_value(value):
    """A literal state or action number, or the default branch of ifelse/cond."""
    value = (value or "").strip()
    if re.fullmatch(r"-?\d+", value):
        return int(value)
    branch = re.fullmatch(r"(?:ifelse|cond)\s*\((.*)\)", value, re.I | re.S)
    if branch:
        parts = split_arguments(branch[1])
        if len(parts) == 3:
            default = number_value(parts[2])
            return default if default is not None else number_value(parts[1])
    # Arithmetic over round-start variables, such as 1200+(var(41)).
    result = ROUND.evaluate(value, numeric=True) if value else None
    if result is not None and result.is_integer():
        return int(result)
    # 250+5*(command="holdback"||p2bodydist x<25): a base number with a situational offset.
    base = re.fullmatch(r"(\d+)\s*\+.*", value, re.S)
    return int(base[1]) if base else None


def state_anim(state, props, records):
    """The action a state plays: its statedef anim, else a ChangeAnim on the first tick."""
    if "anim" in props:
        return number_value(props["anim"])
    first = next((fields.get("value", "") for kind, fields in records if kind == "changeanim"
                  and re.fullmatch(r"!time(?:&&!prevstateno)?|time=0|1",
                                   re.sub(r"\s+", "", fields.get("trigger1", "")).lower())), None)
    return number_value(first) if first is not None else state


def simple_trigger(record, *patterns):
    """True when trigger1 is one of the given expressions and no other trigger applies."""
    trigger = re.sub(r"\s+", "", record.get("trigger1", "")).lower()
    return trigger in patterns and not any(key.startswith("trigger") and key != "trigger1" for key in record)


def spawn_tick(record, action, frames):
    """The tick a spawning controller fires in this action; "other" when it names a different anim."""
    terms = []
    for term in top_level_terms(record.get("trigger1", "")):
        named = re.fullmatch(r"anim\s*=\s*(\d+)", term)
        if named:
            if int(named[1]) != action:
                return "other"
            continue
        terms.append(term)
    return entry_tick(terms[0], frames) if len(terms) == 1 else None


def projectile_cue(record, action, actions, scale, life):
    frames = actions[action]
    tick = spawn_tick(record, action, frames)
    if tick == "other":
        return None
    anim = record.get("projanim", "")
    if tick is None or not anim.isdigit() or not has_hitboxes(actions.get(int(anim), [])):
        return None
    components = {}
    for name in ("velocity", "offset"):
        value = record.get(name, "0")
        pair = re.fullmatch(r"(-?\d+(?:\.\d+)?)(?:\s*,\s*(-?\d+(?:\.\d+)?))?", value)
        if not pair:
            return None
        components[name] = [float(pair[1])*scale, float(pair[2] or 0)*scale]
    time = record.get("projremovetime", "")
    return {"tick":tick,"action":int(anim),"lifetime":min(3600,int(time)) if time.isdigit() and int(time)>0 else 90,
            "damage":source_damage(record.get("damage", ""), life) or 6, **components}


NUMBER = r"-?\d+(?:\.\d+)?"


def helper_cue(record, action, states, controllers, actions, scale, life):
    """A Helper whose own state has a HitDef acts as a projectile: its anim, starting velocity,
    spawn position and lifetime become a projectile cue. Returns None for effect helpers
    (no HitDef) and False for attacking helpers it cannot translate."""
    state = number_value(record.get("stateno", ""))
    props, records = states.get(state, {}), controllers.get(state, [])
    hitdef = next((fields for kind, fields in records if kind == "hitdef"), None)
    if hitdef is None:
        return None
    tick = spawn_tick(record, action, actions[action])
    if tick == "other":
        return None
    anim = state_anim(state, props, records)
    if tick is None or anim is None or not has_hitboxes(actions.get(anim, [])):
        return False
    velset = next((fields for kind, fields in records if kind == "velset"
                   and simple_trigger(fields, "1", "time=0", "!time")), {})
    start = [part.strip() for part in (props.get("velset") or "0,0").split(",")] + ["0"]
    vx, vy = (str(value) if (value := number_value(raw)) is not None else raw
              for raw in (velset.get("x", start[0]), velset.get("y", start[1])))
    position = [part.strip() for part in (record.get("pos") or "0,0").split(",")] + ["0"]
    if not all(re.fullmatch(NUMBER, value) for value in (vx, vy, *position[:2])):
        return False
    lifetime = 180
    for kind, fields in records:
        if kind == "destroyself":
            for key, value in fields.items():
                limit = re.fullmatch(r"time\s*(>=|>|=)\s*(\d+)", value.strip(), re.I) if key.startswith("trigger") else None
                if limit:
                    lifetime = min(lifetime, int(limit[2]) + (limit[1] == ">"))
    return {"tick": tick, "action": anim, "lifetime": max(1, min(3600, lifetime)),
            "damage": source_damage(hitdef.get("damage", ""), life) or 6,
            "velocity": [float(vx)*scale, float(vy)*scale],
            "offset": [float(position[0])*scale, float(position[1])*scale]}


def action_chain(state, states, controllers, actions, scale, life):
    phases, visited = [], set()
    while state not in visited and state >= 100:
        visited.add(state)
        props = states.get(state, {})
        records = controllers.get(state, [])
        action = state_anim(state, props, records)
        if action is None or not actions.get(action):
            break
        # Throws put the opponent in custom states; a TargetBind alone only drags a hit opponent.
        # (attr ..., NT/ST/HT). Strikes with custom hit states still hit as KI reactions.
        if any(kind == "hitdef" and re.search(r",\s*[NSH]Tb", fields.get("attr", ""), re.I) for kind, fields in records):
            return [], "uses a throw controller"
        velocity = next((record.get("x", "") for kind, record in records if kind == "velset"
                         and simple_trigger(record, "1", "time=0", "!time") and "triggerall" not in record), "")
        if not velocity:
            velocity = (props.get("velset", "").split(",") + [""])[0].strip()
        phase = {"action": action, "state": state}
        if re.fullmatch(NUMBER, velocity) and float(velocity):
            phase["velocityX"] = float(velocity)*scale
        projectiles = [shot for kind, record in records if kind == "projectile"
                       and (shot := projectile_cue(record, action, actions, scale, life))]
        projectiles += [shot for kind, record in records if kind == "helper"
                        and (shot := helper_cue(record, action, states, controllers, actions, scale, life))]
        if projectiles:
            phase["projectiles"] = projectiles
        phases.append(phase)
        transitions = [int(record["value"]) for kind, record in records
                       if kind == "changestate" and re.fullmatch(r"animtime\s*=\s*0|!\s*animtime", record.get("trigger1", "").strip(), re.I)
                       and re.fullmatch(r"\d+", record.get("value", ""))
                       and not any(key.startswith("trigger") and key != "trigger1" for key in record)]
        if len(transitions) != 1:
            break
        state = transitions[0]
    if not any(phase.get("projectiles") or has_hitboxes(actions[phase["action"]]) for phase in phases):
        return [], ("spawns a helper attack the importer cannot follow"
                    if any(kind == "helper" for state in visited for kind, _ in controllers.get(state, []))
                    else "has no usable strike animation with Clsn1")
    return phases, None


def sound_reference(value, local_only=False):
    match = re.fullmatch(r"(s?)(\d+)\s*,\s*(\d+|ifelse\s*\(\s*random\s*<\s*\d+\s*,\s*\d+\s*,.*\))", value, re.I)
    if not match or (local_only and not match[1]):
        return None
    sample = re.match(r"(\d+)$|ifelse\s*\(\s*random\s*<\s*\d+\s*,\s*(\d+)", match[3], re.I)
    return int(match[2]), int(sample[1] or sample[2])


def collect_sound_cues(states, controllers, actions, cues):
    for state, records in controllers.items():
        value = states.get(state, {}).get("anim", str(state))
        if not re.fullmatch(r"-?\d+", value):
            continue
        action = int(value)
        if action not in actions:
            continue
        for kind, props in records:
            if kind in ("hitdef", "projectile"):
                for key, contact in (("hitsound", "hit"), ("guardsound", "block")):
                    ref = sound_reference(props.get(key, ""), local_only=True)
                    if ref:
                        # A translated strike has one hit/block cue even when the
                        # source script selects different HitDefs along a chain.
                        cues.setdefault((action, "contact", contact), ref)
            elif kind == "playsnd" and (ref := sound_reference(props.get("value", ""))):
                trigger = props.get("trigger1", "")
                match = re.fullmatch(r"(time|animelem)\s*=\s*(\d+)", trigger, re.I)
                if not match or any(key.startswith("trigger") and key != "trigger1" for key in props):
                    continue
                number = int(match[2])
                if match[1].lower() == "animelem":
                    frames = actions[action]
                    if not 1 <= number <= len(frames):
                        continue
                    number = sum(max(1, frame[4]) for frame in frames[:number-1])
                cues.setdefault((action, "frame", number+1, ref), ref)


HOLD_COMMANDS = {"holddown", "holdup", "holdfwd", "holdback"}
ROUND = None  # Conditions for the character being imported; set by script_moves.


def command_alternatives(term, command_pattern, conditions):
    """Commands a term offers as alternatives. A term like
    command = "qcfx" && NumExplod(20)=0 || command = "qcbx" && NumExplod(20)=1
    keeps the disjuncts whose other conditions are not ruled out. Hold commands are
    directions, not moves, and are read separately."""
    names = []
    for disjunct in split_top_level(term, "||"):
        atoms = [atom.strip() for atom in split_top_level(disjunct.strip(), "&&")]
        found = [name for atom in atoms for name in command_pattern.findall(atom)
                 if name.casefold() not in HOLD_COMMANDS]
        if not found:
            continue
        if len([atom for atom in atoms if any(name.casefold() not in HOLD_COMMANDS
                                              for name in command_pattern.findall(atom))]) > 1:
            return []  # commands that must be pressed together, such as two buttons
        if any(conditions.evaluate(atom) is False for atom in atoms if not command_pattern.search(atom)):
            continue
        names.extend(found)
    return names


def split_top_level(value, operator):
    depth, parts, current, index = 0, [], "", 0
    while index < len(value):
        if value.startswith(operator, index) and depth == 0:
            parts.append(current)
            current, index = "", index+len(operator)
            continue
        depth += (value[index] == "(") - (value[index] == ")")
        current += value[index]
        index += 1
    return [*parts, current]


class Unknown(Exception):
    pass


class Conditions:
    """Evaluates MUGEN trigger expressions that do not depend on the moment: variables at
    their round-start values, a full power bar, player control by a human in a single match.
    Anything else (commands, states, distances, the opponent) is unknown and returns None."""
    TOKEN = re.compile(r'\s*(?:(\d+(?:\.\d+)?)|("[^"]*")|(:=|!=|<=|>=|&&|\|\||\^\^|\*\*|[-+*/%=<>!()\[\],&|~])|([A-Za-z_][\w.]*))')
    VALUES = {"ailevel": 0, "roundstate": 2, "numpartner": 0, "numenemy": 1, "ishelper": 0, "matchover": 0,
              "roundno": 1, "roundsexisted": 0, "palno": 1, "power": 3000, "powermax": 3000, "alive": 1,
              "teammode": "single", "single": "single", "simul": "simul", "turns": "turns", "tag": "tag"}

    def __init__(self, name=""):
        self.vars, self.name = {}, name

    def evaluate(self, expression, numeric=False):
        try:
            expression, position, self.tokens = expression.lower().rstrip(), 0, []
            while position < len(expression):
                match = self.TOKEN.match(expression, position)
                if not match or not match.lastindex:
                    raise Unknown
                self.tokens.append(match.group(match.lastindex))
                position = match.end()
            self.index = 0
            value = self.logic()
            if self.index != len(self.tokens):
                raise Unknown
            if numeric:
                return float(value) if type(value) in (int, float) else None
            return bool(value)
        except (Unknown, ZeroDivisionError, TypeError, IndexError):
            return None

    def peek(self):
        return self.tokens[self.index] if self.index < len(self.tokens) else None

    def take(self, expected=None):
        token = self.peek()
        if token is None or (expected is not None and token != expected):
            raise Unknown
        self.index += 1
        return token

    def logic(self):
        value = self.unary_logic()
        while self.peek() in ("&&", "||", "^^"):
            operator, right = self.take(), self.unary_logic()
            value = (value and right) if operator == "&&" else (value or right) if operator == "||" else bool(value) != bool(right)
        return value

    def unary_logic(self):
        if self.peek() == "!":
            self.take()
            return not self.unary_logic()
        return self.comparison()

    def comparison(self):
        value = self.arithmetic()
        operator = self.peek()
        if operator in ("=", "!=") and self.tokens[self.index+1:self.index+2] in (["["], ["("]) and self.is_range():
            self.take()
            low_bracket = self.take()
            low = self.arithmetic()
            self.take(",")
            high = self.arithmetic()
            high_bracket = self.take()
            inside = (low <= value if low_bracket == "[" else low < value) and (value <= high if high_bracket == "]" else value < high)
            return inside if operator == "=" else not inside
        if operator in ("=", "!=", "<", ">", "<=", ">="):
            self.take()
            right = self.arithmetic()
            return {"=": value == right, "!=": value != right, "<": value < right, ">": value > right,
                    "<=": value <= right, ">=": value >= right}[operator]
        return value

    def is_range(self):
        depth = 0
        for token in self.tokens[self.index+1:]:
            if token in ("[", "("):
                depth += 1
            elif token in ("]", ")"):
                depth -= 1
                if depth == 0:
                    return False
            elif token == "," and depth == 1:
                return True
        return False

    def arithmetic(self):
        value = self.term()
        while self.peek() in ("+", "-"):
            operator, right = self.take(), self.term()
            value = value + right if operator == "+" else value - right
        return value

    def term(self):
        value = self.factor()
        while self.peek() in ("*", "/", "%"):
            operator, right = self.take(), self.factor()
            value = value * right if operator == "*" else value / right if operator == "/" else value % right
        return value

    def factor(self):
        token = self.take()
        if token == "-":
            return -self.factor()
        if token == "(":
            value = self.logic()
            self.take(")")
            return value
        if re.fullmatch(r"\d+(?:\.\d+)?", token):
            return float(token)
        if token.startswith('"'):
            return token[1:-1]
        if token in ("var", "fvar") and self.peek() == "(":
            self.take("(")
            number = int(self.arithmetic())
            self.take(")")
            if self.peek() == ":=":
                raise Unknown
            return self.vars.get((token, number), 0)
        if token == "numhelper" or token == "numexplod" or token == "numprojid" or token == "numtarget":
            if self.peek() == "(":
                self.take("(")
                self.arithmetic()
                self.take(")")
            return 0
        if token == "name":
            return self.name.lower()
        if token in ("ifelse", "cond") and self.peek() == "(":
            self.take("(")
            test = self.logic()
            self.take(",")
            when_true = self.logic()
            self.take(",")
            when_false = self.logic()
            self.take(")")
            return when_true if test else when_false
        if token in self.VALUES and self.peek() != "(" and self.peek() != ",":
            return self.VALUES[token]
        raise Unknown

    def run_varsets(self, records):
        """Applies the VarSet controllers of the round-start state (5900) in order."""
        for kind, props in records:
            if kind != "varset":
                continue
            triggers = {}
            for key, value in props.items():
                if re.fullmatch(r"trigger(?:all|\d+)", key):
                    triggers.setdefault(key, []).append(value)
            if not triggers:
                continue
            every = triggers.pop("triggerall", [])
            if not all(self.evaluate(value) for value in every):
                continue
            if triggers and not any(all(self.evaluate(value) for value in group) for group in triggers.values()):
                continue
            target = value = None
            for key, field in props.items():
                match = re.fullmatch(r"(f?var)\((\d+)\)", key.replace(" ", ""))
                if match:
                    target, value = (match[1], int(match[2])), field
            if target is None and re.fullmatch(r"\d+", props.get("v", "")):
                target, value = ("var", int(props["v"])), props.get("value")
            if target is None and re.fullmatch(r"\d+", props.get("fv", "")):
                target, value = ("fvar", int(props["fv"])), props.get("value")
            if target is not None and value is not None and re.fullmatch(r"-?\d+(?:\.\d+)?", value.strip()):
                self.vars[target] = float(value)


def top_level_terms(value):
    """Split a trigger expression on && outside parentheses, lower-cased."""
    depth, terms, current = 0, [], ""
    value = value.lower()
    index = 0
    while index < len(value):
        char = value[index]
        if value.startswith("&&", index) and depth == 0:
            terms.append(current.strip())
            current, index = "", index+2
            continue
        depth += (char == "(") - (char == ")")
        current += char
        index += 1
    terms.append(current.strip())
    # Strip parentheses that wrap the whole term.
    result = []
    for term in terms:
        while term.startswith("(") and term.endswith(")") and top_level_terms_balanced(term[1:-1]):
            term = term[1:-1].strip()
        result.append(term)
    return [term for term in result if term]


def top_level_terms_balanced(value):
    depth = 0
    for char in value:
        depth += (char == "(") - (char == ")")
        if depth < 0:
            return False
    return depth == 0


def states_in(term):
    """The states a term like (stateno = 200) || (stateno = [230,250]) allows, or None."""
    if not re.search(r"\bstateno\b", term) or re.search(r"&&|!=|\bprevstateno\b", term):
        return None
    found = set()
    for part in term.split("||"):
        part = part.strip().strip("()").strip()
        single = re.fullmatch(r"stateno\s*=\s*(\d+)", part)
        span = re.fullmatch(r"stateno\s*=\s*\[\s*(\d+)\s*,\s*(\d+)\s*\]", part)
        if single:
            found.add(int(single[1]))
        elif span and int(span[2]) - int(span[1]) <= 200:
            found.update(range(int(span[1]), int(span[2])+1))
        else:
            return None
    return found


def power_requirement(triggers, conditions):
    """The power a transition requires (power >= N in its triggerall), in MUGEN power units."""
    need = 0
    for value in triggers:
        for match in re.finditer(r"\bpower\s*(>=|>)\s*((?:ifelse|cond)\s*\([^()]*(?:\([^()]*\)[^()]*)*\)|\d+)", value, re.I):
            amount = conditions.evaluate(match[2], numeric=True)
            if amount is not None:
                need = max(need, int(amount) + (match[1] == ">"))
    return need


def power_number(value):
    value = (value or "").split(",")[0].strip()
    return int(float(value)) if re.fullmatch(NUMBER, value) else 0


def power_spent(phases, states, controllers):
    """Power a move's states take away: negative statedef poweradd and PowerAdd controllers."""
    spent = 0
    for phase in phases or []:
        state = phase.get("state")
        amounts = [power_number(states.get(state, {}).get("poweradd"))]
        amounts += [power_number(fields.get("value")) for kind, fields in controllers.get(state, []) if kind == "poweradd"]
        spent -= sum(amount for amount in amounts if amount < 0)
    return spent


def power_gain(phases, states, controllers):
    """Power a move gives its user: positive poweradd when it starts, HitDef getpower on hit and block."""
    first = (phases or [{}])[0].get("state")
    use = max(0, power_number(states.get(first, {}).get("poweradd")))
    hit = block = 0
    for phase in phases or []:
        for kind, fields in controllers.get(phase.get("state"), []):
            if kind == "hitdef" and fields.get("getpower"):
                parts = [part.strip() for part in fields["getpower"].split(",")]
                hit = max(hit, power_number(parts[0]))
                block = max(block, power_number(parts[1]) if len(parts) > 1 else power_number(parts[0])//2)
                break
    gain = {key: value for key, value in (("hit", hit), ("block", block), ("use", use)) if value}
    return gain or None


def max_power(scripts):
    """[Data] power: the MUGEN power bar's size (1000 per level)."""
    for path in scripts:
        for section, fields in sections(path):
            if section.lower() == "data":
                value = dict(fields).get("power", "")
                if re.fullmatch(r"[1-9]\d*", value):
                    return int(value)
    return 3000


def script_moves(scripts, actions, scale, sound_cues=None, character=""):
    commands, states, controllers, transitions = {}, {}, {}, []
    life = 1000
    for path in scripts:
        state = None
        for section, fields in sections(path):
            props = dict(fields)
            name = section.lower()
            if name == "command" and "name" in props and "command" in props:
                label = props["name"].strip('"')
                commands.setdefault(label.casefold(), []).append((label, command_input(props["command"])))
            elif name == "data" and re.fullmatch(r"[1-9]\d*", props.get("life", "")):
                life = int(props["life"])
            elif match := re.fullmatch(r"statedef\s+(-?\d+)", name):
                state = int(match[1])
                states.setdefault(state, props)
            elif name.startswith("state ") and state is not None:
                kind = props.get("type", "").lower()
                if state == -1 and kind == "changestate":
                    transitions.append((section.partition(",")[2].strip(), fields, props.get("value", "")))
                elif state >= 0:
                    controllers.setdefault(state, []).append((kind, props))

    if sound_cues is not None:
        collect_sound_cues(states, controllers, actions, sound_cues)
    conditions_ = Conditions(character)
    conditions_.run_varsets(controllers.get(5900, []))
    ROUND.vars, ROUND.name = conditions_.vars, conditions_.name
    moves, skipped, seen = [], [], set()
    command_pattern = re.compile(r'(?<![,\w])\bcommand\s*=\s*"([^"]+)"', re.I)
    for label, fields, destination in transitions:
        groups = {}
        for key, value in fields:
            if re.fullmatch(r"trigger(?:all|\d+)", key):
                groups.setdefault(key, []).append(value)
        global_triggers = groups.pop("triggerall", [])
        need = power_requirement(global_triggers, conditions_)
        # Conditions fixed for the whole round (mode variables, power, AI level) either rule
        # this transition out or drop away; the rest is read below.
        if any(conditions_.evaluate(term) is False for value in global_triggers for term in top_level_terms(value)):
            continue
        global_triggers = [term for value in global_triggers for term in top_level_terms(value)
                           if conditions_.evaluate(term) is None]
        groups = {key: [term for value in group for term in top_level_terms(value) if conditions_.evaluate(term) is None]
                  for key, group in groups.items()
                  if not any(conditions_.evaluate(term) is False for value in group for term in top_level_terms(value))}
        all_names = dict.fromkeys(command_pattern.findall(" ".join([*global_triggers, *(value for group in groups.values() for value in group)])))
        if not all_names:
            continue
        # Reuse only routes reachable from normal player control. Combo-only and
        # finisher versions often precede the ordinary move on the same button.
        routes = []
        for group in groups.values():
            terms = [term for value in [*global_triggers, *group] for term in top_level_terms(value)]
            own = [term for value in group for term in top_level_terms(value)]
            free = not own or any(re.fullmatch(r"\(*\s*ctrl\s*\)*", term) or term == "1" for term in own)
            # Starting from the run (100/101) or other movement states is the same as control.
            sources = [states_in(term) for term in own]
            sources = [found for found in sources if found]
            source = sources[0] if len(sources) == 1 else set()
            if source and all(number < 200 for number in source):
                free, source = True, set()
            contact = any(re.fullmatch(r"\(*\s*move(?:contact|hit)\s*(?:=\s*1)?\s*\)*", term) for term in own)
            after = next((int(m[2])+1+(m[1] == ">") for term in own
                          if (m := re.fullmatch(r"time\s*(>=|>)\s*(\d+)", term))), None)
            # animelemtime(N) >= 0 opens the cancel window at element N of the source animation.
            element = next((int(m[1]) for term in own
                            if (m := re.fullmatch(r"animelemtime\s*\(\s*(\d+)\s*\)\s*>=?\s*0", term))), None)
            cancels = []
            for number in sorted(source) if source and (contact or after or element) else []:
                if number not in states:
                    continue
                frames = actions.get(number_value(states[number].get("anim", str(number))), [])
                start = after or (entry_tick(f"animelem = {element}", frames) if element and frames else None) or 1
                cancels.append({"state": number, "minFrame": start, **({"onHit": True} if contact else {})})
            if not free and not cancels:
                continue
            # Every command named in one condition term is an alternative (a || b || c);
            # commands in separate terms must be held together, which a binding cannot express.
            command_terms = [names for term in terms if ":=" not in term
                             and (names := command_alternatives(term, command_pattern, conditions_))]
            holds = {name.casefold() for term in terms for name in command_pattern.findall(term)} & HOLD_COMMANDS
            if len(command_terms) != 1 or len(holds) > 1:
                continue
            prefix = {"holddown": "D", "holdfwd": "F", "holdback": "B", "holdup": "U"}[holds.pop()] if holds else None
            conditions = " ".join(terms)
            distance = re.search(r"\bp2bodydist\s+x\s*<\s*(\d+(?:\.\d+)?)", conditions, re.I)
            for name in dict.fromkeys(command_terms[0]):
                if any(keys for _, keys in commands.get(name.casefold(), [])):
                    for cancel in cancels or [None]:
                        routes.append((name, conditions, float(distance[1])*scale if distance else None, cancel, prefix))
        reason = None
        state = number_value(destination)
        props = states.get(state, {})
        stance = props.get("type", "S").upper()
        action = state_anim(state, props, controllers.get(state, [])) if state is not None else None
        hits = controllers.get(state, [])
        phases = []
        global_text = re.sub(r"f?var\s*\(\s*\d+\s*\)\s*:=", "", " ".join(global_triggers), flags=re.I)
        if not routes:
            reason = "has no supported route from normal player control"
        elif re.search(r"\b(?:p2life|p2movetype|p2stateno|f?var\s*\(|numpartner\s*>|numenemy\s*>|enemy\s*,\s*name\s*=|teammode\s*=\s*simul)",
                       global_text, re.I):
            reason = "requires an opponent, team or script-variable condition"
        elif stance not in ("S", "C", "A"):
            reason = "requires a non-playable state"
        elif state is None or action is None or not actions.get(action):
            reason = "uses a computed state or animation"
        else:
            phases, reason = action_chain(state, states, controllers, actions, scale, life)
        for name, conditions, reach, cancel, prefix in routes or [(name,"",None,None,None) for name in all_names]:
            bindings = commands.get(name.casefold(), [])
            if reason or not any(keys for _, keys in bindings):
                skipped.append({"name": name, "reason": reason or "unsupported input syntax"})
                continue
            damage = next((damage for kind, props in hits if kind == "hitdef"
                           and (damage := source_damage(props.get("damage", ""), life))), 6)
            for command_name, keys in bindings:
                if not keys:
                    continue
                # A held direction (holddown, holdfwd...) becomes part of a one-button input,
                # except down on crouching moves, where the crouch already implies it.
                if prefix and len(keys) == 1 and not (prefix == "D" and stance == "C"):
                    keys = [prefix, *keys]
                pose = "air" if stance == "A" else "crouch" if stance == "C" else "stand" if (
                    len(keys) == 1 or re.search(r"(?<!\w)statetype\s*=\s*s\b", conditions, re.I)) else "any"
                binding = (tuple(keys), pose, reach, tuple(cancel.values()) if cancel else None)
                if binding in seen:
                    continue
                seen.add(binding)
                cost = max(need, power_spent(phases, states, controllers))
                gain = power_gain(phases, states, controllers)
                moves.append({"name": label or command_name, "input": keys, "action": int(action),
                              "damage": damage, "stance": pose,"state":state,
                              **({"meterCost": cost} if cost else {}), **({"meterGain": gain} if gain else {}),
                              **({"phases": phases} if len(phases) > 1 or len(phases[0]) > 2 else {}),
                              **({"cancel": cancel} if cancel else {}),
                              **({"maxDistance": reach} if reach is not None else {})})
    return moves, skipped


def standalone_moves(actions, source, scripts, scale, sound_cues=None, character=""):
    skipped = []
    if source:
        data = json.loads(text(source))
        if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(data.get("moves"), list):
            raise ValueError("Moves JSON needs version 1 and a moves array.")
        moves = data["moves"]
        poses = data.get("poses", {})
        if sound_cues is not None:
            script_moves(scripts, actions, scale, sound_cues, character)
        if not isinstance(poses, dict) or any(pose not in POSES or type(action) is not int or not actions.get(action)
                                             for pose, action in poses.items()):
            raise ValueError("Moves JSON poses must map standard pose names to existing AIR action numbers.")
    else:
        poses = {}
        moves, skipped = script_moves(scripts, actions, scale, sound_cues, character)
        if moves:
            print(f"Bound {len(moves)} inputs from MUGEN scripts. Skipped {len(skipped)} unsupported routes.", flush=True)
        else:
            moves = [{"name": button, "input": [button], "action": action, "damage": 6}
                     for button, action in BUTTONS.items() if has_hitboxes(actions.get(action, []))]
            print(f"Bound {len(moves)} standard AIR attacks as a fallback.", flush=True)
    if not moves:
        print("No standard attacks bound. Use air-actions.json to add moves in moves.json.", flush=True)
    result, commands = [], set()
    for index, move in enumerate(moves, 1):
        if not isinstance(move, dict):
            raise ValueError("Each move must be an object.")
        name, action, command, damage = (move.get(key) for key in ("name", "action", "input", "damage"))
        if not isinstance(name, str) or not name.strip() or type(action) is not int or not actions.get(action):
            raise ValueError(f"Move {index} needs a name and an existing AIR action.")
        if (not isinstance(command, list) or not 1 <= len(command) <= 9
                or not all(isinstance(token, str) for token in command)
                or (command[-1] not in BUTTONS and command[-1] not in PAIRS) or any(token not in DIRECTIONS for token in command[:-1])):
            raise ValueError(f"{name}: use direction tokens followed by one attack button.")
        stance = move.get("stance", "any")
        if stance not in ("any", "stand", "crouch", "air"):
            raise ValueError(f"{name}: stance must be any, stand, crouch or air.")
        reach = move.get("maxDistance")
        if reach is not None and (type(reach) not in (int, float) or not 0 <= reach <= 1024):
            raise ValueError(f"{name}: maxDistance must be between 0 and 1024.")
        cancel = move.get("cancel")
        if cancel is not None and (not isinstance(cancel,dict) or type(cancel.get("state")) is not int
                                   or type(cancel.get("minFrame")) is not int or cancel["minFrame"]<1):
            raise ValueError(f"{name}: invalid follow-up state or timing.")
        binding = (tuple(command), stance, reach, (cancel["state"],cancel["minFrame"]) if cancel else None)
        if binding in commands:
            raise ValueError(f"{name}: duplicate input.")
        commands.add(binding)
        if type(damage) is not int or not 1 <= damage <= 120:
            raise ValueError(f"{name}: damage must be a whole number from 1 to 120.")
        cost = move.get("meterCost", 0)
        if type(cost) not in (int, float) or cost < 0:
            raise ValueError(f"{name}: meterCost must be a number from 0.")
        result.append({"name": name.strip(), "input": command, "action": action,
                       **({"meterCost": cost} if cost else {}),
                       **({"meterGain": move["meterGain"]} if isinstance(move.get("meterGain"), dict) else {}),
                       **({"state": move["state"]} if type(move.get("state")) is int else {}),
                       **({"cancel": cancel} if cancel else {}),
                       **({"phases": move["phases"]} if "phases" in move else {}),
                       **({"stance": stance} if stance != "any" else {}),
                       **({"maxDistance": reach} if reach is not None else {}),
                       "damage": damage, **({"active": move["active"]} if "active" in move else {})})
    return result, {**{pose: action for pose, action in POSES.items() if actions.get(action)}, **poses}, skipped


def usable_action(frames, sprites):
    visible, length = False, 0
    for group, number, _, _, ticks, _, _ in frames:
        if group >= 0 and number >= 0:
            if (group, number) not in sprites:
                return f"missing sprite {group},{number}"
            visible = True
        length += max(ticks, 1)
        if length > 3600:
            return "exceeds 3600 ticks"
        if ticks < 0:
            break
    return None if visible else "no visible sprites"


def write_sprite_palette(stage, index, sprites, textures, anchors):
    color = stage / f"color-{index}"
    color.mkdir(parents=True)
    image_index, images = {}, bytearray()
    for (group, number, flip_h, flip_v), (texture, width, height) in textures.items():
        image = sprites[group, number][0] if group >= 0 and number >= 0 else Image.new("RGBA", (1, 1))
        if flip_h:
            image = image.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
        if flip_v:
            image = image.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        stream = BytesIO()
        image.resize((width, height), Image.Resampling.NEAREST).save(stream, "PNG")
        payload = stream.getvalue()
        image_index[texture] = [len(images), len(payload), "image/png"]
        images.extend(payload)
    header = json.dumps(image_index, separators=(",", ":")).encode()
    (color/"textures.kipack").write_bytes(b"KITP"+struct.pack("<I", len(header))+header+images)
    write_json(color/"anchors.json", anchors)


def build_pack(definition, folder, base, mapping, scale, name=None, moves_file=None, palette_files=None, game=None):
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 _-]{0,63}", folder):
        raise ValueError("Enter a new pack folder using letters, numbers, spaces, hyphens or underscores.")
    output = PACKS / folder
    identifier = "ultimate_" + re.sub(r"[^a-z0-9]+", "_", folder.lower()).rstrip("_")
    if output.exists():
        raise ValueError(f"Pack folder already exists: {output}")
    for manifest in PACKS.glob("*/pack.json"):
        try:
            existing = json.loads(manifest.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            continue
        if (existing.get("fighter") or {}).get("id") == identifier:
            raise ValueError("That fighter ID already exists. Use a different pack folder name.")
    display, sprite_file, air_file, declared_palettes, scripts, sound_file = character_files(definition)
    palette_files = list(dict.fromkeys(palette_files or declared_palettes)) or [None]
    if len(palette_files) > 12:
        raise ValueError("A pack supports up to 12 ACT palettes.")
    print("Reading WinMUGEN sprites and AIR actions", flush=True)
    first_palette = palette_files[0]
    sprites = read_sprites(sprite_file, read_act(first_palette) if first_palette else None)
    actions = read_actions(air_file)
    moves = []
    poses = {}
    skipped = {}
    sound_cues = {} if sound_file else None
    if mapping[0] is None:
        candidates = [action for action, frames in sorted(actions.items()) if not usable_action(frames, sprites)]
        if not candidates:
            raise ValueError("No usable idle AIR action was found.")
        mapping[0] = 0 if 0 in candidates else candidates[0]
    if not base:
        if len(mapping) != 1:
            raise ValueError("Extra slot mappings are for KI2 base imports. Use Moves JSON for standalone moves.")
        skipped = {action: error for action, frames in actions.items()
                   if (error := usable_action(frames, sprites))}
        usable = {action: frames for action, frames in actions.items() if action not in skipped}
        if mapping[0] not in usable:
            raise ValueError(f"Idle AIR action {mapping[0]} is unavailable: {skipped.get(mapping[0], 'action not found')}.")
        info_name = next((value.strip('"') for section, fields in sections(definition) if section.lower() == "info"
                          for key, value in fields if key == "name"), display)
        moves, poses, skipped_commands = standalone_moves(usable, moves_file, scripts, scale, sound_cues, info_name)
        ordered = dict.fromkeys([mapping[0], *poses.values(), *(move["action"] for move in moves), *sorted(usable)])
        mapping = dict(enumerate(ordered))
    anchors, entries, collision = [], [], {}
    textures, samples, catalog = {}, {}, {}
    idle_portrait = None
    for slot, action in mapping.items():
        key = f"main:{slot}:0"
        frames = []
        for group, number, dx, dy, ticks, flags, boxes in actions.get(action, []):
            if group < 0 or number < 0:
                image, x, y = Image.new("RGBA", (1, 1)), 0, 0
            else:
                try:
                    image, x, y = sprites[group, number]
                except KeyError as error:
                    raise ValueError(f"AIR action {action} references missing sprite {group},{number}.") from error
                if slot == 0 and idle_portrait is None:
                    idle_portrait = image
            flip_h, flip_v = "H" in flags, "V" in flags
            sprite_key = (group, number, flip_h, flip_v)
            if sprite_key not in textures:
                texture = f"sprite-{len(textures)}.png"
                textures[sprite_key] = (texture, max(1, round(image.width*scale)), max(1, round(image.height*scale)))
            texture, width, height = textures[sprite_key]
            x = image.width-x if flip_h else x
            y = image.height-y if flip_v else y
            anchor = (texture, (x-dx)*scale, 10+(y-dy)*scale, width, height)
            if anchor not in samples:
                samples[anchor] = len(anchors)
                anchors.append(anchor)
            sample = samples[anchor]
            hit = [rectangle(box, scale) for box in boxes[1]]
            hurt = [rectangle(box, scale) for box in boxes[2]]
            tick_count = max(1, ticks)
            if len(frames)+tick_count > 3600:
                raise ValueError(f"AIR action {action} exceeds 3600 ticks.")
            for _ in range(tick_count):
                frames.append(sample)
                if not base or hit or hurt:
                    collision[f"{key}/{len(frames)}"] = {"hit":hit,"hurt":hurt}
            if ticks < 0:
                break
        if not frames:
            raise ValueError(f"AIR action {action} has no drawable frames.")
        duration = len(frames)/60
        entry = {"key":key,"frames":frames,"duration":duration,"pose_times":[i/60 for i in range(len(frames))]}
        if slot == 0:
            entry.update(loop=True,timed=frames[::2]+[frames[-1]])
        if not base:
            entry["airAction"] = action
            hit_ticks = [tick for tick in range(1, len(frames)+1) if collision[f"{key}/{tick}"]["hit"]]
            catalog[action] = {"action": action, "animation": key, "ticks": len(frames),
                               "suggestedActive": [[hit_ticks[0], hit_ticks[-1]]] if hit_ticks else []}
        entries.append(entry)
    for move in moves:
        phases = move.get("phases", [{"action": move["action"]}])
        if (not isinstance(phases, list) or not phases or len(phases)>16
                or any(not isinstance(phase, dict) or type(phase.get("action")) is not int or phase["action"] not in catalog
                       or type(phase.get("velocityX", 0)) not in (int, float) or not -64 <= phase.get("velocityX", 0) <= 64
                       for phase in phases) or phases[0]["action"] != move["action"]):
            raise ValueError(f"{move['name']}: invalid action sequence.")
        count, hit_ticks = 0, []
        for phase in phases:
            info = catalog[phase["action"]]
            key = info["animation"]
            hit_ticks.extend(count+tick for tick in range(1,info["ticks"]+1) if collision[f"{key}/{tick}"]["hit"])
            count += info["ticks"]
        if not hit_ticks and any(phase.get("projectiles") for phase in phases):
            continue
        if not hit_ticks:
            raise ValueError(f"{move['name']}: its AIR action needs at least one Clsn1 hitbox.")
        ranges = move.get("active", [[hit_ticks[0],hit_ticks[-1]]])
        if (not isinstance(ranges, list) or not ranges
                or any(not isinstance(pair, list) or len(pair) != 2 or any(type(tick) is not int for tick in pair)
                       or not 1 <= pair[0] <= pair[1] <= count for pair in ranges)
                or any(a[1] >= b[0] for a, b in zip(ranges, ranges[1:]))
                or any(not any(start <= tick <= end for tick in hit_ticks) for start, end in ranges)):
            raise ValueError(f"{move['name']}: each active range needs a hitbox and must fit the animation in order.")
    if idle_portrait is None:
        raise ValueError("The idle action needs a visible sprite.")
    print(f"Writing {len(entries)} animations. Skipped {len(skipped)} unusable AIR actions.", flush=True)
    with TemporaryDirectory(prefix=".mugen-import-", dir=PACKS) as temporary:
        stage = Path(temporary) / "pack"
        for index, palette_file in enumerate(palette_files):
            if palette_file:
                print(f"Baking ACT palette: {palette_file.name}", flush=True)
            variant = sprites if not index else read_sprites(sprite_file, read_act(palette_file))
            write_sprite_palette(stage, index, variant, textures, anchors)
            del variant
        write_json(stage/"frames.json",{"version":1,"entries":entries})
        portrait = sprites.get((9000,1),(idle_portrait,0,0))[0].copy()
        portrait.thumbnail((400,400), Image.Resampling.LANCZOS)
        portrait.save(stage/"portrait.png")
        fighter = {"id":identifier,"name":name or display,
                   "portraitUrl":"portrait.png","model":{"sprites":"frames.json","colors":[None]*len(palette_files),
                    "paletteNames":[file.stem if file else "Original" for file in palette_files]}}
        if base:
            fighter["gameplayId"] = f"ki2_{base}"
        else:
            fighter.update(standalone=True, moveData="moves.json")
            power = max_power(scripts)
            meter = {"name": "Ki", "bars": max(1, min(9, round(power/1000))), "size": power/max(1, min(9, round(power/1000)))}
            write_json(stage/"moves.json", {"version": 1, "meter": meter, "poses": poses, "moves": moves}, editable=True)
            write_json(stage/"air-actions.json", {"version": 1, "actions": sorted(catalog.values(), key=lambda entry: entry["action"]),
                       "skipped": [{"action": action, "reason": reason} for action, reason in sorted(skipped.items())],
                       "skippedCommands": skipped_commands}, editable=True)
        if collision:
            fighter["collisionData"] = "collision.json"
            write_json(stage/"collision.json",{"version":1,"frames":collision})
        if sound_file:
            try:
                clips = extract_snd(sound_file, stage)
            except ValueError as error:
                print(f"Sound import skipped: {error}", flush=True)
            else:
                bound_actions = {phase["action"] for move in moves for phase in move.get("phases", [move])}
                cues = [{"move": action, "event": event, "clip": clips[ref],
                         **({"animation": action, "frame": detail} if event == "frame" else {"contact": detail})}
                        for (action, event, detail, *_), ref in sound_cues.items()
                        if action in bound_actions and ref in clips]
                if cues:
                    fighter["audioCues"] = cues
                    fighter["audioCueGain"] = 0.25
                    print(f"Bound {len(cues)} attack sound cues.", flush=True)
        if game:
            fighter["origin"] = game.strip()[:12]
        write_json(stage/"pack.json",{"version":1,"fighter":fighter})
        move_folder(stage, output)
    if not PACKS.name.startswith(".fighter-add-"):
        print(f"Finished: {output}", flush=True)


def move_folder(made, target):
    """Windows refuses this as long as a scanner looks at one of the new files, so it is tried for ten seconds."""
    for left in range(40, -1, -1):
        try:
            return made.rename(target)
        except PermissionError:
            if not left:
                raise
            time.sleep(0.25)


def rectangle(box, scale):
    x1,y1,x2,y2 = box
    return [min(x1,x2)*scale,min(y1,y2)*scale,(abs(x2-x1)+1)*scale,(abs(y2-y1)+1)*scale]


def unpack_zip(filename, target):
    with ZipFile(filename) as archive:
        entries = archive.infolist()
        if len(entries) > 10000 or sum(entry.file_size for entry in entries) > 1024**3:
            raise ValueError("Choose a ZIP containing one MUGEN fighter (up to 1 GiB unpacked).")
        for entry in entries:
            parts = entry.filename.replace("\\", "/").rstrip("/").split("/")
            # Mac zips carry __MACOSX/._name copies and .DS_Store; they are never part of the fighter
            if ".." not in parts and (parts[0] == "__MACOSX" or any(re.match(r"\.[^.]", part) for part in parts)):
                continue
            if any(not part or part.startswith(".") or part.endswith((" ", ".")) or
                   re.search(r'[<>:"|?*\x00-\x1f]', part) or
                   re.match(r"^(con|prn|aux|nul|com[0-9Ã‚Â¹Ã‚Â²Ã‚Â³]|lpt[0-9Ã‚Â¹Ã‚Â²Ã‚Â³])(?:\.|$)", part, re.I)
                   for part in parts):
                raise ValueError(f"Unsafe path in MUGEN ZIP: {entry.filename}")
            destination = target.joinpath(*parts)
            if entry.is_dir():
                destination.mkdir(parents=True, exist_ok=True)
            else:
                destination.parent.mkdir(parents=True, exist_ok=True)
                with archive.open(entry) as source, destination.open("xb") as output:
                    copyfileobj(source, output)


def find_fighters(folder):
    """The fighter DEFs below a folder, one per fighter folder.

    Many downloads hold several DEFs for one fighter (a MUGEN 1.0 and a WinMUGEN version, extra modes). MUGEN itself
    loads the DEF named after its folder, so that one wins; otherwise the shortest name does.
    """
    found = {}
    for definition in sorted(folder.rglob("*")):
        if definition.suffix.lower() != ".def" or not definition.is_file():
            continue
        try:
            character_files(definition)
        except (OSError, ValueError):
            continue
        found.setdefault(definition.parent, []).append(definition)
    return [min(files, key=lambda file: (file.stem.lower() != parent.name.lower(), len(file.stem), file.stem.lower()))
            for parent, files in found.items()]


def extract_character_zip(filename, target):
    unpack_zip(filename, target)
    fighters = find_fighters(target)
    if not fighters:
        raise ValueError("There is no MUGEN fighter in this ZIP (a .def file with its .sff and .air files).")
    if len(fighters) > 1:
        raise ValueError(f"This ZIP holds {len(fighters)} fighters. Unzip it and import one fighter folder at a time.")
    return fighters[0]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("definition", type=Path)
    parser.add_argument("folder", nargs="?")
    parser.add_argument("--base", choices=BASES)
    parser.add_argument("--moves", type=Path, help="standalone move definitions in JSON")
    parser.add_argument("--palette", type=Path, action="append", help="select an ACT palette; repeat to bake multiple palettes")
    parser.add_argument("--name")
    parser.add_argument("--game", help="the game the fighter comes from, shown beside the name (KIU by default)")
    parser.add_argument("--idle", type=int, help="AIR action to use for idle (auto-detect by default)")
    parser.add_argument("--scale", type=float, default=1)
    parser.add_argument("--map", action="append", default=[], metavar="SLOT=ACTION")
    parser.add_argument("--list", action="store_true")
    parser.add_argument("--unpack", type=Path, metavar="FOLDER", help="only unpack the ZIP into this folder")
    parser.add_argument("--find", action="store_true", help="only list the fighter DEFs below this folder, as JSON")
    args = parser.parse_args()
    try:
        if args.unpack:
            return unpack_zip(args.definition, args.unpack)
        if args.find:
            return print(json.dumps([str(file) for file in find_fighters(args.definition)]))
        if args.definition.suffix.lower() == ".zip":
            with TemporaryDirectory(prefix="ki-mugen-") as directory:
                args.definition = extract_character_zip(args.definition, Path(directory))
                execute_import(args)
        else:
            execute_import(args)
    except (OSError, ValueError, struct.error, BadZipFile) as error:
        parser.exit(1, f"{error}\n")


def execute_import(args):
    if args.list:
        name, _, air, palettes, _, _ = character_files(args.definition)
        print(json.dumps({"name":name,"actions":sorted(read_actions(air)),"palettes":[str(file) for file in palettes]}))
        return
    if not args.folder or not 0 < args.scale <= 4:
        raise ValueError("Choose a pack folder. Sprite scale must be above 0 and at most 4.")
    if args.base and args.moves:
        raise ValueError("Moves JSON requires standalone mode. Omit --base.")
    mapping = {0:args.idle}
    for pair in args.map:
        slot, action = map(int, pair.split("=",1))
        if not 1 <= slot <= 255 or slot in mapping:
            raise ValueError("Map each KI2 animation slot from 1Ã¢â‚¬â€œ255 at most once. Use Idle action for slot 0.")
        mapping[slot] = action
    build_pack(args.definition,args.folder,args.base,mapping,args.scale,args.name,args.moves,args.palette,args.game)


ROUND = Conditions()

if __name__ == "__main__":
    main()

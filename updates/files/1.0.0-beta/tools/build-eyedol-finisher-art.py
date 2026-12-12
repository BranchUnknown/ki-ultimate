"""Decode every streamed KI1 animation bank (the effect table 8800D960: finishers, Ultras, specials, win poses,
dance, acid death, the screen splat (13), Eyedol's roar...) for each fighter and costume.
Bank 19 (acid death) is drawn in the dissolve palette 37; '19g' is the green copy for Eyedol's fireball No Mercy.
KI2 (pass "kinst2"): its 13 streamed tables (880164D8 + n * 0x58; scripts, move starts and reactions pick them),
bank n = table n. KI2 rebinds the streamed chunk's animation id the same way (stream tick, 880... -1C2 flag).
These original-resolution assets are shared by both texture modes; no invented upscale.
"""
import sys, os, struct, json, math
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'ki-arcade/tools'))
import artdump as art
GAME = art.GAME
OUT = os.path.join(ROOT, 'ki-arcade/out/art', GAME, 'finishers')
os.makedirs(OUT, exist_ok=True)

def green_palette():
    result = []
    for i in range(128):
        color = struct.unpack_from('<H', art.PALBANK, 37 * 256 + i * 2)[0]
        v = max(color & 31, (color >> 5) & 31, (color >> 10) & 31)
        rnd = lambda x: math.floor(x + .5)
        g, r, b = min(31, rnd(v * 2.6)), rnd(v * 2.6 * .35), rnd(v * 2.6 * .12)
        result.append(art.rgb555(color if i == 0 else r | (g << 5) | (b << 10)))
    return result

def bank_palette(index):
    return [art.rgb555(struct.unpack_from('<H', art.PALBANK, index * 256 + i * 2)[0]) for i in range(128)]

EFFECTS = range(21) if GAME == 'kinst' else range(13)   # KI1: 21+ repeat effect 0's table
total = 0
for fighter in range(1, 12):
    folder = os.path.join(OUT, str(fighter)); os.makedirs(folder, exist_ok=True)
    for old in os.listdir(folder):
        if old.endswith('.png'): os.remove(os.path.join(folder, old))
    metadata = {'type': fighter, 'costumes': {}}
    for costume in range(6):
        animations = []
        for effect in list(EFFECTS) + (['19g'] if GAME == 'kinst' else []):
            source = 19 if effect == '19g' else effect
            table = art.pw(0x8800D960 + source * 8) if GAME == 'kinst' else 0x880164D8 + source * 0x58
            lba, sectors = struct.unpack_from('<IH', art.prog, table - art.B + (fighter - 1) * 8)
            if not sectors: continue
            data = art.disk.read(lba, sectors)
            pal = green_palette() if effect == '19g' else bank_palette(37) if effect == 19 and GAME == 'kinst' else art.palette(art.costume_palette(fighter, costume))
            # Bank headers with repeated IDs have a second draw section. Retain
            # both source chunks so the renderer can select the authored bank.
            for chunk_index, (chunk, aid, offsets, size) in enumerate(art.chunks(data)):
                frames = []
                for index, relative in enumerate(offsets):
                    off = chunk + relative
                    if relative >= size - 16 or off >= len(data) - 64:
                        frames.append({'empty': True}); continue
                    try:
                        info, rgba = art.decode_frame(data, off, pal)
                    except (ValueError, IndexError, struct.error):
                        info, rgba, _ = art.decode_additive(data, off, art.default_ramp(fighter))
                    file = '%s-c%d-s%d-a%d-f%d.png' % (effect, costume, chunk_index, aid, index)
                    art.png(os.path.join(folder, file), info['w'], info['h'], rgba)
                    info.update(file=file, asset='arcade/art/%s/finishers/%d/%s' % (GAME, fighter, file), sourceScale=1,
                                offset=0x40000000 + (190 if effect == '19g' else effect) * 0x100000 + costume * 0x10000 + off)
                    frames.append(info); total += 1
                animations.append({'id': aid, 'effect': effect, 'sectionIndex': chunk_index, 'frames': frames})
        metadata['costumes'][str(costume)] = animations
    with open(os.path.join(folder, 'meta.json'), 'w') as f: json.dump(metadata, f, separators=(',', ':'))
print('Decoded %d original streamed-bank frames across the %s cast and six costumes' % (total, GAME))

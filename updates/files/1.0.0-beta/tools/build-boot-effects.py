"""Decode KI1's boot-loaded shared effect animations (hit sparks, blood, dust...): the chunk chain at offset 0x4D00 of
the palette bank (LBA 2730, loaded to 88090100), drawn with the palette in actor +8C. Palettes: the spark rows'
(68, 69, 71, 72; table 880343B4) and Glacius' / Cinder's costume palettes (their sparks use the victim's own).
KI2 (pass "kinst2"): palette bank LBA 400 (485 sectors, 88090100), chain at 0x5C00; spark rows (table 88030A60) use
palettes 67, 68, 69, 72 and no costume override (emitter 88012358).
Output ki-arcade/out/art/<game>/effects/: p<pal>-a<anim>-s<k>-f<n>.png + meta.json {pal: {anim: [frames]}}.
"""
import sys, os, struct, json
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '../..'))
sys.path.insert(0, os.path.join(ROOT, 'ki-arcade/tools'))
import artdump as art
GAME = art.GAME
OUT = os.path.join(ROOT, 'ki-arcade/out/art', GAME, 'effects')
os.makedirs(OUT, exist_ok=True)
bank = art.PALBANK
chunks, o = [], 0x4D00 if GAME == 'kinst' else 0x5C00
while o < len(bank) - 8:
    aid, cnt, size = struct.unpack_from('<HHI', bank, o)
    if not (0 < cnt < 200 and 16 < size < 0x40000): break
    chunks.append((o, aid, cnt, size)); o += size
palettes = [68, 69, 71, 72] + [6 * (t - 1) + c + 1 for t in (5, 7) for c in range(6)] if GAME == 'kinst' else [7, 67, 68, 69, 72, 76]   # 7: shared-bank child 122; 76: the READY (88014D4C) and TIME OUT (88014BE0) banners, chunk 31 (matched pixel for pixel against the board) (Orchid 100, Sabrewulf 56: SPAWN_CHILD palette 0x87)
meta, total = {}, 0
for pal in palettes:
    colours = [art.rgb555(struct.unpack_from('<H', art.PALBANK, pal * 256 + i * 2)[0]) for i in range(128)]
    anims, seen = {}, {}
    for (o, aid, cnt, size) in chunks:
        section = seen.get(aid, 0); seen[aid] = section + 1
        frames = []
        for n in range(cnt):
            rel = struct.unpack_from('<I', bank, o + 8 + 4 * n)[0]
            off = o + rel
            if rel >= size - 16: frames.append({'empty': True}); continue
            try:
                info, rgba = art.decode_frame(bank, off, colours)
            except (ValueError, IndexError, struct.error):
                info, rgba, _ = art.decode_additive(bank, off, 12 if aid == 200 and GAME == 'kinst' else 7 if pal == 7 and GAME == 'kinst2' else 0)   # spark actors keep ramp +8E = 0; KI2 shared-bank children carry (palette & 127) in +8E (ramp 7); Cinder's embers (anim 200) are pale (ramp 12)
            file = 'p%d-a%d-s%d-f%d.png' % (pal, aid, section, n)
            art.png(os.path.join(OUT, file), info['w'], info['h'], rgba)
            info.update(file=file, asset='arcade/art/%s/effects/%s' % (GAME, file), sourceScale=1)
            frames.append(info); total += 1
        if section == 0: anims[str(aid)] = frames
    meta[str(pal)] = anims
with open(os.path.join(OUT, 'meta.json'), 'w') as f: json.dump(meta, f, separators=(',', ':'))
print('Decoded %d boot effect frames (%d animations x %d palettes)' % (total, len(chunks), len(palettes)))

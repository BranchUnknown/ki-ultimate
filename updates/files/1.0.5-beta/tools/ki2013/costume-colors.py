"""The other colors of a KI (2013) export: characters/<fighter>/<texture>_variation2.dds and up, whole textures for the
ones inside the model. Writes colors.json (the first color is the model as it is) and the PNGs it names, for the bake.
    python costume-colors.py <model.glb> <characters folder> <output folder> ['{"texture": ["Default", ...names]}']
Writes nothing when the fighter has no variations."""
import io
import json
import re
import struct
import sys
from pathlib import Path

from PIL import Image

MOST = 6


def main(model, characters, output, names="{}"):
    with open(model, "rb") as file:
        head = file.read(20)
        data = json.loads(file.read(struct.unpack_from("<I", head, 12)[0]))
        binary = file.tell() + 8
        images = []
        for image in data.get("images", []):
            if not image.get("name") or "bufferView" not in image:
                continue
            view = data["bufferViews"][image["bufferView"]]
            file.seek(binary + view.get("byteOffset", 0))
            images.append((image["name"], Image.open(io.BytesIO(file.read(view["byteLength"])))))
    variations = {}
    for name in {name for name, _ in images if not name.lower().endswith("_nm")}:  # (colors only, no surface maps)
        for file in Path(characters).glob("*/*.dds") if Path(characters).is_dir() else []:
            # (written _variation2, _variation_2, _var2 or _v2; Sadira's hair is "sadira_hair_cm" and "sadira_nomask_hair_cm_v3")
            match = re.fullmatch(r"(.+)_(?:variation|var|v)_?(\d+)", file.stem, re.I)
            if not match or name in variations.get(int(match[2]), {}) and match[1].lower() != name.lower():
                continue
            if match[1].lower() == name.lower() or match[1].lower().replace("_nomask", "") == name.lower():
                variations.setdefault(int(match[2]), {})[name] = file
    if not variations:
        return
    output = Path(output)
    output.mkdir()
    named = next((names for texture, names in json.loads(names).items() if any(texture == name for name, _ in images)), [])
    colors = [{"name": named[0] if named else "Default"}]
    for number in sorted(variations)[:MOST - 1]:
        textures = {}
        for name, image in images:
            if name not in variations[number]:
                continue
            with Image.open(variations[number][name]) as source:
                color = source.convert("RGB").resize(image.size, Image.LANCZOS)
            clear = image.mode in ("RGBA", "LA", "PA")
            if clear:  # cut-outs come from the model's own picture
                color.putalpha(image.convert("RGBA").getchannel("A"))
            file = f"{number}-{len(textures)}.png"
            color.save(output/file, compress_level=1)
            textures[name + ("*" if clear else "")] = file
        colors.append({"name": named[len(colors)] if len(colors) < len(named) else f"Color {number}", "textures": textures})
    (output/"colors.json").write_text(json.dumps(colors), encoding="utf-8")
    print(f"Found {len(colors)} colors.", flush=True)


if __name__ == "__main__":
    main(*sys.argv[1:5])

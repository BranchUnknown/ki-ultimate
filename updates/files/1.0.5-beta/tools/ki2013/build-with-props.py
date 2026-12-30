"""A KI (2013) fighter with the things he pulls out of nowhere: Rash's boot, ram horns, tongue, wrecking ball and bike.
They are meshes on his own skeleton that the PAK tools' build_gltf.py leaves out. The animations keep them four metres
under the floor until they are needed. Writes gltf/<fighter>_props.glb next to the plain model; import-character.js
then draws from that one.
    python build-with-props.py <PAK tools folder> <export folder> <fighter> <part> [part ...]
A part is a mesh name in characters/<fighter>/altcostume without ".mesh". The default costume is always added."""
import glob
import os
import sys


def main(tools, export, fighter, parts):
    sys.path.insert(0, tools)
    import build_gltf as build
    find = build.find_bone_tables

    def bones(blob, base, size, skeleton, most):
        # The first name of the list can sit right behind a stray printable byte ("Ubind_spine1"): the reader then
        # starts one name late, and every bone of that mesh is the next one's.
        names, palette = find(blob, base, size, skeleton, most)
        if names:
            block = blob[base:base + size]
            at = block.find(names[0].encode() + b"\0" + names[1].encode() + b"\0") if len(names) > 1 else -1
            before = block[max(0, at - 64):at - 1].split(b"\0")[-1].decode("latin-1") if at > 1 and block[at - 1] == 0 else ""
            lost = next((before[i:] for i in range(1, len(before)) if before[i:] in skeleton), None)
            if lost:
                names = [lost] + names
        return names, palette

    build.find_bone_tables = bones
    folder = os.path.join(export, "characters", fighter, "altcostume")
    meshes = sorted(glob.glob(os.path.join(folder, "acc00", "*.mesh"))) + [os.path.join(folder, part + ".mesh") for part in parts]
    missing = [mesh for mesh in meshes if not os.path.exists(mesh)]
    if missing:
        raise SystemExit("Missing: " + ", ".join(missing))
    print(build.build(export, os.path.join(export, "gltf"), fighter, costume=meshes, out_name=fighter + "_props"))


if __name__ == "__main__":
    if len(sys.argv) < 5:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:])

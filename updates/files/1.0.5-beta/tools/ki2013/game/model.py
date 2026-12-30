"""The model of a fighter: his skeleton, his meshes with their pictures, and all his clips, for one .glb file."""
import io

import numpy as np
from PIL import Image

import hkx
import texture
from glb import CORNERS, TRIANGLES, Glb
from pak import TEXTURE, plain

ROOT = "S_XForm"
# Changes smaller than this are only the noise of the game's packed numbers: metres, parts of a rotation, scale.
STILL, REST = {"translation": 1e-5, "rotation": 4e-5, "scale": 1e-3}, {"translation": 1e-5, "rotation": 2.5e-4, "scale": 1e-3}


def matrix(position, rotation, scale):
    x, y, z, w = rotation
    out = np.eye(4)
    out[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * scale
    out[:3, 3] = position
    return out


def product(a, b):
    """Rotations a after b (x, y, z, w in the last axis)."""
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
                     aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


class Pictures:
    """The game's textures as pictures inside the model."""

    def __init__(self, game, glb):
        self.game, self.glb, self.done, self.trouble = game, glb, {}, []

    def _encode(self, name, use):
        entry = self.game.find(name, TEXTURE)
        files = entry and texture.to_dds(self.game.read(entry))
        if not files:
            return None
        picture, out = Image.open(io.BytesIO(files[0])), io.BytesIO()
        if use == "cut" and picture.mode == "RGBA" and picture.getextrema()[3][0] < 250:
            picture.save(out, "PNG", compress_level=1)
            return out.getvalue(), "image/png"
        picture = picture.convert("RGB")
        if use == "normal":   # only two of the three directions are stored
            flat = np.asarray(picture, np.float32) / 127.5 - 1
            up = np.sqrt(np.clip(1 - flat[..., 0] ** 2 - flat[..., 1] ** 2, 0, 1))
            picture = Image.fromarray(np.clip((np.dstack([flat[..., :2], up]) + 1) * 127.5, 0, 255).astype(np.uint8))
        picture.save(out, "JPEG", quality=90)
        return out.getvalue(), "image/jpeg"

    def get(self, name, use):
        """(texture number, kind of file) of a picture, or None. use: "color", "cut" (with holes) or "normal"."""
        if "/" not in name:
            return None
        if (name, use) not in self.done:
            try:
                made = self._encode(name, use)
            except (OSError, ValueError, SyntaxError) as error:
                made = self.trouble.append(f"{name}: {error}")
            if made:
                image = self.glb.add("images", {"bufferView": self.glb.view(made[0]), "mimeType": made[1], "name": plain(name).split("\\")[-1]})
                made = self.glb.add("textures", {"source": image}), made[1]
            self.done[name, use] = made
        return self.done[name, use]


class Model:
    def __init__(self, game, skeleton, materials):
        self.glb, self.skeleton, self.materials, self.looks, self.times = Glb(), skeleton, materials, {}, {}
        self.pictures = Pictures(game, self.glb)
        self.number = {name: i for i, name in reversed(list(enumerate(skeleton.names)))}
        self.root = self.number[ROOT] if ROOT in self.number else skeleton.parents.index(-1)
        # Every clip turns the root by itself; the game's rest pose for it is another one than the meshes were made for.
        self.rest = {"translation": skeleton.positions, "rotation": skeleton.rotations.copy(), "scale": skeleton.scales}
        roots = [i for i, parent in enumerate(skeleton.parents) if parent < 0]
        self.rest["rotation"][roots] = 0, 0, 0, 1
        self.corners = 0
        self._bones(roots)

    def _bones(self, roots):
        self.places, plain_values = [], {"translation": [0, 0, 0], "rotation": [0, 0, 0, 1], "scale": [1, 1, 1]}
        for i, (name, parent) in enumerate(zip(self.skeleton.names, self.skeleton.parents)):
            pose = {part: values[i].tolist() for part, values in self.rest.items()}
            node = {"name": name, **{part: value for part, value in pose.items() if value != plain_values[part]}}
            self.glb.add("nodes", node)
            place = matrix(*pose.values())
            if parent >= 0:
                self.glb.data["nodes"][parent].setdefault("children", []).append(i)
                place = self.places[parent] @ place
            self.places.append(place)
        unbind = np.linalg.inv(np.stack(self.places)).transpose(0, 2, 1).reshape(-1, 16).astype(np.float32)
        self.glb.add("skins", {"joints": list(range(len(self.places))), "inverseBindMatrices": self.glb.numbers(unbind), "skeleton": roots[0]})
        self.glb.add("scenes", {"nodes": roots})

    def material(self, name):
        """The number of a material by its name in a mesh."""
        if name not in self.looks:
            found = self.materials.read(name) if name else None
            path, shader, pictures = found or (name or "none", None, [])
            look = {"name": plain(path).split("\\")[-1], "pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 0.8}, "doubleSided": True}
            if found:
                look["extras"] = {"shader": shader, "textures": pictures}
                cut = any(word in (shader or "") for word in ("hair", "trans"))
                color = self.pictures.get(pictures[0], "cut" if cut else "color") if pictures else None
                normal = self.pictures.get(pictures[2], "normal") if len(pictures) > 2 and "_nm" in pictures[2] else None
                if color:
                    look["pbrMetallicRoughness"]["baseColorTexture"] = {"index": color[0]}
                    look.update({"alphaMode": "MASK", "alphaCutoff": 0.5} if color[1] == "image/png" else {})
                if normal:
                    look["normalTexture"] = {"index": normal[0]}
            self.looks[name] = self.glb.add("materials", look)
        return self.looks[name]

    def add_mesh(self, name, mesh, bone=None):
        """Adds a mesh; with "bone" it is a stiff part made around that bone. Returns why it had to stay out, or None."""
        positions, normals, joints, weights = mesh.positions, mesh.normals, mesh.joints, mesh.weights
        if bone:
            if bone not in self.number:
                return f"its bone {bone} is not in the skeleton"
            place = self.places[self.number[bone]]
            positions = (positions.astype(np.float64) @ place[:3, :3].T + place[:3, 3]).astype(np.float32)
            normals = normals.astype(np.float64) @ place[:3, :3].T
            normals = (normals / np.maximum(np.linalg.norm(normals, axis=1, keepdims=True), 1e-6)).astype(np.float32)
            joints, weights = np.zeros_like(joints), np.zeros_like(weights)
            joints[:, 0], weights[:, 0] = self.number[bone], 1
        else:
            known = [name in self.number for name in mesh.bones]
            if sum(known) * 2 < len(known) or not known:
                return "it belongs to another skeleton"
            bones = np.array([self.number.get(name, self.root) for name in mesh.bones], np.uint16)
            joints = np.where(weights > 0, bones[joints], 0).astype(np.uint16)
        corners = {"POSITION": self.glb.numbers(positions, CORNERS, limits=True), "NORMAL": self.glb.numbers(normals, CORNERS),
                   "TEXCOORD_0": self.glb.numbers(mesh.places, CORNERS), "JOINTS_0": self.glb.numbers(joints, CORNERS), "WEIGHTS_0": self.glb.numbers(weights, CORNERS)}
        # (the game's level designers' stand-in materials are on helpers nobody sees)
        parts = [{"attributes": corners, "indices": self.glb.numbers(triangles[:, None], TRIANGLES), "material": self.material(material)}
                 for material, triangles in mesh.parts if not material.startswith("materials/design/")]
        name += f"@{bone}" if bone else ""
        if parts:
            node = self.glb.add("nodes", {"name": name + "_mesh", "mesh": self.glb.add("meshes", {"name": name, "primitives": parts}), "skin": 0})
            self.glb.data["scenes"][0]["nodes"].append(node)
            self.corners += len(positions)
        return None

    def _poses(self, clip, times):
        """The bones a clip knows and their positions, rotations and scales at every time."""
        tracks = {}
        for track, (name, number) in enumerate(zip(clip.tracks, clip.bones)):
            bone = self.number.get(name) if name else number if number < len(self.skeleton.names) else None
            if bone is not None:
                tracks.setdefault(bone, track)
        if self.root not in tracks:
            return None
        bones = list(tracks)
        values = dict(zip(("translation", "rotation", "scale"), (part[:, list(tracks.values())] for part in clip.sample(times))))
        if clip.additive:   # it holds the difference to the rest pose
            values["translation"] += self.rest["translation"][bones]
            values["rotation"] = product(self.rest["rotation"][bones], values["rotation"])
            values["scale"] *= self.rest["scale"][bones]
        way = hkx.path(clip, times)
        if way:
            at = bones.index(self.root)
            values["translation"][:, at] += way[0]
            values["rotation"][:, at] = hkx.turned(values["rotation"][:, at], way[1])
        return bones, values

    def _keys(self, part, bones, values):
        """[(bone, keys)] of the bones whose "part" is not the rest pose's. One that moves gets a key for every frame, so
        that a key's number is its frame's; one that stands still gets a single key."""
        rest = self.rest[part][bones]
        if part == "rotation":   # q and -q are the same rotation: no jumps from one to the other
            signs = np.where((values[1:] * values[:-1]).sum(-1) < 0, -1, 1).cumprod(0)
            values[1:] *= signs[..., None]
            rest = rest * np.where((values[0] * rest).sum(-1, keepdims=True) < 0, -1, 1)
        moves = np.ptp(values, axis=0).max(-1) > STILL[part]
        apart = np.abs(values[0] - rest).max(-1) > REST[part]
        packed = np.rint(np.clip(values, -1, 1) * 32767).astype("<i2") if part == "rotation" else values.astype("<f4")
        return [(bone, packed[:, i] if moves[i] else packed[:1, i]) for i, bone in enumerate(bones)
                if moves[i] or apart[i] or bone == self.root and part != "scale"]

    def add_clip(self, name, clip):
        """Adds a clip; returns False when it has nothing to do with this skeleton (a camera, a thing somebody throws)."""
        times = clip.times()
        posed = self._poses(clip, times)
        if posed is None:
            return False
        tracks = [(part, *track) for part, values in posed[1].items() for track in self._keys(part, posed[0], values)]
        if len(times) > 1 and not any(len(keys) > 1 for _, _, keys in tracks):   # a still pose has a length, too
            times = times[[0, -1]]
            tracks = [(part, bone, np.repeat(keys, 2, 0) if bone == self.root and part == "translation" else keys) for part, bone, keys in tracks]
        view, at, samplers, channels = self.glb.view(b"".join(keys.tobytes() for _, _, keys in tracks)), 0, [], []
        for part, bone, keys in tracks:
            samplers.append({"input": self._moments(times[:len(keys)]), "output": self.glb.numbers(keys, view=view, offset=at)})
            channels.append({"sampler": len(channels), "target": {"node": bone, "path": part}})
            at += keys.nbytes
        self.glb.add("animations", {"name": name, "samplers": samplers, "channels": channels})
        return True

    def _moments(self, times):
        """The number of the list of moments keys lie on. Clips of the same length share one."""
        key = times.tobytes()
        if key not in self.times:
            self.times[key] = self.glb.numbers(times.astype("<f4")[:, None], limits=True)
        return self.times[key]

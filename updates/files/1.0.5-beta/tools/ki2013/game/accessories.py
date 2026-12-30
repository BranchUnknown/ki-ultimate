"""The parts a fighter wears when nothing else was chosen: gameinfo/accessories/<fighter>accessories.xml.

  <Accessories Name="characters\\<folder>\\<folder>">     one per costume; a later one with the same name counts
    <Accessory Name="Default_2" Slot="2">                 the part of slot 2 nobody has to buy
      <SkeletonAttachedMesh [LeftFacingOnly|RightFacingOnly]><Name>mesh</Name>...    a part with bones
      <SimpleAttachedMesh><Name>mesh</Name><Bone>bone</Bone>...                      a stiff part that follows one bone
Some of the files are not proper XML, so they are read with patterns."""
import re

COSTUME = re.compile(r'<Accessories\s+Name="([^"]+)"[^>]*>(.*?)</Accessories>', re.S)
PART = re.compile(r'<Accessory\s+Name="([^"]+)"\s+Slot="(\d+)"[^>]*?(?:/>|>(.*?)</Accessory>)', re.S)
MESH = re.compile(r"<(SkeletonAttachedMesh|SimpleAttachedMesh)([^>]*)>(.*?)</\1>", re.S)


def _meshes(body):
    """(mesh, bone or None) of one part. The model looks to the right; what is only seen from the other side stays away."""
    for _, facing, inside in MESH.findall(body):
        name, bone = (re.search(rf"<{tag}>\s*(.*?)\s*</{tag}>", inside, re.S) for tag in ("Name", "Bone"))
        if name and "RightFacingOnly" not in facing and not re.search(r"<DefaultToVisible>\s*false", inside, re.I):
            yield name.group(1).lower().replace("/", "\\"), bone.group(1) if bone else None


def default_parts(blob, folder):
    """The parts of a costume (its folder below "characters") in the order of their slots."""
    text, slots = re.sub(r"<!--.*?-->", "", blob.decode("utf-8", "replace"), flags=re.S), {}
    for name, body in COSTUME.findall(text):
        if name.lower().replace("/", "\\").split("\\")[-1] != folder:
            continue
        slots = {}
        for part, slot, inside in PART.findall(body):
            if part.lower().startswith("default"):
                slots.setdefault(int(slot), []).extend(_meshes(inside))
    return list(dict.fromkeys(mesh for slot in sorted(slots) for mesh in slots[slot]))

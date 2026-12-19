#!/usr/bin/env python3
"""Package KI Ultimate for macOS as a local, unsigned UDIF installer image.

The image holds exactly the files the Windows release installer packs (tools/installer/build-installer.ps1): the list
.gitignore lets into the public repository, read through a throwaway git index, minus development-only custom packs.
No ROM, disk image or extracted arcade asset goes in. Install KI Ultimate.command copies the game to ~/Games and then
builds the arcade data from the player's own MAME files with tools/release/build-data.js, as the Windows setup does.
"""

import argparse
import io
import json
import plistlib
import re
import struct
import subprocess
import tarfile
import tempfile
import uuid
import zlib
from pathlib import Path

import pycdlib


PROJECT = Path(__file__).resolve().parents[2]
SECTOR = 512
BLOCK = 1024 * 1024
PART_SIZE = 2 * 1024**3
# the Windows installer's refusals (build-installer.ps1): content that must never be packed
REFUSE = [r'^docs/', r'^test/(?!board_fight\.js$)', r'(^|/)PLAN\.md$', r'^PROGRESS\.md$', r'^assets/fighters/santa-',
          r'^img/fighters/santa-', r'^audio/Santa', r'^js/engine/gen/ki1\.js$', r'^assets/stills/', r'\.wav$',
          r'^assets/holiday-cosmetics/', r'^Custom Characters and Stages/Santa Orchid/', r'^audio/2013/', r'^audio/Unused/',
          r'(^|/)2013/', r'^Stages/(Aria Pinnacle|Astral Plane|Downtown Demolition|Shadow Tiger Lair)/', r'^img/KI Logo\.gif$',
          r'^img/dojo', r'(^|/)ki-arcade/', r'\.chd$', r'(^|/)kinst2?_l\w+\.bin$', r'(^|/)kinst2?\.zip$']
REQUIRED = ('index.html', 'localhost.command', 'tools/dev-server.js', 'tools/release/build-data.js')


def image_files(source):
    """A self-updating installer image (tools/release/stage-installer-image.js): every file in it."""
    files = sorted(p.relative_to(source).as_posix() for p in source.rglob('*') if p.is_file())
    for need in ('packages/packages.json', 'packages/installed-manifest.json', 'version.json', *(r for r in REQUIRED if r != 'index.html')):
        if need not in files:
            raise SystemExit(f'The installer image lacks {need}')
    for bad in REFUSE:
        hit = next((f for f in files if re.search(bad, f)), None)
        if hit:
            raise SystemExit(f'Refusing to pack {hit} (excluded content).')
    return files


def release_files(source=PROJECT):
    """The public release's file list, decided by .gitignore alone (never by a git history). An installer image
    (with packages/installed-manifest.json) is packed whole instead."""
    source = Path(source)
    if (source / 'packages' / 'installed-manifest.json').is_file():
        return image_files(source)
    with tempfile.TemporaryDirectory(prefix='kiu-list-') as scratch:
        git = Path(scratch) / 'git'
        subprocess.run(['git', 'init', '-q', '--bare', str(git)], check=True)
        out = subprocess.run(['git', f'--git-dir={git}', f'--work-tree={source}', '-c', 'core.excludesFile=',
                              '-c', 'core.quotePath=false', '-c', 'core.autocrlf=false', 'add', '-A', '-n', '--', '.'],
                             check=True, capture_output=True, text=True, encoding='utf-8').stdout
    files = [m.group(1) for line in out.splitlines() if (m := re.match(r"^add '(.*)'$", line))]
    for manifest in [f for f in files if re.match(r'^Custom Characters and Stages/[^/]+/pack\.json$', f)]:
        if json.loads((source / manifest).read_text(encoding='utf-8-sig')).get('developmentOnly') is True:
            prefix = manifest[:manifest.rindex('/') + 1].lower()
            files = [f for f in files if not f.lower().startswith(prefix)]
    if len(files) < 500:
        raise SystemExit(f'The file list looks wrong ({len(files)} files).')
    for bad in REFUSE:
        hit = next((f for f in files if re.search(bad, f)), None)
        if hit:
            raise SystemExit(f'Refusing to pack {hit} (excluded content; check .gitignore).')
    missing = [f for f in REQUIRED if f not in files]
    if missing:
        raise SystemExit('The release list lacks ' + ', '.join(missing))
    return sorted(files)


def build_payload(payload, source=PROJECT):
    files = release_files(source)
    print(f'Packing {len(files)} release files…', flush=True)
    with tarfile.open(payload, 'w:gz', compresslevel=6) as tar:
        for rel in files:
            info = tar.gettarinfo(str(source / rel), arcname='ki-ultimate/' + rel)
            info.uid = info.gid = 0
            info.uname = info.gname = ''
            info.mode = 0o755 if rel.endswith(('.command', '.sh')) else 0o644
            with (source / rel).open('rb') as data:
                tar.addfile(info, data)
    return len(files)


def build_volume(payload, image, scratch):
    volume = pycdlib.PyCdlib()
    volume.new(interchange_level=3, joliet=3, rock_ridge='1.09', vol_ident='KI_ULTIMATE')
    installer = PROJECT / 'tools' / 'release' / 'install-macos.command'
    volume.add_file(str(installer), iso_path='/INSTALL.CMD;1',
                    joliet_path='/Install KI Ultimate.command', rr_name='Install KI Ultimate.command',
                    file_mode=0o100755)
    instructions = (b'KI Ultimate (fan-made beta) for macOS\n\n'
                    b'In macOS Terminal, type sh followed by a space. Drag Install KI Ultimate.command into Terminal and press Return.\n\n'
                    b'It copies the game to ~/Games/KI Ultimate, then builds the arcade data from your own MAME files:\n'
                    b'kinst.zip, kinst2.zip, kinst.chd and kinst2.chd, plus chdman from MAME. No game data is on this disk.\n'
                    b'Needs Node.js 18 or newer and Python 3.10 or newer with Pillow and NumPy.\n')
    volume.add_fp(io.BytesIO(instructions), len(instructions), iso_path='/README.TXT;1',
                  joliet_path='/Read Me.txt', rr_name='Read Me.txt')
    with payload.open('rb') as source:
        remaining = payload.stat().st_size
        part_number = 0
        while remaining:
            part_number += 1
            part_size = min(PART_SIZE, remaining)
            part = scratch / f'payload-{part_number:03}.tar.gz'
            with part.open('wb') as destination:
                unwritten = part_size
                while unwritten:
                    data = source.read(min(unwritten, BLOCK))
                    if not data:
                        raise OSError('Payload ended early')
                    destination.write(data)
                    unwritten -= len(data)
            volume.add_file(str(part), iso_path=f'/DATA{part_number:03}.GZ;1',
                            joliet_path='/' + part.name, rr_name=part.name)
            remaining -= part_size
    volume.write(str(image))
    volume.close()


def crc_record(crc):
    return struct.pack('>III124x', 2, 32, crc)


def wrap_udif(image, output):
    """Store an ISO volume as a flattened UDIF partition image with raw runs."""
    size = image.stat().st_size
    sectors = size // SECTOR
    if size % SECTOR:
        raise ValueError('Disk image is not sector aligned')
    checksum = 0
    entries = bytearray()
    with image.open('rb') as source, output.open('wb') as destination:
        offset = 0
        while data := source.read(BLOCK):
            entries.extend(struct.pack('>IIQQQQ', 1, 0, offset // SECTOR,
                                       len(data) // SECTOR, offset, len(data)))
            checksum = zlib.crc32(data, checksum)
            destination.write(data)
            offset += len(data)
        entries.extend(struct.pack('>IIQQQQ', 0xFFFFFFFF, 0, sectors, 0, size, 0))
        table = (struct.pack('>4sIQQQII24x', b'mish', 1, 0, sectors, 0,
                             BLOCK // SECTOR, 0xFFFFFFFE)
                 + crc_record(checksum) + struct.pack('>I', len(entries) // 40) + entries)
        xml = plistlib.dumps({'resource-fork': {'blkx': [{
            'Attributes': '0x0050', 'Data': bytes(table), 'ID': '0',
            'Name': 'whole disk (unknown partition : 0)'
        }]}})
        footer = (struct.pack('>4sIIIQQQQQII16s', b'koly', 4, 512, 1,
                              0, 0, size, 0, 0, 1, 1, uuid.uuid4().bytes)
                  + crc_record(checksum) + struct.pack('>QQ120x', size, len(xml))
                  + crc_record(zlib.crc32(struct.pack('>I', checksum)))
                  + struct.pack('>IQ12x', 2, sectors))
        assert len(footer) == 512
        destination.write(xml)
        destination.write(footer)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path, nargs='?')
    parser.add_argument('--payload', type=Path, help='use an existing release tar.gz')
    parser.add_argument('--list', action='store_true', help='print the release file list and stop')
    parser.add_argument('--source', type=Path, default=PROJECT, help='the public tree, or a self-updating installer image (tools/release/stage-installer-image.js)')
    args = parser.parse_args()
    if args.list:
        files = release_files(args.source)
        print('\n'.join(files))
        print(f'{len(files)} files')
        return
    if not args.output:
        parser.error('the output path is required')
    output = args.output.resolve()
    if output.exists():
        raise SystemExit(f'Output already exists: {output}')
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='kiu-dmg-', dir=output.parent) as scratch_path:
        scratch = Path(scratch_path)
        payload = args.payload or scratch / 'runtime.tar.gz'
        if not args.payload:
            print('Archiving the release files…', flush=True)
            build_payload(payload, args.source.resolve())
        print('Building installer volume…', flush=True)
        image = scratch / 'installer.iso'
        build_volume(payload, image, scratch)
        print('Writing macOS disk image…', flush=True)
        finished = scratch / 'installer.dmg'
        wrap_udif(image, finished)
        finished.rename(output)
    print(f'{output} ({output.stat().st_size:,} bytes)')


if __name__ == '__main__':
    main()

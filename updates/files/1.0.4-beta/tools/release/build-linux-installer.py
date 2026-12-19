#!/usr/bin/env python3
"""Package KI Ultimate for Linux as one self-extracting installer script.

The payload is exactly the release file list the Windows installer and the macOS disk image pack (build-macos-dmg.py
release_files: what .gitignore lets into the public repository). No ROM, disk image or extracted arcade asset goes in.
Running it (sh KI-Ultimate-Linux-Installer.sh) unpacks the payload to a temporary folder and runs the shared installer,
install-macos.command: the game goes to ~/Games/KI Ultimate and its arcade data is built from the player's own MAME files.
"""

import argparse
import importlib.util
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('build_macos_dmg', HERE / 'build-macos-dmg.py')
dmg = importlib.util.module_from_spec(spec)
spec.loader.exec_module(dmg)

MARKER = '__KI_ULTIMATE_PAYLOAD_BELOW__'
END = 'KI_ULTIMATE_INSTALLER_END'
PREAMBLE = '''#!/bin/sh
# KI Ultimate (fan-made beta) for Linux. Run it with:  sh KI-Ultimate-Linux-Installer.sh
# It copies the game to ~/Games/KI Ultimate, then builds the arcade data from your own MAME files (kinst.zip,
# kinst2.zip, kinst.chd, kinst2.chd) with chdman. No game data is in this installer. Needs Node.js 18+, Python 3.10+
# with Pillow and NumPy, tar, and chdman ("sudo apt install mame-tools" on Debian / Ubuntu).
set -eu
self=$(CDPATH= cd -- "$(dirname "$0")" && pwd)/$(basename "$0")
work=$(mktemp -d "${TMPDIR:-/tmp}/ki-ultimate-installer.XXXXXXXX")
trap 'rm -rf "$work"' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
start=$(awk '/^__MARKER__$/ { print NR + 1; exit }' "$self")
[ -n "$start" ] || { echo 'This installer is damaged (no payload).' >&2; exit 1; }
tail -n +"$start" "$self" > "$work/payload-001.tar.gz"
cat > "$work/install.sh" <<'__END__'
__SCRIPT____END__
status=0
KI_PAYLOAD_DIR=$work sh "$work/install.sh" "$@" || status=$?
exit $status
__MARKER__
'''


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('output', type=Path)
    parser.add_argument('--source', type=Path, default=dmg.PROJECT, help='the public tree, or a self-updating installer image (tools/release/stage-installer-image.js)')
    args = parser.parse_args()
    output = args.output.resolve()
    if output.exists():
        raise SystemExit(f'Output already exists: {output}')
    script = (HERE / 'install-macos.command').read_text(encoding='utf-8').replace('\r\n', '\n')
    if END in script or dmg_marker_clash(script):
        raise SystemExit('install-macos.command contains an installer marker line')
    if not script.endswith('\n'):
        script += '\n'
    head = (PREAMBLE.replace('__MARKER__', MARKER).replace('__END__', END)
            .replace('__SCRIPT__', script)).encode('utf-8')
    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='kiu-linux-', dir=output.parent) as scratch:
        payload = Path(scratch) / 'payload.tar.gz'
        count = dmg.build_payload(payload, args.source.resolve())
        partial = Path(scratch) / 'installer.sh'
        with partial.open('wb') as out:
            out.write(head)
            with payload.open('rb') as data:
                while block := data.read(1024 * 1024):
                    out.write(block)
        partial.chmod(0o755)
        partial.rename(output)
    print(f'{output} ({output.stat().st_size:,} bytes, {count} release files)')


def dmg_marker_clash(script):
    return any(line.strip() == MARKER for line in script.splitlines())


if __name__ == '__main__':
    main()

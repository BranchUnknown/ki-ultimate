#!/usr/bin/env python3
"""Package files requested by a rendered Jago/Tiger Shrine preview run."""

import argparse
import zipfile
from pathlib import Path, PurePosixPath
from urllib.parse import unquote, urlsplit


PROJECT = Path(__file__).resolve().parents[2]
ARCADE = PROJECT.parent / 'ki-arcade' / 'out'
# These directories cover original PNG requests that Direct Stream can serve
# from disk without making individual HTTP requests during a capture.
ORIGINAL_ART = (
    'kinst/fighters/01_jago', 'kinst2/fighters/01_jago', 'kinst2/fighters_c2/01_jago',
    'kinst/effects', 'kinst2/effects', 'kinst/finishers/1',
)
README = '''KI Ultimate offline preview for Mac

Unzip this package onto the Mac and keep the files together. In Terminal,
type sh followed by a space, drag Offline Preview.command into Terminal,
and press Return. Leave Terminal running while you play. The launcher uses
Ruby with WEBrick or Python 3 already installed on the Mac.

When the invite appears, open it in another window of the same browser
profile. This runs a scripted Jago vs. Jago match on Tiger Shrine entirely
on the Mac. If you want live controls, remove &scripted=1 from the host URL
before opening the invite. Each window uses the game's Player 1 controls.

This is a small offline preview with one matchup and one stage.
'''


def selected_files(trace):
    files = {}
    for request in trace.read_text(encoding='utf-8').splitlines():
        url = unquote(urlsplit(request).path)
        relative = PurePosixPath(url.lstrip('/') or 'index.html')
        if '..' in relative.parts or '\\' in str(relative):
            continue
        if relative.parts[0] == 'Custom Characters and Stages':
            continue
        if relative.parts[0] == 'Stages' and str(relative) != 'Stages/index.json':
            continue
        base = ARCADE if relative.parts[0] == 'arcade' else PROJECT
        source = base.joinpath(*(relative.parts[1:] if base == ARCADE else relative.parts))
        if source.is_file() and source.resolve().is_relative_to(base.resolve()):
            files[str(relative)] = source
    for relative in ORIGINAL_ART:
        for source in (ARCADE / 'art' / relative).glob('*.png'):
            files['arcade/' + source.relative_to(ARCADE).as_posix()] = source
    for required in ('index.html', 'js/netplay/versus.js', 'arcade/kinst_l15d.bin', 'arcade/kinst2_l14.bin'):
        if required not in files:
            raise SystemExit(f'Trace is missing {required}. Record a complete rendered match.')
    return files


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('trace', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    files = selected_files(args.trace)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    prefix = 'KI Ultimate Mac Offline Preview/'
    with zipfile.ZipFile(args.output, mode='x', compression=zipfile.ZIP_DEFLATED, compresslevel=3) as package:
        package.writestr(prefix + 'Read Me.txt', README)
        package.write(Path(__file__).with_name('offline-preview.command'), prefix + 'Offline Preview.command')
        for relative, source in sorted(files.items()):
            package.write(source, prefix + relative)
    print(f'{len(files):,} runtime files, {args.output.stat().st_size:,} bytes')


if __name__ == '__main__':
    main()

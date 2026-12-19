#!/bin/sh
# KI Ultimate for macOS and Linux: copies the release files from the disk image (macOS) or the installer (Linux) to
# ~/Games/KI Ultimate/ki-ultimate, then builds the arcade data into ~/Games/KI Ultimate/ki-arcade from the player's own
# MAME files with tools/release/build-data.js (the same pipeline the Windows setup runs). No game data is in the installer.
#
#   sh "Install KI Ultimate.command"                 asks for the folder with your MAME files
#   KI_MAME_DIR=/path/to/mame sh "Install KI Ultimate.command"
#   KI_INSTALL_PARENT=/somewhere/else               installs to /somewhere/else/KI Ultimate
#
# Needs Node.js 18+, Python 3.10+ with Pillow and NumPy, and chdman (MAME's CHD tool: Homebrew's rom-tools on macOS,
# mame-tools on Debian / Ubuntu).
# The arcade sound step uses a Windows program (DCS Explorer): it runs through Wine when Wine is installed; without
# Wine it is skipped and the arcade music and sound effects are missing until it is built.
set -eu

volume=${KI_PAYLOAD_DIR:-$(CDPATH= cd -- "$(dirname "$0")" && pwd)}   # the Linux installer extracts its payload and sets this
parent=${KI_INSTALL_PARENT:-"$HOME/Games"}
destination=$parent/KI\ Ultimate
game=$destination/ki-ultimate

say() { printf '%s\n' "$*"; }
fail() { printf 'Error: %s\n' "$*" >&2; exit 1; }

# ---- 1. requirements
command -v node >/dev/null 2>&1 || fail 'Node.js 18 or newer is required: https://nodejs.org'
node -e 'process.exit(+process.versions.node.split(".")[0] >= 18 ? 0 : 1)' || fail "Node.js 18 or newer is required (found $(node --version))."
python=${KI_PYTHON:-python3}
command -v "$python" >/dev/null 2>&1 || fail 'Python 3.10 or newer is required: https://www.python.org'
"$python" -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)' || fail "Python 3.10 or newer is required (found $("$python" --version 2>&1))."
if ! "$python" -c 'import PIL, numpy' >/dev/null 2>&1; then
    say 'Python needs Pillow and NumPy for the data build.'
    printf 'Install them now with "%s -m pip install --user pillow numpy"? [y/N] ' "$python"
    read -r answer
    case $answer in [Yy]*) "$python" -m pip install --user pillow numpy ;; *) fail 'Install Pillow and NumPy, then run this installer again.' ;; esac
fi

# ---- 2. the MAME files
mame=${KI_MAME_DIR:-}
if [ -z "$mame" ]; then
    printf 'Drag the folder with your MAME files (kinst.zip, kinst2.zip, kinst.chd, kinst2.chd) here and press Return: '
    read -r mame
fi
mame=$(printf '%s' "$mame" | sed -e "s/^[[:space:]]*['\"]\{0,1\}//" -e "s/['\"]\{0,1\}[[:space:]]*$//" -e 's/\\ / /g')
[ -d "$mame" ] || fail "Not a folder: $mame"
find_file() { for candidate in "$@"; do if [ -f "$candidate" ]; then printf '%s' "$candidate"; return 0; fi; done; return 1; }
kinst_zip=$(find_file "$mame/kinst.zip" "$mame/roms/kinst.zip") || fail "kinst.zip not found in $mame"
kinst2_zip=$(find_file "$mame/kinst2.zip" "$mame/roms/kinst2.zip") || fail "kinst2.zip not found in $mame"
kinst_chd=$(find_file "$mame/kinst.chd" "$mame/kinst/kinst.chd" "$mame/roms/kinst/kinst.chd" "$mame/chds/kinst/kinst.chd" "$mame/chd/kinst/kinst.chd") || fail "kinst.chd not found in $mame"
kinst2_chd=$(find_file "$mame/kinst2.chd" "$mame/kinst2/kinst2.chd" "$mame/roms/kinst2/kinst2.chd" "$mame/chds/kinst2/kinst2.chd" "$mame/chd/kinst2/kinst2.chd") || fail "kinst2.chd not found in $mame"
chdman=${KI_CHDMAN:-}
[ -n "$chdman" ] || chdman=$(find_file "$mame/chdman" "$mame/../chdman") || chdman=$(command -v chdman 2>/dev/null) || \
    fail 'chdman was not found: install MAME tools ("brew install rom-tools" on macOS, "sudo apt install mame-tools" on Ubuntu) or set KI_CHDMAN.'

# ---- 3. copy the game (an existing installation is kept: a rerun resumes its data build)
mkdir -p "$parent"
if [ -f "$game/tools/release/build-data.js" ]; then
    say "KI Ultimate is already installed at $destination: resuming its data build."
else
    if [ -e "$destination" ] || [ -L "$destination" ]; then fail "$destination exists but is not a KI Ultimate installation."; fi
    staging=$(mktemp -d "$parent/.ki-ultimate.XXXXXXXX")
    trap 'rm -rf "$staging"' EXIT
    trap 'exit 130' INT
    trap 'exit 143' TERM
    say "Installing KI Ultimate to $destination"
    cat "$volume"/payload-*.tar.gz | tar -xzf - -C "$staging"
    for file in ki-ultimate/localhost.command ki-ultimate/tools/release/build-data.js; do
        test -f "$staging/$file" || fail "The disk image is incomplete ($file is missing)."
    done
    # the game itself: packaged (a self-updating install) or loose
    test -f "$staging/ki-ultimate/packages/packages.json" || test -f "$staging/ki-ultimate/index.html" || fail 'The disk image is incomplete (no game files).'
    chmod +x "$staging/ki-ultimate/localhost.command"
    mv "$staging" "$destination"
    trap - EXIT
fi

# ---- 4. the arcade data (resumable: finished steps are skipped on a rerun)
set -- --kinst-zip "$kinst_zip" --kinst2-zip "$kinst2_zip" --kinst-chd "$kinst_chd" --kinst2-chd "$kinst2_chd" --chdman "$chdman" --python "$python"
wine=$(command -v wine64 2>/dev/null || command -v wine 2>/dev/null || true)
if [ -n "$wine" ]; then
    mkdir -p "$destination/ki-arcade"
    wrapper=$destination/ki-arcade/dcs-explorer.sh
    printf '#!/bin/sh\nexec "%s" "%s" "$@"\n' "$wine" "$game/tools/arcade/bin/DCSExplorer.exe" > "$wrapper"
    chmod +x "$wrapper"
    set -- "$@" --dcs "$wrapper"
else
    say 'Wine is not installed: skipping the arcade sound step (music and sound effects will be missing).'
    set -- "$@" --skip dcs
fi
say 'Building the arcade data from your MAME files. This takes a while; a rerun picks up where it stopped.'
if ! (cd "$game" && node tools/release/build-data.js "$@"); then
    say ''
    say "The data build stopped. See $destination/ki-arcade/build-log.txt, then run this installer again to resume."
    exit 1
fi
printf 'Installed. To play, run:\n  sh "%s/localhost.command"\n' "$game"
[ "$(uname -s)" = Darwin ] || say 'Then open http://127.0.0.1:8643/ in your browser.'

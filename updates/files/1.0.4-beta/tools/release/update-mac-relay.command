#!/bin/sh
set -eu

patch=$(CDPATH= cd -- "$(dirname "$0")" && pwd)/versus.js
game=${1:-"${KI_INSTALL_PARENT:-$HOME/Games}/KI Ultimate/ki-ultimate"}
target=$game/js/netplay
if [ ! -f "$game/index.html" ] || [ ! -f "$target/rollback.js" ]; then
    printf 'Could not find the KI Ultimate install at %s\n' "$game" >&2
    printf 'Pass the path to your ki-ultimate folder after this command.\n' >&2
    exit 1
fi
staged=$(mktemp "$target/.versus.XXXXXXXX")
trap 'rm -f "$staged"' EXIT
cp "$patch" "$staged"
mv -f "$staged" "$target/versus.js"
printf '%s\n' 'Updated. Reload KI Ultimate and open Ultimate Rollback Preview again.'

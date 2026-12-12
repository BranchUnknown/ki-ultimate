#!/bin/sh
set -eu
cd "$(dirname "$0")"
export PORT="${PORT:-8643}"
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'Node.js is required to serve KI Ultimate on macOS.' >&2
  exit 1
fi
for program in kinst_l15d.bin kinst2_l14.bin; do
  if [ ! -f "../ki-arcade/out/$program" ]; then
    printf 'Missing ../ki-arcade/out/%s. Keep ki-ultimate and ki-arcade side by side.\n' "$program" >&2
    exit 1
  fi
done
node tools/dev-server.js &
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
url="http://127.0.0.1:$PORT/"
while ! curl --silent --fail --head "$url" >/dev/null 2>&1; do
  if ! kill -0 "$server_pid" 2>/dev/null; then
    wait "$server_pid"
    exit 1
  fi
  sleep 1
done
if [ "${KI_NO_BROWSER:-0}" != 1 ] && [ "$(uname -s)" = Darwin ]; then
  open "$url"
fi
wait "$server_pid"

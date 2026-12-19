#!/bin/sh
set -eu
cd "$(dirname "$0")"
port=${PORT:-8643}
base="http://127.0.0.1:$port"
if command -v ruby >/dev/null 2>&1 && ruby -r webrick -e '' 2>/dev/null; then
    ruby -r webrick -e 's = WEBrick::HTTPServer.new(:BindAddress => "127.0.0.1", :Port => Integer(ARGV[0]), :DocumentRoot => Dir.pwd); trap("TERM") { s.shutdown }; s.start' "$port" &
elif command -v python3 >/dev/null 2>&1; then
    python3 -m http.server "$port" --bind 127.0.0.1 &
else
    printf '%s\n' 'This preview requires Ruby with WEBrick or Python 3.' >&2
    exit 1
fi
server_pid=$!
trap 'kill "$server_pid" 2>/dev/null || true' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
until curl --noproxy '*' --silent --fail --head "$base" >/dev/null 2>&1; do
    if ! kill -0 "$server_pid" 2>/dev/null; then
        wait "$server_pid"
        exit 1
    fi
    sleep 1
done
open "$base/?netplay&offline=1&scripted=1&artpng"
wait "$server_pid"

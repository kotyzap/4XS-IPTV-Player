#!/bin/zsh
# Build dist/4XS-IPTV-Windows.zip for friends with Windows 10/11: Extract All → double-click Install.cmd
# (→ http://localhost:8765). Node.js and ffmpeg are downloaded by Install.cmd, so the zip stays small.
# Includes channels.js (all from the public iptv-org playlist; --public leaves it out → only the example list).
# Never includes config.json, keys, the watch or Cloudflare parts. Text files get Windows (CRLF) line endings.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist/4XS-IPTV && mkdir -p dist/4XS-IPTV
cp index.html server.js csfd-bookmark.html channels.example.js config.example.json README.md LICENSE dist/4XS-IPTV/
[[ "${1:-}" != "--public" && -f channels.js ]] && cp channels.js dist/4XS-IPTV/
for f in Install.cmd StartTV.cmd serve.cmd; do perl -pe 's/\r?\n/\r\n/' "$f" > "dist/4XS-IPTV/$f"; done
perl -pe 's/\r?\n/\r\n/' "READ ME FIRST Windows.txt" > "dist/4XS-IPTV/READ ME FIRST.txt"
( cd dist && rm -f 4XS-IPTV-Windows.zip && zip -qrX 4XS-IPTV-Windows.zip 4XS-IPTV -x '*.DS_Store' )
rm -rf dist/4XS-IPTV
echo "dist/4XS-IPTV-Windows.zip"

#!/bin/zsh
# Build dist/4XS-IPTV-Mac.zip for friends with a Mac: unzip → double-click StartTV.command
# (→ http://localhost:8765), and double-click "4XS IPTV Deck.streamDeckPlugin" for the Stream Deck (installs its profile too).
# Includes channels.js (all from the public iptv-org playlist; --public leaves it out → only the example list).
# Never includes config.json, keys, the watch or Cloudflare parts.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist/4XS-IPTV && mkdir -p dist/4XS-IPTV
cp index.html server.js csfd-bookmark.html channels.example.js config.example.json Install.command StartTV.command README.md LICENSE dist/4XS-IPTV/
[[ "${1:-}" != "--public" && -f channels.js ]] && cp channels.js dist/4XS-IPTV/
cp "READ ME FIRST.txt" "1 Start here.html" dist/4XS-IPTV/
cp "streamdeck/4XS IPTV Deck.streamDeckPlugin" dist/4XS-IPTV/
chmod +x dist/4XS-IPTV/StartTV.command dist/4XS-IPTV/Install.command
( cd dist && rm -f 4XS-IPTV-Mac.zip && zip -qrX 4XS-IPTV-Mac.zip 4XS-IPTV -x '*.DS_Store' )
rm -rf dist/4XS-IPTV
echo "dist/4XS-IPTV-Mac.zip"

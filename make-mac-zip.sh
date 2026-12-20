#!/bin/zsh
# Build dist/IPTV-Mac.zip for friends with a Mac: unzip → double-click StartTV.command
# (→ http://localhost:8765), and double-click "Deck IPTV.streamDeckPlugin" for the Stream Deck (installs its profile too).
# Includes channels.js (all from the public iptv-org playlist; --public leaves it out → only the example list).
# Never includes config.json, keys, the watch or Cloudflare parts.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist/IPTV && mkdir -p dist/IPTV
cp index.html server.js channels.example.js config.example.json Install.command StartTV.command README.md LICENSE dist/IPTV/
[[ "${1:-}" != "--public" && -f channels.js ]] && cp channels.js dist/IPTV/
cp "READ ME FIRST.txt" dist/IPTV/
cp "streamdeck/Deck IPTV.streamDeckPlugin" dist/IPTV/
chmod +x dist/IPTV/StartTV.command dist/IPTV/Install.command
( cd dist && rm -f IPTV-Mac.zip && zip -qrX IPTV-Mac.zip IPTV -x '*.DS_Store' )
rm -rf dist/IPTV
echo "dist/IPTV-Mac.zip"

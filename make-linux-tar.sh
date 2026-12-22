#!/bin/zsh
# Build dist/4XS-IPTV-Linux.tar.gz for friends with Linux (Ubuntu etc.): extract → run Install.sh
# (→ http://localhost:8765). Node.js and ffmpeg are downloaded by Install.sh, so the archive stays small.
# Includes channels.js (all from the public iptv-org playlist; --public leaves it out → only the example list).
# Never includes config.json, keys, the watch or Cloudflare parts. A tar.gz (not a zip) keeps the scripts runnable.
set -euo pipefail
cd "$(dirname "$0")"
rm -rf dist/4XS-IPTV && mkdir -p dist/4XS-IPTV
cp index.html server.js csfd-bookmark.html channels.example.js config.example.json Install.sh StartTV.sh README.md LICENSE dist/4XS-IPTV/
[[ "${1:-}" != "--public" && -f channels.js ]] && cp channels.js dist/4XS-IPTV/
cp "READ ME FIRST Linux.txt" "dist/4XS-IPTV/READ ME FIRST.txt"
cp docs/icon-512.png dist/4XS-IPTV/icon.png
chmod +x dist/4XS-IPTV/Install.sh dist/4XS-IPTV/StartTV.sh
# COPYFILE_DISABLE: no macOS "._" files in the archive
( cd dist && rm -f 4XS-IPTV-Linux.tar.gz && COPYFILE_DISABLE=1 tar -czf 4XS-IPTV-Linux.tar.gz 4XS-IPTV )
rm -rf dist/4XS-IPTV
# the website downloads it from docs/download (GitHub Pages) — commit and push that copy to publish
mkdir -p docs/download && cp dist/4XS-IPTV-Linux.tar.gz docs/download/
echo "dist/4XS-IPTV-Linux.tar.gz (+ docs/download)"

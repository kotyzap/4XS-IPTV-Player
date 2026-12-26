#!/bin/bash
# Build dist/4XS-IPTV-Linux-{x64,arm64}.{deb,rpm} for friends with Linux (.deb: Ubuntu, Debian, Mint; .rpm: Fedora, openSUSE).
# Runs on a Mac or Linux; needs nFPM (brew install nfpm). Node.js (and ffmpeg for the .rpm) go inside the packages.
# Includes channels.js (all from the public iptv-org playlist; --public leaves it out → only the example list).
# Never includes config.json, keys, the watch or Cloudflare parts.
# Publish: attach the four files to the GitHub release — the website links to releases/latest/download.
set -euo pipefail
cd "$(dirname "$0")"
export VERSION ARCH
VERSION=$(sed -n "s/^const VERSION = '\(.*\)';.*/\1/p" index.html)
NODE=https://nodejs.org/dist/latest-v22.x
FFMPEG=https://github.com/BtbN/FFmpeg-Builds/releases/download/latest
W=dist/linux
# get <base url> <checksum file> <file>: download into $W/dl, check the SHA-256, unpack
get() {
  rm -rf $W/dl && mkdir -p $W/dl
  curl -fsSL "$1/$3" -o "$W/dl/$3"
  ( cd $W/dl && curl -fsSL "$1/$2" | grep " $3\$" | shasum -a 256 -c - )
  tar -xf "$W/dl/$3" -C $W/dl --strip-components=1
}
rm -rf $W && mkdir -p $W/app
cp index.html server.js csfd-bookmark.html channels.example.js config.example.json $W/app/
if [[ "${1:-}" != "--public" ]]; then
  if [[ -f channels.js ]]; then cp channels.js $W/app/; else echo "⚠️  no channels.js here — only the example channel list goes in"; fi
fi
chmod 644 $W/app/*
for A in x64 arm64; do
  if [[ $A == x64 ]]; then ARCH=amd64 FA=linux64; else ARCH=arm64 FA=linuxarm64; fi
  F=$(curl -fsSL $NODE/SHASUMS256.txt | grep -o "node-v[0-9.]*-linux-$A.tar.gz")
  get $NODE SHASUMS256.txt "$F"; mv $W/dl/bin/node $W/node; mv $W/dl/LICENSE $W/LICENSE.node
  get $FFMPEG checksums.sha256 ffmpeg-master-latest-$FA-gpl.tar.xz; mv $W/dl/bin/ffmpeg $W/ffmpeg
  { echo "The ffmpeg in this package is an unmodified GPL build from https://github.com/BtbN/FFmpeg-Builds (version $(grep -aom1 'N-[0-9]*-g[0-9a-f]*' $W/ffmpeg | head -1))."
    echo "Source code: https://git.ffmpeg.org/ffmpeg.git, build scripts: https://github.com/BtbN/FFmpeg-Builds"; echo; cat $W/dl/LICENSE.txt; } > $W/LICENSE.ffmpeg
  for P in deb rpm; do nfpm package -f linux/nfpm.yaml -p $P -t "dist/4XS-IPTV-Linux-$A.$P" & done; wait
done
rm -rf $W
ls -lh dist/4XS-IPTV-Linux-*.deb dist/4XS-IPTV-Linux-*.rpm

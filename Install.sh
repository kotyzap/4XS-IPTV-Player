#!/bin/bash
# Install.sh — one-time setup for 4XS IPTV on Linux (Ubuntu, Debian, Mint, Fedora, …; Intel/AMD or ARM 64-bit). Run it once.
# Copies the TV to ~/.local/share/4xs-iptv, downloads Node.js there (and ffmpeg, unless the system has one) — no sudo,
# can start the TV automatically when you log in (a systemd user service) and adds "4XS IPTV" to the applications menu.
# Everything plays on this computer, straight from the TV stations — no Cloudflare, no accounts.
set -eo pipefail
cd "$(dirname "$0")"
SRC="$(pwd)"
DIR="$HOME/.local/share/4xs-iptv"
PORT=8765
mkdir -p "$DIR/runtime/bin"
for f in index.html server.js csfd-bookmark.html channels.js channels.example.js config.example.json StartTV.sh icon.png README.md LICENSE; do
  if [[ -e "$SRC/$f" && "$SRC" != "$DIR" ]]; then cp -f "$SRC/$f" "$DIR/"; fi
done
cd "$DIR"
echo ""
echo "  📺  4XS IPTV — installing"
echo "  ─────────────────────────────────────"
case "$(uname -m)" in
  x86_64)        NA=x64;   FA=linux64 ;;
  aarch64|arm64) NA=arm64; FA=linuxarm64 ;;
  *) echo "  ❌  Unsupported processor: $(uname -m) (needs 64-bit Intel/AMD or ARM)"; exit 1 ;;
esac
# a fresh Ubuntu has wget but no curl
dl() { if command -v curl >/dev/null; then curl -fsSL "$1"; else wget -qO- "$1"; fi; }

if [[ ! -x runtime/bin/node ]]; then
  F=$(dl https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep -o "node-v[0-9.]*-linux-$NA.tar.gz" | head -1)
  echo "  ⬇︎  Node.js ($F, about 30 MB)"
  dl "https://nodejs.org/dist/latest-v22.x/$F" | tar -xz -C runtime --strip-components=1 "${F%.tar.gz}/bin/node"
fi
export PATH="$DIR/runtime/bin:$PATH"
if ! command -v ffmpeg >/dev/null; then
  echo "  ⬇︎  ffmpeg (for the HEVC channels and recordings, about 65 MB)"
  dl "https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-$FA-gpl.tar.xz" \
    | tar -xJ -C runtime/bin --strip-components=2 --wildcards '*/bin/ffmpeg'
fi
echo "  ✓  Installed in $DIR (you can delete the downloaded folder)"
echo "  ✓  Node.js $(node --version) and $(ffmpeg -version | head -1 | cut -d' ' -f1-3)"
chmod +x StartTV.sh

echo ""
UNIT="$HOME/.config/systemd/user/4xs-iptv.service"
AUTO=""
# no systemd user session (some containers, WSL without systemd) → no auto-start offered
if systemctl --user show-environment >/dev/null 2>&1; then
  read -r -p "  Start the TV automatically when you log in? [Y/n] " ans
  if [[ ! "$ans" =~ ^[Nn] ]]; then
    mkdir -p "$(dirname "$UNIT")"
    cat > "$UNIT" <<UNITFILE
[Unit]
Description=4XS IPTV

[Service]
WorkingDirectory=$DIR
Environment=PATH=$DIR/runtime/bin:/usr/local/bin:/usr/bin:/bin
ExecStart=$DIR/runtime/bin/node $DIR/server.js
Restart=always
RestartSec=20

[Install]
WantedBy=default.target
UNITFILE
    systemctl --user daemon-reload
    systemctl --user enable -q 4xs-iptv
    systemctl --user restart 4xs-iptv
    echo "  ✓  The TV now starts by itself — just open 4XS IPTV from the applications menu."
    AUTO=1
  else
    systemctl --user disable -q --now 4xs-iptv 2>/dev/null || true; rm -f "$UNIT"
    echo "  ✓  OK — open 4XS IPTV from the applications menu whenever you want to watch."
  fi
fi

# Applications-menu entry: opens the TV in the browser (auto-start) or starts it in a terminal first
mkdir -p "$HOME/.local/share/applications"
cat > "$HOME/.local/share/applications/4xs-iptv.desktop" <<DESKTOP
[Desktop Entry]
Type=Application
Name=4XS IPTV
Comment=Free public IPTV, watched like real TV
Icon=$DIR/icon.png
Categories=AudioVideo;Video;TV;
$(if [[ -n "$AUTO" ]]; then echo "Exec=xdg-open http://localhost:$PORT"; echo "Terminal=false"; else echo "Exec=$DIR/StartTV.sh"; echo "Terminal=true"; fi)
DESKTOP
echo "  ✓  \"4XS IPTV\" in your applications menu"

echo ""
echo "  🎉  Done."
if [[ -n "$AUTO" ]]; then sleep 3; xdg-open "http://localhost:$PORT" >/dev/null 2>&1 || echo "  Open http://localhost:$PORT in your browser."; else exec ./StartTV.sh; fi

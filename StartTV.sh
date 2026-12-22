#!/bin/bash
# StartTV.sh – launch 4XS IPTV on Linux (keeps this terminal open while the TV runs)

cd "$(dirname "$0")"
# Started from the downloaded folder after installing → run the installed copy
[[ ! -x runtime/bin/node && -x "$HOME/.local/share/4xs-iptv/runtime/bin/node" ]] && cd "$HOME/.local/share/4xs-iptv"
# Node.js / ffmpeg downloaded by Install.sh live in runtime/bin
export PATH="$(pwd)/runtime/bin:$PATH"

PORT=8765
browse() { xdg-open "http://localhost:$PORT" >/dev/null 2>&1 || echo "  Open http://localhost:$PORT in your browser."; }

echo ""
echo "  📺  4XS IPTV"
echo "  ─────────────────────────────────────"

if ! command -v node &>/dev/null; then
  echo ""
  echo "  ❌  Node.js not found — run Install.sh first."
  echo ""
  read -r -p "  Press Enter to close..."
  exit 1
fi
echo "  Node $(node --version) found"

# ── Already running? ─────────────────────────────────────────
if (exec 3<>"/dev/tcp/127.0.0.1/$PORT") 2>/dev/null; then
  echo ""
  echo "  The TV is already running — opening http://localhost:$PORT"
  browse
  sleep 3
  exit 0
fi

echo ""
echo "  Starting server on http://localhost:$PORT ...  (Ctrl+C or close this window to stop the TV)"
echo "  ─────────────────────────────────────"
echo ""

(sleep 1.5 && browse) &
node server.js

echo ""
read -r -p "  Server stopped. Press Enter to close..."

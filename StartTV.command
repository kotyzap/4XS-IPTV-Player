#!/bin/bash
# StartTV.command – double-click to launch 4XS IPTV on your Mac
# ──────────────────────────────────────────────────────────────

# Move to the folder this script lives in (works wherever the folder is placed)
cd "$(dirname "$0")"
# Started from the downloaded folder after installing → run the installed copy
[[ ! -x runtime/bin/node && -x "$HOME/Applications/4XS IPTV/runtime/bin/node" ]] && cd "$HOME/Applications/4XS IPTV"
# Node.js / ffmpeg downloaded by Install.command live in runtime/bin
export PATH="$(pwd)/runtime/bin:$PATH"

PORT=8765

echo ""
echo "  📺  4XS IPTV"
echo "  ─────────────────────────────────────"

# ── Check for Node.js ────────────────────────────────────────
if ! command -v node &>/dev/null; then
  echo ""
  echo "  ❌  Node.js not found."
  echo ""
  echo "  Install it from https://nodejs.org  (LTS version)"
  echo "  Then double-click StartTV again."
  echo ""
  read -r -p "  Press Enter to close..."
  exit 1
fi

NODE_VER=$(node --version)
echo "  Node $NODE_VER found"

# ── Check if port is already in use ──────────────────────────
if lsof -iTCP:$PORT -sTCP:LISTEN -t &>/dev/null; then
  echo ""
  echo "  ⚠️   Port $PORT is already in use."
  echo "  Maybe the server is already running?"
  echo "  Open http://localhost:$PORT in your browser."
  echo ""
  open "http://localhost:$PORT"
  read -r -p "  Press Enter to close..."
  exit 0
fi

# ── Start server ──────────────────────────────────────────────
echo ""
echo "  Starting server on http://localhost:$PORT ..."
echo "  ─────────────────────────────────────"
echo ""

# Open browser after a 1.5-second delay
(sleep 1.5 && open "http://localhost:$PORT") &

# Run the server (foreground – keeps the terminal open)
node server.js

# If server exits, pause so the user can read any error
echo ""
read -r -p "  Server stopped. Press Enter to close..."

#!/bin/zsh
# Install.command — one-time setup for 4XS IPTV on a Mac. Double-click it once.
# Copies the TV to ~/Applications/4XS IPTV (a background service can't run from Downloads or an external drive),
# downloads Node.js and ffmpeg there once (reused by later versions; no password needed), can start the TV
# automatically at login, puts a "4XS IPTV" shortcut on the Desktop and offers the Stream Deck plugin if you have one.
# Everything plays on this Mac, straight from the TV stations — no Cloudflare, no accounts.
cd "$(dirname "$0")"
SRC="$(pwd)"
DIR="$HOME/Applications/4XS IPTV"
set -e
mkdir -p "$DIR"
for f in index.html server.js csfd-bookmark.html channels.js channels.example.js config.example.json StartTV.command README.md LICENSE "4XS IPTV Deck.streamDeckPlugin"; do
  [[ -e "$SRC/$f" && "$SRC" != "$DIR" ]] && cp -Rf "$SRC/$f" "$DIR/"
done
cd "$DIR"
echo ""
echo "  📺  4XS IPTV — installing"
echo "  ─────────────────────────────────────"
if [[ "$(uname -m)" == arm64 ]]; then NA=arm64; FA=arm64; else NA=x64; FA=amd64; fi
mkdir -p runtime/bin

if [[ ! -x runtime/bin/node ]]; then
  F=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt | grep -o "node-v[0-9.]*-darwin-$NA.tar.gz" | head -1)
  echo "  ⬇︎  Node.js ($F)"
  curl -fL --progress-bar "https://nodejs.org/dist/latest-v22.x/$F" | tar -xz -C runtime --strip-components=1 "${F%.tar.gz}/bin/node"
fi
if [[ ! -x runtime/bin/ffmpeg ]]; then
  U=$(curl -fsSL https://ffmpeg.martin-riedl.de/ | grep -o "/download/macos/$FA/[^\"]*/ffmpeg.zip" | head -1)
  echo "  ⬇︎  ffmpeg (for the HEVC channels and the Stream Deck)"
  curl -fL --progress-bar -o runtime/ffmpeg.zip "https://ffmpeg.martin-riedl.de$U"
  unzip -o -q runtime/ffmpeg.zip -d runtime/bin && rm -f runtime/ffmpeg.zip && chmod +x runtime/bin/ffmpeg
fi
echo "  ✓  Installed in Applications › 4XS IPTV (you can delete the downloaded folder)"
echo "  ✓  Node.js $(runtime/bin/node --version) and $(runtime/bin/ffmpeg -version | head -1 | cut -d' ' -f1-3)"
chmod +x StartTV.command

# Desktop shortcut that opens the TV in the browser
cat > "$HOME/Desktop/4XS IPTV.webloc" <<WL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>URL</key><string>http://localhost:8765</string></dict></plist>
WL
echo "  ✓  \"4XS IPTV\" shortcut on your Desktop"

echo ""
read -r "ans?  Start the TV automatically when this Mac starts? [Y/n] "
PL="$HOME/Library/LaunchAgents/com.4xs.iptv-tv.plist"
SVC="gui/$(id -u)/com.4xs.iptv-tv"
# Stop a running TV and wait until macOS has really closed it (up to 25 s): a new one can't start before that
stop_tv() {
  launchctl bootout "$SVC" 2>/dev/null || true
  for i in {1..50}; do launchctl print "$SVC" &>/dev/null || return 0; sleep 0.5; done
}
if [[ ! "$ans" =~ ^[Nn] ]]; then
  mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PL" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.4xs.iptv-tv</string>
  <key>ProgramArguments</key><array><string>$DIR/runtime/bin/node</string><string>$DIR/server.js</string></array>
  <key>WorkingDirectory</key><string>$DIR</string>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$DIR/runtime/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>ThrottleInterval</key><integer>20</integer>
  <key>StandardOutPath</key><string>$DIR/runtime/server.log</string><key>StandardErrorPath</key><string>$DIR/runtime/server.log</string>
</dict></plist>
PLIST
  stop_tv
  for i in {1..5}; do launchctl bootstrap "gui/$(id -u)" "$PL" 2>/dev/null && break; sleep 1; done
  if ! launchctl print "$SVC" &>/dev/null; then
    echo "  ❌  The TV could not be started. Please double-click Install.command again."; exit 1
  fi
  echo "  ✓  The TV now starts by itself — just open the 4XS IPTV shortcut."
  AUTO=1
else
  stop_tv; rm -f "$PL"
  echo "  ✓  OK — open Applications › 4XS IPTV › StartTV.command whenever you want to watch."
fi

if [[ -d "/Applications/Elgato Stream Deck.app" && -f "4XS IPTV Deck.streamDeckPlugin" ]]; then
  read -r "sd?  Elgato Stream Deck found. Install the 4XS IPTV Deck plugin too? [y/N] "
  if [[ "$sd" =~ ^[Yy] ]]; then open "4XS IPTV Deck.streamDeckPlugin"; echo "  ✓  Confirm the plugin in the Stream Deck app"; fi
fi

echo ""
echo "  🎉  Done."
if [[ -n "${AUTO:-}" ]]; then sleep 3; open "http://localhost:8765"; else ./StartTV.command; fi

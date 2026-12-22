#!/bin/bash
# Installs / updates the epg.4xs.dev update service on this Mac and publishes right away. Run again after changing anything here.
# Needs: Node (from the 4XS IPTV app or nodejs.org) and `npx wrangler login` done once.
set -e
SRC="$(cd "$(dirname "$0")" && pwd)"; APP="$HOME/Applications/4XS EPG"; PLIST="$HOME/Library/LaunchAgents/com.4xs.epg.plist"
NODE="$(command -v node || echo "$HOME/Applications/4XS IPTV/runtime/bin/node")"
mkdir -p "$APP/epg-site"
cp "$SRC/../channels.example.js" "$APP/"
rsync -a --delete --exclude data --exclude _to_delete --exclude .last --exclude .wrangler "$SRC/" "$APP/epg-site/"
[ -f "$APP/node_modules/wrangler/bin/wrangler.js" ] || (cd "$APP" && npm install --no-fund --no-audit --silent wrangler@4)
cat > "$PLIST" <<XML
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.4xs.epg</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$APP/epg-site/update-mac.sh</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$(dirname "$NODE"):/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>StartInterval</key><integer>3600</integer>
  <key>StandardOutPath</key><string>$APP/update.log</string>
  <key>StandardErrorPath</key><string>$APP/update.log</string>
</dict></plist>
XML
rm -f "$APP/epg-site/.last"   # so the service publishes now
launchctl bootout "gui/$(id -u)/com.4xs.epg" 2>/dev/null || true; sleep 1
launchctl bootstrap "gui/$(id -u)" "$PLIST"
echo "Installed. Log: $APP/update.log"

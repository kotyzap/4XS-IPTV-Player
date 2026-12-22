#!/bin/bash
# Builds a fresh guide and publishes it to epg.4xs.dev. Started every hour by launchd (com.4xs.epg); does the work
# only when the last successful update is 6+ hours old, so a failed one is retried an hour later. --force = now.
cd "$(dirname "$0")" || exit 1
[ "$1" != --force ] && [ -n "$(find .last -mmin -355 2>/dev/null)" ] && exit 0
echo "── $(date '+%F %T')"
rm -rf new && node build.js new || { echo "build failed — the site keeps the previous guide"; exit 1; }
rm -rf public/data && mv new public/data
node ../node_modules/wrangler/bin/wrangler.js deploy 2>&1 | grep -E 'Deployed|Version ID|rror' 
[ "${PIPESTATUS[0]}" = 0 ] || { echo "deploy failed"; exit 1; }
touch .last; echo OK

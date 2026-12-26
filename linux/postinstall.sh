#!/bin/sh
# After an update: a TV that is running restarts into the new version (every logged-in user has their own).
for d in /run/user/*; do
  u="${d##*/}@"
  systemctl --user -M "$u" daemon-reload 2>/dev/null && systemctl --user -M "$u" try-restart 4xs-iptv 2>/dev/null
done
exit 0

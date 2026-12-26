#!/bin/sh
# Uninstall (deb: "remove", rpm: 0), not an update: stop the TV. Settings and recordings in the home folder stay.
case "$1" in remove|0) ;; *) exit 0 ;; esac
for d in /run/user/*; do systemctl --user -M "${d##*/}@" disable --now 4xs-iptv 2>/dev/null; done
exit 0

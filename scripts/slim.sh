#!/usr/bin/env bash
# Takes out what nobody uses from the tools that Copper brings along. Usage: scripts/slim.sh <app folder> <linux|mac|win>
set -euo pipefail
A=$1; C=$A/plugins/copper/resources/clangd/bin/clangd; size() { du -sk "$A" | cut -f1; }; before=$(size)
case $2 in
  linux) if [ -f "$C" ]; then strip "$C"; fi ;; # more than half of it is for finding bugs in clangd itself
  mac) lipo "$C" -thin arm64 -output "$C.arm"; strip -x "$C.arm"; chmod 755 "$C.arm"; mv "$C.arm" "$C" ;; # the other half is for Intel Macs
esac
# A prepared start for Java programs with more than 32 GB of memory. Without it, Java prepares itself at each start.
find "$A/plugins/java/jre" -name 'classes_nocoops.jsa' -delete
echo "slimmer by $(((before - $(size)) / 1024)) MB"

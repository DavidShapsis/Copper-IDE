#!/usr/bin/env bash
# Fills plugins/ with the bundled extensions that are not in this repository (VS Code's own ones, BasedPyright and the
# JavaScript debugger). They come out of a released Linux package. Usage: scripts/get-plugins.sh <Copper-x.y.z-linux-x64.deb>
set -euo pipefail
cd "$(dirname "$0")/.."; T=$(mktemp -d); DEB=$1
if command -v dpkg-deb >/dev/null; then dpkg-deb -x "$DEB" "$T"; else tar -xOf "$DEB" data.tar.xz | tar -xJf - -C "$T"; fi
for d in "$T"/opt/copper/resources/app/plugins/*; do n=$(basename "$d"); [ "$n" = java ] || [ -e "plugins/$n" ] || cp -R "$d" "plugins/$n"; done
rm -rf "$T"; echo "$(ls plugins | wc -l) folders in plugins"

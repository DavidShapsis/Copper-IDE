#!/usr/bin/env bash
# Makes Setup.exe and the zip for Windows from the folder that build-win.sh left. Runs on Linux, and needs nsis and 7z.
# Usage: scripts/build-setup.sh <out dir with the folder Copper> <7zr.exe>
set -euo pipefail
cd "$(dirname "$0")/.."; ROOT=$PWD; OUT=$(cd "$1" && pwd); SEVEN=$(realpath "$2"); V=$(node -p 'require("./package.json").version'); T=$(mktemp -d)
(cd "$OUT/Copper" && 7z a -t7z -mx=9 -md=64m -bso0 -bsp0 "$T/copper.7z" .)
makensis -V2 -DVERSION="$V" -DROOT="$ROOT" -DPAYLOAD="$T/copper.7z" -DSEVENZIP="$SEVEN" -DSIZE="$(du -sk "$OUT/Copper" | cut -f1)" -DOUT="$OUT/Copper-$V-win-x64-setup.exe" scripts/setup.nsi
(cd "$OUT" && zip -qr -9 "Copper-$V-win-x64.zip" Copper); rm -rf "$OUT/Copper" "$T"; ls -la "$OUT"

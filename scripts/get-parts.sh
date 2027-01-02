#!/usr/bin/env bash
# Downloads what a package needs besides the code in this repository. Usage: scripts/get-parts.sh <linux|linux-arm|win|mac> <folder>
set -euo pipefail
cd "$(dirname "$0")/.."; mkdir -p "$2"; D=$(cd "$2" && pwd); E=v$(node -p 'require("./package.json").dependencies.electron'); CLANGD=21.1.8; UV=0.14.0; JAVA=1.57.0
get() { curl -fsSL --retry 5 --retry-all-errors -o "$D/$1" "$2"; }
case $1 in
  linux) EP=linux-x64; CP=linux; JP=linux-x64; UF=uv-x86_64-unknown-linux-gnu.tar.gz ;;
  linux-arm) EP=linux-arm64; CP=; JP=linux-arm64; UF=uv-aarch64-unknown-linux-gnu.tar.gz ;;
  win) get 7zr.exe https://github.com/ip7z/7zip/releases/download/26.02/7zr.exe; echo "56b8cc9f4971cef253644fafe54063ed7fdca551d4dee0f8c6baa81b855acd72  $D/7zr.exe" | sha256sum -c --quiet; EP=win32-x64; CP=windows; JP=win32-x64; UF=uv-x86_64-pc-windows-msvc.zip ;;
  mac) EP=darwin-arm64; CP=mac; JP=darwin-arm64; UF=uv-aarch64-apple-darwin.tar.gz ;;
esac
get electron.zip "https://github.com/electron/electron/releases/download/$E/electron-$E-$EP.zip"
get ffmpeg.zip "https://github.com/electron/electron/releases/download/$E/ffmpeg-$E-$EP.zip"
[ -z "$CP" ] || get clangd.zip "https://github.com/clangd/clangd/releases/download/$CLANGD/clangd-$CP-$CLANGD.zip"
get uv "https://github.com/astral-sh/uv/releases/download/$UV/$UF"
get java.vsix "https://open-vsx.org/api/redhat/java/$JP/$JAVA/file/redhat.java-$JAVA@$JP.vsix"
get plugins.deb https://github.com/DavidShapsis/Copper-IDE/releases/download/v0.4.7/Copper-0.4.7-linux-x64.deb
ls -la "$D"

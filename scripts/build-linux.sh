#!/usr/bin/env bash
# Builds the 64-bit Linux package (Debian, Ubuntu, Linux on ChromeOS, Raspberry Pi OS) for the kind of processor it runs on.
# Usage: scripts/build-linux.sh <electron-linux-x64.zip> <ffmpeg-linux-x64.zip> <clangd-linux.zip> <uv-x86_64-unknown-linux-gnu.tar.gz> <java-linux-x64.vsix> <output dir>
set -euo pipefail
cd "$(dirname "$0")/.."; EL=$1; FF=$2; CL=$3; UV=$4; JV=$5; V=$(node -p 'require("./package.json").version'); W=$(mktemp -d)
if [ "$(uname -m)" = aarch64 ]; then CPU=arm64; DEBCPU=arm64; else CPU=x64; DEBCPU=amd64; fi; OUT=$6/Copper-$V-linux-$CPU.deb
chmod 755 "$W"; node scripts/prepare-native.cjs linux; rm -rf lib/backend lib/prebuilds; npm run build
R=$W/opt/copper; A=$R/resources/app; mkdir -p "$A" "$W/DEBIAN" "$W/usr/bin" "$W/usr/share/applications" "$W/usr/share/icons/hicolor/256x256/apps" "$W/usr/share/icons/hicolor/scalable/apps"
unzip -q "$EL" -d "$R"; unzip -qo "$FF" libffmpeg.so -d "$R"; mv "$R/electron" "$R/copper"; rm -f "$R/resources/default_app.asar"; mv "$R/LICENSE" "$R/LICENSE.electron.txt"
cp -r lib plugins main.cjs resources "$A/"; find "$A/lib" -name '*.map' -delete; rm -rf "$A/plugins/copper/test"
node -e 'const p=require("./package.json");for(const k of["devDependencies","dependencies","scripts"])delete p[k];require("fs").writeFileSync(process.argv[1],JSON.stringify(p,null,2))' "$A/package.json"
scripts/add-java.sh "$JV" "$A/plugins" linux; B=$A/plugins/copper; rm -rf "$B/resources/clangd" "$B/resources/bin"; mkdir -p "$B/resources/bin"; T=$(mktemp -d); if [ $CPU = x64 ]; then unzip -q "$CL" -d "$T"; mv "$T"/clangd_* "$B/resources/clangd"; fi; # clangd has no download for ARM Linux, so there the package recommends the one from Debian
 tar -xzf "$UV" -C "$T"; mv "$(find "$T" -name uv -type f)" "$B/resources/bin/uv"
find "$B/node_modules/@serialport/bindings-cpp/prebuilds" -mindepth 1 -maxdepth 1 ! -name linux-$CPU -exec rm -rf {} +; find "$R/locales" -type f ! -name "en-US.pak" -delete
scripts/slim.sh "$A" linux
cp README.md "$R/"; cp resources/logo.svg "$W/usr/share/icons/hicolor/scalable/apps/copper-ide.svg"
python3 -c 'import sys;from PIL import Image;Image.open(sys.argv[1]).convert("RGBA").resize((256,256)).save(sys.argv[2])' resources/icon.png "$W/usr/share/icons/hicolor/256x256/apps/copper-ide.png"
install -m 755 resources/linux/copper-ide "$W/usr/bin/copper-ide"
cat > "$W/usr/share/applications/copper-ide.desktop" <<D
[Desktop Entry]
Name=Copper
Comment=Code, boards and Pis in one place
Exec=/usr/bin/copper-ide %F
Icon=copper-ide
Type=Application
Terminal=false
StartupWMClass=Copper
Categories=Development;IDE;
D
chmod -R u+rwX,go+rX,go-w "$W"; chmod 4755 "$R/chrome-sandbox"; if [ $CPU = x64 ]; then chmod 755 "$B/resources/clangd/bin/clangd"; fi; chmod 755 "$B/resources/bin/uv" "$R/copper" "$A/lib/backend/native/rg"
cat > "$W/DEBIAN/control" <<D
Package: copper-ide
Version: $V
Architecture: $DEBCPU
Maintainer: David Shapsis
Installed-Size: $(du -sk "$W/opt" | cut -f1)
Section: devel
Priority: optional
Depends: libgtk-3-0 | libgtk-3-0t64, libnss3, libasound2 | libasound2t64, libgbm1, libsecret-1-0, libxkbcommon0, libatspi2.0-0 | libatspi2.0-0t64, libxtst6, xdg-utils, ca-certificates
Recommends: git$([ $CPU = x64 ] || echo ', clangd')
Suggests: g++, gdb, default-jdk
Description: Copper IDE
 An IDE for Python, Java, C++, microcontrollers and Raspberry Pi.
D
dpkg-deb --root-owner-group -Zxz -z9 -b "$W" "$OUT"; rm -rf "$W" "$T"; echo "built $OUT"

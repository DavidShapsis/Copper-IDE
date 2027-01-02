#!/usr/bin/env bash
# Builds the disk image for Macs with Apple silicon. Runs on macOS.
# Usage: scripts/build-mac.sh <electron-darwin-arm64.zip> <ffmpeg-darwin-arm64.zip> <clangd-mac.zip> <uv-aarch64-apple-darwin.tar.gz> <java-darwin-arm64.vsix> <output dir>
set -euo pipefail
cd "$(dirname "$0")/.."; EL=$1; FF=$2; CL=$3; UV=$4; JV=$5; V=$(node -p 'require("./package.json").version'); W=$(mktemp -d); T=$(mktemp -d); mkdir -p "$6"; OUT=$6/Copper-$V-mac-arm64.dmg
node scripts/prepare-native.cjs darwin; chmod +x node_modules/node-pty/prebuilds/darwin-arm64/spawn-helper; rm -rf lib/backend lib/prebuilds; npm run build
ditto -xk "$EL" "$W"; mv "$W/Electron.app" "$W/Copper.app"; C=$W/Copper.app/Contents; A=$C/Resources/app; mkdir -p "$A"
unzip -qo "$FF" libffmpeg.dylib -d "$C/Frameworks/Electron Framework.framework/Versions/A/Libraries"
mv "$C/MacOS/Electron" "$C/MacOS/Copper"; rm -f "$C/Resources/default_app.asar"; find "$C/Resources" -maxdepth 1 -name '*.lproj' ! -name en.lproj -exec rm -rf {} +
cp -R lib plugins main.cjs resources "$A/"; cp README.md LICENSE "$A/"; find "$A/lib" -name '*.map' -delete; rm -rf "$A/plugins/copper/test"
node -e 'const p=require("./package.json");for(const k of["devDependencies","dependencies","scripts"])delete p[k];require("fs").writeFileSync(process.argv[1],JSON.stringify(p,null,2))' "$A/package.json"
scripts/add-java.sh "$JV" "$A/plugins" mac; B=$A/plugins/copper; rm -rf "$B/resources/clangd" "$B/resources/bin"; mkdir -p "$B/resources/bin"
unzip -q "$CL" -d "$T"; mv "$T"/clangd_* "$B/resources/clangd"; tar -xzf "$UV" -C "$T"; mv "$(find "$T" -name uv -type f)" "$B/resources/bin/uv"
find "$B/node_modules/@serialport/bindings-cpp/prebuilds" -mindepth 1 -maxdepth 1 ! -name 'darwin*' -exec rm -rf {} +
scripts/slim.sh "$A" mac
I=$T/copper.iconset; mkdir "$I"; for s in 16 32 128 256 512; do sips -z $s $s resources/icon.png --out "$I/icon_${s}x$s.png" >/dev/null; sips -z $((s*2)) $((s*2)) resources/icon.png --out "$I/icon_${s}x$s@2x.png" >/dev/null; done; iconutil -c icns "$I" -o "$C/Resources/copper.icns"
set_plist() { /usr/libexec/PlistBuddy -c "Set :$1 $2" "$C/Info.plist" 2>/dev/null || /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$C/Info.plist"; }
set_plist CFBundleExecutable Copper; set_plist CFBundleName Copper; set_plist CFBundleDisplayName Copper; set_plist CFBundleIdentifier com.davidshapsis.copper; set_plist CFBundleIconFile copper.icns; set_plist CFBundleShortVersionString "$V"; set_plist CFBundleVersion "$V"
/usr/libexec/PlistBuddy -c "Delete :CFBundleIconName" "$C/Info.plist" 2>/dev/null || true
chmod -R u+rwX,go+rX "$W/Copper.app"; chmod +x "$B/resources/bin/uv" "$B/resources/clangd/bin/clangd"
# Apple silicon only starts signed programs. This is a signature without a developer account, so macOS still asks once.
codesign --force --deep --sign - "$W/Copper.app"; codesign --verify --deep --strict "$W/Copper.app"
D=$T/image; mkdir "$D"; mv "$W/Copper.app" "$D/"; ln -s /Applications "$D/Applications"; rm -f "$OUT"
hdiutil create -quiet -volname Copper -srcfolder "$D" -fs HFS+ -format ULMO "$OUT"; hdiutil verify -quiet "$OUT"; rm -rf "$W" "$T"; echo "built $OUT"

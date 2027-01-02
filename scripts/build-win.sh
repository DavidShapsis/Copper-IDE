#!/usr/bin/env bash
# Builds the Windows app on Linux. Usage: scripts/build-win.sh <electron-win32-x64.zip> <ffmpeg-win32-x64.zip> <clangd-windows.zip> <uv-windows.zip> <java-win32-x64.vsix> <output dir>
set -euo pipefail
cd "$(dirname "$0")/.."; ROOT=$PWD; EL=$1; FF=$2; CL=$3; UV=$4; JV=$5; OUT=$6/Copper
[ -f esbuild.mjs ] || { node scripts/prepare-native.cjs linux; npm run build; } # the first build writes the files this one starts from
node scripts/prepare-native.cjs win32
P=node_modules/@theia/bundle-plugin/lib/esbuild-plugin.js; cp $P /tmp/esbuild-plugin.orig; trap 'cp /tmp/esbuild-plugin.orig "$ROOT/$P"; node "$ROOT/scripts/prepare-native.cjs" linux' EXIT
python3 - "$P" <<'PY'
import sys,re
s=open(sys.argv[1]).read(); i=s.index('function ripgrepReplacement'); j=s.index('async function copyRipgrep')
f=lambda t:t.replace('process.platform',"'win32'")
s=f(s[:i])+s[i:j]+f(s[j:])
a=s.index("path: windows"); b=s.index("external: !windows",a)
s=s[:a]+"path: require('path').resolve('scripts/windows-ca-certs.cjs'),\n                "+"external: false"+s[b+len("external: !windows"):]
open(sys.argv[1],'w').write(s)
PY
node scripts/add-stubs.cjs; node scripts/patch-theia.cjs; rm -rf lib/backend lib/prebuilds; node esbuild.mjs --mode production; node scripts/finish-frontend.cjs; node scripts/ascii.cjs
rm -rf "$OUT"; mkdir -p "$OUT/resources/app"; unzip -q "$EL" -d "$OUT"; unzip -qo "$FF" ffmpeg.dll -d "$OUT"; mv "$OUT/electron.exe" "$OUT/Copper.exe"; rm -f "$OUT/resources/default_app.asar"; mv "$OUT/LICENSE" "$OUT/LICENSE.electron.txt"
A=$OUT/resources/app; cp -r lib plugins main.cjs resources "$A/"; find "$A/lib" -name '*.map' -delete; rm -rf "$A/plugins/copper/test"
node -e 'const p=require("./package.json");for(const k of["devDependencies","dependencies","scripts"])delete p[k];require("fs").writeFileSync(process.argv[1],JSON.stringify(p,null,2))' "$A/package.json"
scripts/add-java.sh "$JV" "$A/plugins" win; B=$A/plugins/copper; rm -rf "$B/resources/clangd" "$B/resources/bin"; mkdir -p "$B/resources/bin"; T=$(mktemp -d); unzip -q "$CL" -d "$T"; mv "$T"/clangd_* "$B/resources/clangd"; unzip -qo "$UV" uv.exe -d "$B/resources/bin"
find "$B/node_modules/@serialport/bindings-cpp/prebuilds" -mindepth 1 -maxdepth 1 ! -name win32-x64 -exec rm -rf {} +
cp README.md "$OUT/README.md"; find "$OUT/locales" -type f ! -name "en-US.pak" -delete; find "$A" -name "*.pdb" -delete; rm -rf "$A/plugins/ms-vscode.js-debug/src/"*arm64*
scripts/slim.sh "$A" win; node scripts/brand.cjs "$OUT/Copper.exe"; ls -A "$OUT" > /tmp/parts.txt; mv /tmp/parts.txt "$A/parts.txt" # what Setup may delete
 rm -rf lib/backend lib/prebuilds; echo "built $OUT"

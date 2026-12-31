// Puts platform specific native pieces in node_modules. Usage: node scripts/prepare-native.cjs <linux|win32|darwin>
// drivelist and native-keymap have no Windows prebuilds, so they are replaced by small JavaScript versions.
const fs = require('fs');
const path = require('path');
const platform = process.argv[2] || process.platform;
const vendored = platform === 'linux' && process.arch === 'arm64' ? 'linux-arm64' : platform;
const root = path.join(__dirname, '..');
const nm = path.join(root, 'node_modules');

const put = (from, to) => {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
};
put(
  path.join(root, 'vendor', vendored, 'build/Release/keytar.node'),
  path.join(nm, 'keytar/build/Release/keytar.node'),
);

fs.writeFileSync(
  path.join(nm, 'drivelist/js/index.js'),
  `"use strict";
const fs = require('fs');
exports.list = async () => {
  if (process.platform !== 'win32') return [{ mountpoints: [{ path: '/' }] }];
  const found = [];
  await Promise.all([...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(l => fs.promises.access(l + ':\\\\').then(() => found.push(l), () => {})));
  return found.sort().map(l => ({ mountpoints: [{ path: l + ':\\\\' }] }));
};
`,
);
const release = path.join(nm, 'drivelist/build/Release/drivelist.node');
fs.mkdirSync(path.dirname(release), { recursive: true });
fs.writeFileSync(release, '');

const us = JSON.parse(
  fs.readFileSync(path.join(nm, '@theia/core/lib/common/keyboard/layouts/en-US-pc.json'), 'utf8'),
);
fs.writeFileSync(
  path.join(nm, 'native-keymap/index.js'),
  `"use strict";
const layout = ${JSON.stringify(us)};
exports.getCurrentKeyboardLayout = () => layout.info || layout.layout || null;
exports.getKeyMap = () => layout.mapping || {};
exports.onDidChangeKeyboardLayout = () => {};
exports.isISOKeyboard = () => false;
`,
);
if (platform === 'win32') {
  for (const [src, dst] of [
    ['vscode-ripgrep-win32-x64-1.18.0', '@vscode/ripgrep-win32-x64'],
    ['parcel-watcher-win32-x64-2.6.0', '@parcel/watcher-win32-x64'],
  ]) {
    fs.cpSync(path.join(root, 'vendor/win32', src), path.join(nm, dst), { recursive: true });
  }
}
console.log('native modules ready for', platform);

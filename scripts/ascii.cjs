// A single character outside Latin-1 makes the engine keep a whole file at two bytes per character. Writes those few as escapes.
const fs = require('fs');
const path = require('path');
const lib = path.join(__dirname, '../lib');
for (const f of [
  'frontend/bundle.js',
  'backend/main.js',
  'backend/electron-main.js',
  'backend/plugin-host.js',
  'backend/ipc-bootstrap.js',
  'backend/parcel-watcher.js',
].map(f => path.join(lib, f))) {
  const s = fs.readFileSync(f, 'utf8');
  let n = 0;
  const out = s.replace(/[^\x00-\x7f]/g, c => {
    n++;
    return '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0');
  });
  if (n > 200) {
    throw new Error(
      `${path.basename(f)} has ${n} special characters. Check that none sit in a raw template before writing them as escapes.`,
    );
  }
  if (n) {
    fs.writeFileSync(f, out);
  }
}
console.log('bundles are one byte per character');

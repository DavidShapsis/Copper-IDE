const assert = require('assert');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? new Proxy({}, { get: () => ({}) }) : o(r, ...a));
const U = require('../src/util');
U.sleep = async () => {};
const { newer, pick, notes, download } = require('../src/update');

assert(newer('v0.5.1', '0.5.0') && newer('0.10.0', '0.9.9') && newer('1.0.0', '0.99.99'));
assert(!newer('0.5.0', '0.5.0') && !newer('0.4.9', '0.5.0') && !newer('0.9.9', '0.10.0'));

const digest = 'sha256:' + 'a'.repeat(64);
const names = [
  'linux-x64.deb',
  'linux-arm64.deb',
  'win-x64.zip',
  'win-x64-setup.exe',
  'mac-arm64.dmg',
];
const assets = names.map(n => ({
  name: `Copper-9.1.0-${n}`,
  digest,
  size: 5,
  browser_download_url: n,
}));
const release = { tag_name: 'v9.1.0', assets };
assert.equal(pick(release, 'linux', 'x64').name, 'Copper-9.1.0-linux-x64.deb');
assert.equal(pick(release, 'linux', 'arm64').name, 'Copper-9.1.0-linux-arm64.deb');
assert.equal(pick(release, 'win32', 'x64').name, 'Copper-9.1.0-win-x64-setup.exe');
assert.equal(pick(release, 'win32', 'x64', true).name, 'Copper-9.1.0-win-x64.zip');
const noSetup = { ...release, assets: assets.filter(a => !/setup/.test(a.name)) };
assert.equal(pick(noSetup, 'win32', 'x64').name, 'Copper-9.1.0-win-x64.zip');
assert.equal(pick(release, 'darwin', 'arm64').version, '9.1.0');
assert.equal(pick(release, 'darwin', 'x64'), undefined, 'no version for Intel Macs');
assert.equal(pick({ tag_name: 'v9.1.0', assets: [] }, 'linux', 'x64'), undefined);
assert(!pick({ ...release, assets: assets.map(a => ({ ...a, digest: null })) }, 'linux', 'x64'));
assert(!pick({ ...release, tag_name: '../../x' }, 'linux', 'x64'));

assert.deepEqual(
  notes(
    '\r\n- **New:** a\r\n\r\n| System | File |\n| --- | --- |\n- b\n### Checksums (SHA-256)\n```\nabc\n```',
  ),
  ['- **New:** a', '- b'],
);

(async () => {
  const data = crypto.randomBytes(3e6);
  const asked = [];
  let cut = true;
  const server = http.createServer((q, s) => {
    asked.push(q.headers.range || 'all');
    const from = Number((/bytes=(\d+)-/.exec(q.headers.range || '') || [])[1] || 0);
    s.writeHead(from ? 206 : 200, { 'content-length': data.length - from });
    if (cut) {
      cut = false;
      s.write(data.subarray(0, 1e6), () => setTimeout(() => s.destroy(), 50));
    } else {
      s.end(data.subarray(from));
    }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'copper-')), 'file');
  const want = {
    url: `http://127.0.0.1:${server.address().port}/`,
    size: data.length,
    sha256: crypto.createHash('sha256').update(data).digest('hex'),
  };
  await download(want, target, () => {});
  assert(fs.readFileSync(target).equals(data), 'continues after a lost connection');
  assert.deepEqual([asked.length, asked[0]], [2, 'all']);
  assert.match(asked[1], /^bytes=\d+-$/);
  await assert.rejects(
    download({ ...want, sha256: 'b'.repeat(64) }, target + '2', () => {}),
    /damaged/,
  );
  assert.deepEqual(fs.readdirSync(path.dirname(target)), ['file'], 'a damaged file is not kept');
  server.closeAllConnections();
  server.close();
  console.log('update ok');
})();

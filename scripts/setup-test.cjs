// Tries Setup.exe on Windows. Usage: node scripts/setup-test.cjs install <Setup.exe> <folder from the zip>, later: remove
const { spawnSync, spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const [what, setup, zip] = process.argv.slice(2);
const app = path.join(process.env.LOCALAPPDATA, 'Programs', 'Copper');
const link = path.join(process.env.APPDATA, 'Microsoft/Windows/Start Menu/Programs/Copper.lnk');
const mine = path.join(os.homedir(), '.copper', 'keep-me.txt');
const wait = ms => new Promise(r => setTimeout(r, ms));
let bad = 0;
const ok = (name, good, extra = '') => {
  bad += good ? 0 : 1;
  console.log(good ? 'PASS' : 'FAIL', name, String(extra).replace(/\s+/g, ' ').slice(0, 400));
};
const shell = text =>
  execFileSync('powershell.exe', ['-NoProfile', '-Command', text], { encoding: 'utf8' }).trim();
const entry = name =>
  shell(
    `(Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Copper' -ErrorAction SilentlyContinue).${name}`,
  );
/** Setup reads its folder as plain text up to the end, without quotes. */
const run = (file, args) => {
  const t = Date.now();
  const r = spawnSync(file, args, { windowsVerbatimArguments: true, argv0: `"${file}"` });
  return { code: r.status, seconds: Math.round((Date.now() - t) / 1000), error: r.error };
};
const files = root => {
  const out = new Map();
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
      const f = path.join(dir, e.name);
      if (e.isDirectory()) walk(f);
      else
        out.set(
          f,
          crypto
            .createHash('sha1')
            .update(fs.readFileSync(path.join(root, f)))
            .digest('hex'),
        );
    }
  };
  walk('');
  return out;
};
const differ = (a, b) => [...a].filter(([f, h]) => b.get(f) !== h).map(([f]) => f);

async function install() {
  const version = JSON.parse(fs.readFileSync(path.join(zip, 'resources/app/package.json'))).version;
  const want = files(zip);
  try {
    const mp = 'C:\\Program Files\\Windows Defender\\MpCmdRun.exe';
    const scan = spawnSync(
      mp,
      ['-Scan', '-ScanType', '3', '-File', path.resolve(setup), '-DisableRemediation'],
      {
        encoding: 'utf8',
        timeout: 300000,
      },
    );
    console.log(
      'Windows Defender says:',
      scan.status,
      String(scan.stdout).replace(/\s+/g, ' ').slice(-300),
    );
  } catch (e) {
    console.log('Windows Defender was not asked:', e.message);
  }
  fs.mkdirSync(path.dirname(mine), { recursive: true });
  fs.writeFileSync(mine, 'settings');

  // a folder with a space and with files of someone else
  const other = path.join(os.tmpdir(), 'my things');
  fs.mkdirSync(other, { recursive: true });
  fs.writeFileSync(path.join(other, 'homework.txt'), '1');
  let r = run(setup, ['/S', `/D=${other}`]);
  const own = path.join(other, 'Copper');
  ok(
    'uses a folder of its own inside a used one',
    fs.existsSync(path.join(own, 'Copper.exe')),
    `${r.code} ${r.seconds} s`,
  );
  fs.writeFileSync(path.join(own, 'notes.txt'), 'mine');
  r = run(path.join(own, 'Uninstall.exe'), ['/S', `_?=${own}`]);
  ok(
    'removing leaves what is not from Copper',
    fs.readdirSync(own).every(f => /^(notes\.txt|Uninstall\.exe)$/.test(f)) &&
      fs.existsSync(path.join(own, 'notes.txt')) &&
      fs.existsSync(path.join(other, 'homework.txt')),
    fs.readdirSync(own),
  );

  r = run(setup, ['/S']);
  ok(
    'installs without an administrator',
    r.code === 0 && fs.existsSync(path.join(app, 'Copper.exe')),
    `${r.code} after ${r.seconds} s ${r.error || ''}`,
  );
  const have = files(app);
  have.delete('Uninstall.exe');
  ok(
    'has the same files as the zip',
    !differ(want, have).length && !differ(have, want).length,
    [...differ(want, have), ...differ(have, want)].slice(0, 9),
  );
  ok('is in the Start menu', fs.existsSync(link));
  ok(
    'is in the list of apps',
    entry('DisplayVersion') === version && entry('InstallLocation') === app,
    `${entry('DisplayVersion')} ${entry('EstimatedSize')} KB`,
  );

  // again over itself, with a file from an older version that is no longer part of it
  fs.writeFileSync(path.join(app, 'resources/app/old.js'), 'x');
  const p = spawn(path.join(app, 'Copper.exe'), [], { stdio: 'ignore' });
  await wait(8000);
  r = run(setup, ['/S']);
  ok(
    'does not touch a running Copper',
    r.code === 3 && fs.existsSync(path.join(app, 'resources/app/old.js')),
    `${r.code} after ${r.seconds} s`,
  );
  spawnSync('taskkill', ['/F', '/T', '/PID', String(p.pid)]);
  await wait(3000);
  r = run(setup, ['/S']);
  ok(
    'installs over an old version',
    r.code === 0 && !fs.existsSync(path.join(app, 'resources/app/old.js')),
    `${r.code} after ${r.seconds} s`,
  );
  const names = fs.readdirSync(app).filter(f => /^\./.test(f));
  ok('leaves nothing behind', !names.length, names);

  const to = path.join(os.tmpdir(), 'only unpack');
  const u = spawnSync(path.resolve(setup), ['/S'], { env: { ...process.env, COPPER_UNPACK: to } });
  ok('unpacks for an update', u.status === 0 && !differ(want, files(to)).length, u.status);
  fs.rmSync(to, { recursive: true, force: true });
}

async function remove() {
  spawnSync('taskkill', ['/F', '/IM', 'Copper.exe']);
  await wait(3000);
  const r = run(path.join(app, 'Uninstall.exe'), ['/S']); // a copy of it goes on by itself
  for (let i = 0; i < 60 && fs.existsSync(app); i++) await wait(1000);
  ok(
    'uninstalls everything',
    !fs.existsSync(app),
    `${r.code} ${fs.existsSync(app) ? fs.readdirSync(app) : ''}`,
  );
  ok(
    'leaves the Start menu and the list of apps',
    !fs.existsSync(link) && !entry('DisplayVersion'),
  );
  ok('keeps the settings', fs.existsSync(mine));
}

(what === 'install' ? install() : remove()).then(
  () => process.exit(bad ? 1 : 0),
  e => {
    console.log('ERR', e);
    process.exit(1);
  },
);

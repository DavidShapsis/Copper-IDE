// Lets an installed Copper update itself, with a small server in place of GitHub. Pretends that the installed copy is
// version 0.0.1. Usage: node scripts/update-test.cjs <program> <package> <folder for pictures>. Needs playwright-core.
const { chromium } = require('playwright-core');
const { spawn, execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const [program, file, pictures] = process.argv.slice(2);
const win = process.platform === 'win32';
const mac = process.platform === 'darwin';
const home = win
  ? os.homedir()
  : fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'copper home ')));
const updates = path.join(home, '.copper', 'updates');
const top = path.dirname(path.resolve(program));
const app = path.join(top, mac ? '../Resources/app' : 'resources/app');
const about = path.join(app, 'plugins/copper/package.json');
const installed = () => JSON.parse(fs.readFileSync(about, 'utf8')).version;
const version = installed();
const wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (check, seconds) => {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) {
    try {
      const x = await check();
      if (x) return x;
    } catch {
      /* not yet */
    }
  }
};
let bad = 0;
const ok = (name, good, extra = '') => {
  bad += good ? 0 : 1;
  console.log(good ? 'PASS' : 'FAIL', name, String(extra).replace(/\s+/g, ' ').slice(0, 400));
};

function makeOld() {
  const text = fs
    .readFileSync(about, 'utf8')
    .replace(`"version": "${version}"`, '"version": "0.0.1"');
  if (process.platform === 'linux') {
    execFileSync('sudo', ['tee', about], { input: text, stdio: ['pipe', 'ignore', 'inherit'] });
  } else {
    fs.writeFileSync(about, text);
  }
}

function serve() {
  const size = fs.statSync(file).size;
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  let cut = true;
  let asked = 0;
  const server = http.createServer((q, s) => {
    const url = `http://127.0.0.1:${server.address().port}`;
    if (q.url === '/latest') {
      if (asked++ % 2 === 0) {
        q.socket.destroy(); // every other question is lost, so Copper has to ask again
        return;
      }
      const asset = { name: path.basename(file), size, digest: `sha256:${hash}` };
      const assets = [{ ...asset, browser_download_url: `${url}/file` }];
      const body = '- **New:** a window for updates\n\n| a | b |\n### Checksums\nabc';
      const release = { tag_name: `v${version}`, published_at: new Date(), body, assets };
      const older = { ...release, tag_name: 'v0.0.2', assets: [] };
      s.end(JSON.stringify([older, release, { ...release, tag_name: 'v99.0.0', draft: true }]));
      return;
    }
    const start = Number((/bytes=(\d+)-/.exec(q.headers.range || '') || [])[1] || 0);
    s.writeHead(start ? 206 : 200, { 'content-length': size - start });
    const end = cut ? 50e6 : size - 1; // the first connection is lost on the way
    fs.createReadStream(file, { start, end })
      .on('end', () => cut && setTimeout(() => s.destroy(), 500))
      .on('close', () => (cut = false))
      .pipe(s, { end: !cut });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(server)));
}

async function connect() {
  const browser = await until(() => chromium.connectOverCDP('http://127.0.0.1:9555'), 90);
  if (!browser) {
    const [ps, ...args] = win
      ? [
          'powershell.exe',
          '-NoProfile',
          '-Command',
          'gcim Win32_Process | select ProcessId,ParentProcessId,CommandLine | ft -Wrap | Out-String -Width 300',
        ]
      : ['ps', '-Ao', 'pid,ppid,state,etime,args'];
    const list = execFileSync(ps, args, { encoding: 'utf8' }).split('\n');
    for (const l of list.filter(x => /copper|swap|:9555|powershell/i.test(x)))
      console.log('== ' + l.slice(0, 250));
    for (const f of fs.readdirSync(updates)) console.log('== ' + f);
    throw new Error('the app did not start');
  }
  const page = await until(
    () =>
      browser
        .contexts()[0]
        .pages()
        .find(p => /frontend\/index/.test(p.url())),
    60,
  );
  const bar = () => page.locator('#theia-statusBar').innerText();
  await until(async () => /Copper \d/.test(await bar()), 60);
  return { browser, page, bar };
}

(async () => {
  fs.mkdirSync(pictures, { recursive: true });
  const log = fs.openSync(path.join(pictures, 'update.log'), 'w');
  makeOld();
  const server = await serve();
  const env = {
    ...process.env,
    COPPER_UPDATE_TEST: `http://127.0.0.1:${server.address().port}/latest`,
    ...(win ? {} : { HOME: home, SHELL: '/bin/bash' }),
  };
  fs.rmSync(updates, { recursive: true, force: true });
  const flags = ['--remote-debugging-port=9555', ...(process.env.FLAGS || '').split(' ')].filter(
    Boolean,
  );
  spawn(program, flags, { env, stdio: ['ignore', log, log] });
  let { browser, page, bar } = await connect();
  const shot = name =>
    page.screenshot({ path: path.join(pictures, `${name}.png`) }).catch(() => {});
  ok('starts as the old version', /Copper 0\.0\.1/.test(await bar()), await bar());

  ok(
    'finds and downloads it alone',
    await until(async () => (await bar()).includes(`${version} is ready`), 240),
    await bar(),
  );
  if (mac) {
    // Menus belong to the system there, so the test uses the command list.
    await page.keyboard.press('Meta+Shift+P');
    await wait(1000);
    await page.keyboard.type('Check for Updates');
    await wait(1500);
    await shot('update-1-menu');
    await page.keyboard.press('Enter');
  } else {
    await page.locator('.codicon-settings-gear:visible').first().click();
    const item = page.locator('.lm-Menu-itemLabel', { hasText: 'Check for Updates' });
    ok('is in the settings menu', await until(() => item.count(), 5));
    await shot('update-1-menu');
    await item.first().click();
  }
  // The window is a page of its own inside the app.
  const find = async selector => {
    for (const frame of page.frames()) {
      const x = frame.locator(selector);
      if (await x.count().catch(() => 0)) return x.first();
    }
  };
  const button = () => find('#go');
  ok(
    'the window offers it',
    await until(async () => /Install and Restart/.test(await (await button()).innerText()), 20),
  );
  const words = await (await find('#update')).innerText();
  ok(
    'shows the version and the notes',
    words.includes(`Copper ${version} is ready`) &&
      words.includes('a window for updates') &&
      words.includes('Version 0.0.2') &&
      !/99\.0\.0|Checksums/.test(words),
    words,
  );
  await wait(800);
  await shot('update-2-window');

  const restart = async () => {
    const gone = new Promise(r => browser.once('disconnected', r));
    await (await button()).click();
    const closed = await Promise.race([gone.then(() => true), wait(240000)]);
    ok('closes', closed);
    if (!closed) {
      await shot('update-stuck');
      console.log((await page.locator('#theia-app-shell').innerText()).slice(0, 3000));
    }
    await wait(3000);
    ({ browser, page, bar } = await connect());
  };

  if (win) {
    // A file that another program holds: the old version has to come back complete.
    const held = path.join(app, 'resources', 'look', 'LICENSE-Phosphor.txt');
    const hold = `$f=[IO.File]::Open('${held}','Open','Read','None');Start-Sleep 600`;
    const holder = spawn('powershell.exe', ['-NoProfile', '-Command', hold]);
    await wait(4000);
    await restart();
    ok('keeps the old version when it cannot replace it', installed() === '0.0.1', await bar());
    const said = page.locator('.theia-notification-message', { hasText: 'could not replace' });
    ok('says so', await until(() => said.count(), 30));
    await shot('update-3-kept');
    holder.kill();
    await page.locator('#theia-statusBar', { hasText: 'is ready' }).waitFor({ timeout: 60000 });
    await page
      .locator('#theia-statusBar')
      .getByText(/is ready/)
      .first()
      .click();
    await until(button, 30);
  }

  await restart();
  ok('is the new version', installed() === version, installed());
  ok('shows the new version', (await bar()).includes(`Copper ${version}`), await bar());
  if (!mac) {
    // On a Mac, the system opens the app, which then does not have the user folder of this test.
    const said = page.locator('.theia-notification-message', { hasText: `updated to ${version}` });
    ok('says that it was updated', await until(() => said.count(), 30));
    ok(
      'removes the download',
      await until(() => !fs.readdirSync(updates).some(f => /^Copper-/.test(f)), 30),
      fs.readdirSync(updates),
    );
  }
  await wait(5000);
  const near = mac ? path.join(top, '../../..') : top;
  const left = fs.readdirSync(near).filter(f => /^\.(new|old|Copper-new)/.test(f));
  ok('leaves nothing behind', !left.length, left);
  await shot('update-4-done');
  await browser
    .newBrowserCDPSession()
    .then(s => s.send('Browser.close'))
    .catch(() => {});
  console.log(bad ? `${bad} failed` : 'all passed');
  process.exit(bad ? 1 : 0);
})().catch(e => {
  console.log('ERR', e.stack);
  process.exit(1);
});

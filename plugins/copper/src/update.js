'use strict';
// Looks for a new version of Copper on GitHub once a day, downloads it and installs it when the user says so.
// The Updates window shows it all. resources/update holds the part that runs while Copper is closed.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { finished, pipeline } = require('stream/promises');

const U = require('./util');

/** The tests answer in place of GitHub. */
const RELEASES =
  process.env.COPPER_UPDATE_TEST ||
  'https://api.github.com/repos/DavidShapsis/Copper-IDE/releases?per_page=20';
const PAGE = 'https://github.com/DavidShapsis/Copper-IDE/releases/latest';
const DAY = 24 * 3600 * 1000;

/** Whether version a is newer than version b. */
function newer(a, b) {
  const [x, y] = [a, b].map(v => v.replace(/^v/, '').split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** The file of a release that fits this computer. */
function pick(release, platform = process.platform, arch = process.arch, zip = false) {
  const end = {
    'linux-x64': 'linux-x64.deb',
    'linux-arm64': 'linux-arm64.deb',
    'win32-x64': 'win-x64-setup.exe', // smaller than the zip
    'darwin-arm64': 'mac-arm64.dmg',
  }[`${platform}-${arch}`];
  const version = String(release.tag_name).replace(/^v/, '');
  let name = `Copper-${version}-${end}`;
  const find = n => (release.assets || []).find(a => a.name === n);
  let asset = find(name);
  if (platform === 'win32' && arch === 'x64' && (zip || !asset)) {
    name = `Copper-${version}-win-x64.zip`;
    asset = find(name);
  }
  if (!/^\d+\.\d+\.\d+$/.test(version) || !asset) {
    return undefined;
  }
  const [, sha256] = /^sha256:([0-9a-f]{64})$/.exec(asset.digest || '') || [];
  return sha256 && { version, name, sha256, size: asset.size, url: asset.browser_download_url };
}

/** The notes of a release as short lines of text. The downloads and checksums below them only matter on GitHub. */
function notes(body) {
  return String(body || '')
    .replace(/\r/g, '')
    .split(/^### Checksums/m)[0]
    .split('\n')
    .filter(l => l.trim() && !l.startsWith('|'))
    .map(l => l.trim());
}

const dir = () => U.dataDir('updates');
const own = () => U.ctx.extension.packageJSON.version;
const mode = () => U.cfg().get('updates', 'automatic');
const stateFile = () => path.join(dir(), 'state.json');

/** What all windows share: when Copper last looked, and the version that is downloaded. */
function state(change) {
  let s = {};
  try {
    s = JSON.parse(fs.readFileSync(stateFile(), 'utf8'));
  } catch {
    /* first time */
  }
  if (change) {
    s = { ...s, ...change };
    fs.writeFileSync(stateFile(), JSON.stringify(s));
  }
  return s;
}

function runs(pid) {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

/** Runs fn unless another window is already busy with the update. A window that was closed stops counting after a minute. */
async function alone(fn) {
  const lock = path.join(dir(), 'busy');
  const old = fs.statSync(lock, { throwIfNoEntry: false });
  if (old && (Date.now() - old.mtimeMs > 60000 || !runs(Number(fs.readFileSync(lock, 'utf8'))))) {
    fs.rmSync(lock, { force: true });
  }
  const mine = String(process.pid);
  try {
    fs.writeFileSync(lock, mine, { flag: 'wx' });
  } catch {
    return false;
  }
  const alive = setInterval(() => fs.writeFileSync(lock, mine), 15000);
  try {
    await fn();
  } finally {
    clearInterval(alive);
    fs.rmSync(lock, { force: true });
  }
  return true;
}

async function sha256(file) {
  const hash = crypto.createHash('sha256');
  await finished(fs.createReadStream(file).on('data', d => hash.update(d)));
  return hash.digest('hex');
}

/** Downloads a file and checks it. A connection that drops continues where it stopped. */
async function download(want, target, onPart) {
  const part = target + '.part';
  for (let tries = 0; ; tries++) {
    const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
    try {
      if (have < want.size) {
        const r = await fetch(want.url, { headers: have ? { Range: `bytes=${have}-` } : {} });
        if (!r.ok) {
          throw new Error(`GitHub answered ${r.status}.`);
        }
        const goesOn = r.status === 206;
        let done = goesOn ? have : 0;
        const body = Readable.fromWeb(r.body).on('data', d => onPart((done += d.length)));
        await pipeline(body, fs.createWriteStream(part, { flags: goesOn ? 'a' : 'w' }));
        if (done < want.size) {
          throw new Error('The connection was lost.');
        }
      }
      break;
    } catch (e) {
      U.log('Update download:', e);
      if (tries >= 4 || e.code === 'ENOSPC') {
        throw new Error(`The download did not finish. ${e.message}`);
      }
      await U.sleep(3000 * (tries + 1));
    }
  }
  if ((await sha256(part)) !== want.sha256) {
    fs.rmSync(part);
    throw new Error('The download was damaged and has been deleted. Try again.');
  }
  fs.renameSync(part, target);
}

/** The folder or app that an update replaces, or undefined when Copper cannot replace itself. */
function installed() {
  const program = process.execPath;
  if (process.platform === 'linux') {
    return program.startsWith('/opt/copper/') && fs.existsSync('/usr/bin/apt-get')
      ? '/opt/copper'
      : undefined;
  }
  // On a Mac, the program is inside Copper.app. A copy that was never moved to Applications runs from a read-only place.
  const at = U.isMac ? program.replace(/(\.app)\/.*$/, '$1') : path.dirname(program);
  try {
    fs.accessSync(U.isMac ? path.dirname(at) : at, fs.constants.W_OK);
    return /\/AppTranslocation\/|^\/Volumes\//.test(at) ? undefined : at;
  } catch {
    return undefined;
  }
}

/** Unpacks the download next to the old version, so that the swap itself takes only a moment. */
async function unpack(file, app) {
  if (U.isWin) {
    const to = path.join(app, '.new');
    fs.rmSync(to, { recursive: true, force: true });
    fs.mkdirSync(to);
    if (file.endsWith('.exe')) {
      // Some computers do not start programs without a signature. Then the zip does it.
      try {
        await U.run(file, ['/S'], { env: { COPPER_UNPACK: to } });
      } catch (e) {
        U.log('Update:', e);
      }
      if (!fs.existsSync(path.join(to, 'Copper.exe'))) {
        state({ zip: true, ready: undefined });
        throw new Error(
          'Windows did not let the update unpack itself. Check for updates again, and Copper takes the zip file instead.',
        );
      }
      return to;
    }
    const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe');
    await U.run(tar, ['-xf', file, '--strip-components', '1', '-C', to]);
    if (!fs.existsSync(path.join(to, 'Copper.exe'))) {
      throw new Error('The download does not hold Copper.');
    }
    return to;
  }
  const to = path.join(path.dirname(app), '.Copper-new.app');
  const image = path.join(dir(), 'image');
  fs.rmSync(to, { recursive: true, force: true });
  await U.run('hdiutil', [
    'attach',
    '-quiet',
    '-nobrowse',
    '-readonly',
    '-mountpoint',
    image,
    file,
  ]);
  try {
    await U.run('ditto', [path.join(image, 'Copper.app'), to]);
  } finally {
    await U.run('hdiutil', ['detach', '-quiet', '-force', image], { allowFail: true });
  }
  await U.run('codesign', ['--verify', '--deep', '--strict', to]);
  return to;
}

/** Runs as root, so it checks its own copy of the file: nothing can change that one in between. */
const LINUX = `set -e
t=$(mktemp -d); trap 'rm -rf "$t"' EXIT; chmod 755 "$t"
cp "$1" "$t/copper.deb"; echo "$2  $t/copper.deb" | sha256sum -c --quiet
export DEBIAN_FRONTEND=noninteractive NEEDRESTART_SUSPEND=1
apt-get install -y --reinstall -o DPkg::Lock::Timeout=120 "$t/copper.deb"`;

let bar;
let panel;
/** What the Updates window shows. step: checking, newest, available, manual, downloading, ready, installing or error. */
let now = { step: 'checking' };

function show(change) {
  now = { ...now, ...change };
  const { step, version, percent } = now;
  const news = {
    available: ` $(sync) ${version} is available`,
    downloading: ` $(sync) ${version}: ${percent}%`,
    ready: ` $(sync) ${version} is ready`,
    installing: ` $(sync) Installing ${version}`,
  }[step];
  bar.text = `Copper ${own()}${news || ''}`;
  if (panel) {
    panel.webview.postMessage({ ...now, own: own(), mode: mode(), asks: !U.isWin && !U.isMac });
  }
}

const openPage = () => vscode.env.openExternal(vscode.Uri.parse(PAGE));

/** A connection can drop, above all one that was open from before. So one that fails gets two more tries. */
async function ask(url) {
  for (let left = 2; ; left--) {
    try {
      return await fetch(url, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(20000),
      });
    } catch (e) {
      U.log('Updates:', (e.cause && (e.cause.code || e.cause.message)) || e.message);
      if (!left) {
        throw new Error('Could not reach GitHub to look for updates. Check your connection.');
      }
      await U.sleep(1000);
    }
  }
}

/** Asks GitHub for the versions that are newer than this one. */
async function check() {
  show({ step: 'checking' });
  const r = await ask(RELEASES);
  if (!r.ok) {
    throw new Error(`Could not look for updates. GitHub answered ${r.status}. Try again later.`);
  }
  const all = (await r.json())
    .filter(x => !x.draft && !x.prerelease && /^v\d+\.\d+\.\d+$/.test(x.tag_name))
    .sort((a, b) => (newer(a.tag_name, b.tag_name) ? -1 : 1));
  state({ checked: Date.now() });
  const fresh = all.filter(x => newer(x.tag_name, own()));
  const list = fresh.length ? fresh : all.filter(x => x.tag_name === `v${own()}`);
  const news = list.map(x => ({
    version: x.tag_name.slice(1),
    date: x.published_at,
    notes: notes(x.body),
  }));
  if (!fresh.length) {
    show({ step: 'newest', news });
    return;
  }
  const want = pick(fresh[0], process.platform, process.arch, state().zip);
  const { version } = news[0];
  if (!want || !installed()) {
    show({ step: 'manual', version, news });
    return;
  }
  const { ready } = state();
  const have = ready && ready.sha256 === want.sha256 && fs.existsSync(path.join(dir(), ready.name));
  show({ step: have ? 'ready' : 'available', version, news, want, size: want.size });
}

async function get() {
  const { want } = now;
  const target = path.join(dir(), want.name);
  for (const f of fs.readdirSync(dir())) {
    if (/^Copper-/.test(f) && !f.startsWith(want.name)) {
      fs.rmSync(path.join(dir(), f), { force: true }); // an older download
    }
  }
  show({ step: 'downloading', percent: 0 });
  await download(want, target, done => {
    const percent = Math.floor((done / want.size) * 100);
    if (percent !== now.percent) {
      show({ percent });
    }
  });
  state({ ready: want });
  show({ step: 'ready' });
}

/** Installs the package. Where the system wants a password, that happens in a terminal, where it can be typed. */
async function installPackage(file, hash) {
  const args = ['sh', '-c', LINUX, 'copper-update', file, hash];
  const free = await U.run('sudo', ['-n', 'true'], { allowFail: true }).catch(() => ({ code: 1 }));
  if (free.code === 0) {
    await U.run('sudo', ['-n', ...args]);
    return;
  }
  if (panel) {
    panel.dispose(); // it would cover the terminal
  }
  if (await U.runTask('Update Copper', 'sudo', args, { focus: true, cwd: dir() })) {
    throw new Error('Copper was not updated. The terminal shows the reason.');
  }
}

async function install() {
  const { ready } = state();
  const app = installed();
  if (!ready || !app) {
    throw new Error('There is no downloaded update. Check for updates again.');
  }
  const file = path.join(dir(), ready.name);
  show({ step: 'installing', version: ready.version });
  if (!fs.existsSync(file) || (await sha256(file)) !== ready.sha256) {
    fs.rmSync(file, { force: true });
    state({ ready: undefined });
    throw new Error('The downloaded update was damaged. Check for updates again.');
  }
  const request = {};
  if (U.isWin || U.isMac) {
    request.app = app;
    request.swap = await unpack(file, app);
  } else {
    await installPackage(file, ready.sha256);
  }
  const temp = path.join(dir(), 'restart.tmp');
  fs.writeFileSync(temp, JSON.stringify(request));
  fs.renameSync(temp, path.join(dir(), 'restart.json'));
  await U.sleep(15000);
  show({ step: 'ready' }); // still here, so closing was refused, for example to save a file
}

/** Runs a step for the user, who sees a failure in the window, or as a message when it is closed. */
let working = false;

async function attempt(fn) {
  if (working) {
    return; // this window is on it already, and shows how far it is
  }
  working = true;
  try {
    if (!(await alone(fn))) {
      throw new Error('Copper is already working on an update in another window.');
    }
  } catch (e) {
    U.log('Update:', e);
    show({ step: 'error', message: e.message });
    if (!panel) {
      vscode.window.showErrorMessage(e.message);
    }
  } finally {
    working = false;
  }
}

const css = U.asset('update.css');
const script = U.asset('update.js');

function open() {
  if (panel) {
    panel.reveal();
  } else {
    const v = (panel = vscode.window.createWebviewPanel(
      'copper.popup.update',
      'Updates',
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    ));
    v.onDidDispose(() => {
      panel = undefined;
    });
    v.webview.onDidReceiveMessage(async m => {
      if (m.t === 'ready') {
        show();
      } else if (m.t === 'close') {
        v.dispose();
      } else if (m.t === 'page') {
        openPage();
      } else if (m.t === 'check') {
        await attempt(check);
      } else if (m.t === 'mode') {
        await U.cfg().update('updates', m.mode, vscode.ConfigurationTarget.Global);
      } else if (m.t === 'install') {
        await attempt(async () => {
          if (now.step !== 'ready') {
            await get();
          }
          if (panel) {
            await install();
          } else {
            offer(); // the window was closed meanwhile, so nothing restarts by surprise
          }
        });
      }
    });
    v.webview.html = U.page('<main id="update"></main>', script, css);
  }
  attempt(check);
}

/** Says that there is an update, without getting in the way. */
async function offer() {
  const { version, step } = now;
  const text = step === 'ready' ? 'is ready to install' : 'is available';
  if (await vscode.window.showInformationMessage(`Copper ${version} ${text}.`, 'Show Update')) {
    open();
  }
}

/** After a start: says how an update went, removes its download, or offers one that is still waiting. */
function after() {
  const { ready, last } = state();
  const failed = path.join(dir(), 'failed.txt');
  if (fs.existsSync(failed)) {
    U.log('Update:', fs.readFileSync(failed, 'utf8'));
    fs.rmSync(failed);
    vscode.window
      .showWarningMessage(
        'Copper could not replace its files, so nothing changed.',
        'Download Page',
      )
      .then(x => x && openPage());
  }
  if (last && newer(own(), last)) {
    vscode.window
      .showInformationMessage(`Copper was updated to ${own()}.`, "What's New")
      .then(x => x && open());
  }
  if (last !== own()) {
    state({ last: own() });
  }
  if (ready && !newer(ready.version, own())) {
    fs.rmSync(path.join(dir(), ready.name), { force: true });
    state({ ready: undefined });
  } else if (ready && fs.existsSync(path.join(dir(), ready.name))) {
    show({ step: 'ready', version: ready.version, want: ready, size: ready.size });
    offer();
  }
}

async function daily() {
  if (mode() === 'off' || working || panel || Date.now() - (state().checked || 0) < DAY) {
    return;
  }
  working = true;
  try {
    await alone(async () => {
      await check();
      if (now.step === 'available' && mode() === 'automatic') {
        await get();
      }
      if (now.step !== 'newest') {
        offer(); // not awaited: the message may stay open for hours
      }
    });
  } catch (e) {
    U.log('Update:', e.message);
    show({ step: 'error', message: e.message });
  } finally {
    working = false;
  }
}

function activate(ctx) {
  bar = vscode.window.createStatusBarItem('copper.version', vscode.StatusBarAlignment.Left, 100000);
  bar.name = 'Copper version';
  bar.tooltip = 'Updates';
  bar.command = 'copper.update.check';
  show();
  bar.show();
  U.command('copper.update.check', open);
  after();
  const soon = setTimeout(daily, 30000); // not while Copper is still starting
  const hourly = setInterval(daily, 3600 * 1000); // cheap: it only reads the time of the last check
  ctx.subscriptions.push(bar, {
    dispose() {
      clearTimeout(soon);
      clearInterval(hourly);
    },
  });
}

module.exports = { activate, newer, pick, notes, download };

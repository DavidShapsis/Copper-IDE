'use strict';
// Looks for a new version of Copper on GitHub once a day, downloads it and installs it when the user says so.
// resources/update holds the part that runs while Copper is closed.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable } = require('stream');
const { finished, pipeline } = require('stream/promises');

const U = require('./util');

/** The tests answer in place of GitHub. */
const LATEST =
  process.env.COPPER_UPDATE_TEST ||
  'https://api.github.com/repos/DavidShapsis/Copper-IDE/releases/latest';
const PAGE = 'https://github.com/DavidShapsis/Copper-IDE/releases/latest';
const DAY = 24 * 3600 * 1000;
const RESTART = 'Restart and Update';
const NEWS = "What's New";
const OPEN_PAGE = 'Open Download Page';

/** Whether version a is newer than version b. */
function newer(a, b) {
  const [x, y] = [a, b].map(v => v.replace(/^v/, '').split('.').map(Number));
  const i = x.findIndex((n, k) => n !== y[k]);
  return i >= 0 && x[i] > y[i];
}

/** The file of a release that fits this computer. */
function pick(release, platform = process.platform, arch = process.arch) {
  const end = {
    'linux-x64': 'linux-x64.deb',
    'linux-arm64': 'linux-arm64.deb',
    'win32-x64': 'win-x64.zip',
    'darwin-arm64': 'mac-arm64.dmg',
  }[`${platform}-${arch}`];
  const version = String(release.tag_name).replace(/^v/, '');
  const name = `Copper-${version}-${end}`;
  const asset = (release.assets || []).find(a => a.name === name);
  if (!/^\d+\.\d+\.\d+$/.test(version) || !asset) {
    return undefined;
  }
  const [, sha256] = /^sha256:([0-9a-f]{64})$/.exec(asset.digest || '') || [];
  return sha256 && { version, name, sha256, size: asset.size, url: asset.browser_download_url };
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

/** Runs fn unless another window is already busy with the update. A window that was closed stops counting after a minute. */
async function alone(fn) {
  const lock = path.join(dir(), 'busy');
  const old = fs.statSync(lock, { throwIfNoEntry: false });
  if (old && Date.now() - old.mtimeMs > 60000) {
    fs.rmSync(lock, { force: true });
  }
  try {
    fs.writeFileSync(lock, '', { flag: 'wx' });
  } catch {
    return false;
  }
  const alive = setInterval(() => fs.writeFileSync(lock, ''), 15000);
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

/** Shows the version in the bottom left corner, and what the updater is doing. */
function show(text, tooltip, command) {
  bar.text = `Copper ${own()}${text ? ` $(sync) ${text}` : ''}`;
  bar.tooltip = tooltip || 'Check for updates';
  bar.command = command || 'copper.update.check';
}

const showReady = version =>
  show(`${version} is ready`, `Update to Copper ${version}`, 'copper.update.install');

const openPage = () => vscode.env.openExternal(vscode.Uri.parse(PAGE));

async function install() {
  const { ready } = state();
  if (!ready) {
    return;
  }
  const file = path.join(dir(), ready.name);
  const app = installed();
  if (!app) {
    return openPage();
  }
  show(`Installing ${ready.version}`);
  try {
    if ((await sha256(file)) !== ready.sha256) {
      fs.rmSync(file);
      state({ ready: undefined });
      throw new Error('The downloaded update was damaged. Check for updates again.');
    }
    const request = {};
    if (U.isWin || U.isMac) {
      request.app = app;
      request.swap = await U.progress(`Preparing Copper ${ready.version}...`, () =>
        unpack(file, app),
      );
    } else {
      const args = ['sh', '-c', LINUX, 'copper-update', file, ready.sha256];
      if (await U.runTask('Update Copper', 'sudo', args, { focus: true, cwd: dir() })) {
        throw new Error('Copper was not updated. The terminal shows the reason.');
      }
    }
    const temp = path.join(dir(), 'restart.tmp');
    fs.writeFileSync(temp, JSON.stringify(request));
    fs.renameSync(temp, path.join(dir(), 'restart.json'));
  } finally {
    showReady(ready.version);
  }
}

async function offer(version) {
  showReady(version);
  const how =
    U.isWin || U.isMac
      ? 'Copper closes and opens again.'
      : 'Copper may ask for your password, then closes and opens again.';
  const answer = await vscode.window.showInformationMessage(
    `Copper ${version} is ready. ${how} Programs in its terminals stop.`,
    RESTART,
    NEWS,
    'Later',
  );
  if (answer === NEWS) {
    await openPage();
  } else if (answer === RESTART) {
    await vscode.commands.executeCommand('copper.update.install');
  }
}

async function get(want, asked) {
  const target = path.join(dir(), want.name);
  for (const f of fs.readdirSync(dir())) {
    if (/^Copper-/.test(f) && !f.startsWith(want.name)) {
      fs.rmSync(path.join(dir(), f), { force: true }); // an older download
    }
  }
  const load = async report => {
    let last = -1;
    await download(want, target, done => {
      const percent = Math.floor((done / want.size) * 100);
      if (percent !== last) {
        report(percent, percent - Math.max(last, 0));
        last = percent;
      }
    });
  };
  const inBar = percent => show(`${want.version}: ${percent}%`, 'Downloading the new version');
  try {
    if (asked) {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `Downloading Copper ${want.version} (${U.size(want.size)})`,
        },
        p =>
          load((percent, increment) => {
            inBar(percent);
            p.report({ increment, message: `${percent}%` });
          }),
      );
    } else {
      await load(inBar);
    }
  } catch (e) {
    show();
    throw e;
  }
  state({ ready: want });
}

/** Asks GitHub for the newest version. "asked" is true when the user pressed the button, who then always gets an answer. */
async function check(asked) {
  const r = await fetch(LATEST, {
    headers: { Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(20000),
  }).catch(() => {
    throw new Error('Could not reach GitHub to look for updates. Check your connection.');
  });
  if (!r.ok) {
    throw new Error(`Could not look for updates. GitHub answered ${r.status}. Try again later.`);
  }
  const release = await r.json();
  state({ checked: Date.now() });
  if (!newer(String(release.tag_name), own())) {
    if (asked) {
      vscode.window.showInformationMessage(`Copper ${own()} is the newest version.`);
    }
    return;
  }
  const want = pick(release);
  if (!want || !installed()) {
    const text = `Copper ${release.tag_name.replace(/^v/, '')} is out, but this copy cannot update itself.`;
    vscode.window.showInformationMessage(text, OPEN_PAGE).then(x => x && openPage());
    return;
  }
  const { ready } = state();
  const have = ready && ready.sha256 === want.sha256 && fs.existsSync(path.join(dir(), ready.name));
  if (!have) {
    if (!asked && mode() === 'notify') {
      const text = `Copper ${want.version} is available (${U.size(want.size)}).`;
      const answer = await vscode.window.showInformationMessage(text, 'Download', NEWS);
      if (answer === NEWS) {
        openPage();
      }
      if (answer !== 'Download') {
        return;
      }
      asked = true;
    }
    await get(want, asked);
  }
  offer(want.version); // not awaited: the message may stay open for hours
}

/** After an update: says so once and removes the download. */
function after() {
  const { ready, last } = state();
  const failed = path.join(dir(), 'failed.txt');
  if (fs.existsSync(failed)) {
    U.log('Update:', fs.readFileSync(failed, 'utf8'));
    fs.rmSync(failed);
    vscode.window
      .showWarningMessage('Copper could not replace its files, so nothing changed.', OPEN_PAGE)
      .then(x => x && openPage());
  }
  if (last && newer(own(), last)) {
    vscode.window
      .showInformationMessage(`Copper was updated to ${own()}.`, NEWS)
      .then(x => x && openPage());
  }
  if (ready && !newer(ready.version, own())) {
    fs.rmSync(path.join(dir(), ready.name), { force: true });
    state({ ready: undefined, last: own() });
  } else if (ready && fs.existsSync(path.join(dir(), ready.name))) {
    state({ last: own() });
    offer(ready.version);
  } else if (last !== own()) {
    state({ last: own() });
  }
}

async function daily() {
  const due = () => Date.now() - (state().checked || 0) >= DAY;
  if (mode() !== 'off' && due()) {
    await alone(() => check(false)).catch(e => U.log('Update:', e.message));
  }
}

function activate(ctx) {
  bar = vscode.window.createStatusBarItem('copper.version', vscode.StatusBarAlignment.Left, 100000);
  bar.name = 'Copper version';
  show();
  bar.show();
  U.command('copper.update.check', async () => {
    if (!(await alone(() => check(true)))) {
      vscode.window.showInformationMessage('Copper is already working on an update.');
    }
  });
  U.command('copper.update.install', async () => {
    if (!(await alone(install))) {
      vscode.window.showInformationMessage('Copper is already working on an update.');
    }
  });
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

module.exports = { activate, newer, pick, download };

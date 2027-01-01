'use strict';
// The chat panel of Claude Code. It is Anthropic's own extension, whose license does not allow Copper to include it. So it
// comes from Open VSX, where Anthropic publishes it, when the user asks for it. The terminal version is the way around
// when the panel does not work.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const U = require('./util');
const R = require('./run');
const { download, newer } = require('./update');

const ID = 'anthropic.claude-code';
/** Open VSX names systems like Node does. */
const SOURCE = `https://open-vsx.org/api/Anthropic/claude-code/${process.platform}-${process.arch}/latest`;
const WEEK = 7 * 24 * 3600 * 1000;
const TERMINAL = 'Use the Terminal Version';

/** Theia installs what it finds here when it starts. */
const waiting = () => path.join(U.dataDir('ide'), 'extensions');
const extension = () => vscode.extensions.getExtension(ID);

/**
 * The claude program: the one on this computer, or the one that comes with the panel. The one of the panel is never old, so
 * newer parts such as the sign-in ask for it first.
 */
function program(panelFirst) {
  const which = R.which('claude');
  const own = which && !/\.(cmd|bat|ps1)$/i.test(which) ? which : undefined;
  const e = extension();
  const file = e && path.join(e.extensionPath, 'resources', 'native-binary', U.exe('claude'));
  const inside = file && fs.existsSync(file) ? file : undefined;
  return panelFirst ? inside || own : own || inside;
}

/** What Open VSX has for this computer: { version, url, size, sha256 }. */
async function latest() {
  const get = async url => {
    const r = await fetch(url, { signal: AbortSignal.timeout(20000) }).catch(() => {
      throw new Error('Could not reach open-vsx.org to get Claude Code. Check your connection.');
    });
    if (!r.ok) {
      throw new Error(
        r.status === 404
          ? 'There is no Claude Code panel for this kind of computer.'
          : `open-vsx.org answered with error ${r.status}. Try again later.`,
      );
    }
    return r;
  };
  const x = await (await get(SOURCE)).json();
  const { files = {}, downloadSizes = {}, targetPlatform, version } = x;
  const safe = u => /^https:\/\/open-vsx\.org\//.test(u || '');
  if (
    x.namespace !== 'Anthropic' ||
    x.name !== 'claude-code' ||
    x.verified !== true ||
    !/^\d+\.\d+\.\d+$/.test(version) ||
    !safe(files.download) ||
    !safe(files.sha256)
  ) {
    throw new Error('open-vsx.org gave an answer that does not look like Claude Code.');
  }
  const [sha256] = /[0-9a-f]{64}/i.exec(await (await get(files.sha256)).text()) || [];
  const size = downloadSizes[targetPlatform];
  if (!sha256 || !size) {
    throw new Error('open-vsx.org did not say how to check the download.');
  }
  return { version, url: files.download, size, sha256: sha256.toLowerCase() };
}

async function fetchTo(dir, want) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `anthropic.claude-code-${want.version}.vsix`);
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `Downloading Claude Code (${U.size(want.size)})`,
    },
    async p => {
      let last = 0;
      await download(want, file, done => {
        const now = Math.floor((done / want.size) * 100);
        if (now > last) {
          p.report({ increment: now - last, message: `${now}%` });
          last = now;
        }
      });
    },
  );
  return file;
}

/** Downloads the panel and adds it to the running Copper. */
async function install() {
  const file = await fetchTo(U.dataDir('claude'), await latest());
  try {
    await U.progress('Installing Claude Code...', async () => {
      await vscode.commands.executeCommand(
        'workbench.extensions.installExtension',
        vscode.Uri.file(file),
      );
      for (let i = 0; i < 120 && !extension(); i++) {
        await U.sleep(500);
      }
    });
  } finally {
    fs.rmSync(file, { force: true });
  }
  if (!extension()) {
    throw new Error('Claude Code is installed. Restart Copper to use it.');
  }
  await U.ctx.globalState.update('claude.checked', Date.now());
}

const tab = () =>
  vscode.window.tabGroups.all
    .flatMap(g => g.tabs)
    .find(t => /claude/i.test((t.input && t.input.viewType) || ''));

async function openPanel() {
  await extension().activate();
  const all = await vscode.commands.getCommands(true);
  const [last, fresh] = ['claude-vscode.editor.openLast', 'claude-vscode.editor.open'];
  if (!all.includes(fresh)) {
    throw new Error('The Claude Code panel did not start.');
  }
  // Its own choice would be a tab on top of the code. It takes the conversation, a text and the place.
  await (tab() && all.includes(last)
    ? vscode.commands.executeCommand(last)
    : vscode.commands.executeCommand(fresh, undefined, undefined, vscode.ViewColumn.Beside));
}

/** After a sign-in or sign-out elsewhere: an open chat that still shows the old state starts again. */
async function renew() {
  const old = tab();
  if (old && extension()) {
    await vscode.window.tabGroups.close(old);
    await openPanel();
  }
}

/** Once a week, after opening: gets a newer version ready. It takes the place of the old one at the next start. */
async function refresh() {
  const { ctx } = U;
  if (Date.now() - ctx.globalState.get('claude.checked', 0) < WEEK) {
    return;
  }
  await ctx.globalState.update('claude.checked', Date.now());
  const want = await latest();
  if (!newer(want.version, extension().packageJSON.version)) {
    return;
  }
  const text = `Claude Code ${want.version} is out (${U.size(want.size)}).`;
  if ((await vscode.window.showInformationMessage(text, 'Download')) === 'Download') {
    fs.rmSync(waiting(), { recursive: true, force: true });
    await fetchTo(waiting(), want);
    vscode.window.showInformationMessage('Restart Copper to use the new Claude Code.');
  }
}

/** Deletes what an update leaves behind: its downloaded file, and the folders of other versions. */
async function tidy() {
  const version = extension() && extension().packageJSON.version;
  if (!version) {
    return;
  }
  const clean = async (dir, name, keep) => {
    for (const x of await fs.promises.readdir(dir).catch(() => [])) {
      if (name.test(x) && (name.exec(x)[1] === version) !== keep) {
        await fs.promises.rm(path.join(dir, x), { recursive: true, force: true });
      }
    }
  };
  await clean(waiting(), /^anthropic\.claude-code-(.+)\.vsix$/, false);
  await clean(
    path.join(U.dataDir('ide'), 'deployedPlugins'),
    /^anthropic\.claude-code@(.+)$/,
    true,
  );
}

async function remove() {
  const e = extension();
  if (!e) {
    return vscode.window.showInformationMessage('Claude Code is not installed in Copper.');
  }
  const answer = await vscode.window.showWarningMessage(
    'Remove Claude Code from Copper?',
    { modal: true, detail: 'Your chats and your sign-in stay on this computer.' },
    'Remove',
  );
  if (answer === 'Remove') {
    await tidy();
    fs.rmSync(waiting(), { recursive: true, force: true });
    await vscode.commands.executeCommand(
      'workbench.extensions.uninstallExtension',
      `${ID}@${e.packageJSON.version}`,
    );
    vscode.window.showInformationMessage('Claude Code is removed. Restart Copper to finish.');
  }
}

async function inTerminal() {
  let c = R.which('claude');
  if (!c) {
    const args = U.isWin
      ? [
          'cmd.exe',
          [
            '/d',
            '/c',
            'winget',
            'install',
            '-e',
            '--id',
            'Anthropic.ClaudeCode',
            '--accept-source-agreements',
            '--accept-package-agreements',
          ],
        ]
      : ['sh', ['-c', 'curl -fsSL https://claude.ai/install.sh | bash']];
    if (await U.runTask('Install Claude Code', ...args)) {
      throw new Error('Claude Code was not installed. The terminal shows the reason.');
    }
    c = R.which('claude');
    if (!c) {
      throw new Error('Restart Copper to finish setting up Claude Code.');
    }
  }
  vscode.window
    .createTerminal({
      name: 'Claude Code',
      shellPath: c,
      cwd: U.folder(),
      iconPath: new vscode.ThemeIcon('sparkle'),
      location: { viewColumn: vscode.ViewColumn.Beside },
    })
    .show();
}

/** Installs the panel if needed and opens it. */
async function open() {
  try {
    if (!extension()) {
      const has = !!R.which('claude');
      const answer = await vscode.window.showInformationMessage(
        'Install Claude Code?',
        {
          modal: true,
          detail:
            'Chat with Claude beside your code. It sees the file you have open, and shows its changes for you to review.\n\nThis downloads about 180 MB of software by Anthropic from open-vsx.org, and takes about 360 MB once installed. It needs a paid Claude plan or a Console account.',
        },
        'Install',
        ...(has ? [TERMINAL] : []),
      );
      if (answer === TERMINAL) {
        await inTerminal();
      }
      if (answer !== 'Install') {
        return;
      }
      await install();
    }
    await openPanel();
  } catch (e) {
    U.log('Claude Code:', e);
    if ((await vscode.window.showErrorMessage(e.message, TERMINAL)) === TERMINAL) {
      await inTerminal();
    }
    return;
  }
  refresh().catch(e => U.log('Claude Code:', e.message));
}

function activate() {
  U.command('copper.claude', open);
  // The button next to Run has the logo of the extension once that is there.
  const tell = () =>
    vscode.commands.executeCommand('setContext', 'copper.claude.installed', !!extension());
  tell();
  U.ctx.subscriptions.push(vscode.extensions.onDidChange(tell));
  // The panel asks for this to keep files out of its place. Copper does that on its own, see patch-theia.cjs.
  U.command('workbench.action.lockEditorGroup', () => {});
  U.command('copper.claude.remove', remove);
  tidy().catch(e => U.log('Claude Code:', e.message));
}

module.exports = { activate, open, renew, program, has: () => !!extension() };

'use strict';
// Beta, off by default: saving a file also sends it to a Pi or a board. Only the saved file is sent, and nothing is ever deleted there.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const B = require('./boards');
const P = require('./pi');
let item;
let queue = Promise.resolve();
let ctx;
const on = () => U.cfg().get('beta.syncOnSave', false);
const KEY = () => 'sync:' + U.folder();
const goal = () => U.folder() && ctx.globalState.get(KEY());
const count = { sent: 0 };
const NO =
  /(^|[\\/])(\.git|\.venv|venv|__pycache__|node_modules|\.pio|build|\.vscode|\.theia)([\\/]|$)/;

function show(state, detail) {
  if (!item) {
    return;
  }
  if (!on() || !U.folder()) {
    return item.hide();
  }
  const g = goal();
  item.text = !g
    ? '$(sync) Sync: choose where'
    : `$(${state === 'busy' ? 'sync~spin' : state === 'bad' ? 'warning' : 'sync'}) ${g.name}`;
  item.tooltip =
    detail ||
    (g
      ? `Saved files are sent to ${g.kind === 'pi' ? `${g.host}:${g.dir}` : g.port}. Beta.`
      : 'Sync on save is on, but it needs a place to send files to.');
  item.backgroundColor =
    state === 'bad' ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  item.show();
}

async function send(file) {
  const g = goal();
  const rel = path.relative(U.folder(), file).split(path.sep).join('/');
  const data = await fs.promises.readFile(file);
  if (g.kind === 'pi') {
    const s = await P.session(g.host);
    const to = path.posix.join(g.dir, rel);
    await s.mkdirp(path.posix.dirname(to));
    await s.write(to, data);
    return rel;
  }
  const c = B.open.get(g.port);
  if (!c) {
    throw new Error('The board is not connected. Connect it in the Boards panel, then save again.');
  }
  if (c.board.running) {
    throw new Error('A program is running on the board. Stop it, then save again.');
  }
  if (data.length > 262144) {
    throw new Error('This file is too large for a board.');
  }
  let d = '';
  for (const x of rel.split('/').slice(0, -1)) {
    d += '/' + x;
    await c.board.mkdir(d).catch(() => {});
  }
  await c.board.write('/' + rel, data);
  return rel;
}

function saved(doc) {
  if (!on() || doc.uri.scheme !== 'file' || !U.folder()) {
    return;
  }
  const rel = path.relative(U.folder(), doc.uri.fsPath);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || NO.test(rel)) {
    return;
  }
  const g = goal();
  if (!g) {
    return show();
  }
  if (
    g.kind === 'board' &&
    !/\.(py|mpy|txt|json|csv|html|css|js|toml|cfg|ini|bin|bmp|pbm)$/i.test(rel)
  ) {
    return;
  }
  queue = queue.then(async () => {
    show('busy');
    try {
      const r = await send(doc.uri.fsPath);
      count.sent++;
      show('ok');
      vscode.window.setStatusBarMessage(`Sent ${r}`, 2500);
    } catch (e) {
      U.log('Sync:', e);
      show('bad', `Not sent: ${e.message}`);
      vscode.window.setStatusBarMessage(
        `$(warning) ${path.basename(rel)} was not sent. ${e.message}`,
        7000,
      );
    }
  });
  return queue;
}

async function choose() {
  if (!U.folder()) {
    throw new Error('Open a folder first.');
  }
  await B.scan();
  const g = goal();
  const l = [
    ...P.hosts().map(h => ({
      label: h.name,
      description: 'Pi or server',
      g: { kind: 'pi', host: h.name, name: h.name },
    })),
    ...B.ports.map(p => ({
      label: p.label,
      description: p.path,
      g: { kind: 'board', port: p.path, name: p.label },
    })),
  ];
  if (!l.length) {
    throw new Error('Add a Pi or plug in a board first.');
  }
  const p = await vscode.window.showQuickPick(
    [...l, { label: 'Turn sync on save off', off: true }],
    { placeHolder: `Where should saved files of ${path.basename(U.folder())} go?` },
  );
  if (!p) {
    return;
  }
  if (p.off) {
    return U.cfg().update('beta.syncOnSave', false, vscode.ConfigurationTarget.Global);
  }
  if (p.g.kind === 'pi') {
    const s = await P.session(p.g.host);
    const dir = await vscode.window.showInputBox({
      prompt: `Folder on ${p.g.host}. Files with the same name there are replaced when you save.`,
      value: g && g.host === p.g.host ? g.dir : `${await s.home()}/${path.basename(U.folder())}`,
      ignoreFocusOut: true,
      validateInput: v =>
        v.startsWith('/') && v.length > 1 ? undefined : 'Use a full path that starts with /',
    });
    if (!dir) {
      return;
    }
    p.g.dir = dir.replace(/\/+$/, '');
  } else {
    await B.connect(p.g.port);
  }
  await ctx.globalState.update(KEY(), p.g);
  show();
}

async function beta() {
  const now = on();
  const p = await vscode.window.showQuickPick(
    [
      {
        label: `Sync on save: ${now ? 'on' : 'off'}`,
        detail:
          'Each file you save is also sent to a Pi or a board. Select to turn it ' +
          (now ? 'off' : 'on') +
          '.',
      },
    ],
    { placeHolder: 'Beta features. These are new and may still change.' },
  );
  if (!p) {
    return;
  }
  await U.cfg().update('beta.syncOnSave', !now, vscode.ConfigurationTarget.Global);
  if (!now && U.folder() && !goal()) {
    await choose();
  }
}

function activate(c) {
  ctx = c;
  item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 89);
  item.command = 'copper.sync.choose';
  ctx.subscriptions.push(
    item,
    vscode.workspace.onDidSaveTextDocument(saved),
    vscode.workspace.onDidChangeConfiguration(e => e.affectsConfiguration('copper.beta') && show()),
    vscode.workspace.onDidChangeWorkspaceFolders(() => show()),
  );
  show();
  U.command('copper.sync.choose', choose);
  U.command('copper.beta', beta);
}

module.exports = { activate, count, goal };

'use strict';
// Off by default: saving a file also sends it to a board, or (beta) to a Pi. Only the saved file is sent, and nothing is ever deleted there.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const B = require('./boards');
const P = require('./pi');
const S = require('./boardsync');
const { store } = require('./boardstore');
const { print, useful, hidden } = require('./syncplan');
let item;
let queue = Promise.resolve();
let ctx;
const beta = () => U.cfg().get('beta.syncOnSave', false);
const KEY = () => 'sync:' + U.folder();
const goal = () => U.folder() && ctx.globalState.get(KEY());
const on = () => beta() || !!(goal() || {}).on;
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
      ? `Saved files are sent to ${g.kind === 'pi' ? `${g.host}:${g.dir}` : 'the board'}. Click to change it.`
      : 'Sync on save is on, but it needs a place to send files to.');
  item.backgroundColor =
    state === 'bad' ? new vscode.ThemeColor('statusBarItem.warningBackground') : undefined;
  item.show();
}

/** Sends one file to a board. What runs there by itself, such as main.py, is started again. */
async function toBoard(g, file) {
  const root = S.rootOf();
  const rel = path.relative(root, file).split(path.sep).join('/');
  const p = B.ports.find(x => x.serial && x.serial === g.id) || { path: g.port };
  const c = B.open.get(p.path);
  if (!c) {
    throw new Error('The board is not connected. Connect it in the Boards panel, then save again.');
  }
  if (c.board.running) {
    later(c, file);
    return;
  }
  const was = await S.busy(c);
  const s = await store(c);
  if (s.locked) {
    throw new Error(S.LOCKED);
  }
  const data = await fs.promises.readFile(file);
  await s.write(rel, data);
  await S.remember(c.port, root, { [rel]: print(data) });
  if (was && s.kind === 'cable') {
    await S.start(c, was); // a board with CircuitPython starts again by itself
  }
  return rel;
}

/** A program that runs is not stopped for a save. The file goes when the program ends. */
const waiting = new Map();
function later(c, file) {
  const files = waiting.get(c);
  if (files) {
    files.add(file);
    return;
  }
  waiting.set(c, new Set([file]));
  const go = () => {
    if (c.board.running) {
      return;
    }
    c.board.off('state', go);
    const all = [...waiting.get(c)];
    waiting.delete(c);
    all.forEach(transfer);
  };
  c.board.on('state', go);
}

async function toPi(g, file) {
  const rel = path.relative(U.folder(), file).split(path.sep).join('/');
  const s = await P.session(g.host);
  const to = path.posix.join(g.dir, rel);
  await s.mkdirp(path.posix.dirname(to));
  await s.write(to, await fs.promises.readFile(file));
  return rel;
}

function transfer(file) {
  queue = queue.then(async () => {
    const g = goal();
    if (!g || !on()) {
      return;
    }
    show('busy');
    try {
      const r = await (g.kind === 'pi' ? toPi : toBoard)(g, file);
      show('ok');
      if (r) {
        count.sent++;
        vscode.window.setStatusBarMessage(`Sent ${r}`, 2500);
      } else {
        vscode.window.setStatusBarMessage(
          `${path.basename(file)} goes to the board when its program stops`,
          5000,
        );
      }
    } catch (e) {
      U.log('Sync:', e);
      show('bad', `Not sent: ${e.message}`);
      vscode.window.setStatusBarMessage(
        `$(warning) ${path.basename(file)} was not sent. ${e.message}`,
        7000,
      );
    }
  });
  return queue;
}

function saved(doc) {
  const g = goal();
  if (!on() || doc.uri.scheme !== 'file' || !U.folder()) {
    return;
  }
  if (!g) {
    return show();
  }
  const root = g.kind === 'board' ? S.rootOf() : U.folder();
  const rel = path.relative(root, doc.uri.fsPath).split(path.sep).join('/');
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || NO.test(rel)) {
    return;
  }
  if (g.kind === 'board') {
    const size = Buffer.byteLength(doc.getText());
    if (hidden(rel) || !(S.ticks(root)[rel] ?? useful(rel, size))) {
      return;
    }
  }
  return transfer(doc.uri.fsPath);
}

const boardOn = port => {
  const g = goal();
  return !!g && g.kind === 'board' && on() && (g.id ? g.id === S.idOf(port) : g.port === port);
};
/** The switch in the Boards panel and in the sync window. */
async function setBoard(port, yes) {
  const p = B.ports.find(x => x.path === port) || {};
  await ctx.globalState.update(
    KEY(),
    yes ? { kind: 'board', on: true, port, id: S.idOf(port), name: p.label || 'Board' } : undefined,
  );
  show();
  B.refresh();
}

async function choose() {
  if (!U.folder()) {
    throw new Error('Open a folder first.');
  }
  const g = goal();
  if (g && g.kind === 'board') {
    return vscode.commands.executeCommand('copper.board.sync');
  }
  const l = P.hosts().map(h => ({
    label: h.name,
    description: 'Pi or server',
    g: { kind: 'pi', host: h.name, name: h.name },
  }));
  if (!l.length) {
    throw new Error('Add a Pi first. For a board, use Sync on save in the Boards panel.');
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

async function betas() {
  const now = beta();
  const p = await vscode.window.showQuickPick(
    [
      {
        label: `Sync on save to a Pi: ${now ? 'on' : 'off'}`,
        detail:
          'Each file you save is also sent to a Pi. Select to turn it ' +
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
  U.command('copper.beta', betas);
  U.command('copper.board.auto', async n => {
    const port = await B.pickPort(n);
    if (port) {
      await setBoard(port, !boardOn(port));
    }
  });
}

module.exports = { activate, count, goal, boardOn, setBoard };

'use strict';
// "Sync with Board": makes a Pico, ESP32 or SAMD21 match a folder, or the folder match the board. Shows what would happen first.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');

const U = require('./util');
const B = require('./boards');
const P = require('./syncplan');
const { store } = require('./boardstore');
const { isEnv } = require('./needs');
const { safe } = require('./backup');
const A = ['copper.popup.sync', 'Sync with board'];
const SKIP = /^(\.|__pycache__$|node_modules$|venv$|env$)/;
const LOCKED =
  'CircuitPython only lets the computer change files through the CIRCUITPY drive, and Copper does not see that drive. Open it once in your file manager. On a Chromebook, right-click it in the Files app and share it with Linux.';
let panel;

const state = () => U.ctx.workspaceState;
const portOf = p => B.ports.find(x => x.path === p) || {};
/** The same board can get another port the next time, so it is known by its serial number when it has one. */
const idOf = p => portOf(p).serial || p;
const lastKey = (port, root) => `sync:last:${idOf(port)}:${root}`;
const last = (port, root) => U.ctx.globalState.get(lastKey(port, root), {});
const ticks = root => state().get('sync:ticks:' + root, {});

/** The folder that goes to the board: the open one, or a folder inside it that was chosen once. */
function rootOf() {
  const top = U.folder();
  const sub = top && state().get('sync:root');
  return sub && fs.existsSync(path.join(top, sub)) ? path.join(top, sub) : top;
}

function scan(root) {
  const out = [];
  const walk = dir => {
    const l = fs.readdirSync(path.join(root, dir), { withFileTypes: true });
    if (
      dir &&
      isEnv(
        path.join(root, dir),
        l.map(e => e.name),
      )
    ) {
      return;
    }
    for (const e of l) {
      const rel = dir + e.name;
      if (SKIP.test(e.name) || P.hidden(rel)) {
        continue;
      }
      if (e.isDirectory()) {
        walk(rel + '/');
      } else if (e.isFile()) {
        if (out.length >= 1000) {
          throw new Error(
            `${path.basename(root)} has more than 1000 files. Choose the folder with the program for the board: right-click it in the Explorer and choose Sync with Board.`,
          );
        }
        out.push({ rel, size: fs.statSync(path.join(root, rel)).size });
      }
    }
  };
  walk('');
  // very large files never go to a board, so they are not read either
  return out.map(f =>
    f.size > 8 << 20 ? f : { rel: f.rel, ...P.print(fs.readFileSync(path.join(root, f.rel))) },
  );
}

/** Whether something runs on the board: a file that Copper started, main.py, or nothing. */
async function busy(c) {
  if (c.board.running) {
    return 'file';
  }
  let text = '';
  const on = d => {
    text = (text + d).slice(-200);
  };
  c.board.on('data', on);
  try {
    c.board.send('\r');
    for (let i = 0; i < 12; i++) {
      await U.sleep(50);
      if (/>>> ?$/.test(text)) {
        return '';
      }
    }
    return 'main';
  } finally {
    c.board.off('data', on);
  }
}

/** Starts again what was stopped for the sync. */
async function start(c, was) {
  if (B.open.get(c.port) !== c) {
    return;
  }
  if (was === 'file' && c.file && fs.existsSync(c.file)) {
    vscode.commands.executeCommand('copper.board.run', vscode.Uri.file(c.file)); // ends when the program ends
  } else if (was) {
    await B.restart(c);
  }
}

async function look(c, root, step = () => {}) {
  const s = await store(c);
  const mine = scan(root);
  step('Reading the list of files');
  const theirs = await s.list();
  const have = new Set(mine.map(f => f.rel));
  const old = last(c.port, root);
  const both = theirs.filter(f => have.has(f.rel));
  const prints = await s.prints(
    both.map(f => f.rel),
    p => step(p.replace(/^\//, '')),
  );
  both.forEach((f, i) => Object.assign(f, prints[i]));
  const list = P.plan(mine, theirs, old, ticks(root));
  // what is the same now counts as synced, also when it was copied in another way
  const now = {};
  const by = new Map(mine.map(f => [f.rel, f]));
  for (const f of list) {
    if (f.state === 'same') {
      const { size, sha, crc } = by.get(f.rel);
      now[f.rel] = { size, sha, crc };
    } else if (old[f.rel]) {
      now[f.rel] = old[f.rel];
    }
  }
  await U.ctx.globalState.update(lastKey(c.port, root), now);
  return { s, list };
}

async function remember(port, root, set, gone = []) {
  const now = { ...last(port, root), ...set };
  for (const rel of gone) {
    delete now[rel];
  }
  await U.ctx.globalState.update(lastKey(port, root), now);
}

/** Sends files to the board and deletes there what was ticked. */
async function push(c, root, s, files, gone, step = () => {}) {
  if (s.locked) {
    throw new Error(LOCKED);
  }
  const { free, block } = await s.space();
  const need = P.room(files, block);
  const drop = async () => {
    for (const rel of gone) {
      step(`Deleting ${rel}`);
      await s.remove(rel);
      await remember(c.port, root, {}, [rel]);
    }
  };
  const first = need > free && gone.length; // only then the order matters: usually nothing is deleted before all has arrived
  if (first) {
    await drop();
  }
  const left = first ? (await s.space()).free : free;
  if (need > left) {
    throw new Error(
      `There is not enough room on the board: this needs about ${U.size(need)}, and ${U.size(left)} is free. Untick something, or delete files there.`,
    );
  }
  const total = files.reduce((a, f) => a + f.size, 0) || 1;
  const size = new Map(files.map(f => [f.rel, f.size]));
  for (const rel of P.order(files.map(f => f.rel))) {
    step(rel, (size.get(rel) / total) * 100);
    const data = fs.readFileSync(path.join(root, rel));
    await s.write(rel, data);
    await remember(c.port, root, { [rel]: P.print(data) });
  }
  if (!first) {
    await drop();
  }
}

/** Copies files from the board into the folder. What they replace is kept in ~/.copper/sync-backups. */
async function pull(c, root, s, files, step = () => {}) {
  const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ')
    .replace(/:/g, '.');
  let kept;
  const total = files.reduce((a, f) => a + (f.there ?? f.size), 0) || 1;
  for (const f of files) {
    step(f.rel, ((f.there ?? f.size) / total) * 100);
    const data = await s.read(f.rel);
    const rel = safe(f.rel);
    const to = path.join(root, rel);
    if (fs.existsSync(to)) {
      kept ||= U.dataDir('sync-backups', `${path.basename(root)} ${now}`);
      fs.mkdirSync(path.dirname(path.join(kept, rel)), { recursive: true });
      fs.copyFileSync(to, path.join(kept, rel));
    }
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.writeFileSync(to, data);
    await remember(c.port, root, { [f.rel]: P.print(data) });
  }
  return kept;
}

const some = (n, what = 'file') => `${n} ${what}${n === 1 ? '' : 's'}`;
const withSteps = (title, fn) =>
  vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, p =>
    fn((message, increment) => p.report({ message, increment })),
  );

async function saveAll(root) {
  for (const d of vscode.workspace.textDocuments) {
    if (d.isDirty && d.uri.scheme === 'file' && d.uri.fsPath.startsWith(root + path.sep)) {
      await d.save();
    }
  }
}

/** node is a board of the Boards panel, or a folder of the Explorer. */
async function sync(node) {
  const top = U.folder();
  if (!top) {
    throw new Error('Open the folder with your program first.');
  }
  if (node instanceof vscode.Uri) {
    const rel = path.relative(top, node.fsPath);
    if (rel.startsWith('..') || path.isAbsolute(rel) || !fs.statSync(node.fsPath).isDirectory()) {
      throw new Error('Choose a folder inside the open one.');
    }
    await state().update('sync:root', rel || undefined);
    B.refresh();
  }
  const root = rootOf();
  if (fs.existsSync(path.join(root, 'platformio.ini'))) {
    throw new Error('This is a C++ project. Use Build and Upload to put it on the board.');
  }
  const port = await B.pickPort(node instanceof vscode.Uri ? undefined : node);
  if (!port) {
    return;
  }
  const c = await B.connect(port);
  const was = await busy(c);
  if (
    was &&
    (await vscode.window.showInformationMessage(
      'A program is running on the board.',
      {
        modal: true,
        detail: 'Copper has to stop it to look at the files, and starts it again afterward.',
      },
      'Stop It and Sync',
    )) !== 'Stop It and Sync'
  ) {
    return;
  }
  await B.halt(c);
  await saveAll(root);
  let now;
  try {
    now = await withSteps('Comparing the board with your folder', step => look(c, root, step));
  } catch (e) {
    await start(c, was).catch(x => U.log(x));
    throw e;
  }
  show(c, root, now, was);
}

function show(c, root, now, was) {
  if (panel) {
    panel.dispose();
  }
  const v = (panel = vscode.window.createWebviewPanel(...A, vscode.ViewColumn.Active, {
    enableScripts: true,
  }));
  let waiting = was; // started again when the window closes, whatever happened in it
  let working = false;
  v.onDidDispose(() => {
    if (panel === v) {
      panel = undefined;
    }
    if (waiting && !working) {
      start(c, waiting).catch(e => U.log(e));
    }
  });
  const S = require('./sync');
  const send = () =>
    v.webview.postMessage({
      t: 'list',
      list: now.list,
      locked: now.s.locked ? LOCKED : '',
      auto: S.boardOn(c.port),
      main: now.list.some(f => /^(main|code)\.py$/.test(f.rel)),
      was,
    });
  const title = () =>
    U.page(
      `<p class="dim" id="sub">Board: <b>${U.esc(portOf(c.port).label || c.port)}</b> &nbsp; Folder: <b>${U.esc(path.basename(root))}</b> <button class="link" id="folder">Change</button></p><div class="tabs" role="tablist"><button id="to" role="tab">To the board</button><button id="from" role="tab">From the board</button></div><div id="l"></div><div id="foot"></div>`,
      U.asset('boardsync.js'),
      U.asset('boardsync.css'),
    );
  const doing = {
    ready: send,
    close: () => v.dispose(),
    async auto(m) {
      await S.setBoard(c.port, m.on);
      send();
    },
    async folder() {
      const to = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        defaultUri: vscode.Uri.file(root),
        openLabel: 'Sync this folder',
      });
      if (to && to[0]) {
        const at = path.relative(U.folder(), to[0].fsPath);
        if (at.startsWith('..') || path.isAbsolute(at)) {
          throw new Error('Choose a folder inside the open one.');
        }
        await state().update('sync:root', at || undefined);
        B.refresh();
        root = rootOf();
        now = await withSteps('Comparing the board with your folder', s => look(c, root, s));
        v.webview.html = title();
      }
    },
    async diff(m) {
      const f = now.list[m.i];
      const data = await now.s.read(f.rel);
      const copy = path.join(
        fs.mkdtempSync(path.join(os.tmpdir(), 'copper-')),
        path.basename(f.rel),
      );
      fs.writeFileSync(copy, data);
      v.dispose();
      await vscode.commands.executeCommand(
        'vscode.diff',
        vscode.Uri.file(copy),
        vscode.Uri.file(path.join(root, f.rel)),
        `${f.rel}: board and folder`,
      );
    },
    async go(m) {
      const on = new Set(m.on);
      const chosen = now.list.filter((f, i) => on.has(i));
      if (m.from) {
        const kept = await withSteps('Copying to your folder', s =>
          pull(c, root, now.s, chosen, s),
        );
        return [
          `${some(chosen.length)} copied to ${path.basename(root)}.${kept ? ' The versions they replaced are in the backup folder.' : ''}`,
          kept,
        ];
      }
      const t = { ...ticks(root) };
      now.list.forEach((f, i) => {
        if (f.state === 'new') {
          delete t[f.rel];
          if (on.has(i) !== f.usual && !P.START.test(f.rel)) {
            t[f.rel] = on.has(i);
          }
        }
      });
      await state().update('sync:ticks:' + root, t);
      const files = chosen.filter(f => f.state !== 'board');
      const gone = chosen.filter(f => f.state === 'board').map(f => f.rel);
      await withSteps('Syncing the board', s => push(c, root, now.s, files, gone, s));
      waiting = m.start ? was || 'main' : '';
      const done = [
        files.length && `${some(files.length)} sent`,
        gone.length && `${gone.length} deleted`,
      ];
      return [`The board is up to date: ${done.filter(Boolean).join(', ')}.`];
    },
  };
  v.webview.onDidReceiveMessage(async m => {
    if (working) {
      return;
    }
    if (m.t !== 'go') {
      return Promise.resolve(doing[m.t](m)).catch(e => {
        U.log(e);
        vscode.window.showErrorMessage(e.message);
      });
    }
    working = true;
    try {
      const [text, kept] = await doing.go(m);
      working = false;
      v.dispose();
      B.refresh();
      const show = vscode.window.showInformationMessage(text, ...(kept ? ['Show Backup'] : []));
      show.then(x => x && vscode.env.openExternal(vscode.Uri.file(kept)));
    } catch (e) {
      U.log(e);
      working = false;
      vscode.window.showErrorMessage(`The sync stopped. ${e.message}`);
      B.refresh();
      if (panel !== v) {
        return start(c, waiting).catch(x => U.log(x)); // closed while it was working
      }
      if (B.open.get(c.port) !== c) {
        return v.dispose();
      }
      now = await look(c, root).catch(() => now); // some files may have arrived
      send();
    }
  });
  v.webview.html = title();
}

module.exports = {
  activate: () => U.command('copper.board.sync', sync),
  rootOf,
  idOf,
  busy,
  start,
  ticks,
  remember,
  LOCKED,
};

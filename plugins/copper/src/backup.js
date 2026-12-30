'use strict';
// Copies everything off a MicroPython board into ~/.copper/board-backups and shows how it differs from the open folder.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const B = require('./boards');
const { isEnv } = require('./needs');
let panel;
const SKIP = /^(\.|__pycache__$|node_modules$|venv$|env$)/;

async function files(board, dir = '/') {
  const out = [];
  for (const f of await board.list(dir)) {
    const p = (dir === '/' ? '' : dir) + '/' + f.name;
    if (f.dir) {
      out.push(...(await files(board, p)));
    } else {
      out.push({ path: p, size: f.size });
    }
  }
  return out;
}

/** Names from a board can hold characters that Windows does not allow, or try to leave the folder. */
const safe = p =>
  p
    .split('/')
    .filter(x => x && x !== '.' && x !== '..')
    .map(x => x.replace(/[<>:"\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '_'))
    .join(path.sep);

async function save(board, to, step = () => {}) {
  const l = await files(board);
  const total = l.reduce((a, f) => a + f.size, 0) || 1;
  for (const f of l) {
    step(f.path, (f.size / total) * 100);
    const d = await board.read(f.path);
    if (d.length !== f.size) {
      throw new Error(`${f.path} did not arrive complete. Try again.`);
    }
    const at = path.join(to, safe(f.path));
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, d);
    f.saved = at;
    f.rel = safe(f.path);
  }
  return l;
}

const same = (a, b) => {
  if (a.equals(b)) {
    return true;
  }
  if (a.includes(0) || b.includes(0)) {
    return false;
  }
  const n = x => x.toString('latin1').replace(/\r\n/g, '\n');
  return n(a) === n(b);
};

/** Pairs each board file with the folder's: same path first, otherwise the only file with that name. */
function compare(list, root) {
  if (!root) {
    return list.map(f => ({ ...f, state: 'nofolder' }));
  }
  const mine = new Map();
  const byName = new Map();
  let n = 0;
  const walk = (d, depth) => {
    const l = fs.readdirSync(d, { withFileTypes: true });
    if (
      isEnv(
        d,
        l.map(e => e.name),
      )
    ) {
      return;
    }
    for (const e of l) {
      if (SKIP.test(e.name) || n > 5000) {
        continue;
      }
      const f = path.join(d, e.name);
      if (e.isDirectory()) {
        if (depth < 6) {
          walk(f, depth + 1);
        }
      } else if (e.isFile()) {
        n++;
        mine.set(path.relative(root, f), f);
        byName.set(e.name, [...(byName.get(e.name) || []), f]);
      }
    }
  };
  walk(root, 0);
  const used = new Set();
  const out = list.map(f => {
    const local =
      mine.get(f.rel) ||
      ((byName.get(path.basename(f.rel)) || []).length === 1
        ? byName.get(path.basename(f.rel))[0]
        : undefined);
    if (!local) {
      return { ...f, state: 'board' };
    }
    used.add(local);
    return {
      ...f,
      local,
      state: same(fs.readFileSync(f.saved), fs.readFileSync(local)) ? 'same' : 'different',
    };
  });
  for (const [rel, f] of mine) {
    if (/\.(py|mpy)$/.test(rel) && !used.has(f)) {
      out.push({ path: rel.split(path.sep).join('/'), rel, local: f, state: 'folder' });
    }
  }
  return out;
}

const TEXT = {
  different: 'Different',
  board: 'Only on the board',
  folder: 'Only in your folder',
  same: 'The same',
  nofolder: 'Copied',
};

const css =
  '.g{margin-bottom:18px}.f{display:flex;gap:10px;align-items:center;padding:6px 2px;border-bottom:1px solid var(--line)}.f .grow{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}body{padding:4px 22px 20px}.f button{padding:2px 9px}h2{margin-top:18px}';
const script = U.asset('backup.js');

function show(l, to, root, name) {
  if (panel) {
    panel.dispose();
  }
  const v = (panel = vscode.window.createWebviewPanel(
    'copper.popup.backup',
    'Board backup',
    vscode.ViewColumn.Active,
    { enableScripts: true },
  ));
  v.onDidDispose(() => {
    if (panel === v) {
      panel = undefined;
    }
  });
  const send = () => v.webview.postMessage({ l, text: TEXT });
  const uri = vscode.Uri.file;
  v.webview.onDidReceiveMessage(async m => {
    try {
      const f = l[m.i];
      if (m.t === 'ready') {
        send();
      }
      if (m.t === 'close') {
        v.dispose();
      }
      if (m.t === 'dir') {
        await vscode.env.openExternal(uri(to));
      }
      if (m.t === 'diff') {
        v.dispose();
        await vscode.commands.executeCommand(
          'vscode.diff',
          uri(f.saved),
          uri(f.local),
          `${f.path}: board and folder`,
        );
      }
      if (m.t === 'open') {
        v.dispose();
        await vscode.commands.executeCommand('vscode.open', uri(f.saved));
      }
      if (m.t === 'take' && root) {
        const at = f.local || path.join(root, f.rel);
        if (
          fs.existsSync(at) &&
          (await vscode.window.showWarningMessage(
            `Replace ${path.relative(root, at)} with the version from the board?`,
            { modal: true, detail: 'The version in your folder is lost, unless git has it.' },
            'Replace',
          )) !== 'Replace'
        ) {
          return;
        }
        fs.mkdirSync(path.dirname(at), { recursive: true });
        fs.copyFileSync(f.saved, at);
        f.local = at;
        f.state = 'same';
        send();
      }
    } catch (e) {
      U.log(e);
      vscode.window.showErrorMessage(e.message);
    }
  });
  v.webview.html = U.page(
    `<h1>${U.esc(name)}</h1><p class="dim">Everything on the board was copied to this computer.${root ? ` Compared with the folder ${U.esc(path.basename(root))}.` : ' Open a folder to compare it with your code.'}</p><button class="quiet" id="dir">Show the backup</button><div id="l"></div>`,
    script,
    css,
  );
}

async function backup(n) {
  const port = await B.pickPort(n);
  if (!port) {
    return;
  }
  const c = await B.connect(port);
  if (
    c.board.running &&
    (await vscode.window.showWarningMessage(
      'This stops the program running on the board.',
      { modal: true },
      'Continue',
    )) !== 'Continue'
  ) {
    return;
  }
  await B.halt(c);
  const now = new Date();
  const two = x => String(x).padStart(2, '0');
  const info = await c.board.info();
  const name = `${(
    info.machine
      .split(' with ')[0]
      .replace(/[^\w.-]+/g, ' ')
      .trim() || 'Board'
  ).slice(
    0,
    40,
  )} ${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
  const to = U.dataDir('board-backups', name);
  let l;
  try {
    l = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: 'Copying the board' },
      p => save(c.board, to, (m, i) => p.report({ message: m, increment: i })),
    );
  } catch (e) {
    fs.rmSync(to, { recursive: true, force: true });
    throw e;
  }
  if (l.some(f => f.path === '/main.py')) {
    await B.restart(c).catch(e => U.log(e));
  } // copying stopped main.py, so start it again
  const root = U.folder();
  const r = compare(l, root);
  show(r, to, root, name);
  return { to, list: r };
}

module.exports = {
  activate: () => {
    U.command('copper.board.backup', backup);
  },
  backup,
  compare,
  safe,
  save,
};

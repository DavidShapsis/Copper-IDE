'use strict';
// The Boards view: finds USB boards, lists their files and runs code on them.
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { StringDecoder } = require('string_decoder');
const { Board } = require('./board');
const U = require('./util');
const released = new Set(); // ports given up on purpose, which an open board file must not take back
const open = new Map(); // port path -> { board, term, baud }
let tree;
let ports = [];
let timer;
// USB vendor ids, used only for friendlier labels
const VENDORS = {
  '2e8a': 'Raspberry Pi',
  '303a': 'Espressif',
  '10c4': 'CP210x serial',
  '1a86': 'CH340 serial',
  '0403': 'FTDI serial',
  '239a': 'Adafruit',
  2886: 'Seeed Studio',
  2341: 'Arduino',
  '2a03': 'Arduino',
  '1b4f': 'SparkFun',
  '067b': 'Prolific serial',
  f055: 'MicroPython',
};

const key = p => p.replace(/\//g, '~');
const unkey = k => k.replace(/~/g, '/');
const fileUri = (port, p) => vscode.Uri.from({ scheme: 'mpy', path: `/${key(port)}${p}` });
const split = uri => {
  const [, k, ...r] = uri.path.split('/');
  return { port: unkey(k), file: '/' + r.join('/') };
};

class Tree {
  constructor() {
    this.ev = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.ev.event;
  }
  refresh(x) {
    this.ev.fire(x);
  }
  getTreeItem(n) {
    if (n.kind === 'port') {
      const c = open.get(n.path);
      const i = new vscode.TreeItem(n.label, vscode.TreeItemCollapsibleState.None);
      i.id = 'port:' + n.path + (c ? ':on' : ':off'); // a new id lets the row expand when it connects
      if (c) {
        i.collapsibleState = vscode.TreeItemCollapsibleState.Expanded;
      }
      i.description = c ? (c.board.running ? 'running' : 'connected') : n.path;
      i.iconPath = new vscode.ThemeIcon(
        c ? 'circuit-board' : 'plug',
        c ? new vscode.ThemeColor('charts.green') : undefined,
      );
      i.contextValue = c ? (c.board.running ? 'port-running' : 'port-open') : 'port';
      i.tooltip = `${n.path}\n${n.detail}`;
      if (!c) {
        i.command = { command: 'copper.board.connect', title: 'Connect', arguments: [n] };
      }
      return i;
    }
    if (n.kind === 'info') {
      const i = new vscode.TreeItem(n.label);
      i.iconPath = new vscode.ThemeIcon(n.icon || 'info');
      if (n.cmd) {
        i.command = { command: n.cmd, title: n.label };
      }
      return i;
    }
    if (n.kind === 'sync') {
      const i = new vscode.TreeItem('Sync with your folder');
      i.id = 'sync:' + n.port;
      i.description = path.basename(require('./boardsync').rootOf());
      i.iconPath = new vscode.ThemeIcon('sync');
      i.tooltip = 'Shows what is different between the board and your folder, and then copies it';
      i.command = { command: 'copper.board.sync', title: 'Sync', arguments: [n] };
      return i;
    }
    if (n.kind === 'auto') {
      const on = require('./sync').boardOn(n.port);
      const i = new vscode.TreeItem('Sync on save');
      i.id = `auto:${n.port}:${on}`;
      i.description = on ? 'on' : 'off';
      i.iconPath = new vscode.ThemeIcon(
        on ? 'pass-filled' : 'circle-large-outline',
        on ? new vscode.ThemeColor('charts.green') : undefined,
      );
      i.tooltip = on
        ? 'Each file that you save is also sent to this board. Click to turn it off.'
        : 'Click to send each file to this board when you save it';
      i.command = { command: 'copper.board.auto', title: 'Turn On or Off', arguments: [n] };
      return i;
    }
    if (n.kind === 'files') {
      const i = new vscode.TreeItem('Files on board', vscode.TreeItemCollapsibleState.Collapsed);
      i.iconPath = new vscode.ThemeIcon('files');
      i.contextValue = 'board-dir';
      i.tooltip = 'Opening this stops the program running on the board';
      i.id = 'files:' + n.port;
      return i;
    }
    const i = new vscode.TreeItem(
      n.name,
      n.dir ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None,
    );
    i.contextValue = n.dir ? 'board-dir board-item' : 'board-file board-item';
    i.resourceUri = fileUri(n.port, n.path);
    i.id = n.port + n.path;
    i.iconPath = n.dir ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
    if (!n.dir) {
      i.description = U.size(n.size);
      i.command = { command: 'vscode.open', title: 'Open', arguments: [i.resourceUri] };
    }
    return i;
  }
  async getChildren(n) {
    if (!n) {
      return ports.length
        ? ports
        : [
            { kind: 'info', label: 'Plug in a board with a USB data cable', icon: 'plug' },
            {
              kind: 'info',
              label: 'Install MicroPython',
              icon: 'cloud-download',
              cmd: 'copper.board.flash',
            },
            { kind: 'info', label: 'Pico examples', icon: 'lightbulb', cmd: 'copper.samples' },
            {
              kind: 'info',
              label: 'New C++ board project',
              icon: 'new-folder',
              cmd: 'copper.cpp.new',
            },
          ];
    }
    if (n.kind === 'port') {
      return [
        ...(U.folder()
          ? [
              { kind: 'sync', port: n.path },
              { kind: 'auto', port: n.path },
            ]
          : []),
        { kind: 'files', port: n.path, path: '/', dir: true },
      ];
    }
    try {
      const list = await need(n.port).board.list(n.path);
      return list.map(f => ({
        ...f,
        kind: 'file',
        port: n.port,
        path: (n.path === '/' ? '' : n.path) + '/' + f.name,
      }));
    } catch (e) {
      return [{ kind: 'info', label: e.message }];
    }
  }
}

function need(port) {
  const c = open.get(port);
  if (!c) {
    throw new Error(`Connect to ${port} first.`);
  }
  return c;
}

async function scan() {
  try {
    const { SerialPort } = require('serialport');
    let all;
    const found = (
      (all = await SerialPort.list().catch(e => {
        U.log('Port scan failed:', e.message);
      })) || []
    )
      .filter(p => p.vendorId || open.has(p.path))
      .map(p => {
        const vid = (p.vendorId || '').toLowerCase();
        return {
          kind: 'port',
          path: p.path,
          vid,
          label: VENDORS[vid]
            ? `${VENDORS[vid]} board`
            : (p.friendlyName || p.manufacturer || 'USB serial').replace(/\s*\(COM\d+\)/, ''),
          serial: /^(?!0+\d?$).{6,}$/.test(p.serialNumber || '') ? p.serialNumber : '', // cheap ones all say 0001
          detail: `${p.friendlyName || p.manufacturer || ''} USB ${vid}:${p.productId || ''}`,
        };
      });
    for (const p of U.cfg().get('boards.extraPorts', [])) {
      if (!found.some(f => f.path === p)) {
        found.push({
          kind: 'port',
          path: p,
          vid: '',
          label: 'Serial port',
          detail: 'Added in settings',
        });
      }
    }
    for (const [p, c] of open) {
      // a pulled cable is not always reported by the driver
      const listed = !!all && all.some(f => f.path === p);
      if (listed) {
        c.listed = true;
      } // only trust the list about ports it has shown before
      const here = p.startsWith('/') ? fs.existsSync(p) : listed || !all || !c.listed;
      c.missed = here ? 0 : (c.missed || 0) + 1;
      if (c.missed >= 2) {
        c.board.lost();
      }
    }
    if (JSON.stringify(found) !== JSON.stringify(ports)) {
      ports = found;
      tree.refresh();
    }
  } catch (e) {
    U.log('Port scan failed:', e);
  }
}

/** Opens the port and gives it a terminal that shows output and accepts typing. */
async function connect(port, baud = 115200) {
  if (open.has(port)) {
    open.get(port).term.show(true);
    return open.get(port);
  }
  released.delete(port);
  const board = await U.progress(`Connecting to ${port}`, () => Board.open(port, baud));
  const w = new vscode.EventEmitter();
  const decoder = new StringDecoder('utf8');

  const c = {
    board,
    baud,
    port,
    write: d => w.fire(decoder.write(Buffer.from(d)).replace(/\r?\n/g, '\r\n')),
  };
  let shown;
  const ready = new Promise(r => {
    shown = r;
  });

  const pty = {
    onDidWrite: w.event,
    open: () => {
      shown();
      w.fire(
        `\x1b[2mConnected to ${port}. Ctrl+C stops the program, Ctrl+D restarts the board.\x1b[0m\r\n`,
      );
      board.send('\r');
    },
    close: () => {
      disconnect(port);
    },
    handleInput: d => board.send(d),
  };
  board.on('data', c.write);
  board.on('state', () => {
    tree.refresh();
    context();
  });
  board.on('close', () => {
    if (open.get(port) === c) {
      open.delete(port);
      w.fire('\r\n\x1b[2mDisconnected.\x1b[0m\r\n');
      tree.refresh();
      context();
    }
  });
  c.term = vscode.window.createTerminal({
    name: `Board ${port}`,
    pty,
    iconPath: new vscode.ThemeIcon('circuit-board'),
  });
  U.terms.set(c.term, { kind: 'board', usable: () => true });
  open.set(port, c);
  c.term.show(true);
  tree.refresh();
  context();
  await Promise.race([ready, U.sleep(2000)]);
  return c;
}

async function disconnect(port, keepTerminal) {
  released.add(port);
  const c = open.get(port);
  if (!c) {
    return;
  }
  open.delete(port);
  await c.board.close();
  if (!keepTerminal) {
    c.term.dispose();
  }
  tree.refresh();
  context();
}

/** Stops whatever is running, so that the board can take a command. */
async function halt(c) {
  if (!c.board.running) {
    return;
  }
  for (let i = 0; i < 3 && c.board.running; i++) {
    c.board.stop();
    for (let j = 0; j < 10 && c.board.running; j++) {
      await U.sleep(100);
    }
  }
  if (c.board.running) {
    throw new Error(
      'The program on the board is not stopping. Press the reset button on the board.',
    );
  }
}

/** Sends Ctrl+D until the board says that it restarts. A single one can get lost while the board is still stopping. */
async function restart(c) {
  let text = '';
  const on = d => {
    text = (text + d).slice(-400);
  };
  c.board.on('data', on);
  try {
    for (let i = 0; i < 3; i++) {
      c.board.stop();
      await U.sleep(100 + i * 200);
      c.board.send('\x04');
      for (let j = 0; j < 10; j++) {
        await U.sleep(100);
        if (/soft reboot/.test(text)) {
          return;
        }
      }
    }
  } finally {
    c.board.off('data', on);
  }
  throw new Error('The board did not restart. Press the reset button on the board.');
}

/** Frees the port for another tool, then connects again if it was connected. */
async function borrow(port, fn) {
  const c = open.get(port);
  if (c) {
    await disconnect(port);
  }
  try {
    return await fn();
  } finally {
    if (c) {
      await U.sleep(1500);
      await connect(port, c.baud).catch(e => U.log('Reconnect:', e));
    }
  }
}

const context = () => {
  vscode.commands.executeCommand('setContext', 'copper.boardConnected', open.size > 0);
  vscode.commands.executeCommand(
    'setContext',
    'copper.boardRunning',
    [...open.values()].some(c => c.board.running),
  );
};

/** Picks a port: the given row, the only open one, the only plugged in one, or asks. */
async function pickPort(node) {
  if (node && node.kind === 'port') {
    return node.path;
  }
  if (node && node.port) {
    return node.port;
  }
  if (open.size === 1) {
    return [...open.keys()][0];
  }
  await scan();
  const list = open.size ? ports.filter(p => open.has(p.path)) : ports;
  if (!list.length) {
    throw new Error(
      'No USB board found. Plug one in with a data cable and check the Boards panel.',
    );
  }
  if (list.length === 1) {
    return list[0].path;
  }
  const p = await vscode.window.showQuickPick(
    list.map(p => ({ label: p.label, description: p.path, path: p.path })),
    { placeHolder: 'Which board?' },
  );
  return p && p.path;
}

async function runOnBoard(uri) {
  const file = await U.activeFile(uri instanceof vscode.Uri ? uri : undefined);
  if (path.extname(file) !== '.py') {
    throw new Error('Run on Board sends MicroPython (.py) files. For C++, use Build and Upload.');
  }
  const port = await pickPort();
  if (!port) {
    return;
  }
  const c = await connect(port);
  await halt(c);
  c.file = file;
  c.term.show(true);
  c.write(`\r\n\x1b[36m>>> Running ${path.basename(file)}\x1b[0m\r\n`);
  const r = await c.board.runScript(fs.readFileSync(file, 'utf8'), d => {
    c.write(d);
    c.board.emit('tap', d);
  });
  U.log('Finished on board', r.err ? 'with an error' : 'cleanly');
  if (r.err) {
    // not awaited: the message may stay open while the next run starts
    require('./boardlibs')
      .tell(r.err, file, port)
      .catch(e => vscode.window.showErrorMessage(e.message));
  }
}

async function copyTo(port, dest, local) {
  const { board } = await connect(port);
  const st = fs.statSync(local);
  const target = (dest === '/' ? '' : dest) + '/' + path.basename(local);
  if (!st.isDirectory()) {
    return board.write(target, fs.readFileSync(local));
  }
  await board.mkdir(target).catch(() => {}); // already there
  for (const n of fs.readdirSync(local)) {
    if (!/^(\.git|\.venv|__pycache__|\.vscode|node_modules)$/.test(n)) {
      await copyTo(port, target, path.join(local, n));
    }
  }
}

class BoardFs {
  constructor() {
    this.ev = new vscode.EventEmitter();
    this.onDidChangeFile = this.ev.event;
    this.times = new Map();
  }
  watch() {
    return new vscode.Disposable(() => {});
  }
  async wrap(uri, fn) {
    const { port, file } = split(uri);
    if (!open.has(port) && released.has(port)) {
      throw vscode.FileSystemError.Unavailable(
        `Connect to ${port} in the Boards panel to use this file.`,
      );
    }
    try {
      return await fn((open.get(port) || (await connect(port))).board, file);
    } catch (e) {
      if (/ENOENT|OSError: (\(-?2,|2$|44$)/.test(e.message)) {
        throw vscode.FileSystemError.FileNotFound(uri);
      }
      throw new vscode.FileSystemError(e.message);
    }
  }
  stat(uri) {
    return this.wrap(uri, async (b, f) => {
      const s = f === '/' ? { dir: true, size: 0 } : await b.stat(f);
      return {
        type: s.dir ? 2 : 1,
        ctime: 0,
        mtime: this.times.get(uri.toString()) || 1,
        size: s.size,
      };
    });
  }
  readDirectory(uri) {
    return this.wrap(uri, async (b, f) => (await b.list(f)).map(x => [x.name, x.dir ? 2 : 1]));
  }
  readFile(uri) {
    return this.wrap(uri, (b, f) => b.read(f));
  }
  writeFile(uri, data) {
    return this.wrap(uri, async (b, f) => {
      await b.write(f, Buffer.from(data));
      this.touch(uri);
      tree.refresh();
      vscode.window.setStatusBarMessage(`Saved ${f} to the board`, 3000);
    });
  }
  touch(uri) {
    this.times.set(uri.toString(), Date.now());
    this.ev.fire([{ type: vscode.FileChangeType.Changed, uri }]);
  }
  createDirectory(uri) {
    return this.wrap(uri, (b, f) => b.mkdir(f));
  }
  delete(uri) {
    return this.wrap(uri, async (b, f) => {
      await b.remove(f);
      tree.refresh();
    });
  }
  rename(a, z) {
    return this.wrap(a, async (b, f) => {
      await b.rename(f, split(z).file);
      tree.refresh();
    });
  }
}

/** Finds mounted boards (CIRCUITPY drives, UF2 bootloaders) by a file or volume name. */
async function drives(test) {
  const roots = U.isWin
    ? [...'DEFGHIJKLMNOPQRSTUVWXYZ'].map(l => l + ':\\')
    : ['/media', '/run/media', '/mnt/chromeos/removable', '/Volumes'].flatMap(d => {
        try {
          return fs.readdirSync(d).flatMap(n => {
            const p = path.join(d, n);
            try {
              return [p, ...fs.readdirSync(p).map(m => path.join(p, m))];
            } catch {
              return [p];
            }
          });
        } catch {
          return [];
        }
      });
  return roots.filter(r => {
    try {
      return test(r);
    } catch {
      return false;
    }
  });
}

function activate(ctx) {
  tree = new Tree();
  const view = vscode.window.createTreeView('copper.boards', { treeDataProvider: tree });
  ctx.subscriptions.push(
    view,
    vscode.workspace.registerFileSystemProvider('mpy', new BoardFs(), { isCaseSensitive: true }),
    {
      dispose: () => {
        clearInterval(timer);
        for (const p of [...open.keys()]) {
          disconnect(p);
        }
      },
    },
  );
  scan();
  timer = setInterval(() => {
    if ((view.visible && vscode.window.state.focused) || open.size) {
      scan();
    }
  }, 2000);
  view.onDidChangeVisibility(e => e.visible && scan());
  ctx.subscriptions.push(
    vscode.window.onDidChangeWindowState(e => {
      if (e.focused && view.visible) {
        scan();
      }
    }),
  );
  const C = U.command;
  C('copper.board.refresh', async () => {
    await scan();
    tree.refresh();
  });
  C('copper.board.connect', async n => {
    const p = await pickPort(n);
    if (p) {
      await connect(p);
    }
  });
  C('copper.board.disconnect', async n => {
    const p = await pickPort(n);
    if (p) {
      await disconnect(p);
    }
  });
  C('copper.board.run', runOnBoard);
  C('copper.board.stop', n =>
    Promise.all(
      [...open]
        .filter(([p]) => !n || !n.path || n.path === p)
        .map(([, c]) => (c.board.running ? halt(c) : c.board.stop())),
    ),
  );
  C('copper.board.restart', async n => {
    const p = await pickPort(n);
    if (p) {
      const c = await connect(p);
      await halt(c);
      await restart(c);
    }
  });
  C('copper.board.reset', async n => {
    const p = await pickPort(n);
    if (p) {
      const c = await connect(p);
      await halt(c);
      await c.board.reset();
    }
  });
  C('copper.board.info', async n => {
    const p = await pickPort(n);
    if (!p) {
      return;
    }
    const i = await (await connect(p)).board.info();
    vscode.window.showInformationMessage(
      `${i.machine}: ${i.impl}. Free memory ${U.size(i.ram)}. Free storage ${U.size(i.free)} of ${U.size(i.total)}.`,
    );
  });
  C('copper.board.upload', async uri => {
    const file =
      uri instanceof vscode.Uri && uri.scheme === 'file' ? uri.fsPath : await U.activeFile();
    const p = await pickPort();
    if (!p) {
      return;
    }
    await U.progress(`Copying ${path.basename(file)} to the board`, () => copyTo(p, '/', file));
    tree.refresh();
  });
  C('copper.board.saveAsMain', async () => {
    const file = await U.activeFile();
    const p = await pickPort();
    if (!p) {
      return;
    }
    const { board } = await connect(p);
    if (
      (await board.list('/')).some(f => f.name === 'main.py') &&
      (await vscode.window.showWarningMessage(
        'Replace main.py on the board? It runs each time the board starts.',
        { modal: true },
        'Replace',
      )) !== 'Replace'
    ) {
      return;
    }
    await board.write('/main.py', fs.readFileSync(file));
    tree.refresh();
    vscode.window.showInformationMessage(
      `${path.basename(file)} is now main.py on the board. It will run at startup.`,
    );
  });
  C('copper.board.download', async n => {
    const to = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(U.folder() || os.homedir(), n.name)),
    });
    if (to) {
      fs.writeFileSync(to.fsPath, await need(n.port).board.read(n.path));
    }
  });
  C('copper.board.newFile', async n => {
    const port = n ? n.port : await pickPort();
    const dir = n ? n.path : '/';

    const name = await vscode.window.showInputBox({
      prompt: `New file in ${dir}`,
      value: 'main.py',
    });
    if (!name) {
      return;
    }
    const f = (dir === '/' ? '' : dir) + '/' + name;
    const { board } = await connect(port);
    if ((await board.list(dir)).some(x => x.name === name)) {
      throw new Error(`${name} already exists.`);
    }
    await board.write(f, Buffer.alloc(0));
    tree.refresh();
    await vscode.commands.executeCommand('vscode.open', fileUri(port, f));
  });
  C('copper.board.newFolder', async n => {
    const name = await vscode.window.showInputBox({ prompt: 'New folder name' });
    if (name) {
      await need(n.port).board.mkdir((n.path === '/' ? '' : n.path) + '/' + name);
      tree.refresh();
    }
  });
  C('copper.board.rename', async n => {
    const name = await vscode.window.showInputBox({ prompt: 'New name', value: n.name });
    if (name && name !== n.name) {
      await need(n.port).board.rename(n.path, n.path.slice(0, -n.name.length) + name);
      tree.refresh();
    }
  });
  C('copper.board.delete', async n => {
    if (
      (await vscode.window.showWarningMessage(
        `Delete ${n.path} from the board? This cannot be undone.`,
        { modal: true },
        'Delete',
      )) === 'Delete'
    ) {
      await need(n.port).board.remove(n.path);
      tree.refresh();
    }
  });
}

module.exports = {
  activate,
  halt,
  restart,
  connect,
  disconnect,
  borrow,
  copyTo,
  pickPort,
  scan,
  refresh: () => tree && tree.refresh(),
  drives,
  open,
  get ports() {
    return ports;
  },
  fileUri,
  split,
};

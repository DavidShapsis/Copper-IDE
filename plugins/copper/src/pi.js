'use strict';
// The Pi and Servers view: files, terminals and running code over SSH.
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { StringDecoder } = require('string_decoder');
const { Session, parseConfig, ensureKey, q, sshDir } = require('./ssh');
const Desktop = require('./desktop');
const U = require('./util');
const live = new Map();
const opening = new Map();
const stats = new Map();
let tree;
let view;
const configFile = path.join(sshDir, 'config');
const hosts = () => {
  try {
    return parseConfig(fs.readFileSync(configFile, 'utf8'));
  } catch {
    return [];
  }
};
const uriOf = (h, p) => vscode.Uri.from({ scheme: 'copperssh', path: `/${h}${p}` });
const split = u => {
  const [, h, ...r] = u.path.split('/');
  return { host: h, file: '/' + r.join('/') };
};

/** One shared connection per host, so that a password is asked for once. */
function session(name) {
  if (live.has(name)) {
    return Promise.resolve(live.get(name));
  }
  if (opening.has(name)) {
    return opening.get(name);
  }
  const p = (async () => {
    const h = hosts().find(x => x.name === name);
    if (!h) {
      throw new Error(`${name} is not in your SSH config any more.`);
    }
    if (!h.user) {
      h.user = await vscode.window.showInputBox({
        prompt: `User name on ${name}`,
        value: 'pi',
        ignoreFocusOut: true,
      });
      if (!h.user) {
        throw new Error('Connection cancelled.');
      }
    }
    const known = U.ctx.globalState.get('hostKeys', {});
    const id = `${h.host}:${h.port}`;
    const saved = await U.ctx.secrets.get('ssh:' + name);
    let usedSaved = false;
    let typed;
    const s = new Session(h, {
      known: known[id],
      remember: fp =>
        U.ctx.globalState.update('hostKeys', {
          ...U.ctx.globalState.get('hostKeys', {}),
          [id]: fp,
        }),
      password: async (msg, again) => {
        if (saved && !again && !usedSaved) {
          usedSaved = true;
          return saved;
        }
        return (typed = await vscode.window.showInputBox({
          password: true,
          ignoreFocusOut: true,
          prompt:
            (msg && !usedSaved) || again
              ? `Wrong password for ${h.user}@${name}. Try again.`
              : `Password for ${h.user}@${name}`,
        }));
      },
      passphrase: f =>
        vscode.window.showInputBox({
          password: true,
          ignoreFocusOut: true,
          prompt: `Passphrase for ${path.basename(f)}`,
        }),
      trust: async (fp, changed) =>
        (await vscode.window.showWarningMessage(
          changed ? `The identity of ${name} has changed.` : `First connection to ${name}.`,
          {
            modal: true,
            detail:
              (changed
                ? 'This is expected after reinstalling its operating system. Otherwise someone could be intercepting the connection.'
                : 'Trust this computer?') + `\n\n${fp}`,
          },
          'Trust',
        )) === 'Trust',
    });
    await U.progress(`Connecting to ${name}`, () => s.connect());
    s.onclose = () => {
      live.delete(name);
      stats.delete(name);
      tree.refresh();
    };
    live.set(name, s);
    tree.refresh();
    if (typed) {
      vscode.window
        .showInformationMessage(`Connected to ${name}.`, 'Set up a key', 'Remember password')
        .then(async a => {
          if (a === 'Set up a key') {
            await vscode.commands.executeCommand('copper.pi.setupKey', { kind: 'host', name });
          }
          if (a) {
            a !== 'Set up a key' && (await U.ctx.secrets.store('ssh:' + name, typed));
          }
        });
    }
    poll(name);
    return s;
  })().finally(() => opening.delete(name));
  opening.set(name, p);
  return p;
}

async function poll(name) {
  const s = live.get(name);
  if (!s) {
    return;
  }
  try {
    const x = await s.stats();
    if (live.has(name)) {
      stats.set(name, x);
      tree.refresh();
    }
  } catch (e) {
    U.log('stats', e);
  }
}

class Tree {
  constructor() {
    this.ev = new vscode.EventEmitter();
    this.onDidChangeTreeData = this.ev.event;
  }
  refresh(x) {
    this.ev.fire(x);
  }
  getTreeItem(n) {
    const S = vscode.TreeItemCollapsibleState;
    if (n.kind === 'host') {
      const on = live.has(n.name);
      const x = stats.get(n.name);
      const i = new vscode.TreeItem(n.name, on ? S.Expanded : S.None);
      i.id = n.name + on;
      i.contextValue = on ? 'host-on' : 'host';
      i.description = x
        ? `${x.cpu}% CPU${x.temp ? `, ${x.temp.toFixed(0)}°C` : ''}`
        : on
          ? 'connected'
          : n.host;
      i.iconPath = new vscode.ThemeIcon(
        on ? 'vm-active' : 'vm-outline',
        on ? new vscode.ThemeColor('charts.green') : undefined,
      );
      if (!on) {
        i.command = { command: 'copper.pi.connect', title: 'Connect', arguments: [n] };
      }
      return i;
    }
    if (n.kind === 'info') {
      const i = new vscode.TreeItem(n.label);
      i.iconPath = new vscode.ThemeIcon(n.icon || 'info');
      i.description = n.detail;
      if (n.cmd) {
        i.command = { command: n.cmd, title: n.label };
      }
      return i;
    }
    const i = new vscode.TreeItem(n.label || n.name, n.dir ? S.Collapsed : S.None);
    i.id = n.host + n.path;
    i.resourceUri = uriOf(n.host, n.path);
    i.contextValue = n.dir ? 'remote-dir' : 'remote-file';
    i.iconPath = n.dir ? vscode.ThemeIcon.Folder : vscode.ThemeIcon.File;
    if (!n.dir) {
      i.description = U.size(n.size);
      i.command = { command: 'vscode.open', title: 'Open', arguments: [i.resourceUri] };
    }
    return i;
  }
  async getChildren(n) {
    if (!n) {
      const l = hosts();
      return l.length
        ? l.map(h => ({ kind: 'host', ...h }))
        : [{ kind: 'info', label: 'Add a Pi or server', icon: 'add', cmd: 'copper.pi.add' }];
    }
    try {
      if (n.kind === 'host') {
        const s = live.get(n.name);
        const x = stats.get(n.name);
        const home = await s.home();
        const r = [];
        if (x) {
          r.push(
            { kind: 'info', label: x.model || x.arch, detail: x.model ? x.arch : '', icon: 'chip' },
            {
              kind: 'info',
              label: 'Memory',
              detail: `${U.size(x.ramUsed)} of ${U.size(x.ramTotal)}`,
              icon: 'pulse',
            },
            {
              kind: 'info',
              label: 'Storage',
              detail: `${U.size(x.diskFree)} free`,
              icon: 'database',
            },
          );
        }
        return [
          ...r,
          { kind: 'path', host: n.name, path: home, label: 'Home folder', dir: true },
          { kind: 'path', host: n.name, path: '/', label: 'All files', dir: true },
        ];
      }
      const l = await (await session(n.host)).list(n.path);
      return l.map(f => ({
        ...f,
        kind: 'path',
        host: n.host,
        path: (n.path === '/' ? '' : n.path) + '/' + f.name,
      }));
    } catch (e) {
      return [{ kind: 'info', label: e.message }];
    }
  }
}

class SshFs {
  constructor() {
    this.ev = new vscode.EventEmitter();
    this.onDidChangeFile = this.ev.event;
  }
  watch() {
    return new vscode.Disposable(() => {});
  }
  async w(uri, fn) {
    const { host, file } = split(uri);
    try {
      return await fn(await session(host), file);
    } catch (e) {
      if (e.code === 2) {
        throw vscode.FileSystemError.FileNotFound(uri);
      }
      if (e.code === 3) {
        throw vscode.FileSystemError.NoPermissions(
          `${host} does not allow that. The file may belong to root.`,
        );
      }
      throw new vscode.FileSystemError(e.message);
    }
  }
  stat(u) {
    return this.w(u, async (s, f) => {
      const a = await s.f('stat', f);
      return {
        type: a.isDirectory() ? 2 : 1,
        size: a.size,
        mtime: a.mtime * 1000,
        ctime: a.mtime * 1000,
      };
    });
  }
  readDirectory(u) {
    return this.w(u, async (s, f) => (await s.list(f)).map(x => [x.name, x.dir ? 2 : 1]));
  }
  readFile(u) {
    return this.w(u, (s, f) => s.read(f));
  }
  writeFile(u, d) {
    return this.w(u, async (s, f) => {
      await s.write(f, Buffer.from(d));
      this.ev.fire([{ type: 1, uri: u }]);
    });
  }
  createDirectory(u) {
    return this.w(u, (s, f) => s.f('mkdir', f));
  }
  delete(u, o) {
    return this.w(u, async (s, f) => {
      const a = await s.f('lstat', f);
      if (!a.isDirectory()) {
        return s.f('unlink', f);
      }
      if (o && o.recursive) {
        const r = await s.exec(`rm -r -- ${q(f)}`);
        if (r.code) {
          throw new Error(r.err.trim());
        }
      } else {
        await s.f('rmdir', f);
      }
    });
  }
  rename(a, b) {
    return this.w(a, (s, f) => s.f('rename', f, split(b).file));
  }
}

/** A terminal tab backed by the shared connection. Without a command it is a login shell. */
async function terminal(name, title, cmd) {
  const s = await session(name);
  const w = new vscode.EventEmitter();
  const dec = new StringDecoder('utf8');
  let st;
  let done = false;
  const t = vscode.window.createTerminal({
    name: title,
    iconPath: new vscode.ThemeIcon('remote'),
    pty: {
      onDidWrite: w.event,
      close: () => {
        if (st && !done) {
          st.write('\x03');
          st.close();
        }
      },
      open: async dims => {
        try {
          st = await s.stream(cmd, dims);
          st.on('data', d => w.fire(dec.write(d)));
          st.on('close', code => {
            done = true;
            w.fire(`\r\n\x1b[2mFinished${code ? ` with code ${code}` : ''}.\x1b[0m\r\n`);
          });
        } catch (e) {
          w.fire(e.message + '\r\n');
        }
      },
      handleInput: d => {
        if (st && !done) {
          st.write(d);
        }
      },
      setDimensions: d => st && !done && st.setWindow(d.rows, d.columns),
    },
  });
  U.terms.set(t, {
    kind: 'pi',
    host: name,
    usable: () => !!st && !done && (!cmd || /exec "\$SHELL"/.test(cmd)),
  });
  t.show();
  return t;
}

async function pick(n) {
  if (n && n.kind === 'host') {
    return n.name;
  }
  if (n && n.host) {
    return n.host;
  }
  if (live.size === 1) {
    return [...live.keys()][0];
  }
  const l = hosts();
  if (!l.length) {
    if (await vscode.window.showInformationMessage('You have no saved computers yet.', 'Add one')) {
      await vscode.commands.executeCommand('copper.pi.add');
    }
    return;
  }
  const p = await vscode.window.showQuickPick(
    l.map(h => ({ label: h.name, description: h.host })),
    { placeHolder: 'Which computer?' },
  );
  return p && p.label;
}

const RUN = {
  '.py': f => `python3 -u ${f}`,
  '.sh': f => `bash ${f}`,
  '.js': f => `node ${f}`,
  '.java': f => `java ${f}`,
  '.c': f => `gcc -O2 ${f} -o /tmp/copper-out -lm && /tmp/copper-out`,
  '.cpp': f => `g++ -std=c++17 -O2 ${f} -o /tmp/copper-out && /tmp/copper-out`,
};

const ignored = () =>
  U.cfg().get('pi.deployIgnore', [
    '.git',
    '.venv',
    'venv',
    '__pycache__',
    'node_modules',
    '.pio',
    'build',
    '.vscode',
    '.theia',
  ]);

function activate(ctx) {
  tree = new Tree();
  view = vscode.window.createTreeView('copper.pi', { treeDataProvider: tree });
  const t = setInterval(() => {
    if (view.visible) {
      for (const n of live.keys()) {
        poll(n);
      }
    }
  }, 10000);
  let seen = JSON.stringify(hosts());
  view.onDidChangeVisibility(e => {
    const h = JSON.stringify(hosts());
    if (e.visible && h !== seen) {
      seen = h;
      tree.refresh();
    }
  });
  ctx.subscriptions.push(
    view,
    vscode.workspace.registerFileSystemProvider('copperssh', new SshFs(), {
      isCaseSensitive: true,
    }),
    {
      dispose: () => {
        clearInterval(t);
        for (const s of live.values()) {
          s.end();
        }
      },
    },
  );
  const C = U.command;
  C('copper.pi.refresh', () => {
    for (const n of live.keys()) {
      poll(n);
    }
    tree.refresh();
  });
  C('copper.pi.connect', async n => {
    const h = await pick(n);
    if (h) {
      await session(h);
    }
  });
  C('copper.pi.disconnect', n => {
    const s = live.get(n.name);
    s && s.end();
  });
  C('copper.pi.add', async () => {
    const a = await vscode.window.showInputBox({
      prompt: 'Address of the Pi or server',
      placeHolder: 'pi@raspberrypi.local',
      ignoreFocusOut: true,
      validateInput: v =>
        /^[\w.-]+@[\w.:-]+$/.test(v.trim())
          ? undefined
          : 'Use user@address, such as pi@raspberrypi.local or pi@192.168.1.20',
    });
    if (!a) {
      return;
    }
    const [user, rest] = a.trim().split('@');
    const [host, port] = /^\S+:\d+$/.test(rest) ? rest.split(':') : [rest];

    const name = await vscode.window.showInputBox({
      prompt: 'Short name for it',
      value: host.replace(/\.local$/, ''),
      ignoreFocusOut: true,
      validateInput: v =>
        !/^[\w.-]+$/.test(v)
          ? 'Use letters, numbers, dots and dashes'
          : hosts().some(h => h.name === v)
            ? 'That name is taken'
            : undefined,
    });
    if (!name) {
      return;
    }
    fs.mkdirSync(sshDir, { recursive: true });
    const old = fs.existsSync(configFile) ? fs.readFileSync(configFile, 'utf8') : '';
    // New hosts go first, because OpenSSH uses the first match and a "Host *" block may already exist.
    if (old && !fs.existsSync(configFile + '.copper-backup')) {
      fs.writeFileSync(configFile + '.copper-backup', old);
    }
    fs.writeFileSync(
      configFile,
      `Host ${name}\n    HostName ${host}\n    User ${user}\n${port ? `    Port ${port}\n` : ''}\n${old}`,
    );
    tree.refresh();
    await session(name);
  });
  C('copper.pi.editConfig', async () => {
    fs.mkdirSync(sshDir, { recursive: true });
    if (!fs.existsSync(configFile)) {
      fs.writeFileSync(configFile, '');
    }
    await vscode.window.showTextDocument(vscode.Uri.file(configFile));
  });
  C('copper.pi.setupKey', async n => {
    const h = await pick(n);
    if (!h) {
      return;
    }
    const s = await session(h);
    const k = ensureKey();
    await s.addKey(k.pub);
    await ctx.secrets.delete('ssh:' + h);
    vscode.window.showInformationMessage(
      `${k.created ? 'Created an SSH key and added it' : 'Added your SSH key'} to ${h}. It will not ask for a password next time.`,
    );
  });
  C('copper.pi.terminal', async n => {
    const h = await pick(n);
    return h && terminal(h, h);
  });
  C('copper.pi.terminalHere', async n => {
    await terminal(n.host, n.host, `cd ${q(n.path)} && exec "$SHELL" -l`);
  });
  C('copper.pi.desktop', async n => {
    const h = await pick(n);
    if (h) {
      await Desktop.show(h, { session, terminal });
    }
  });
  C('copper.pi.vnc', async n => {
    const h = await pick(n);
    if (!h) {
      return;
    }
    const v = await vscode.window.showInputBox({
      prompt: `Port of the VNC server on ${h}. It is reached through SSH.`,
      value: '5900',
      validateInput: v =>
        /^\d+$/.test(v) && +v > 0 && +v < 65536 ? undefined : 'Enter a port number',
    });
    if (v) {
      await Desktop.show(h, { session, terminal, port: +v });
    }
  });
  C('copper.pi.model', async h => {
    const s = h && live.get(h);
    return s
      ? (await s.exec('cat /proc/device-tree/model 2>/dev/null')).out.replace(/\0/g, '')
      : '';
  });
  C('copper.pi.logs', async n => {
    const h = await pick(n);
    if (h) {
      await terminal(
        h,
        `${h} logs`,
        'journalctl -f -n 100 2>/dev/null || tail -F -n 100 /var/log/syslog',
      );
    }
  });
  C('copper.pi.run', async uri => {
    const ed = U.editor();
    const u = uri instanceof vscode.Uri ? uri : ed && ed.document.uri;
    if (!u) {
      throw new Error('Open a file first.');
    }
    if (u.scheme === 'copperssh') {
      if (ed && ed.document.isDirty) {
        await ed.document.save();
      }
      const { host, file } = split(u);
      const r = RUN[path.posix.extname(file)];
      if (!r) {
        throw new Error('This file type cannot be run.');
      }
      await terminal(
        host,
        path.posix.basename(file),
        `cd ${q(path.posix.dirname(file))} && ${r(q(file))}`,
      );
      return;
    }
    const file = await U.activeFile(u);
    const r = RUN[path.extname(file).toLowerCase()];
    if (!r) {
      throw new Error('Run on Pi works with .py, .sh, .js, .java, .c and .cpp files.');
    }
    const h = await pick();
    if (!h) {
      return;
    }
    const s = await session(h);
    const dir = `${await s.home()}/copper-run`;
    const dst = `${dir}/${path.basename(file)}`;
    await s.mkdirp(dir);
    await s.write(dst, fs.readFileSync(file));
    await terminal(h, `${path.basename(file)} on ${h}`, `cd ${q(dir)} && ${r(q(dst))}`);
  });
  C('copper.pi.deploy', async n => {
    const f = U.folder();
    if (!f) {
      throw new Error('Open a folder first.');
    }
    const h = await pick(n);
    if (!h) {
      return;
    }
    const s = await session(h);
    const all = ctx.workspaceState.get('deploy', {});

    const to = await vscode.window.showInputBox({
      prompt: `Send ${path.basename(f)} to this folder on ${h}. Changed files there are replaced and nothing is deleted.`,
      value: all[h] || `${await s.home()}/${path.basename(f)}`,
      ignoreFocusOut: true,
      validateInput: v => (v.startsWith('/') ? undefined : 'Use a full path that starts with /'),
    });
    if (!to) {
      return;
    }
    await ctx.workspaceState.update('deploy', { ...all, [h]: to });
    const r = await vscode.window.withProgress({ location: 15, title: `Sending to ${h}` }, p =>
      s.deploy(f, to.replace(/\/+$/, ''), ignored(), m => p.report({ message: m })),
    );
    tree.refresh();
    vscode.window.showInformationMessage(
      `Sent ${r.sent} files to ${h}. ${r.skipped} were already up to date.`,
    );
  });
  for (const [id, verb, cmd] of [
    ['reboot', 'Restart', 'sudo -n reboot'],
    ['shutdown', 'Shut down', 'sudo -n poweroff'],
  ]) {
    C('copper.pi.' + id, async n => {
      if (
        (await vscode.window.showWarningMessage(`${verb} ${n.name}?`, { modal: true }, verb)) !==
        verb
      ) {
        return;
      }
      const s = await session(n.name);
      const r = await Promise.race([s.exec(cmd), U.sleep(3000)]);
      if (r && r.code && /password/.test(r.err)) {
        await terminal(n.name, n.name, cmd.replace(' -n', ''));
      }
    });
  }
  C('copper.pi.download', async n => {
    const to = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(U.folder() || os.homedir(), n.name)),
    });
    if (to) {
      await (await session(n.host)).f('fastGet', n.path, to.fsPath);
    }
  });
  C('copper.pi.newFile', async n => {
    const name = await vscode.window.showInputBox({ prompt: `New file in ${n.path}` });
    if (!name) {
      return;
    }
    const p = (n.path === '/' ? '' : n.path) + '/' + name;
    const s = await session(n.host);
    if (await s.f('stat', p).catch(() => 0)) {
      throw new Error(`${name} already exists.`);
    }
    await s.write(p, Buffer.alloc(0));
    tree.refresh();
    await vscode.commands.executeCommand('vscode.open', uriOf(n.host, p));
  });
  C('copper.pi.delete', async n => {
    if (
      (await vscode.window.showWarningMessage(
        `Delete ${n.path} from ${n.host}? This cannot be undone.`,
        { modal: true },
        'Delete',
      )) === 'Delete'
    ) {
      await new SshFs().delete(uriOf(n.host, n.path), { recursive: true });
      tree.refresh();
    }
  });
}

module.exports = { activate, session, hosts, live };

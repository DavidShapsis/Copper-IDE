'use strict';
// The Python Environments window: Python versions, environments and packages, managed with uv.
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const U = require('./util');
const PRESETS = {
  Empty: [],
  'Flask website': ['flask', 'requests', 'python-dotenv'],
  'Data and plots': ['numpy', 'pandas', 'matplotlib', 'jupyter'],
  'Machine learning': ['numpy', 'pandas', 'scikit-learn', 'matplotlib'],
  'Microcontroller tools': ['mpremote', 'esptool', 'pyserial'],
  'Computer vision': ['opencv-python', 'numpy', 'pillow'],
  'Raspberry Pi': ['gpiozero', 'pyserial', 'smbus2'],
};
let refresh = () => {};
let names = [];
let view;
let status;
const pyIn = d => path.join(d, U.isWin ? 'Scripts\\python.exe' : 'bin/python');
const isEnv = d => fs.existsSync(path.join(d, 'pyvenv.cfg')) && fs.existsSync(pyIn(d));
const uv = (args, o) => U.run(U.uv(), [...args, '--no-progress', '--color', 'never'], o);
const version = d => {
  try {
    const t = fs.readFileSync(path.join(d, 'pyvenv.cfg'), 'utf8');
    return (/^version(?:_info)?\s*=\s*([\d.]+\w*)/m.exec(t) || [])[1] || '?';
  } catch {
    return '?';
  }
};

function list() {
  const out = [];
  const add = (dir, name, where) => {
    if (isEnv(dir) && !out.some(e => e.dir === dir)) {
      out.push({ dir, name, where, version: version(dir) });
    }
  };
  const f = U.folder();
  if (f) {
    for (const n of ['.venv', 'venv', 'env']) {
      add(path.join(f, n), n, 'project');
    }
  }
  for (const g of [U.dataDir('envs'), path.join(require('os').homedir(), '.bench', 'envs')]) {
    if (fs.existsSync(g)) {
      for (const n of fs.readdirSync(g)) {
        add(path.join(g, n), n, 'shared');
      }
    }
  } // .bench is the old name of this app
  const a = active();
  if (a) {
    add(a, path.basename(a), 'other');
  }
  return out;
}

function active() {
  const c = vscode.workspace.getConfiguration('python').get('pythonPath');
  if (c && fs.existsSync(c)) {
    const d = path.dirname(path.dirname(c));
    if (isEnv(d)) {
      return d;
    }
  }
  const f = U.folder();
  if (f && isEnv(path.join(f, '.venv'))) {
    return path.join(f, '.venv');
  }
}

/** The Python to run files with: the active environment, or any Python uv can find. */
async function python() {
  const a = active();
  if (a) {
    return pyIn(a);
  }
  const c = vscode.workspace.getConfiguration('python').get('pythonPath');
  if (c && fs.existsSync(c)) {
    return c;
  }
  const r = await uv(['python', 'find'], { allowFail: true });
  if (r.code === 0 && r.stdout.trim()) {
    return r.stdout.trim();
  }
  if (
    (await vscode.window.showInformationMessage(
      'Python is not installed on this computer yet.',
      { modal: true, detail: 'Copper can download it for you.' },
      'Download Python',
    )) !== 'Download Python'
  ) {
    throw new Error('Python is needed for this.');
  }
  await U.progress('Downloading Python', () => uv(['python', 'install', '3.13']));
  return (await uv(['python', 'find', '3.13'])).stdout.trim();
}

async function activate_(dir) {
  const target =
    U.folder() || vscode.workspace.workspaceFile
      ? vscode.ConfigurationTarget.Workspace
      : vscode.ConfigurationTarget.Global;
  await vscode.workspace.getConfiguration('python').update('pythonPath', pyIn(dir), target);
  apply();
  vscode.commands.executeCommand('basedpyright.restartserver').then(undefined, () => {});
}

function apply() {
  const a = active();
  const v = U.ctx.environmentVariableCollection;
  try {
    v.clear();
    if (a) {
      v.replace('VIRTUAL_ENV', a);
      v.prepend('PATH', path.dirname(pyIn(a)) + path.delimiter);
    }
  } catch (e) {
    U.log(e);
  }
  status.text = a
    ? `$(snake) ${path.basename(a) === '.venv' ? path.basename(path.dirname(a)) : path.basename(a)} (${version(a)})`
    : '$(snake) Choose Python';
  status.show();
}

async function versions() {
  const r = JSON.parse((await uv(['python', 'list', '--output-format', 'json'])).stdout);
  const seen = new Map();
  for (const p of r) {
    if (
      p.implementation !== 'cpython' ||
      (p.variant && p.variant !== 'default') ||
      /[a-z]/.test(p.version)
    ) {
      continue;
    }
    const k = `${p.version_parts.major}.${p.version_parts.minor}`;
    const o = seen.get(k);
    if (!o) {
      seen.set(k, { minor: k, full: p.version, installed: !!p.path });
    } else if (p.path) {
      o.installed = true;
    }
  }
  return [...seen.values()].filter(v => +v.minor.split('.')[1] >= 9);
}

/** Creates an environment and installs packages. An existing environment is never replaced. */
async function create({ name, place, version: v, packages }, onData) {
  const dir =
    place === 'project' ? path.join(U.folder(), '.venv') : path.join(U.dataDir('envs'), name);
  if (fs.existsSync(dir)) {
    throw new Error(
      place === 'project'
        ? 'This project already has an environment.'
        : `An environment called ${name} already exists.`,
    );
  }
  await uv(['venv', dir, '--python', v, '--seed', '--no-project'], { onData });
  if (packages.length) {
    try {
      await uv(['pip', 'install', '--python', pyIn(dir), ...packages], { onData });
    } catch (e) {
      e.message = `The environment was created, but some packages could not be installed.\n${e.message}`;
      e.dir = dir;
      throw e;
    }
  }
  return dir;
}

const packages = async dir =>
  JSON.parse((await uv(['pip', 'list', '--python', pyIn(dir), '--format', 'json'])).stdout);

const outdated = async dir =>
  JSON.parse(
    (await uv(['pip', 'list', '--python', pyIn(dir), '--outdated', '--format', 'json'])).stdout,
  );
const okSpec = s => /^[A-Za-z0-9][\w.-]*(\[[\w,.-]+\])?((==|>=|<=|~=|!=|<|>)[\w.*+!-]+)?$/.test(s);

/** Makes sure debugpy and similar helpers exist without touching the user's own environments. */
async function tool(name, pkgs, cmd) {
  const dir = path.join(U.dataDir('tools'), name);
  if (!isEnv(dir)) {
    await U.progress(`Setting up ${name}`, async () => {
      fs.rmSync(dir, { recursive: true, force: true });
      await uv(['venv', dir, '--python', '3.13', '--no-project']);
      try {
        await uv(['pip', 'install', '--python', pyIn(dir), ...pkgs]);
      } catch (e) {
        fs.rmSync(dir, { recursive: true, force: true });
        throw e;
      }
    });
  }
  return cmd ? path.join(path.dirname(pyIn(dir)), U.exe(cmd)) : pyIn(dir);
}

const css = U.asset('envs.css');
const script = U.asset('envs.js');

/** Installs several packages into an environment, the active one unless told otherwise. */
async function install(names, dir = active(), onData) {
  if (!names.every(n => okSpec(n.replace(/,[<>=!~]=?[\w.*+!-]+/g, '')))) {
    throw new Error('One of the package names is not valid.');
  }
  await uv(['pip', 'install', '--python', pyIn(dir), ...names], { onData });
}

let theView;

class View {
  /** Opens the window in front of the app (see scripts/popup.js), or brings it back. Work that is running goes on if it is closed. */
  open() {
    if (view) {
      return view.reveal();
    }
    const v = (view = vscode.window.createWebviewPanel(
      'copper.popup.envs',
      'Python environments and packages',
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    ));

    const send = (this.send = m => {
      if (view === v) {
        v.webview.postMessage(m);
      }
    });
    v.onDidDispose(() => {
      if (view === v) {
        view = undefined;
      }
    });
    this.receive(v);
    v.webview.html = U.page('<div id="app"></div>', script, css);
  }
  receive(v) {
    const send = m => this.send(m);
    v.webview.onDidReceiveMessage(async m => {
      if (m.t === 'close') {
        return v.dispose();
      }
      const busy = async (label, fn) => {
        this.busy = label;
        send({ t: 'busy', m: label });
        try {
          return await fn(x => send({ t: 'log', m: x }));
        } finally {
          this.busy = '';
          send({ t: 'busy', m: '' });
        }
      };
      const pk = async dir => send({ t: 'pk', dir, list: await packages(dir) });
      try {
        if (m.t === 'ready') {
          if (this.busy) {
            send({ t: 'busy', m: this.busy });
          }
          await this.state();
          if (this.first) {
            send({ t: 'needs', r: this.first });
            this.first = undefined;
          }
          await this.versions();
        }
        if (m.t === 'versions') {
          await this.versions();
        }
        if (m.t === 'error') {
          vscode.window.showWarningMessage(m.m);
        }
        if (m.t === 'packages') {
          await pk(m.dir);
        }
        if (m.t === 'search') {
          const s = m.q.trim().toLowerCase().replace(/_/g, '-');
          send({
            t: 'found',
            l: s
              ? [
                  ...names.filter(n => n.startsWith(s)),
                  ...names.filter(n => !n.startsWith(s) && n.includes(s)),
                ].slice(0, 12)
              : [],
          });
        }
        if (m.t === 'use') {
          await activate_(m.dir);
          await this.state();
        }
        if (m.t === 'outdated') {
          const l = await busy('Checking for updates', () => outdated(m.dir));
          send({ t: 'old', dir: m.dir, list: l });
          if (!l.length) {
            vscode.window.showInformationMessage('All packages are up to date.');
          }
        }
        if (m.t === 'install') {
          if (!okSpec(m.name)) {
            throw new Error(`"${m.name}" is not a valid package name.`);
          }
          await busy(`Installing ${m.name}`, l =>
            uv(
              ['pip', 'install', '--python', pyIn(m.dir), ...(m.up ? ['--upgrade'] : []), m.name],
              { onData: l },
            ),
          );
          send({ t: 'old', dir: m.dir, list: [] });
          await pk(m.dir);
        }
        if (m.t === 'installall') {
          await busy(
            `Installing ${m.names.length === 1 ? m.names[0] : m.names.length + ' packages'}`,
            l => install(m.names, m.dir, l),
          );
          await pk(m.dir);
          await this.needs();
        }
        if (m.t === 'needs') {
          await this.needs(m.full);
        }
        if (m.t === 'uninstall') {
          await busy(`Removing ${m.name}`, () =>
            uv(['pip', 'uninstall', '--python', pyIn(m.dir), m.name]),
          );
          await pk(m.dir);
        }
        if (
          m.t === 'delete' &&
          list().some(e => e.dir === m.dir) &&
          (await vscode.window.showWarningMessage(
            `Delete the environment ${path.basename(m.dir)}?`,
            { modal: true, detail: `${m.dir}\n\nYour own code is not affected.` },
            'Delete',
          )) === 'Delete'
        ) {
          fs.rmSync(m.dir, { recursive: true, force: true });
          apply();
          await this.state();
        }
        if (m.t === 'create') {
          if (!m.packages.every(okSpec)) {
            throw new Error('One of the package names is not valid.');
          }
          let dir;
          try {
            dir = await busy(`Creating a Python ${m.version} environment`, l => create(m, l));
          } catch (e) {
            if (e.dir) {
              dir = e.dir;
              vscode.window.showErrorMessage(e.message);
            } else {
              throw e;
            }
          }
          await activate_(dir);
          await this.state();
          if (view) {
            send({ t: 'created', dir });
          } else {
            vscode.window.showInformationMessage(
              `The environment ${path.basename(dir) === '.venv' ? 'for this project' : path.basename(dir)} is ready.`,
            );
          }
        }
      } catch (e) {
        U.log(e);
        vscode.window.showErrorMessage(e.message);
      }
    });
  }
  async needs(full) {
    const F = require('./folder');
    F.reset();
    try {
      this.send({ t: 'needs', r: await F.needs(full) });
    } catch (e) {
      this.send({ t: 'needs', r: { env: 1, need: [], pi: [], unknown: [], board: [] } });
      throw e;
    }
  }
  async state() {
    const a = active();
    const f = U.folder();
    this.send &&
      this.send({
        t: 'state',
        s: {
          envs: list().map(e => ({ ...e, active: e.dir === a, project: f && path.basename(f) })),
          presets: PRESETS,
          folder: !!f,
          hasProject: !!f && fs.existsSync(path.join(f, '.venv')),
        },
      });
  }
  async versions() {
    this.vers ||= await versions();
    this.send && this.send({ t: 'state', s: { vers: this.vers } });
  }
}

function activate(ctx) {
  try {
    names = JSON.parse(fs.readFileSync(U.res('packages.json'), 'utf8'));
  } catch (e) {
    U.log(e);
  }
  status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  status.command = 'copper.env.reveal';
  status.tooltip = 'Python environments';
  const v = (theView = new View());
  refresh = () => {
    v.state();
    const a = active();
    if (a && view) {
      packages(a).then(
        list => v.send({ t: 'pk', dir: a, list }),
        () => {},
      );
    }
  };
  ctx.subscriptions.push(
    status,
    vscode.window.registerTreeDataProvider('copper.envs.open', {
      getTreeItem: x => x,
      getChildren: () => [],
    }),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('python.pythonPath')) {
        apply();
        v.state();
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      apply();
      v.state();
    }),
  );
  apply();
  U.command('copper.env.reveal', () => v.open());
}

module.exports = {
  names: () => names,
  install: async names => {
    await U.progress(
      `Installing ${names.length === 1 ? names[0] : names.length + ' packages'}`,
      () => install(names),
    );
    vscode.window.showInformationMessage('The packages are installed.');
    refresh();
    vscode.commands.executeCommand('basedpyright.restartserver').then(undefined, () => {});
  },
  review: r => {
    theView.first = r;
    if (view) {
      theView.send({ t: 'needs', r });
      theView.first = undefined;
    }
    theView.open();
  },
  active,
  refresh: () => refresh(),
  activate,
  python,
  tool,
  create,
  packages,
  versions,
  pyIn,
  uv,
};

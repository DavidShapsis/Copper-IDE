'use strict';
// Helpers that the other modules share.
const vscode = require('vscode');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');
const isWin = process.platform === 'win32';
const isMac = process.platform === 'darwin';
const exe = n => (isWin ? n + '.exe' : n);
let ctx;
let channel;

function init(context) {
  ctx = context;
  channel = vscode.window.createOutputChannel('Copper');
  context.subscriptions.push(
    channel,
    vscode.window.onDidChangeActiveTextEditor(e => {
      if (e) {
        lastEditor = e.document.uri;
      }
    }),
  );
  if (vscode.window.activeTextEditor) {
    lastEditor = vscode.window.activeTextEditor.document.uri;
  }
}

const log = (...a) =>
  (process.env.COPPER_DEBUG && console.error('COPPER', ...a)) ||
  (channel && channel.appendLine(a.map(x => (x instanceof Error ? x.stack : String(x))).join(' ')));

const dataDir = (...p) => {
  const d = path.join(os.homedir(), '.copper', ...p);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const res = (...p) => path.join(ctx.extensionPath, 'resources', ...p);
const uv = () => {
  const b = res('bin', exe('uv'));
  return fs.existsSync(b) ? b : 'uv';
};

/** Runs a program to completion. Never goes through a shell, so paths with spaces are safe. */
function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    log('$', cmd, args.join(' '));
    const child = cp.spawn(cmd, args, {
      cwd: opts.cwd,
      env: { ...process.env, ...opts.env },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8'); // a letter such as é can arrive in two pieces
    child.stdout.on('data', d => {
      stdout += d;
      opts.onData && opts.onData(String(d));
    });
    child.stderr.on('data', d => {
      stderr += d;
      opts.onData && opts.onData(String(d));
    });
    child.on('error', reject);
    child.on('close', code => {
      if (code === 0 || opts.allowFail) {
        return resolve({ code, stdout, stderr });
      }
      const e = new Error(
        (stderr || stdout || `${path.basename(cmd)} exited with code ${code}`)
          .trim()
          .split('\n')
          .slice(-6)
          .join('\n'),
      );
      log(e.message);
      reject(e);
    });
    if (opts.input !== undefined) {
      child.stdin.write(opts.input);
    }
    child.stdin.end();
  });
}

/** Runs a program in a visible terminal that stays open. Resolves with the exit code. */
async function runTask(name, cmd, args, opts = {}) {
  const old = vscode.tasks.taskExecutions.find(
    t => t.task.name === name && t.task.definition.type === 'copper',
  ); // running it again means restarting it
  if (old) {
    old.terminate();
    for (let i = 0; i < 30 && vscode.tasks.taskExecutions.includes(old); i++) {
      await sleep(100);
    }
  }
  const task = new vscode.Task(
    { type: 'copper', name },
    vscode.workspace.workspaceFolders ? vscode.TaskScope.Workspace : vscode.TaskScope.Global,
    name,
    'Copper',
    new vscode.ProcessExecution(cmd, args, {
      cwd: opts.cwd || folder() || os.homedir(),
      env: opts.env,
    }),
  );
  task.presentationOptions = {
    reveal: vscode.TaskRevealKind.Always,
    focus: !!opts.focus,
    panel: vscode.TaskPanelKind.Dedicated,
    clear: true,
  };
  task.problemMatchers = [];
  return new Promise((resolve, reject) => {
    let mine;
    const sub = vscode.tasks.onDidEndTaskProcess(e => {
      if (e.execution === mine || e.execution.task.name === name) {
        sub.dispose();
        resolve(e.exitCode);
      }
    });
    vscode.tasks.executeTask(task).then(
      x => {
        mine = x;
      },
      e => {
        sub.dispose();
        reject(e);
      },
    );
  });
}

const progress = (title, fn) =>
  vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, fn);

/** Registers a command whose failures are shown to the user instead of being lost. */
function command(id, fn) {
  ctx.subscriptions.push(
    vscode.commands.registerCommand(id, async (...a) => {
      try {
        return await fn(...a);
      } catch (e) {
        log(e);
        vscode.window.showErrorMessage(e && e.message ? e.message : String(e));
      }
    }),
  );
}

/** The text editor in use. Focus may be in a terminal or panel, so the last one used counts while it is still showing. */
let lastEditor;

function editor() {
  const real = e => e && !/^(output|debug|vscode-)/.test(e.document.uri.scheme);
  const shown = vscode.window.visibleTextEditors.filter(real);
  const now = vscode.window.activeTextEditor;
  if (real(now)) {
    return now;
  }
  const uri = lastEditor && lastEditor.toString();
  return shown.find(e => e.document.uri.toString() === uri) || shown[0];
}

/** The active file, saved, as a path on this computer. Remote and unsaved documents are copied to a temp file. */
async function activeFile(uri) {
  const doc =
    uri && uri.scheme ? await vscode.workspace.openTextDocument(uri) : (editor() || {}).document;
  if (!doc) {
    throw new Error('Open a file first.');
  }
  if (doc.uri.scheme === 'file') {
    if (doc.isDirty) {
      await doc.save();
    }
    return doc.uri.fsPath;
  }
  if (doc.isDirty && !doc.isUntitled) {
    await doc.save();
  }
  const base = path.basename(doc.uri.path) || 'untitled';
  const name = path.extname(base) ? base : base + '.py';
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'copper-')), name);
  fs.writeFileSync(file, doc.getText());
  return file;
}

const folder = () => {
  const f = (vscode.workspace.workspaceFolders || []).find(w => w.uri.scheme === 'file');
  return f && f.uri.fsPath;
};
const cfg = () => vscode.workspace.getConfiguration('copper');
const nonce = () => require('crypto').randomBytes(16).toString('hex');
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const size = n =>
  n < 1024
    ? n + ' B'
    : n < 1048576
      ? (n / 1024).toFixed(1) + ' KB'
      : n < 1073741824
        ? (n / 1048576).toFixed(1) + ' MB'
        : (n / 1073741824).toFixed(1) + ' GB';
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The code and styles that run inside Copper's own pages live in src/pages. */
const asset = name => fs.readFileSync(path.join(__dirname, 'pages', name), 'utf8');
const CSS = asset('base.css');
const page = (body, script, css = '', connect = "'none'") => {
  const n = nonce();
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; connect-src ${connect}; style-src 'unsafe-inline'; script-src 'nonce-${n}'">
<style>${CSS}${css}</style></head><body>${body}<script nonce="${n}">const vs=acquireVsCodeApi();const $=s=>document.querySelector(s);const E=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');${script}</script></body></html>`;
};

/** What Copper knows about terminals it made: { kind, host, usable() }. */
const terms = new WeakMap();
module.exports = {
  isMac,
  asset,
  terms,
  init,
  editor,
  log,
  run,
  runTask,
  progress,
  command,
  activeFile,
  folder,
  cfg,
  esc,
  size,
  sleep,
  page,
  CSS,
  dataDir,
  res,
  uv,
  exe,
  isWin,
  get ctx() {
    return ctx;
  },
};

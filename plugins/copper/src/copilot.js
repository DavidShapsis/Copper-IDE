'use strict';
// GitHub Copilot, for people who sign in to it. GitHub's own server does the talking. It is downloaded once, starts with
// the first suggestion in a code file, and stops after a while without use. Without a sign-in, nothing here runs.
const vscode = require('vscode');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const U = require('./util');
const { SECRET } = require('./message');

/** A fixed version, so that everybody gets the one that was tried with Copper. */
const VERSION = '1.583.0';
const SHA512 =
  'Ld5V+7K5tHbImx2KTaqKXKRsLTPA0J42/xo8WHhw3CAT3t9VcE+4w0fPI/jAiFwILLb8N5aDfCI6CmYBkYWd9w==';
const PACKAGE = `https://registry.npmjs.org/@github/copilot-language-server/-/copilot-language-server-${VERSION}.tgz`;
const IDLE = 15 * 60 * 1000;
/** Text and settings files, which are not worth a request. */
const PLAIN = /^(plaintext|markdown|log|ignore|csv|tsv|properties|dotenv|ini|scminput)$/;

let server;
let changed = () => {};
/** What went wrong last, for the tooltip of the button. */
let trouble = '';

const signedIn = () => U.ctx.globalState.get('copilot.on', false);
/** The switch can be off while the sign-in stays. */
const isOn = () => signedIn() && !U.ctx.globalState.get('copilot.paused', false);
const home = () => path.join(U.dataDir('copilot'), VERSION);
const program = () =>
  process.env.COPPER_COPILOT_TEST || path.join(home(), 'package', 'dist', 'language-server.js');

/** Whether Copilot may see a file at all. */
const allowed = doc =>
  !PLAIN.test(doc.languageId) &&
  !SECRET.test(doc.uri.path) &&
  doc.lineCount < 20000 &&
  !/^(output|debug|vscode-)/.test(doc.uri.scheme);

async function download() {
  if (fs.existsSync(program())) {
    return;
  }
  const r = await fetch(PACKAGE).catch(() => {
    throw new Error('Could not reach registry.npmjs.org to get Copilot. Check your connection.');
  });
  if (!r.ok) {
    throw new Error(`Copilot could not be downloaded. The server answered ${r.status}.`);
  }
  const data = Buffer.from(await r.arrayBuffer());
  if (crypto.createHash('sha512').update(data).digest('base64') !== SHA512) {
    throw new Error('The Copilot download was damaged. Try again.');
  }
  const all = U.dataDir('copilot');
  fs.rmSync(all, { recursive: true, force: true }); // an older version
  const temp = path.join(U.dataDir('copilot'), 'new');
  fs.mkdirSync(temp);
  fs.writeFileSync(path.join(temp, 'copilot.tgz'), data);
  const tar = U.isWin ? path.join(process.env.SystemRoot, 'System32', 'tar.exe') : 'tar';
  await U.run(tar, ['-xzf', 'copilot.tgz'], { cwd: temp });
  fs.rmSync(path.join(temp, 'copilot.tgz'));
  fs.renameSync(temp, home());
}

/** One run of the server: messages in the language server protocol over its input and output. */
class Server {
  constructor() {
    this.waiting = new Map();
    this.docs = new Map();
    this.next = 0;
    this.rest = Buffer.alloc(0);
    this.process = cp.spawn(process.execPath, ['--max-old-space-size=384', program(), '--stdio'], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    this.process.stdout.on('data', d => this.read(d));
    this.process.stdin.on('error', () => {});
    this.process.on('error', e => this.end(e.message));
    this.process.on('exit', code => this.end(`it ended with code ${code}`));
    this.ready = this.begin();
    this.touch();
  }
  async begin() {
    const folders = (vscode.workspace.workspaceFolders || []).map(f => ({
      uri: f.uri.toString(),
      name: f.name,
    }));
    const { version } = U.ctx.extension.packageJSON;
    await this.ask('initialize', {
      processId: process.pid,
      workspaceFolders: folders,
      capabilities: {
        workspace: { workspaceFolders: true },
        window: { showDocument: { support: true } },
      },
      initializationOptions: {
        editorInfo: { name: 'Copper', version },
        editorPluginInfo: { name: 'Copper', version },
      },
    });
    this.tell('initialized', {});
    this.tell('workspace/didChangeConfiguration', {
      settings: { telemetry: { telemetryLevel: 'off' } },
    });
  }
  send(m) {
    const s = JSON.stringify({ jsonrpc: '2.0', ...m });
    this.process.stdin.write(`Content-Length: ${Buffer.byteLength(s)}\r\n\r\n${s}`);
  }
  tell(method, params) {
    this.send({ method, params });
  }
  ask(method, params, token) {
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ id, method, params });
      if (token) {
        token.onCancellationRequested(() => this.tell('$/cancelRequest', { id }));
      }
    });
  }
  read(data) {
    this.rest = Buffer.concat([this.rest, data]);
    for (;;) {
      const at = this.rest.indexOf('\r\n\r\n');
      const [, size] = /Content-Length: (\d+)/i.exec(this.rest.subarray(0, Math.max(at, 0))) || [];
      if (at < 0 || this.rest.length < at + 4 + Number(size)) {
        return;
      }
      const end = at + 4 + Number(size);
      const m = JSON.parse(this.rest.toString('utf8', at + 4, end));
      this.rest = this.rest.subarray(end);
      this.take(m);
    }
  }
  take(m) {
    if (m.method && m.id !== undefined) {
      this.send({ id: m.id, result: this.answer(m) });
    } else if (m.method === 'didChangeStatus') {
      trouble = m.params.kind === 'Normal' ? '' : m.params.message || '';
      changed();
    } else if (m.id !== undefined) {
      const w = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if (w && m.error) {
        w.reject(Object.assign(new Error(m.error.message), { code: m.error.code }));
      } else if (w) {
        w.resolve(m.result);
      }
    }
  }
  /** The few things that the server asks the editor for. */
  answer(m) {
    if (m.method === 'window/showDocument') {
      const uri = vscode.Uri.parse(m.params.uri);
      if (uri.scheme === 'https') {
        vscode.env.openExternal(uri);
      }
      return { success: uri.scheme === 'https' };
    }
    return m.method === 'workspace/configuration' ? m.params.items.map(() => null) : null;
  }
  /** Tells the server what a file looks like now. */
  sync(doc) {
    const uri = doc.uri.toString();
    const old = this.docs.get(uri);
    if (old === undefined) {
      const { languageId, version } = doc;
      const textDocument = { uri, languageId, version, text: doc.getText() };
      this.tell('textDocument/didOpen', { textDocument });
    } else if (old !== doc.version) {
      this.tell('textDocument/didChange', {
        textDocument: { uri, version: doc.version },
        contentChanges: [{ text: doc.getText() }],
      });
    }
    this.docs.set(uri, doc.version);
  }
  close(doc) {
    const uri = doc.uri.toString();
    if (this.docs.delete(uri)) {
      this.tell('textDocument/didClose', { textDocument: { uri } });
    }
  }
  touch() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.end(), IDLE);
  }
  end(why) {
    clearTimeout(this.idle);
    if (server === this) {
      server = undefined;
    }
    if (why && !this.ended) {
      U.log('Copilot stopped:', why);
      this.failed = true;
    }
    this.ended = true;
    this.process.kill();
    for (const w of this.waiting.values()) {
      w.reject(new Error('Copilot stopped.'));
    }
    this.waiting.clear();
  }
}

/**
 * The same program in the way that editors use for conversations (the Agent Client Protocol: one JSON message per line).
 * It asks in the mode that only answers, and turns down every wish to use a tool, so it cannot change a file.
 */
class Chat {
  constructor() {
    this.waiting = new Map();
    this.next = 0;
    this.rest = '';
    this.home = U.dataDir('copilot-chat'); // an empty folder, not the project
    this.process = cp.spawn(process.execPath, ['--max-old-space-size=512', program(), '--acp'], {
      cwd: this.home,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        GITHUB_COPILOT_ACP_USE_CLI: '0', // not another Copilot that may be on this computer
      },
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    this.process.stdout.setEncoding('utf8').on('data', d => this.read(d));
    this.process.stdin.on('error', () => {});
    this.process.on('error', () => this.end());
    this.process.on('exit', () => this.end());
    this.ready = this.begin();
    this.ready.catch(() => {});
  }
  async begin() {
    const { version } = U.ctx.extension.packageJSON;
    const hello = {
      protocolVersion: 1,
      clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
      clientInfo: { name: 'Copper', version },
    };
    // What comes before it is ready gets lost, so say hello until it answers.
    for (let i = 0; i < 20 && !this.known; i++) {
      this.ask('initialize', hello).then(
        () => (this.known = true),
        () => {},
      );
      for (let k = 0; k < 15 && !this.known && !this.ended; k++) {
        await U.sleep(100);
      }
    }
    if (!this.known) {
      throw new Error('Copilot did not start. Try again.');
    }
  }
  send(m) {
    this.process.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
  }
  ask(method, params) {
    const id = ++this.next;
    return new Promise((resolve, reject) => {
      if (this.ended) {
        return reject(new Error('Copilot stopped. Try again.'));
      }
      this.waiting.set(id, { resolve, reject });
      this.send({ id, method, params });
    });
  }
  read(data) {
    this.rest += data;
    const lines = this.rest.split('\n');
    this.rest = lines.pop();
    for (const line of lines.filter(x => x.startsWith('{'))) {
      const m = JSON.parse(line);
      const update = m.method === 'session/update' && m.params.update;
      const w = !m.method && this.waiting.get(m.id);
      if (update && update.sessionUpdate === 'agent_message_chunk') {
        this.answer += (update.content && update.content.text) || '';
      } else if (m.method === 'session/request_permission') {
        this.send({ id: m.id, result: { outcome: { outcome: 'cancelled' } } });
      } else if (m.method && m.id !== undefined) {
        this.send({ id: m.id, error: { code: -32601, message: 'Copper does not do this.' } });
      } else if (w) {
        this.waiting.delete(m.id);
        m.error ? w.reject(new Error(m.error.message)) : w.resolve(m.result);
      }
    }
  }
  /** One question, one answer, in a conversation of its own. */
  async prompt(text, cancel) {
    clearTimeout(this.idle);
    await this.ready;
    const s = await this.ask('session/new', { cwd: this.home, mcpServers: [] });
    const { sessionId } = s;
    const only = ((s.modes && s.modes.availableModes) || []).find(m => /^ask$/i.test(m.id));
    if (only) {
      await this.ask('session/set_mode', { sessionId, modeId: only.id });
    }
    this.answer = '';
    cancel(() => this.send({ method: 'session/cancel', params: { sessionId } }));
    const late = setTimeout(() => this.end(), 120000);
    try {
      const r = await this.ask('session/prompt', { sessionId, prompt: [{ type: 'text', text }] });
      if (r.stopReason === 'cancelled') {
        throw new Error('Stopped.');
      }
      return this.answer;
    } finally {
      clearTimeout(late);
      this.idle = setTimeout(() => this.end(), 3 * 60 * 1000);
    }
  }
  end() {
    clearTimeout(this.idle);
    this.ended = true;
    if (chat === this) {
      chat = undefined;
    }
    this.process.kill();
    for (const w of this.waiting.values()) {
      w.reject(new Error('Copilot stopped. Try again.'));
    }
    this.waiting.clear();
  }
}
let chat;
let queue = Promise.resolve();

/** Asks Copilot a question and gives its answer. One after the other. `cancel` gets a function that stops it. */
function ask(text, cancel = () => {}) {
  const mine = queue.then(async () => {
    await download();
    chat ||= new Chat();
    const answer = await chat.prompt(text, cancel).catch(e => {
      throw /auth/i.test(e.message)
        ? new Error('Copilot needs you to sign in again. Turn its switch off and on.')
        : e;
    });
    const [, problem] = /^\s*Error: ([^]*)$/.exec(answer) || [];
    if (problem) {
      throw new Error(`Copilot: ${problem.trim().split('\n')[0].slice(0, 200)}`);
    }
    return answer;
  });
  queue = mine.catch(() => {});
  return mine;
}
const stopAll = () => {
  if (server) {
    server.end();
  }
  if (chat) {
    chat.end();
  }
};

let crashes = 0;
const account = new vscode.EventEmitter();
/** Who is signed in, for the account menu. */
const user = () => (signedIn() ? U.ctx.globalState.get('copilot.user') || 'Signed in' : undefined);

/** The sign-in before 0.5.4 did not keep the name, so this asks for it once. */
async function learn() {
  if (isOn() && !U.ctx.globalState.get('copilot.user')) {
    const r = await (await start()).ask('checkStatus', {});
    if (r && r.user) {
      await U.ctx.globalState.update('copilot.user', r.user);
      account.fire();
    }
  }
}

async function start() {
  if (!server) {
    if (!fs.existsSync(program())) {
      await download();
    }
    server ||= new Server();
    const mine = server;
    mine.process.on('exit', () => {
      crashes += mine.failed ? 1 : 0;
    });
  }
  server.touch();
  await server.ready;
  return server;
}

/** The suggestions for a place in a file. Empty when Copilot is off, has none, or does not answer. */
async function complete(doc, pos, auto, token) {
  if (!isOn() || !allowed(doc) || crashes > 2) {
    return [];
  }
  try {
    const s = await start();
    for (const e of vscode.window.visibleTextEditors) {
      if (allowed(e.document)) {
        s.sync(e.document); // the files next to this one help it understand the project
      }
    }
    s.sync(doc);
    const textDocument = { uri: doc.uri.toString(), version: doc.version };
    s.tell('textDocument/didFocus', { textDocument: { uri: textDocument.uri } });
    const editor = vscode.window.visibleTextEditors.find(e => e.document === doc);
    const { tabSize, insertSpaces } = (editor && editor.options) || {};
    const r = await s.ask(
      'textDocument/inlineCompletion',
      {
        textDocument,
        position: { line: pos.line, character: pos.character },
        context: { triggerKind: auto ? 2 : 1 },
        formattingOptions: { tabSize: Number(tabSize) || 4, insertSpaces: insertSpaces !== false },
      },
      token,
    );
    return ((r && r.items) || []).map(item => {
      const { start: a, end: b } = item.range;
      const range = new vscode.Range(a.line, a.character, b.line, b.character);
      const text = item.insertText.replace(/\r?\n/g, doc.eol === 2 ? '\r\n' : '\n');
      const x = new vscode.InlineCompletionItem(text, range);
      x.command = {
        command: 'copper.copilot.accepted',
        title: 'Accepted',
        arguments: [item.command],
      };
      x.copilot = item;
      return x;
    });
  } catch (e) {
    if (e.code === 1000) {
      trouble = 'Copilot needs you to sign in again.';
      changed();
    } else if (!token.isCancellationRequested && e.code !== -32800 && e.code !== -32802) {
      U.log('Copilot:', e.message);
    }
    return [];
  }
}

const shown = item => {
  if (server && item.copilot) {
    server.tell('textDocument/didShowCompletion', { item: item.copilot });
  }
};

/** Signs in with a code on github.com. Copilot has a permission of its own, so the sign-in for pull requests is not enough. */
async function signIn() {
  crashes = 0;
  try {
    return await askToSignIn();
  } finally {
    if (!isOn() && server) {
      server.end();
    }
  }
}

async function askToSignIn() {
  const s = await U.progress('Getting Copilot ready...', start);
  let r = await s.ask('signIn', {});
  if (r.userCode) {
    await vscode.env.clipboard.writeText(r.userCode);
    const go = await vscode.window.showInformationMessage(
      `Your code is ${r.userCode}`,
      {
        modal: true,
        detail:
          'It is copied already. Paste it on the page that opens, and allow Copilot.\n\nWhile you write code, Copilot sends the code around the cursor and from open files to GitHub. Files such as .env and keys are left out.',
      },
      'Open GitHub',
    );
    if (!go) {
      return false;
    }
    r = await U.progress('Waiting for your sign-in on github.com...', () => {
      const { command, arguments: args } = r.command;
      return s.ask('workspace/executeCommand', { command, arguments: args });
    });
  }
  const status = (r && r.status) || 'OK';
  if (!/^(OK|AlreadySignedIn|MaybeOk)$/.test(status)) {
    throw new Error(
      status === 'NotAuthorized'
        ? 'This GitHub account does not have Copilot yet. Turn it on at github.com/settings/copilot. It is free for verified students.'
        : `The sign-in did not work (${status}). Try again.`,
    );
  }
  await U.ctx.globalState.update('copilot.on', true);
  await U.ctx.globalState.update('copilot.paused', false);
  await U.ctx.globalState.update('copilot.user', r && r.user);
  trouble = '';
  changed();
  account.fire();
  vscode.window.showInformationMessage(
    'Copilot is on. The switch at the bottom right turns it off and on.',
  );
  return true;
}

/** Without a sign-in, turning it on starts one. Off ends the helper, so no more code goes to GitHub. */
async function turn(on) {
  if (on && !signedIn()) {
    return signIn();
  }
  crashes = 0;
  await U.ctx.globalState.update('copilot.paused', !on);
  if (!on) {
    stopAll();
  }
  changed();
  return on;
}

async function signOut() {
  if (signedIn()) {
    const s = await start();
    await s.ask('signOut', {}).catch(e => U.log('Copilot:', e.message));
    stopAll();
  }
  await U.ctx.globalState.update('copilot.on', false);
  await U.ctx.globalState.update('copilot.user', undefined);
  trouble = '';
  changed();
  account.fire();
  vscode.window.showInformationMessage(
    'Copilot is off. Suggestions come from this computer again.',
  );
}

/** After a GitHub sign-in: Copilot belongs to the same account, so offer it right away. */
async function offer() {
  if (signedIn()) {
    return;
  }
  const text = 'Use GitHub Copilot for code suggestions too? It is free for verified students.';
  if (await vscode.window.showInformationMessage(text, 'Turn On Copilot')) {
    await signIn();
  }
}

function activate(ctx, onChange) {
  changed = onChange;
  U.command('copper.copilot.signin', signIn);
  U.command('copper.copilot.signout', signOut);
  U.command('copper.copilot.accepted', command => {
    if (server && command) {
      const { command: name, arguments: args } = command;
      return server
        .ask('workspace/executeCommand', { command: name, arguments: args })
        .catch(() => {});
    }
  });
  ctx.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument(d => server && server.close(d)),
    { dispose: stopAll },
  );
}

module.exports = {
  activate,
  complete,
  shown,
  offer,
  isOn,
  signedIn,
  signIn,
  signOut,
  user,
  learn,
  onAccount: account.event,
  turn,
  allowed,
  ask,
  stop: stopAll,
  trouble: () => trouble,
};

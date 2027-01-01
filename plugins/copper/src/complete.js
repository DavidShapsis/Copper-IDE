'use strict';
// Gray inline suggestions: from GitHub Copilot when signed in, learned from the open project, or from a local Ollama model.
const vscode = require('vscode');
const path = require('path');
const fs = require('fs/promises');
const U = require('./util');
const C = require('./copilot');
const { Predictor, clean } = require('./predict');
const LANGS = {
  '.py': 'python',
  '.java': 'java',
  '.cpp': 'cpp',
  '.c': 'cpp',
  '.h': 'cpp',
  '.hpp': 'cpp',
  '.ino': 'cpp',
  '.js': 'javascript',
  '.ts': 'javascript',
  '.html': 'html',
  '.css': 'css',
  '.sql': 'sql',
};
const langOf = d => LANGS[path.extname(d.uri.path).toLowerCase()] || d.languageId;
const P = new Predictor();
let bar;
let copilot;
let model;
let lastCheck = 0;
const url = () =>
  U.cfg().get('autocomplete.ollamaUrl', 'http://127.0.0.1:11434').replace(/\/$/, '');

/** Uses a local Ollama model when one that can fill in code is installed. Checked at most once a minute. */
async function findModel() {
  const want = U.cfg().get('autocomplete.model', '');
  if (Date.now() - lastCheck < 60000) {
    return model;
  }
  lastCheck = Date.now();
  try {
    const r = await fetch(url() + '/api/tags', { signal: AbortSignal.timeout(700) });
    const l = (await r.json()).models.map(m => m.name);
    model = want
      ? l.find(n => n === want || n.startsWith(want + ':'))
      : l.find(n => /qwen2\.5-coder|codegemma.*code|starcoder2|deepseek-coder|codestral/.test(n));
  } catch {
    model = undefined;
  }
  show();
  return model;
}

async function ai(doc, pos, token) {
  const m = await findModel();
  if (!m) {
    return '';
  }
  const at = doc.offsetAt(pos);
  const all = doc.getText();
  const ctl = new AbortController();
  const sub = token.onCancellationRequested(() => ctl.abort());
  const after = all.slice(at, at + 1500);
  try {
    const r = await fetch(url() + '/api/generate', {
      method: 'POST',
      signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(8000)]),
      body: JSON.stringify({
        model: m,
        prompt: all.slice(Math.max(0, at - 4000), at),
        suffix: after,
        stream: false,
        keep_alive: '10m',
        options: { num_predict: 80, temperature: 0.1, stop: ['\n\n\n'] },
      }),
    });
    if (!r.ok) {
      throw new Error(await r.text());
    }
    return clean((await r.json()).response || '', after, U.cfg().get('autocomplete.maxLines', 4));
  } catch (e) {
    if (e.name !== 'AbortError') {
      U.log('AI autocomplete:', e.message);
    }
    return '';
  } finally {
    sub.dispose();
  }
}

const on = () => U.cfg().get('autocomplete.enabled', true);
const copilotOn = () => on() && C.isOn();
const show = () => {
  const from = model
    ? `Suggestions from ${model}, on this computer`
    : 'Suggestions learned from your project';
  bar.text = on() ? `$(sparkle)${model ? ' AI' : ''}` : '$(circle-slash) Suggestions';
  bar.tooltip = on()
    ? `${from}. Click to turn all suggestions off.`
    : 'Code suggestions are off. Click to turn on.';
  bar.show();
  copilot.text = `Copilot $(fa-toggle-${copilotOn() ? 'on' : 'off'})`;
  copilot.tooltip = copilotOn()
    ? C.trouble() || 'GitHub Copilot is on. Click to turn it off.'
    : `GitHub Copilot is off. Click to ${C.signedIn() ? 'turn it on' : 'sign in and turn it on'}.`;
  copilot.accessibilityInformation = { label: copilot.tooltip };
  copilot.show();
  vscode.commands.executeCommand('setContext', 'copper.copilot.on', copilotOn());
};

const provider = {
  async provideInlineCompletionItems(doc, pos, c, token) {
    if (!on() || doc.lineCount > 20000) {
      return;
    }
    const auto = c.triggerKind !== 0;
    const line = doc.lineAt(pos.line).text;
    const before = line.slice(0, pos.character);
    const after = line.slice(pos.character);
    if (auto && !/^[\s)\]}"';:,]*$/.test(after)) {
      return;
    }
    const range = new vscode.Range(pos, pos);
    const item = t => [new vscode.InlineCompletionItem(t, range)];
    await U.sleep(auto ? U.cfg().get('autocomplete.delay', 350) : 0);
    if (token.isCancellationRequested) {
      return;
    }
    const better = await C.complete(doc, pos, auto, token);
    if (token.isCancellationRequested) {
      return;
    }
    if (better.length) {
      return better;
    }
    const prev = pos.line ? doc.lineAt(pos.line - 1).text : '';
    const s = after.trim() ? '' : P.suggest(langOf(doc), doc.uri.toString(), before, prev);
    if (s) {
      return item(s);
    }
    if (auto && !before.trim() && !/[:{(]\s*$/.test(prev)) {
      return;
    }
    if (/^\s*(#|\/\/)/.test(before) && before.trim().length < 12) {
      return;
    }
    const g = await ai(doc, pos, token);
    if (g && !token.isCancellationRequested) {
      return item(g);
    }
  },
  handleDidShowCompletionItem: item => C.shown(item),
};

async function learn() {
  if (!on()) {
    return;
  }
  for (const u of await vscode.workspace.findFiles(
    '**/*.{py,java,cpp,c,h,hpp,ino,js,ts,html,css,sql}',
    '**/{node_modules,.venv,venv,.pio,build,dist,.git,__pycache__,site-packages}/**',
    400,
  )) {
    try {
      if (u.scheme === 'file' && (await fs.stat(u.fsPath)).size < 200000) {
        P.add(
          u.toString(),
          LANGS[path.extname(u.path).toLowerCase()],
          await fs.readFile(u.fsPath, 'utf8'),
        );
        await U.sleep(2);
      }
    } catch {
      /* unreadable files are skipped */
    }
  }
}

function activate(ctx) {
  bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 80);
  bar.command = 'copper.autocomplete.toggle';
  copilot = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 81);
  copilot.command = 'copper.copilot.toggle';
  C.activate(ctx, show);
  const timers = new Map();
  const add = d => {
    if (d.uri.scheme !== 'output' && d.getText().length < 200000) {
      P.add(d.uri.toString(), langOf(d), d.getText());
    }
  };
  ctx.subscriptions.push(
    bar,
    copilot,
    vscode.languages.registerInlineCompletionItemProvider({ pattern: '**' }, provider),
    vscode.workspace.onDidOpenTextDocument(add),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('copper.autocomplete')) {
        lastCheck = 0;
        show();
        if (!on()) {
          C.stop();
        }
      }
    }),
    vscode.workspace.onDidChangeTextDocument(e => {
      const k = e.document.uri.toString();
      clearTimeout(timers.get(k));
      timers.set(
        k,
        setTimeout(() => {
          timers.delete(k);
          add(e.document);
        }, 3000),
      );
    }),
  );
  U.command('copper.autocomplete.toggle', () =>
    U.cfg().update('autocomplete.enabled', !on(), vscode.ConfigurationTarget.Global),
  );
  U.command('copper.copilot.toggle', async () => {
    const want = !copilotOn();
    if ((await C.turn(want)) && !on()) {
      await U.cfg().update('autocomplete.enabled', true, vscode.ConfigurationTarget.Global);
    }
  });
  U.command('copper.autocomplete.setup', async () => {
    lastCheck = 0;
    if (await findModel()) {
      return vscode.window.showInformationMessage(
        `AI suggestions are on, using ${model} on this computer.`,
      );
    }
    let up = false;
    try {
      up = (await fetch(url(), { signal: AbortSignal.timeout(700) })).ok;
    } catch {
      /* not running */
    }
    if (!up) {
      if (
        await vscode.window.showInformationMessage(
          'AI suggestions run on your own computer with Ollama, which is free. Install it, then run this again.',
          'Open ollama.com',
        )
      ) {
        vscode.env.openExternal(vscode.Uri.parse('https://ollama.com/download'));
      }
      return;
    }
    if (
      (await vscode.window.showInformationMessage(
        'Download a small code model (qwen2.5-coder, 1.5B)?',
        { modal: true, detail: 'It is about 1 GB and runs offline.' },
        'Download',
      )) !== 'Download'
    ) {
      return;
    }
    await (U.isWin
      ? U.runTask('Download AI model', 'cmd.exe', [
          '/d',
          '/c',
          'ollama',
          'pull',
          'qwen2.5-coder:1.5b-base',
        ])
      : U.runTask('Download AI model', 'ollama', ['pull', 'qwen2.5-coder:1.5b-base']));
    lastCheck = 0;
    await findModel();
  });
  show();
  setTimeout(() => {
    learn();
    findModel();
  }, 4000);
}

module.exports = { activate };

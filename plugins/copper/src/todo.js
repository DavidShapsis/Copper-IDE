'use strict';
// What Copilot or Claude can do for a file, drawn by scripts/todo.js: the list "Left to do" with one change after the other,
// explaining or editing the selected code, and fixing an error. Nothing in the file changes before the user says so.
const vscode = require('vscode');
const path = require('path');
const U = require('./util');
const T = require('./todos');
const M = require('./message');
const Claude = require('./claude');
const Copilot = require('./copilot');
const Accounts = require('./accounts');

const MOST = 120000; // letters
const NAMES = { copilot: 'Copilot', claude: 'Claude' };
/** For each file that was looked at: { text, by, items, reading }. */
const jobs = new Map();
let mark;
let halt = () => {};

const doc = uri => vscode.workspace.openTextDocument(vscode.Uri.parse(uri));
const view = job => ({
  by: job.by,
  who: who(),
  items: job.items.map(({ id, line, text, state }) => ({ id, line, text, state })),
});

/** The assistants that can be used right now. */
const who = () => [
  ...(U.cfg().get('autocomplete.enabled', true) && Copilot.isOn() ? ['copilot'] : []),
  ...(Accounts.claude() && Claude.program() ? ['claude'] : []),
];
const chosen = () => {
  const all = who();
  const last = U.ctx.globalState.get('todo.by');
  return all.includes(last) ? last : all[0];
};

async function ask(by, system, task, input) {
  const cancel = f => {
    halt = f;
  };
  if (by === 'copilot') {
    return Copilot.ask(`${system}\n\n${task}\n\n${input}`, cancel);
  }
  // the smaller model finds things well, the larger one writes better code
  const model = system === T.FIX_RULES ? 'sonnet' : 'haiku';
  return M.askClaude(Claude.program(), { system, task, input, model, seconds: 120, cancel });
}

/** Claude reads the whole file, which is more than a commit message needs. So ask once. */
async function mayClaude() {
  const { globalState } = U.ctx;
  if (globalState.get('todo.claudeOk')) {
    return true;
  }
  const answer = await vscode.window.showInformationMessage(
    'Let Claude read this file?',
    {
      modal: true,
      detail:
        'Claude Code sends the open file to Anthropic when you ask for the list, an explanation or a change. It counts toward the usage of your Claude plan. Files such as .env and keys are never sent. Copper asks this only once.',
    },
    'Allow',
  );
  if (answer === 'Allow') {
    await globalState.update('todo.claudeOk', true);
  }
  return answer === 'Allow';
}

const number = (() => {
  let n = 0;
  return items => items.map(x => ({ ...x, id: ++n, state: '' }));
})();
const itemOf = (job, id) => [...job.items, ...(job.solo ? [job.solo] : [])].find(x => x.id === id);

/** Whether an assistant may see the file. */
function check(d, text) {
  if (!Copilot.allowed(d)) {
    throw new Error('Copper does not send this file to an assistant.');
  }
  if (text.length > MOST) {
    throw new Error('This file is too long for the assistant.');
  }
}

/** One thing outside the list: { kind: 'error' | 'edit' | 'explain', line, end, text, marked, output }. */
async function single(uri, what) {
  const d = await doc(uri);
  const text = d.getText();
  const by = chosen();
  if (!by) {
    throw new Error('Turn on Copilot or sign in to Claude first.');
  }
  check(d, text);
  if (by === 'claude' && !(await mayClaude())) {
    return { refused: true };
  }
  const job = jobs.get(uri) || { text, items: [] };
  jobs.set(uri, job);
  [job.solo] = number([{ ...what, by }]);
  return { by, who: who(), id: job.solo.id };
}

async function explain(uri, id) {
  const d = await doc(uri);
  const item = itemOf(jobs.get(uri), id);
  const answer = await ask(
    item.by,
    T.EXPLAIN_RULES,
    'Explain this part.',
    T.askExplain(path.basename(d.uri.path), d.getText(), item),
  );
  if (!answer.trim()) {
    throw new Error(`${NAMES[item.by]} gave no answer. Try again.`);
  }
  return { text: answer.trim() };
}

/** What is there at once: the last list if the file is still the same, or else what the file itself says. */
async function open(uri, again) {
  const d = await doc(uri);
  const text = d.getText();
  const old = jobs.get(uri);
  const by = chosen();
  if (old && old.text === text && old.by === by && old.done && !again) {
    return { ...view(old), done: true };
  }
  const errors = vscode.languages
    .getDiagnostics(d.uri)
    .filter(x => x.severity === vscode.DiagnosticSeverity.Error)
    .map(x => ({ line: x.range.start.line, message: x.message }));
  const job = { text, by, items: number(T.scan(text, d.languageId, errors)) };
  if (old && old.text === text && old.by === by && old.reading) {
    return view(old); // still at it
  }
  jobs.set(uri, job);
  return view(job);
}

/** The list of the assistant. It takes the place of the quick one. */
async function read(uri) {
  const job = jobs.get(uri);
  const d = await doc(uri);
  check(d, job.text);
  if (!job.text.trim()) {
    return { ...view(job), done: true };
  }
  if (job.by === 'claude' && !(await mayClaude())) {
    return { ...view(job), refused: true };
  }
  job.reading ||= (async () => {
    try {
      const name = path.basename(d.uri.path);
      const answer = await ask(
        job.by,
        T.LIST_RULES,
        'List what is left to do in this file.',
        T.askList(name, job.text, job.items),
      );
      try {
        job.items = number(T.readList(answer, d.lineCount));
      } catch {
        U.log('Left to do, answer:', answer.slice(0, 500));
        throw new Error(`${NAMES[job.by]} gave an answer that Copper could not read. Try again.`);
      }
      job.done = true;
    } finally {
      job.reading = undefined;
    }
  })();
  await job.reading;
  return { ...view(job), done: true };
}

async function editorOf(uri) {
  const d = await doc(uri);
  const shown = vscode.window.visibleTextEditors.find(e => e.document === d);
  return shown || vscode.window.showTextDocument(d, { preview: false });
}

async function go(uri, line) {
  const e = await editorOf(uri);
  const at = new vscode.Position(Math.min(line, e.document.lineCount - 1), 0);
  e.selection = new vscode.Selection(at, at);
  e.revealRange(new vscode.Range(at, at), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
}

const clear = () => {
  for (const e of vscode.window.visibleTextEditors) {
    e.setDecorations(mark, []);
  }
};

/** A change for one item, to look at. */
async function propose(uri, id) {
  const job = jobs.get(uri);
  const item = itemOf(job, id);
  const by = item.by || job.by;
  clear();
  if (!item.kind) {
    await go(uri, item.line);
  }
  const d = await doc(uri);
  const text = d.getText();
  const answer = await ask(
    by,
    T.FIX_RULES,
    'Do this one task in the file.',
    (item.kind ? T.askChange : T.askFix)(path.basename(d.uri.path), text, item),
  );
  let fix;
  try {
    fix = T.readFix(answer, text, item.line);
  } catch (e) {
    U.log('Left to do:', e.message, answer.slice(0, 800));
    throw new Error(`${NAMES[by]} gave a change that does not fit the file. Try again.`);
  }
  if (fix.cannot || !fix.edits.length) {
    return { cannot: fix.cannot || 'This seems to be done already.' };
  }
  job.fix = { id, text, edits: fix.edits };
  const e = await editorOf(uri);
  const places = fix.edits.map(
    x => new vscode.Range(x.line, 0, x.line + Math.max(x.old.length, 1) - 1, 0),
  );
  e.setDecorations(mark, places);
  e.revealRange(places[0], vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  return {
    why: fix.why,
    parts: fix.edits.map(x => ({ line: x.line, rows: T.difference(x) })),
  };
}

/** Writes the change into the file, as one step for Ctrl+Z. The file stays unsaved, like after typing. */
async function apply(uri, id) {
  const job = jobs.get(uri);
  const d = await doc(uri);
  const { fix } = job;
  if (!fix || fix.id !== id || d.getText() !== fix.text) {
    throw new Error('The file changed in the meantime. Try again.');
  }
  const eol = d.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
  const edit = new vscode.WorkspaceEdit();
  for (const { line, old, now } of fix.edits) {
    const last = line + old.length - 1;
    const range = new vscode.Range(line, 0, last, d.lineAt(last).text.length);
    // taking lines away takes their line end too
    const whole = !now.length && last + 1 < d.lineCount;
    edit.replace(d.uri, whole ? new vscode.Range(line, 0, last + 1, 0) : range, now.join(eol));
  }
  clear();
  job.own = true;
  try {
    if (!(await vscode.workspace.applyEdit(edit))) {
      throw new Error('The change could not be written. Try again.');
    }
  } finally {
    job.own = false;
  }
  job.fix = undefined;
  itemOf(job, id).state = 'done';
  job.text = d.getText();
  return view(job);
}

/** Keeps the places of the items right while the file changes. */
function moved(e) {
  const job = jobs.get(e.document.uri.toString());
  if (!job) {
    return;
  }
  for (const c of e.contentChanges) {
    const more = c.text.split('\n').length - 1 - (c.range.end.line - c.range.start.line);
    for (const x of job.solo ? [...job.items, job.solo] : job.items) {
      if (more && x.line > c.range.start.line) {
        x.line = Math.max(c.range.start.line, x.line + more);
      }
    }
  }
}

function activate(ctx) {
  mark = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor('editor.wordHighlightBackground'),
    overviewRulerColor: new vscode.ThemeColor('focusBorder'),
  });
  const act = (name, f) =>
    ctx.subscriptions.push(
      // the drop-down shows what went wrong, so it gets it as an answer
      vscode.commands.registerCommand(`copper.todo.${name}`, (...args) =>
        f(...args).catch(e => {
          U.log('Left to do:', e);
          return { error: e.message };
        }),
      ),
    );
  act('open', open);
  act('read', read);
  act('go', go);
  act('list', async uri => view(jobs.get(uri)));
  act('propose', propose);
  act('apply', apply);
  act('who', async () => ({ by: chosen(), who: who() }));
  act('single', single);
  act('explain', explain);
  act('prefer', async (uri, by) => {
    await ctx.globalState.update('todo.by', by);
    halt();
  });
  act('again', async (uri, board) => {
    const d = await doc(uri);
    await d.save();
    await vscode.commands.executeCommand(board ? 'copper.board.run' : 'copper.run', d.uri);
  });
  act('choose', async (uri, by) => {
    await ctx.globalState.update('todo.by', by);
    halt();
    return open(uri);
  });
  act('stop', async () => {
    halt();
    halt = () => {};
    clear();
  });
  const quickFix = {
    provideCodeActions(d, range, c) {
      const by = chosen();
      const e = c.diagnostics.find(x => x.severity === vscode.DiagnosticSeverity.Error);
      if (!by || !e || !Copilot.allowed(d)) {
        return [];
      }
      const a = new vscode.CodeAction(`Fix with ${NAMES[by]}`, vscode.CodeActionKind.QuickFix);
      const { line } = e.range.start;
      a.command = {
        command: 'copper.todo.error',
        title: a.title,
        arguments: [{ uri: d.uri.toString(), line, output: e.message, text: e.message }],
      };
      return [a];
    },
  };
  ctx.subscriptions.push(
    vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, quickFix, {
      providedCodeActionKinds: [vscode.CodeActionKind.QuickFix],
    }),
    mark,
    vscode.workspace.onDidChangeTextDocument(moved),
    vscode.workspace.onDidCloseTextDocument(d => jobs.delete(d.uri.toString())),
  );
}

/** For the message about an error: the name of the assistant that could fix it, if there is one. */
const helper = () => NAMES[chosen()];

module.exports = { activate, helper };

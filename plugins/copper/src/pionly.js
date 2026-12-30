'use strict';
// Imports that only work on a Raspberry Pi are not mistakes in the code. They leave the problem list and become one quiet note at its end.
const vscode = require('vscode');
const path = require('path');

const U = require('./util');
const N = require('./needs');
const notes = new Map();
let out;
let timer;
const AT = vscode.Uri.from({ scheme: 'copper-pi', path: '/Only on the Raspberry Pi' });
const which = d => {
  const m = /^Import "([\w.]+)" could not be resolved/.exec(d.message || '');
  return m && N.onPi(m[1]) ? m[1] : undefined;
};

/** Called by Theia for every list of problems before it is shown (see scripts/patch-theia.cjs). */
function sift(uri, list) {
  if (!Array.isArray(list) || !/\.(py|pyw|pyi|ipynb)$/i.test(uri.path)) {
    return list;
  }
  const key = uri.toString();
  const pi = [];
  const rest = list.filter(d => {
    const n = which(d);
    if (n) {
      pi.push({ n, d });
    }
    return !n;
  });
  if (pi.length) {
    notes.set(key, { uri, pi });
  } else if (!notes.delete(key)) {
    return rest;
  }
  clearTimeout(timer);
  timer = setTimeout(show, 150);
  return rest;
}

function show() {
  const all = [];
  for (const { uri, pi } of notes.values()) {
    for (const { n, d } of pi) {
      const x = new vscode.Diagnostic(
        d.range,
        `${n} in ${path.basename(uri.path)} only runs on the Pi`,
        vscode.DiagnosticSeverity.Hint,
      );
      x.relatedInformation = [
        new vscode.DiagnosticRelatedInformation(new vscode.Location(uri, d.range), n),
      ];
      all.push(x);
    }
  }
  if (all.length) {
    out.set(AT, all);
  } else {
    out.clear();
  }
}

function activate(ctx) {
  if (process.platform === 'linux' && /^arm/.test(process.arch)) {
    return;
  } // this is a Pi
  out = vscode.languages.createDiagnosticCollection('Raspberry Pi');
  globalThis.copperProblems = (name, uri, list) =>
    name === 'Raspberry Pi' ? list : sift(uri, list);
  ctx.subscriptions.push(out, {
    dispose: () => {
      delete globalThis.copperProblems;
    },
  });
  // Anything else that only exists on the Pi can be marked from the light bulb.
  ctx.subscriptions.push(
    vscode.languages.registerCodeActionsProvider(
      { language: 'python' },
      {
        provideCodeActions: (doc, r, c) =>
          c.diagnostics.flatMap(d => {
            const m = /^Import "([\w.]+)" could not be resolved/.exec(d.message);
            if (!m) {
              return [];
            }
            const n = m[1].split('.')[0];
            const a = new vscode.CodeAction(
              `${n} only runs on the Pi`,
              vscode.CodeActionKind.QuickFix,
            );
            a.diagnostics = [d];
            a.command = { command: 'copper.pi.only', title: a.title, arguments: [n] };
            return [a];
          }),
      },
      { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] },
    ),
  );
  U.command('copper.pi.only', async n => {
    const c = U.cfg();
    const l = c.get('pi.modules', []);
    if (!l.includes(n)) {
      await c.update('pi.modules', [...l, n], vscode.ConfigurationTarget.Global);
    }
    vscode.commands.executeCommand('basedpyright.restartserver').then(undefined, () => {});
  });
}

module.exports = { activate, notes, sift };

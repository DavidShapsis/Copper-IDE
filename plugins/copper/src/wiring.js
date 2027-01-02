'use strict';
// The page "Wiring of main.py" in the pinouts window: keeps it up to date with the open file. What it says comes from wires.js.
const vscode = require('vscode');
const path = require('path');
const U = require('./util');
const { wiring } = require('./wires');

let now; // { doc, wires }
let tell = () => {};
let timer;

const read = doc => {
  const lang =
    doc.languageId === 'python' ? 'python' : /^(c|cpp|arduino)$/.test(doc.languageId) ? 'cpp' : '';
  if (!lang || doc.lineCount > 5000 || doc.uri.scheme === 'git') {
    return undefined;
  }
  const w = wiring(doc.getText(), lang, U.cfg().get('pins.board', ''));
  if (!w) {
    return undefined;
  }
  const mine = U.ctx.workspaceState.get('wiring.boards', {})[doc.uri.toString()];
  return { ...w, board: mine || w.board, fixed: w.sure, file: path.basename(doc.uri.path) };
};

/** Looks at the file in front. A page such as the wiring itself is no file, so then the last one stays. */
function look(show) {
  const e = vscode.window.activeTextEditor;
  const doc = (e && e.document) || (now && !now.doc.isClosed && now.doc);
  const wires = doc && read(doc);
  vscode.commands.executeCommand('setContext', 'copper.wiring', !!wires);
  if (wires) {
    now = { doc, wires };
  } else if (!now || now.doc === doc || now.doc.isClosed) {
    now = undefined;
  }
  tell(now && now.wires, show);
}

async function go(line) {
  if (now) {
    const at = new vscode.Position(Math.min(line, now.doc.lineCount - 1), 0);
    const seen = vscode.window.visibleTextEditors.find(e => e.document === now.doc);
    await vscode.window.showTextDocument(now.doc, {
      viewColumn: seen ? seen.viewColumn : vscode.ViewColumn.One,
      selection: new vscode.Range(at, at),
    });
  }
}

async function choose(board) {
  if (now) {
    const { workspaceState: s } = U.ctx;
    await s.update('wiring.boards', {
      ...s.get('wiring.boards', {}),
      [now.doc.uri.toString()]: board,
    });
    look();
  }
}

function activate(ctx, changed) {
  tell = changed;
  U.command('copper.wiring', () => {
    look(true);
    if (!now) {
      vscode.window.showInformationMessage(
        'This file uses no pins that Copper knows. Open a program for a board or a Raspberry Pi.',
      );
    }
  });
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => look(), 500);
  };
  ctx.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor(soon),
    vscode.workspace.onDidChangeTextDocument(e => {
      const a = vscode.window.activeTextEditor;
      if (e.contentChanges.length && a && e.document === a.document) {
        soon();
      }
    }),
    vscode.workspace.onDidChangeConfiguration(e => e.affectsConfiguration('copper.pins') && look()),
    { dispose: () => clearTimeout(timer) },
  );
  soon();
}

module.exports = { activate, go, choose, current: () => now && now.wires };

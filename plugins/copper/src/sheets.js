'use strict';
// Pinouts, cheat sheets and small calculators.
const vscode = require('vscode');
const fs = require('fs');

const U = require('./util');
const B = require('./boards');
const TEXT = require('./sheets-data');
const Wiring = require('./wiring');
let panel;
let want;
let boards;
const load = () => (boards ||= JSON.parse(fs.readFileSync(U.res('pins.json'), 'utf8')));
/** The pinout for a board or Pi that describes itself with this text. */
const match = text => (load().find(b => new RegExp(b.match).test(text || '')) || {}).id;

const css = U.asset('sheets.css');

const script = U.asset('sheets.js');

function open(id) {
  want = id;
  if (panel) {
    panel.reveal();
    if (id) {
      panel.webview.postMessage({ open: id });
    }
    return;
  }
  panel = vscode.window.createWebviewPanel(
    'copper.sheets',
    'Cheat sheets',
    U.editor() ? vscode.ViewColumn.Beside : vscode.ViewColumn.One,
    { enableScripts: true, retainContextWhenHidden: true },
  );
  panel.iconPath = new vscode.ThemeIcon('book');
  panel.onDidDispose(() => {
    panel = undefined;
    want = undefined;
  });
  const w = panel.webview;
  w.html = U.page('<nav aria-label="Cheat sheets"></nav><main></main>', script, css);
  w.onDidReceiveMessage(async m => {
    if (m.ready) {
      w.postMessage({
        open: want,
        s: {
          boards: load(),
          text: TEXT,
          i2c: JSON.parse(fs.readFileSync(U.res('i2c.json'), 'utf8')),
          wires: Wiring.current(),
        },
      });
    }
    if (m.line !== undefined) {
      await Wiring.go(m.line);
    }
    if (m.board) {
      await Wiring.choose(m.board);
    }
    if (m.copy) {
      await vscode.env.clipboard.writeText(m.copy);
    }
    if (m.insert) {
      const e = U.editor();
      if (!e) {
        await vscode.env.clipboard.writeText(m.insert);
        return vscode.window.showInformationMessage(
          'No file is open, so the code was copied instead.',
        );
      }
      const at = e.selection.active;
      const line = e.document.lineAt(at.line);
      await e.edit(x =>
        x.insert(
          line.isEmptyOrWhitespace ? line.range.start : line.range.end,
          (line.isEmptyOrWhitespace ? '' : '\n') + m.insert + '\n',
        ),
      );
      await vscode.window.showTextDocument(e.document, e.viewColumn);
    }
  });
}

function activate(ctx) {
  Wiring.activate(ctx, (wires, show) => {
    if (show && !panel) {
      open('wiring');
    } else if (panel) {
      if (show) {
        panel.reveal(undefined, true);
      }
      panel.webview.postMessage({ wires, open: show });
    }
  });
  U.command('copper.sheets', id => open(typeof id === 'string' ? id : undefined));
  U.command('copper.sheets.board', async n => {
    let t = (n && n.label) || '';
    const c = n && B.open.get(n.path);
    if (c && !c.board.running) {
      t += ' ' + ((await c.board.info().catch(() => ({}))).machine || '');
    }
    open(match(`${t} ${(n && n.detail) || ''}`) || 'pico');
  });
  U.command('copper.sheets.pi', async n => {
    const m = await vscode.commands.executeCommand('copper.pi.model', n && n.name);
    open(match(m) || 'pi4');
  });
}

module.exports = { activate, match, script };

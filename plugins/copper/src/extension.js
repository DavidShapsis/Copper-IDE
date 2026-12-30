'use strict';
// Starts every part of Copper. A part that fails to start does not stop the others.
const vscode = require('vscode');
const fs = require('fs');
const U = require('./util');
/** Starts JSON support when a JSON file is on screen. Theia keeps settings.json open in the background, which used to start it every time. */
const JSON_PARTS = ['vscode.json-language-features', 'vscode.configuration-editing', 'vscode.npm'];

function json() {
  if (
    vscode.window.visibleTextEditors.some(e => /^(jsonc?|snippets)$/.test(e.document.languageId))
  ) {
    for (const id of JSON_PARTS) {
      const x = vscode.extensions.getExtension(id);
      if (x && !x.isActive) {
        x.activate().then(undefined, e => U.log(id, e));
      }
    }
  }
}

/** Shows the version in the bottom left corner. A click opens the release page. */
function version(ctx) {
  const item = vscode.window.createStatusBarItem(
    'copper.version',
    vscode.StatusBarAlignment.Left,
    100000,
  );
  item.name = 'Copper version';
  item.text = `Copper ${ctx.extension.packageJSON.version}`;
  item.tooltip = 'Show all Copper releases';
  item.command = {
    title: 'Copper releases',
    command: 'vscode.open',
    arguments: [vscode.Uri.parse('https://github.com/DavidShapsis/Copper-IDE/releases')],
  };
  item.show();
  ctx.subscriptions.push(item);
}

exports.activate = ctx => {
  U.init(ctx);
  version(ctx);
  ctx.subscriptions.push(vscode.window.onDidChangeVisibleTextEditors(json));
  json();
  const clangd = U.res('clangd', 'bin', U.exe('clangd'));
  const c = vscode.workspace.getConfiguration('clangd');
  const cur = c.get('path');

  const cpp = () => {
    const e = vscode.extensions.getExtension('llvm-vs-code-extensions.vscode-clangd');
    return e && e.isActive;
  };
  if (
    fs.existsSync(clangd) &&
    (!cur || cur === 'clangd' || (cur !== clangd && !fs.existsSync(cur)))
  ) {
    c.update('path', clangd, vscode.ConfigurationTarget.Global)
      .then(() => cpp() && vscode.commands.executeCommand('clangd.restart'))
      .then(undefined, () => {});
  }
  for (const m of [
    'envs',
    'boards',
    'firmware',
    'cpp',
    'plot',
    'pi',
    'run',
    'viewers',
    'maker',
    'notebook',
    'preview',
    'github',
    'git',
    'format',
    'pionly',
    'style',
    'folder',
    'pincheck',
    'backup',
    'sync',
    'complete',
    'terminal',
    'sheets',
    'samples',
    'home',
  ]) {
    try {
      require('./' + m).activate(ctx);
    } catch (e) {
      U.log(m, 'failed to start:', e);
      vscode.window.showErrorMessage(
        `Part of Copper could not start (${m}). See the Copper output for details.`,
      );
    }
  }
};
exports.deactivate = () => {};

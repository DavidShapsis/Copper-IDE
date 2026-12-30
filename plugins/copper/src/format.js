'use strict';
// Tidies Markdown and YAML with Prettier (MIT), and other web files on request. Loaded the first time it is used.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const U = require('./util');
let lib;
const PARSER = {
  markdown: 'markdown',
  yaml: 'yaml',
  html: 'html',
  css: 'css',
  scss: 'scss',
  less: 'less',
  javascript: 'babel',
  javascriptreact: 'babel',
  typescript: 'typescript',
  typescriptreact: 'typescript',
  json: 'json',
  jsonc: 'json',
};

function rules(file) {
  for (let d = path.dirname(file); ; d = path.dirname(d)) {
    for (const n of ['.prettierrc', '.prettierrc.json']) {
      try {
        return JSON.parse(fs.readFileSync(path.join(d, n), 'utf8'));
      } catch {
        /* look higher */
      }
    }
    if (d === path.dirname(d)) {
      return {};
    }
  }
}

async function tidy(doc, o) {
  lib ||= require('../media/prettier.js');
  const { overrides, plugins, ...r } = doc.uri.scheme === 'file' ? rules(doc.uri.fsPath) : {};
  const old = doc.getText();
  const t = await lib.format(old, {
    tabWidth: o.tabSize,
    useTabs: !o.insertSpaces,
    ...r,
    parser: PARSER[doc.languageId],
    plugins: lib.plugins,
  });
  return t === old
    ? []
    : [vscode.TextEdit.replace(new vscode.Range(doc.positionAt(0), doc.positionAt(old.length)), t)];
}

function activate(ctx) {
  ctx.subscriptions.push(
    vscode.languages.registerDocumentFormattingEditProvider(['markdown', 'yaml'], {
      provideDocumentFormattingEdits: (d, o) =>
        tidy(d, o).catch(e => {
          vscode.window.showWarningMessage(`Could not tidy this file: ${e.message.split('\n')[0]}`);
          return [];
        }),
    }),
  );
  U.command('copper.prettier', async () => {
    const e = U.editor();
    if (!e || !PARSER[e.document.languageId]) {
      throw new Error(
        'Prettier works on HTML, CSS, JavaScript, TypeScript, JSON, Markdown and YAML.',
      );
    }
    const w = new vscode.WorkspaceEdit();
    w.set(
      e.document.uri,
      await tidy(e.document, {
        tabSize: Number(e.options.tabSize) || 2,
        insertSpaces: e.options.insertSpaces !== false,
      }),
    );
    await vscode.workspace.applyEdit(w);
  });
}

module.exports = { activate, tidy };

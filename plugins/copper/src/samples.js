'use strict';
// Ready-made MicroPython scripts for the Pico. Opening one makes a copy, so the original is always there.
const vscode = require('vscode');
const fs = require('fs');
const os = require('os');
const path = require('path');
const U = require('./util');
const DIR = path.join(__dirname, '..', 'samples', 'pico');

/** Title and part from the notes at the top of each script. */
function list() {
  return fs
    .readdirSync(DIR)
    .filter(f => f.endsWith('.py'))
    .sort()
    .map(f => {
      const t = fs.readFileSync(path.join(DIR, f), 'utf8');
      const g = r => (r.exec(t) || [])[1] || '';

      const part = g(/^Part:\s+(.*)/m);
      const only = g(/^Works on:\s+(.*?) only/m);
      return {
        file: f,
        name: f.replace(/^\d+_/, ''),
        title: g(/^"""\r?\n(.*?)\r?$/m),
        part:
          (/^none/.test(part)
            ? 'No parts needed'
            : (part[0] || '').toUpperCase() + part.slice(1).replace(/\. [A-Z].*$|[.,]$/, '')) +
          (only ? `. ${only} only` : ''),
      };
    });
}

async function open(name) {
  const all = list();
  const root = U.folder();
  const dir = root || path.join(os.homedir(), 'Copper examples');

  const s =
    all.find(x => x.name === name) ||
    (await vscode.window.showQuickPick(
      all.map(x => ({ label: x.title, detail: x.part, ...x })),
      {
        placeHolder: `Which example? A copy goes into ${root ? path.basename(root) : dir}`,
        matchOnDetail: true,
      },
    ));
  if (!s) {
    return;
  }
  const to = path.join(dir, s.name);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(to)) {
    fs.writeFileSync(to, fs.readFileSync(path.join(DIR, s.file)));
  } else if (!fs.readFileSync(to).equals(fs.readFileSync(path.join(DIR, s.file)))) {
    vscode.window.setStatusBarMessage(`Opened your own ${s.name}`, 5000);
  }
  await vscode.window.showTextDocument(
    await vscode.workspace.openTextDocument(vscode.Uri.file(to)),
    { preview: false },
  );
}

module.exports = {
  activate: () => U.command('copper.samples', n => open(typeof n === 'string' ? n : undefined)),
  list,
};

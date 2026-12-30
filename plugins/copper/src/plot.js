'use strict';
// Live plots of numbers a board prints.
const vscode = require('vscode');
const U = require('./util');
const B = require('./boards');

/** Reads "t:21.5, h:40", "21.5, 40" or "21.5 40" as named values. Returns null for ordinary text. */
function parse(line) {
  const s = line.trim();
  if (!s || s.length > 400) {
    return null;
  }
  const out = {};
  const num = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][-+]?\\d+)?';

  const named = [
    ...s.matchAll(new RegExp(`([A-Za-z_][\\w .%/-]*?)\\s*[:=]\\s*(${num})(?![\\w.])`, 'g')),
  ];
  if (named.length) {
    for (const m of named) {
      out[m[1].trim()] = +m[2];
    }
    return out;
  }
  const parts = s
    .replace(/^[([]|[)\]]$/g, '')
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (!parts.length || !parts.every(p => new RegExp(`^${num}$`).test(p))) {
    return null;
  }
  parts.forEach((p, i) => {
    out['value ' + (i + 1)] = +p;
  });
  return out;
}

const script = U.asset('plot.js');

async function open(node) {
  const port = await B.pickPort(node);
  if (!port) {
    return;
  }
  const { board } = await B.connect(port);
  const p = vscode.window.createWebviewPanel(
    'copper.plot',
    `Plot ${port}`,
    { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
    { enableScripts: true, retainContextWhenHidden: true },
  );
  p.webview.html = U.page(
    '<div class="row"><button class="quiet" id="pause">Pause</button><button class="quiet" id="clear">Clear</button><button class="quiet" id="save">Save CSV</button><select id="span" style="width:auto" aria-label="Time shown"><option value="10">10 seconds</option><option value="30" selected>30 seconds</option><option value="120">2 minutes</option><option value="600">10 minutes</option></select></div><div id="leg" style="margin:10px 0"></div><canvas></canvas>',
    script,
    'body{height:100vh;display:flex;flex-direction:column}canvas{flex:1;min-height:0;width:100%}',
  );
  let text = '';
  let batch = [];
  const t0 = Date.now();
  const take = d => {
    text += Buffer.from(d).toString('latin1');
    const l = text.split(/\r?\n/);
    text = l.pop().slice(-1000);
    for (const x of l) {
      const v = parse(x);
      if (v) {
        batch.push([Date.now() - t0, v]);
      }
    }
  };

  const timer = setInterval(() => {
    if (batch.length) {
      p.webview.postMessage(batch);
      batch = [];
    }
  }, 50);
  board.on('data', take);
  board.on('tap', take);
  p.onDidDispose(() => {
    clearInterval(timer);
    board.off('data', take);
    board.off('tap', take);
  });
  p.webview.onDidReceiveMessage(async m => {
    const u = await vscode.window.showSaveDialog({ filters: { CSV: ['csv'] } });
    if (u) {
      await vscode.workspace.fs.writeFile(
        u,
        Buffer.from(
          'ms,name,value\n' +
            m.csv
              .sort((a, b) => a[0] - b[0])
              .map(r => `${r[0]},"${r[1]}",${r[2]}`)
              .join('\n'),
        ),
      );
    }
  });
}

module.exports = { activate: () => U.command('copper.board.plot', open), parse };

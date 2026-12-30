'use strict';
// Live preview for web pages. A small server on this computer shows the page next to the code and refreshes it while you type.
const vscode = require('vscode');
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const U = require('./util');
const TYPE = {
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  json: 'application/json',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  ico: 'image/x-icon',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  txt: 'text/plain',
  xml: 'text/xml',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
  wasm: 'application/wasm',
};

const LIVE =
  '<script>new EventSource("/__copper").onmessage=e=>{if(e.data==="css"){for(const l of document.querySelectorAll("link[rel=stylesheet]")){const u=new URL(l.href);if(u.host===location.host){u.searchParams.set("t",Date.now());l.href=u}}}else location.reload()}</script>';
let site;
let panel;
const open = file =>
  vscode.workspace.textDocuments.find(
    d => d.uri.scheme === 'file' && path.normalize(d.uri.fsPath) === path.normalize(file),
  );

/** Serves one folder on 127.0.0.1. Open files are shown as they are in the editor, saved or not. */
function serve(root) {
  return new Promise((ok, no) => {
    const clients = new Set();
    const real = fs.realpathSync(root);
    const srv = http.createServer((q, s) => {
      const bad = (c, t) => {
        s.writeHead(c, { 'Content-Type': 'text/plain; charset=utf-8' });
        s.end(t);
      };
      const port = srv.address().port;
      if (
        ![`127.0.0.1:${port}`, `localhost:${port}`].includes(q.headers.host) ||
        !/^(GET|HEAD)$/.test(q.method)
      ) {
        return bad(403, 'Not allowed');
      }
      if (q.url === '/__copper') {
        s.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        s.write(':\n\n');
        clients.add(s);
        q.on('close', () => clients.delete(s));
        return;
      }
      let f;
      try {
        f = path.join(real, decodeURIComponent(q.url.split(/[?#]/)[0]));
        if (fs.existsSync(f) && fs.statSync(f).isDirectory()) {
          f = path.join(f, 'index.html');
        }
        if (!fs.existsSync(f)) {
          return bad(404, `There is no ${path.relative(real, f)} in this folder.`);
        }
        f = fs.realpathSync(f);
      } catch {
        return bad(400, 'Bad address');
      }
      if (
        (f !== real && !f.startsWith(real + path.sep)) ||
        path
          .relative(real, f)
          .split(path.sep)
          .some(x => x.startsWith('.'))
      ) {
        return bad(403, 'Outside this folder');
      }
      const x = path.extname(f).slice(1).toLowerCase();
      const type = TYPE[x] || 'application/octet-stream';
      const head = {
        'Content-Type': /^text|json|javascript|svg|xml/.test(type)
          ? type + '; charset=utf-8'
          : type,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      };
      const d = open(f);
      if (type === 'text/html') {
        let t = d ? d.getText() : fs.readFileSync(f, 'utf8');
        t = /<\/body>/i.test(t)
          ? t.replace(/<\/body>(?![\s\S]*<\/body>)/i, m => LIVE + m)
          : t + LIVE;
        s.writeHead(200, head);
        return s.end(q.method === 'HEAD' ? '' : t);
      }
      if (d && d.isDirty) {
        s.writeHead(200, head);
        return s.end(d.getText());
      }
      const size = fs.statSync(f).size;
      const r = /^bytes=(\d*)-(\d*)$/.exec(q.headers.range || '');
      if (r && size) {
        const a = r[1] ? +r[1] : size - +r[2];
        const b = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
        if (a > b) {
          s.writeHead(416);
          return s.end();
        }
        s.writeHead(206, {
          ...head,
          'Content-Range': `bytes ${a}-${b}/${size}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': b - a + 1,
        });
        return fs.createReadStream(f, { start: a, end: b }).pipe(s);
      }
      s.writeHead(200, { ...head, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
      if (q.method === 'HEAD') {
        return s.end();
      }
      fs.createReadStream(f)
        .on('error', () => s.destroy())
        .pipe(s);
    });
    srv.on('error', no);
    srv.listen(0, '127.0.0.1', () =>
      ok({
        root: real,
        port: srv.address().port,
        tell: m => {
          for (const c of clients) {
            c.write(`data: ${m}\n\n`);
          }
        },
        stop: () => {
          for (const c of clients) {
            c.end();
          }
          srv.close();
          srv.closeAllConnections();
        },
      }),
    );
  });
}

const inside = (root, f) => f === root || f.startsWith(root + path.sep);

async function show(uri) {
  const e = U.editor();
  const file = (uri && uri.scheme === 'file' ? uri : e && e.document.uri).fsPath;
  if (!/\.(html?|css|svg)$/i.test(file)) {
    throw new Error('Open an HTML file first.');
  }
  const real = fs.realpathSync(file);
  const f = U.folder();
  const root = f && inside(fs.realpathSync(f), real) ? fs.realpathSync(f) : path.dirname(real);
  if (!site || site.root !== root) {
    if (site) {
      site.stop();
    }
    site = await serve(root);
  }
  let rel = path.relative(root, real).split(path.sep).map(encodeURIComponent).join('/');
  if (/\.css$/i.test(rel)) {
    const n = ['index.html', path.posix.join(path.posix.dirname(rel), 'index.html')].find(x =>
      fs.existsSync(path.join(root, x)),
    );
    if (!n) {
      throw new Error('There is no index.html to show this style on. Open the HTML file instead.');
    }
    rel = n;
  }
  const url = `http://127.0.0.1:${site.port}/${rel}`;
  if (/\{%|\{\{/.test(fs.readFileSync(path.join(root, decodeURIComponent(rel)), 'utf8'))) {
    vscode.window.showInformationMessage(
      'This page has Jinja tags, which only your app can fill in. Run the app, then type its address in the preview, for example localhost:5000.',
    );
  }
  if (!panel) {
    const n = crypto.randomBytes(16).toString('base64');
    panel = vscode.window.createWebviewPanel(
      'copper.preview',
      'Preview',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      { enableScripts: true, retainContextWhenHidden: true },
    );
    panel.iconPath = new vscode.ThemeIcon('preview');
    panel.onDidDispose(() => {
      panel = undefined;
      if (site) {
        site.stop();
        site = undefined;
      }
    });
    panel.webview.html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src http://127.0.0.1:* http://localhost:*; style-src 'unsafe-inline'; script-src 'nonce-${n}'"><style>${U.CSS}html,body{height:100%}body{padding:0;display:grid;grid-template-rows:auto minmax(0,1fr);overflow:hidden}form{display:flex;gap:6px;padding:6px 10px;align-items:center}form input{flex:1;min-width:0}#w{overflow:auto;display:flex;justify-content:center;background:#fff}iframe{border:0;width:100%;height:100%;background:#fff;flex:none}select{width:auto}</style></head><body><form><button type="button" class="quiet" id="r">Reload</button><input id="u" aria-label="Address" spellcheck="false"><select id="s" aria-label="Screen size"><option value="100%">Full</option><option value="768px">Tablet</option><option value="390px">Phone</option></select><button type="button" class="quiet" id="b">Open in browser</button></form><div id="w"><iframe id="f"></iframe></div><script nonce="${n}">const vs=acquireVsCodeApi(),q=i=>document.getElementById(i),go=u=>{if(!/^https?:/i.test(u))u='http://'+u;let x;try{x=new URL(u)}catch{return}if(!/^(127\\.0\\.0\\.1|localhost)$/.test(x.hostname))return vs.postMessage({out:x.href});q('u').value=x.href;q('f').src=x.href;vs.setState({u:x.href})};document.querySelector('form').onsubmit=e=>{e.preventDefault();go(q('u').value.trim())};q('r').onclick=()=>go(q('u').value);q('b').onclick=()=>vs.postMessage({out:q('u').value});q('s').onchange=e=>{q('f').style.width=e.target.value};q('f').onload=()=>vs.postMessage({loaded:q('f').src});addEventListener('message',({data})=>{if(data&&data.url)go(data.url)});vs.postMessage({ready:1})</script></body></html>`;
    panel.webview.onDidReceiveMessage(m => {
      if (m.ready) {
        panel.webview.postMessage({ url: panel.url });
      }
      if (m.loaded) {
        module.exports.last = { at: Date.now(), url: m.loaded };
      }
      if (m.out && /^https?:\/\//i.test(m.out)) {
        vscode.env.openExternal(vscode.Uri.parse(m.out));
      }
    });
  } else {
    panel.reveal(undefined, true);
    panel.webview.postMessage({ url });
  }
  panel.url = url;
}

function activate(ctx) {
  U.command('copper.preview', show);
  let t;
  let what;
  const changed = f => {
    if (!site || (!inside(site.root, f) && !inside(site.root, path.normalize(f)))) {
      return;
    }
    if (/(^|[\\/])(\.|node_modules)/.test(path.relative(site.root, f))) {
      return;
    }
    const css = /\.css$/i.test(f);
    if (!css && !TYPE[path.extname(f).slice(1).toLowerCase()]) {
      return;
    }
    what = css && what !== 'all' ? 'css' : 'all';
    clearTimeout(t);
    t = setTimeout(() => {
      if (site) {
        site.tell(what);
      }
      what = undefined;
    }, 350);
  };
  ctx.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(
      e =>
        e.contentChanges.length &&
        e.document.uri.scheme === 'file' &&
        changed(e.document.uri.fsPath),
    ),
    vscode.workspace.onDidSaveTextDocument(d => d.uri.scheme === 'file' && changed(d.uri.fsPath)),
    { dispose: () => site && site.stop() },
  );
}

module.exports = { activate, serve, last: undefined };

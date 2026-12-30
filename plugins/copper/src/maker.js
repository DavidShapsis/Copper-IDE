'use strict';
// Viewers for 3D models, G-code and circuit boards. Each file gets its own tab that loads what it needs. Closing the tab frees the memory.
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const U = require('./util');
const KIND = {
  stl: 'stl',
  obj: 'obj',
  ply: 'ply',
  '3mf': '3mf',
  step: 'step',
  stp: 'step',
  iges: 'iges',
  igs: 'iges',
  brep: 'brep',
  gcode: 'gcode',
  gco: 'gcode',
  nc: 'gcode',
  ngc: 'gcode',
  tap: 'gcode',
};

const BOARD =
  /\.(gbr|ger|gtl|gbl|gts|gbs|gto|gbo|gtp|gbp|gko|gm1|gml|g[1-9]|gp[1-9]|drl|drd|xln|exc|pho|cmp|sol|stc|sts|plc|pls|crc|crs)$/i;
const ext = u => path.extname(u.path).slice(1).toLowerCase();
const bytes = b => Buffer.from(b);
const css = U.asset('maker.css');
const BODY3D =
  '<div id="bar"><div id="tools" hidden><button class="quiet" data-look="iso">Fit</button><button class="quiet" data-look="top">Top</button><button class="quiet" data-look="front">Front</button><button class="quiet" data-look="right">Right</button><button class="quiet" id="edges" aria-pressed="false">Edges</button><button class="quiet" id="measure" aria-pressed="false" title="Measure (M)">Measure</button></div><button class="quiet" id="text">Open as text</button><div id="facts"></div></div><div id="stage"><canvas id="view"></canvas><div id="tag" hidden></div><div id="panel" hidden></div><div id="layers" hidden><input type="range" id="from" min="1" value="1" aria-label="First layer"><input type="range" id="to" min="1" value="1" aria-label="Last layer"></div><div id="at"></div><div id="note">Loading…</div></div><div id="side" hidden></div>';

const BODYPCB =
  '<div id="bar"><div id="tools" hidden><button class="quiet" id="fit">Fit</button><button class="quiet" id="measure" aria-pressed="false" title="Measure (M)">Measure</button><button class="quiet" data-tab="layers">Layers</button><div id="boards" hidden><button class="quiet" data-tab="top">Board top</button><button class="quiet" data-tab="bottom">Board bottom</button></div></div><button class="quiet" id="text">Open as text</button><div id="facts"></div></div><div id="stage"><div id="art"></div><svg id="rule" hidden></svg><div id="tag" hidden></div><div id="panel" hidden></div><div id="note">Loading…</div></div><div id="side" hidden></div>';
const media = n => vscode.Uri.file(path.join(U.ctx.extensionPath, 'media', 'maker', n));
/** Fills a tab. `send` posts the files once the page is ready. */
const inbox = new WeakMap();

function fill(panel, body, script, info, roots, send, uri, extra = {}) {
  const w = panel.webview;
  const n = crypto.randomBytes(16).toString('base64');
  const src = w.cspSource;
  w.options = {
    enableScripts: true,
    localResourceRoots: [
      vscode.Uri.file(path.join(U.ctx.extensionPath, 'media', 'maker')),
      ...roots,
    ],
  };
  inbox.get(panel)?.dispose();
  inbox.set(
    panel,
    w.onDidReceiveMessage(async m => {
      try {
        if (extra.on && (await extra.on(m))) {
          return;
        }
        if (m.t === 'ready') {
          await send(w);
        }
        if (m.t === 'text') {
          await asText(uri);
        }
        if (m.t === 'failed') {
          U.log('Viewer:', m.m);
        }
        if (m.t === 'shown') {
          last = { at: Date.now(), ...m, uri: String(uri || '') };
        }
      } catch (e) {
        U.log(e);
        vscode.window.showErrorMessage(e.message);
      }
    }),
  );
  // The STEP reader builds small functions while it starts, so only its tabs may do that.
  w.html = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: ${src}; connect-src ${src} blob: data:; style-src 'unsafe-inline'; worker-src blob:; script-src 'nonce-${n}' 'wasm-unsafe-eval'${/^(step|iges|brep)$/.test(info.kind) ? " 'unsafe-eval'" : ''} blob:"><style>${U.CSS}${css}${extra.css || ''}</style></head><body${extra.head ? ' class="pop"' : ''}>${extra.head || ''}${body}<script nonce="${n}">const vs=acquireVsCodeApi();const E=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');const INFO=${JSON.stringify({ ...info, occt: String(w.asWebviewUri(media('occt.js'))) }).replace(/</g, '\\u003c')};${extra.script || ''}</script>${script ? `<script nonce="${n}" src="${w.asWebviewUri(media(script))}"></script>` : ''}</body></html>`;
}

let last;
const asText = u => vscode.commands.executeCommand('vscode.openWith', u, 'editor-preview-widget');

class Model {
  openCustomDocument(uri) {
    return { uri, dispose() {} };
  }
  resolveCustomEditor(doc, panel) {
    const send = async w => {
      const s = await vscode.workspace.fs.stat(doc.uri);
      w.postMessage({ t: 'file', url: `${w.asWebviewUri(doc.uri)}?v=${s.mtime}`, size: s.size });
    };
    fill(
      panel,
      BODY3D,
      'three-d.js',
      { kind: KIND[ext(doc.uri)] || 'stl' },
      [vscode.Uri.joinPath(doc.uri, '..')],
      send,
      doc.uri,
    );
    refresh(doc.uri, panel, send);
  }
}

/** Shows the new version when the file is saved again, for example by a slicer or a CAD program. */
function watch(uri, changed) {
  let t;
  const w = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(
      vscode.Uri.joinPath(uri, '..'),
      path.basename(uri.path).replace(/[[\]{}*?]/g, '?'),
    ),
  );

  const again = () => {
    clearTimeout(t);
    t = setTimeout(() => Promise.resolve(changed()).catch(e => U.log(e)), 700);
  };
  w.onDidChange(again);
  w.onDidCreate(again);
  return () => {
    clearTimeout(t);
    w.dispose();
  };
}

const refresh = (uri, panel, send) => {
  const stop = watch(uri, () => send(panel.webview));
  panel.onDidDispose(stop);
};

const looksRight = f => {
  try {
    const fd = fs.openSync(f, 'r');
    const b = Buffer.alloc(4096);
    const n = fs.readSync(fd, b, 0, 4096, 0);
    fs.closeSync(fd);
    const s = b.toString('latin1', 0, n);
    return (
      !s.includes('\0') &&
      (/\.txt$/i.test(f) ? /^\s*M48/m.test(s) : /%FS|%MO|%ADD|G04|M48|^%\s*$/m.test(s))
    );
  } catch {
    return false;
  }
};

/** All board files in a folder, two levels deep, because some programs put drill files in their own folder. */
function boardFiles(dir, depth = 2) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (depth > 0 && !/^(\.|node_modules)/.test(e.name)) {
        out.push(...boardFiles(f, depth - 1));
      }
    } else if ((BOARD.test(e.name) || /\.txt$/i.test(e.name)) && looksRight(f)) {
      out.push(f);
    }
    if (out.length > 60) {
      break;
    }
  }
  return out;
}

const around = file => {
  const dir = path.dirname(file);
  const up = path.dirname(dir);
  const list = fs
    .readdirSync(dir)
    .map(n => path.join(dir, n))
    .filter(f => (BOARD.test(f) || /\.txt$/i.test(f)) && looksRight(f));
  if (/gerber/i.test(path.basename(dir))) {
    for (const e of fs.readdirSync(up, { withFileTypes: true })) {
      if (e.isDirectory() && /drill/i.test(e.name)) {
        list.push(...boardFiles(path.join(up, e.name), 0));
      }
    }
  }
  if (!list.includes(file)) {
    list.unshift(file);
  }
  return list.slice(0, 60);
};

class Board {
  openCustomDocument(uri) {
    return { uri, dispose() {} };
  }
  resolveCustomEditor(doc, panel) {
    const file = doc.uri.fsPath;
    const files = around(file);
    const send = async w => w.postMessage(pack(w, around(file), path.basename(file)));
    fill(panel, BODYPCB, 'pcb.js', { one: true }, roots(files), send, doc.uri);
    refresh(doc.uri, panel, send);
  }
}

const roots = files => [...new Set(files.map(f => path.dirname(f)))].map(d => vscode.Uri.file(d));
const pack = (w, files, open) => {
  const seen = new Set();
  const names = files.map(f => {
    let n = path.basename(f);
    if (seen.has(n)) {
      n = `${path.basename(path.dirname(f))}/${n}`;
    }
    seen.add(n);
    return n;
  });
  return {
    t: 'layers',
    open,
    files: files.map((f, i) => ({
      name: names[i],
      url: `${w.asWebviewUri(vscode.Uri.file(f))}?v=${fs.statSync(f).mtimeMs}`,
    })),
  };
};

/** The board files in a folder or zip. A zip is unpacked to a temporary folder, which `clean` removes. */
function gather(uri) {
  let dir = uri.fsPath;
  let temp;
  const name = path.basename(dir);
  const clean = () => temp && fs.rmSync(temp, { recursive: true, force: true });
  try {
    if (fs.statSync(dir).isFile()) {
      if (!/\.zip$/i.test(dir)) {
        dir = path.dirname(dir);
      } else {
        const z = require('./viewers').unzip(fs.readFileSync(dir));
        temp = fs.mkdtempSync(path.join(os.tmpdir(), 'copper-board-'));
        let total = 0;
        for (const f of z) {
          const b = path.basename(f.name.replace(/\\/g, '/'));
          if (!BOARD.test(b) && !/\.txt$/i.test(b)) {
            continue;
          }
          const d = f.data();
          if ((total += d.length) > 2e8) {
            break;
          }
          fs.writeFileSync(path.join(temp, b), d);
        }
        dir = temp;
      }
    }
    const files = boardFiles(dir);
    if (!files.length) {
      throw new Error(`There are no Gerber files in ${name}.`);
    }
    return { files, clean, name };
  } catch (e) {
    clean();
    throw e;
  }
}

/** Shows a whole board in a tab. */
function board(uri) {
  const { files, clean, name } = gather(uri);
  const p = vscode.window.createWebviewPanel('copper.board.view', name, vscode.ViewColumn.Active, {
    enableScripts: true,
  });
  p.iconPath = new vscode.ThemeIcon('circuit-board');
  p.onDidDispose(clean);
  fill(p, BODYPCB, 'pcb.js', { one: false }, roots(files), async w => {
    w.postMessage(pack(w, files));
  });
}

// The floating viewer: its own window with a file type and any file from the computer, separate from the open folder.
const BOARDS = [
  'zip',
  'gbr',
  'ger',
  'gtl',
  'gbl',
  'gts',
  'gbs',
  'gto',
  'gbo',
  'gtp',
  'gbp',
  'gko',
  'gm1',
  'gml',
  'drl',
  'drd',
  'xln',
  'exc',
  'pho',
  'cmp',
  'sol',
];

const TYPES = [
  ['any', 'Any type', [...Object.keys(KIND), ...BOARDS]],
  ['stl', 'STL', ['stl']],
  ['step', 'STEP and IGES', ['step', 'stp', 'iges', 'igs', 'brep']],
  ['3mf', '3MF', ['3mf']],
  ['obj', 'OBJ and PLY', ['obj', 'ply']],
  ['gcode', 'G-code', Object.keys(KIND).filter(k => KIND[k] === 'gcode')],
  ['gerber', 'Gerber (circuit board)', BOARDS],
];
const popCss = `body.pop{grid-template-rows:auto auto minmax(0,1fr)}#pick{grid-column:1/3;display:flex;gap:8px;align-items:center;padding:4px 12px 6px;flex-wrap:wrap;border-bottom:1px solid var(--line)}#pick select{width:auto}#pick #name{margin-left:4px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;flex:1}#drop{grid-column:1/3;margin:14px;border:2px dashed var(--line);border-radius:14px;display:grid;place-items:center;text-align:center}body.over #drop,body.over #stage{outline:2px solid var(--accent);outline-offset:-2px}`;
const popScript = U.asset('maker-popup.js');

class Floating {
  type = 'any';
  open() {
    if (this.panel) {
      return this.panel.reveal();
    }
    const p = (this.panel = vscode.window.createWebviewPanel(
      'copper.popup.float.viewer',
      'Manufacturing viewer',
      vscode.ViewColumn.Active,
      { enableScripts: true, retainContextWhenHidden: true },
    ));
    p.onDidDispose(() => {
      this.tidy();
      if (this.panel === p) {
        this.panel = undefined;
      }
    });
    this.page('');
  }
  tidy() {
    for (const f of this.undo || []) {
      try {
        f();
      } catch (e) {
        U.log(e);
      }
    }
    this.undo = [];
  }
  /** The top row, with a viewer or the empty page below it. */
  page(name, v) {
    const head = `<div id="pick"><label for="type" style="margin:0">File type</label><select id="type">${TYPES.map(([id, l]) => `<option value="${id}"${id === this.type ? ' selected' : ''}>${l}</option>`).join('')}</select><button id="open">Open file</button><button class="quiet" id="folder"${this.type === 'gerber' ? '' : ' hidden'}>Open folder</button><span id="name" class="dim">${U.esc(name)}</span></div>`;
    const extra = { css: popCss, head, script: popScript, on: m => this.on(m) };
    const none =
      '<div id="drop"><div><h1>Open a file to look at it</h1><p class="dim">Choose <b>Open file</b>, or drop a file here. It does not have to be in your project.</p></div></div>';
    this.panel.title = name ? `Viewer: ${name}` : 'Manufacturing viewer';
    if (v) {
      fill(
        this.panel,
        v.temp
          ? v.body.replace(
              /<button class="quiet" id="text">.*?<\/button>/,
              '<button id="text" hidden></button>',
            )
          : v.body,
        v.script,
        { ...v.info, pop: true, kinds: Object.keys(KIND) },
        v.roots,
        v.send,
        v.uri,
        extra,
      );
    } else {
      fill(
        this.panel,
        none,
        '',
        { pop: true, kinds: Object.keys(KIND) },
        [],
        async () => {},
        undefined,
        { ...extra, css: popCss + 'body.pop{grid-template-rows:auto minmax(0,1fr)}' },
      );
    }
  }
  async on(m) {
    if (m.t === 'type') {
      this.type = m.type;
      return true;
    }
    if (m.t === 'big') {
      vscode.window.showWarningMessage(
        'Board files over 200 MB cannot be dropped. Use Open file instead.',
      );
      return true;
    }
    if (m.t === 'open') {
      const ty = TYPES.find(x => x[0] === m.type) || TYPES[0];
      const u = await pick(ty[0] === 'any' ? 'Open a file' : `Open ${ty[1]}`, {
        [ty[1]]: ty[2].flatMap(x => (process.platform === 'linux' ? [x, x.toUpperCase()] : [x])),
      });
      if (u) {
        this.show(u);
      }
      return true;
    }
    if (m.t === 'folder') {
      const u = await pick('Folder with Gerber files', undefined, true);
      if (u) {
        this.show(u);
      }
      return true;
    }
    if (m.t === 'local') {
      const kind = KIND[path.extname(m.name).slice(1).toLowerCase()];
      if (!kind) {
        return true;
      }
      this.tidy();
      this.page(path.basename(m.name), {
        body: BODY3D,
        script: 'three-d.js',
        info: { kind, local: true },
        roots: [],
        send: async () => {},
        temp: true,
      });
      return true;
    } // a dropped model stays inside the window, so large files are quick
    if (m.t === 'drop') {
      const d = fs.mkdtempSync(path.join(os.tmpdir(), 'copper-view-'));
      const gone = () => fs.rmSync(d, { recursive: true, force: true });
      try {
        const names = m.files.map(f => {
          const n =
            path.basename(String(f.name).replace(/\\/g, '/')).replace(/[<>:"|?*]/g, '_') || 'file';
          fs.writeFileSync(path.join(d, n), Buffer.from(f.data, 'base64'));
          return n;
        });
        this.show(vscode.Uri.file(names.length > 1 ? d : path.join(d, names[0])), {
          temp: gone,
          name: names.length > 1 ? `${names.length} files` : names[0],
        });
      } catch (e) {
        gone();
        this.page('');
        throw e;
      }
      return true;
    }
  }
  /** Shows a file, a zip or a folder. When it cannot be shown, what was open stays. */
  show(uri, o = {}) {
    if (!this.panel) {
      this.open();
    }
    const p = uri.fsPath;
    const x = ext(uri);
    const name = o.name || path.basename(p);
    const dir = fs.statSync(p).isDirectory();
    const kind = KIND[x];
    let v;
    let undo = o.temp ? [o.temp] : [];
    if (!dir && kind) {
      const send = async w => {
        const s = fs.statSync(p);
        w.postMessage({ t: 'file', url: `${w.asWebviewUri(uri)}?v=${s.mtimeMs}`, size: s.size });
      };
      v = {
        body: BODY3D,
        script: 'three-d.js',
        info: { kind },
        roots: [vscode.Uri.file(path.dirname(p))],
        send,
      };
    } else {
      let files;
      let open;
      if (!dir && x !== 'zip') {
        if ((!BOARD.test(p) && !/\.txt$/i.test(p)) || !looksRight(p)) {
          throw new Error(`${name} is not a type this viewer can show.`);
        }
        files = around(p);
        open = path.basename(p);
      } else {
        const g = gather(uri);
        files = g.files;
        undo.push(g.clean);
      }
      v = {
        body: BODYPCB,
        script: 'pcb.js',
        info: { one: !!open },
        roots: roots(files),
        send: async w => w.postMessage(pack(w, files, open)),
      };
    }
    this.tidy();
    this.undo = undo;
    if (!dir && !o.temp && x !== 'zip') {
      this.undo.push(watch(uri, () => v.send(this.panel.webview)));
    }
    this.page(name, { ...v, uri, temp: !!o.temp || dir || x === 'zip' });
  }
}

const pick = async (title, filters, folder) =>
  ((await vscode.window.showOpenDialog({
    title,
    openLabel: 'Open',
    canSelectFolders: !!folder,
    canSelectFiles: !folder,
    filters,
  })) || [])[0];
const floating = new Floating();

function activate(ctx) {
  const o = { webviewOptions: { retainContextWhenHidden: false } };
  ctx.subscriptions.push(
    vscode.window.registerCustomEditorProvider('copper.model', new Model(), o),
    vscode.window.registerCustomEditorProvider('copper.gerber', new Board(), o),
  );
  U.command('copper.maker', () => floating.open());
  U.command('copper.maker.board', async u => {
    const x = u && u.fsPath ? u : await pick('Folder with Gerber files', undefined, true);
    if (x) {
      board(x);
    }
  });
  U.command('copper.maker.text', u => u && asText(u));
}

module.exports = { activate, floating, board, boardFiles, around, shown: () => last };

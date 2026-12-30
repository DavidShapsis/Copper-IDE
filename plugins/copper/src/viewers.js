'use strict';
// Table and raw views for CSV and Excel files.
const vscode = require('vscode');
const zlib = require('zlib');
const path = require('path');
const U = require('./util');

function csv(text, sep) {
  if (!sep) {
    const l = text.split(/\r?\n/, 1)[0];
    sep = ['\t', ';', '|', ',']
      .map(c => [l.split(c).length, c])
      .sort((a, b) => b[0] - a[0] || (b[1] === ',') - (a[1] === ','))[0][1];
  }
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          q = false;
        }
      } else {
        cell += c;
      }
    } else if (c === '"' && !cell) {
      q = true;
    } else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') {
        i++;
      }
      row.push(cell);
      cell = '';
      if (row.length > 1 || row[0]) {
        rows.push(row);
      }
      row = [];
    } else {
      cell += c;
    }
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

const half = h => {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 31;
  const f = h & 1023;
  return e === 0
    ? s * f * 2 ** -24
    : e === 31
      ? f
        ? NaN
        : s * Infinity
      : s * (1 + f / 1024) * 2 ** (e - 15);
};

/** Reads a .npy file. Large arrays are cut to the first `limit` values. */
function npy(b, limit = 500000) {
  if (b.toString('latin1', 0, 6) !== '\x93NUMPY') {
    throw new Error('This is not a NumPy file.');
  }
  const v = b[6];
  const hl = v === 1 ? b.readUInt16LE(8) : b.readUInt32LE(8);
  const st = v === 1 ? 10 : 12;
  const h = b.toString('latin1', st, st + hl);

  const descr = (/'descr':\s*'([^']+)'/.exec(h) || [])[1];
  const fortran = /'fortran_order':\s*True/.test(h);
  const shape = (/'shape':\s*\(([^)]*)\)/.exec(h) || [, ''])[1]
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
    .map(Number);
  if (!descr) {
    throw new Error('Structured arrays cannot be shown.');
  }
  const m = /^([<>|=])([a-zA-Z?])(\d+)$/.exec(descr);
  if (!m) {
    throw new Error(`Arrays of type ${descr} cannot be shown.`);
  }
  const be = m[1] === '>';
  const n = +m[3];
  const k = m[2] + n;
  const o = st + hl;
  const E = be ? 'BE' : 'LE';

  const get = {
    b1: i => (b[i] ? 'True' : 'False'),
    u1: i => b[i],
    i1: i => b.readInt8(i),
    u2: i => b['readUInt16' + E](i),
    i2: i => b['readInt16' + E](i),
    u4: i => b['readUInt32' + E](i),
    i4: i => b['readInt32' + E](i),
    u8: i => String(b['readBigUInt64' + E](i)),
    i8: i => String(b['readBigInt64' + E](i)),
    f2: i => half(b['readUInt16' + E](i)),
    f4: i => +b['readFloat' + E](i).toPrecision(7),
    f8: i => b['readDouble' + E](i),
  }[k];

  const total = shape.reduce((a, x) => a * x, 1);
  const size = m[2] === 'U' ? n * 4 : n;
  const read =
    get ||
    (m[2] === 'U'
      ? i => {
          let s = '';
          for (let j = 0; j < n; j++) {
            const c = b['readUInt32' + E](i + j * 4);
            if (c) {
              s += String.fromCodePoint(c);
            }
          }
          return s;
        }
      : m[2] === 'S'
        ? i => b.toString('latin1', i, i + n).replace(/\0+$/, '')
        : null);
  if (!read) {
    throw new Error(`Arrays of type ${descr} cannot be shown.`);
  }
  const cols = shape.length ? shape.at(-1) : 1;
  const rowsN = Math.min(cols ? total / cols : 0, Math.floor(limit / Math.max(1, cols)));
  const dims = shape.slice(0, -1);
  const index =
    shape.length < 2
      ? (r, c) => c
      : fortran
        ? (r, c) => {
            let i = 0;
            let st = 1;
            let d = [];
            for (let q = dims.length - 1, x = r; q >= 0; q--) {
              d[q] = x % dims[q];
              x = Math.floor(x / dims[q]);
            }
            d.push(c);
            for (let q = 0; q < shape.length; q++) {
              i += d[q] * st;
              st *= shape[q];
            }
            return i;
          }
        : (r, c) => r * cols + c;
  const rows = [];
  if (shape.length < 2) {
    for (let i = 0; i < Math.min(total, limit); i++) {
      rows.push([String(i), String(read(o + i * size))]);
    }
  } else {
    for (let r = 0; r < rowsN; r++) {
      const a = [];
      if (shape.length > 2) {
        let x = r;
        const d = [];
        for (let q = dims.length - 1; q >= 0; q--) {
          d.unshift(x % dims[q]);
          x = Math.floor(x / dims[q]);
        }
        a.push('[' + d.join(', ') + ']');
      } else {
        a.push(String(r));
      }
      for (let c = 0; c < cols; c++) {
        a.push(String(read(o + index(r, c) * size)));
      }
      rows.push(a);
    }
  }
  return {
    info: `${descr.replace(/[<>|=]/, '')}, shape (${shape.join(', ')})`,
    head: [
      '',
      ...(shape.length < 2 ? ['value'] : Array.from({ length: cols }, (_, i) => String(i))),
    ],
    rows,
    cut: rows.length < (shape.length < 2 ? total : total / cols),
  };
}

function unzip(b) {
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) {
    e--;
  }
  if (e < 0) {
    throw new Error('This file is damaged.');
  }
  let p = b.readUInt32LE(e + 16);
  const out = [];
  for (let i = b.readUInt16LE(e + 10); i--;) {
    const m = b.readUInt16LE(p + 10);
    const cs = b.readUInt32LE(p + 20);
    const nl = b.readUInt16LE(p + 28);
    const lo = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nl);
    const s = lo + 30 + b.readUInt16LE(lo + 26) + b.readUInt16LE(lo + 28);
    out.push({
      name,
      data: () => {
        const d = b.subarray(s, s + cs);
        return m === 8 ? zlib.inflateRawSync(d) : d;
      },
    });
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}

const xml = s =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(lt|gt|amp|quot|apos));/gi, (_, h, d, n) =>
    n
      ? { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }[n.toLowerCase()]
      : String.fromCodePoint(h ? parseInt(h, 16) : +d),
  );

const attr = (s, n) => {
  const m = new RegExp(`(?:^|\\s)${n}="([^"]*)"`).exec(s);
  return m ? xml(m[1]) : undefined;
};

const texts = s =>
  [...s.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)]
    .map(m => xml(m[1] || ''))
    .join('')
    .replace(/_x000D_/g, '');

const col = r => {
  let n = 0;
  for (const c of /^[A-Z]+/.exec(r)[0]) {
    n = n * 26 + c.charCodeAt(0) - 64;
  }
  return n - 1;
};

const letter = n => {
  let s = '';
  for (n++; n; n = Math.floor((n - 1) / 26)) {
    s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  }
  return s;
};

/** Shows an Excel number the way its cell format asks for: dates, percent and decimals. */
function shown(v, f, y1904) {
  if (!f || v === '' || isNaN(v)) {
    return v;
  }
  const n = +v;
  const bare = f.split(';')[0].replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
  if (/[dyhs]|m/i.test(bare) && !/[#0?]/.test(bare.replace(/s\.0+/i, ''))) {
    const t = new Date(
      Math.round((n + (y1904 ? 1462 : 0) - 25569 + (n < 60 && !y1904 ? 1 : 0)) * 864e5),
    );
    if (isNaN(t)) {
      return v;
    }
    const i = t.toISOString();
    const day = /[dy]/i.test(bare);
    const time = /[hs]/i.test(bare);
    return [day || !time ? i.slice(0, 10) : '', time ? i.slice(11, 19) : '']
      .filter(Boolean)
      .join(' ');
  }
  const pc = bare.includes('%');
  const d = (/\.([0]+)/.exec(bare) || [, ''])[1].length;
  if (/E\+/i.test(bare) || !/[0#]/.test(bare)) {
    return v;
  }
  const x = pc ? n * 100 : n;
  return (/\.[0#?]*[#?]/.test(bare) ? String(+x.toFixed(10)) : x.toFixed(d)) + (pc ? '%' : '');
}

const FMT = {
  9: '0%',
  10: '0.00%',
  14: 'd',
  15: 'd',
  16: 'd',
  17: 'd',
  18: 'h',
  19: 'h',
  20: 'h',
  21: 'h',
  22: 'd h',
  45: 'm:s',
  46: 'h',
  47: 'm:s',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
};

/** Reads one sheet of an .xlsx file. Raw shows formulas and stored numbers, the other view shows results as Excel formats them. */
function xlsx(b, at = 0, raw = false, limit = 200000) {
  if (b.readUInt16BE(0) === 0xd0cf) {
    throw new Error(
      'This file is password protected or uses the old .xls format. Save it as .xlsx first.',
    );
  }
  const files = new Map(unzip(b).map(f => [f.name.replace(/^\//, ''), f]));
  const get = n => (files.has(n) ? files.get(n).data().toString('utf8') : '');
  const wb = get('xl/workbook.xml');
  if (!wb) {
    throw new Error('This is not an Excel workbook.');
  }
  const rel = new Map(
    [...get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b([^>]*)>/g)].map(m => [
      attr(m[1], 'Id'),
      attr(m[1], 'Target'),
    ]),
  );

  const sheets = [...wb.matchAll(/<(?:\w+:)?sheet\b([^>]*)>/g)]
    .map(m => ({
      name: attr(m[1], 'name'),
      file: (t => (t.startsWith('/') ? t.slice(1) : 'xl/' + t))(rel.get(attr(m[1], 'r:id')) || ''),
    }))
    .filter(s => /worksheets\//.test(s.file));
  if (!sheets.length) {
    throw new Error('This workbook has no sheets to show.');
  }
  at = Math.min(at, sheets.length - 1);
  const strings = [
    ...get('xl/sharedStrings.xml').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g),
  ].map(m => texts(m[1] || ''));
  const st = get('xl/styles.xml');
  const own = new Map(
    [...st.matchAll(/<numFmt\b([^>]*)>/g)].map(m => [
      attr(m[1], 'numFmtId'),
      attr(m[1], 'formatCode'),
    ]),
  );

  const xf = [
    ...(/<cellXfs\b[\s\S]*?<\/cellXfs>/.exec(st) || [''])[0].matchAll(/<xf\b([^>]*)>/g),
  ].map(m => {
    const i = attr(m[1], 'numFmtId');
    return own.get(i) || FMT[i];
  });
  const y1904 = /date1904="(1|true)"/.test(wb);

  const x = get(sheets[at].file);
  const rows = [];
  let width = 0;
  let cut = false;
  let last = 0;
  for (const m of x.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const r = +(attr(m[1], 'r') || last + 1);
    if (r > limit) {
      cut = true;
      break;
    }
    last = r;
    const row = [];
    let c = -1;
    for (const k of (m[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = attr(k[1], 'r');
      const t = attr(k[1], 't');
      const body = k[2] || '';
      c = ref ? col(ref) : c + 1;
      if (c > 16383) {
        continue;
      }
      const v = (/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body) || [])[1];
      const fx = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(body);
      let s = v === undefined ? '' : xml(v);
      if (t === 's') {
        s = strings[+s] ?? '';
      } else if (t === 'inlineStr') {
        s = texts(body);
      } else if (t === 'b') {
        s = s === '1' ? 'TRUE' : 'FALSE';
      } else if (!t || t === 'n') {
        s = raw ? s : shown(s, xf[+(attr(k[1], 's') || 0)], y1904);
      }
      if (fx && fx[2] && (raw || v === undefined)) {
        s = '=' + xml(fx[2]);
      }
      row[c] = s;
    }
    if (row.length) {
      while (rows.length < r - 1) {
        rows.push([]);
      }
      rows[r - 1] = Array.from(row, z => z ?? '');
      width = Math.max(width, row.length);
    }
  }
  return {
    sheet: true,
    head: ['', ...Array.from({ length: width }, (_, i) => letter(i))],
    rows: rows.map((r, i) => [
      String(i + 1),
      ...Array.from({ length: width }, (_, c) => r[c] || ''),
    ]),
    names: sheets.map(s => s.name),
    at,
    cut,
    info: raw ? 'Formulas and stored values.' : '',
  };
}

const script = U.asset('viewers.js');
const css =
  'body{height:100vh;display:flex;flex-direction:column;padding:0}.bar{padding:8px 12px}.bar input{width:220px}#box{flex:1;overflow:auto;position:relative}#head{position:sticky;top:0;height:28px;z-index:1;background:var(--vscode-editor-background);border-bottom:1px solid var(--line)}#body{position:relative}.c{position:absolute;height:26px;line-height:26px;padding:0 8px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--vscode-editor-font-family);font-size:12px}button.c{background:none;border:0;border-radius:0;color:inherit;font-weight:600;text-align:left;height:28px}.num{text-align:right}.odd{background:var(--vscode-list-hoverBackground)}#tabs{display:flex;gap:4px;overflow:auto}#tabs button{white-space:nowrap}.seg{display:flex;flex:none;border:1px solid var(--line);border-radius:9px;overflow:hidden}.seg button{border:0;border-radius:0;background:transparent;color:inherit;padding:4px 12px}.seg button[aria-pressed=true]{background:var(--accent);color:var(--vscode-button-foreground)}#n{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.sel{background:var(--accent)!important;color:var(--vscode-button-foreground)}';

class Viewer {
  openCustomDocument(uri) {
    return { uri, dispose() {} };
  }
  async resolveCustomEditor(doc, panel) {
    const w = panel.webview;
    w.options = { enableScripts: true };
    let at = 0;
    let raw = false;
    const x0 = path.extname(doc.uri.path).toLowerCase();
    const book = /^\.xls[xm]$/.test(x0);
    const plain = /^\.[ct]sv$/.test(x0);

    const send = async () => {
      try {
        const b = Buffer.from(await vscode.workspace.fs.readFile(doc.uri));
        const x = path.extname(doc.uri.path).toLowerCase();
        let t;
        if (x === '.npy') {
          t = npy(b);
        } else if (x === '.npz') {
          const z = unzip(b);
          t = { ...npy(z[at].data()), names: z.map(f => f.name.replace(/\.npy$/, '')), at };
        } else if (book) {
          t = { ...xlsx(b, at, raw), raw };
        } else {
          const open = vscode.workspace.textDocuments.find(
            d => d.uri.toString() === doc.uri.toString(),
          );

          const r = csv(
            (open ? open.getText() : b.toString('utf8')).replace(/^\ufeff/, ''),
            x === '.tsv' ? '\t' : '',
          );
          const n = r.reduce((a, q) => Math.max(a, q.length), 0);
          t = {
            head: Array.from({ length: n }, (_, i) => (r[0] || [])[i] || `column ${i + 1}`),
            rows: r.slice(1, 500001),
            cut: r.length > 500001,
          };
        }
        w.postMessage(t);
      } catch (e) {
        w.html = U.page(`<p style="padding:16px">${U.esc(e.message)}</p>`, '');
      }
    };
    w.onDidReceiveMessage(async m => {
      if (m.view === 'raw' && plain) {
        await vscode.commands.executeCommand('vscode.openWith', doc.uri, 'editor-preview-widget');
        return panel.dispose();
      }
      if (m.view) {
        raw = m.view === 'raw';
      }
      if (m.at !== undefined) {
        at = m.at;
      }
      send();
    });
    w.html = U.page(
      '<div class="bar row">' +
        (plain || book
          ? '<div class="seg" role="group" aria-label="View"><button data-v="table" aria-pressed="true">Table</button><button data-v="raw" aria-pressed="false" title="' +
            (book ? 'Formulas and stored values' : 'The file as text, to edit it') +
            '">Raw</button></div>'
          : '') +
        '<input id="q" placeholder="Filter rows"><div id="tabs"></div><span class="dim" id="n"></span></div><div id="box"><div id="head"></div><div id="body"></div></div>',
      script,
      css,
    );
    const s = vscode.workspace.onDidSaveTextDocument(
      d => d.uri.toString() === doc.uri.toString() && send(),
    );
    panel.onDidDispose(() => s.dispose());
  }
}

module.exports = {
  activate: ctx => {
    U.command('copper.table.show', async u => {
      const e = vscode.window.activeTextEditor;
      const uri = u && u.path ? u : e && e.document.uri;
      if (!uri) {
        return;
      }
      const d = vscode.workspace.textDocuments.find(x => x.uri.toString() === uri.toString());
      if (d && d.isDirty) {
        await d.save();
      }
      const tab = vscode.window.tabGroups.all
        .flatMap(g => g.tabs)
        .find(
          t => t.input instanceof vscode.TabInputText && t.input.uri.toString() === uri.toString(),
        );
      await vscode.commands.executeCommand('vscode.openWith', uri, 'copper.table');
      if (tab) {
        await vscode.window.tabGroups.close(tab).then(undefined, () => {});
      }
    });
    ctx.subscriptions.push(
      vscode.window.registerCustomEditorProvider('copper.table', new Viewer(), {
        webviewOptions: { retainContextWhenHidden: true },
      }),
    );
  },
  csv,
  npy,
  unzip,
  xlsx,
};

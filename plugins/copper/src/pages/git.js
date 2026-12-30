let H = {};
let S;
let G = [];
let more = false;
let all = true;
let view = { k: 'graph' };
let err = '';
let making = null;
let scroll = 0;
const post = (t, d = {}) => vs.postMessage({ t, ...d });
const COL = [
  '#e09a5b',
  '#5fb0d9',
  '#7cc48d',
  '#c792e0',
  '#e0c35b',
  '#e07f8f',
  '#58c4b8',
  '#a3b1f0',
];
const col = i => COL[i % COL.length];

const ago = t => {
  const s = Date.now() / 1000 - t;
  for (const [n, l] of [
    [31536000, 'year'],
    [2592000, 'month'],
    [604800, 'week'],
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ]) {
    if (s >= n) {
      const k = Math.floor(s / n);
      return k + ' ' + l + (k > 1 ? 's' : '') + ' ago';
    }
  }
  return 'just now';
};

const on = (q, ev, fn) => document.querySelectorAll(q).forEach(e => e.addEventListener(ev, fn));
const key = fn => e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) {
    e.preventDefault();
    fn(e);
  }
};

function file(x, g, i) {
  const b =
    g === 'work'
      ? '<button data-x="discard" title="Discard changes">Discard</button><button data-x="stage" title="Include in the next commit">Stage</button>'
      : g === 'staged'
        ? '<button data-x="unstage" title="Leave out of the next commit">Unstage</button>'
        : g === 'merge'
          ? '<button data-x="stage" title="Mark as merged">Stage</button>'
          : '';
  return (
    '<div class="f' +
    (view.k === 'diff' && view.f && view.f.rel === x.rel && view.f.g === g ? ' on' : '') +
    '" tabindex="0" data-g="' +
    g +
    '" data-i="' +
    i +
    '" title="' +
    E(x.rel) +
    (x.word ? '\n' + E(x.word) : '') +
    '"><span class="k k' +
    (x.l === '!' ? 'X' : x.l) +
    '">' +
    E(x.l) +
    '</span><span class="n">' +
    E(x.name) +
    (x.dir ? '<small>' + E(x.dir) + '</small>' : '') +
    '</span><span class="b">' +
    b +
    '</span></div>'
  );
}

const sec = (g, t, l, b) =>
  l.length
    ? '<div class="sec"><span>' +
      t +
      ' (' +
      l.length +
      ')</span>' +
      b +
      '</div>' +
      l
        .slice(0, 400)
        .map((x, i) => file(x, g, i))
        .join('') +
      (l.length > 400 ? '<p class="dim">And ' + (l.length - 400) + ' more.</p>' : '')
    : '';

function hintHtml() {
  if (!H.text && !H.busy && !H.err) {
    return '';
  }
  const same = S.message.trim() === H.text;
  return (
    (H.text && !same
      ? '<button class="sug" id="use" title="Use this message"><span>' +
        E(H.text) +
        '</span><b>Use</b></button>'
      : '') +
    (H.err ? '<p class="dim">' + E(H.err) + '</p>' : '') +
    (H.can
      ? '<div class="hrow">' +
        (H.busy
          ? '<span class="dim">Claude is writing a message…</span>'
          : '<button class="lk" id="ask">' +
            (H.by ? 'Ask Claude again' : 'Ask Claude') +
            '</button>') +
        '<label><input type="checkbox" id="always" ' +
        (H.auto ? 'checked' : '') +
        '>Always</label></div>'
      : '')
  );
}

function drawHint() {
  const h = $('#hint');
  if (!h) {
    return;
  }
  h.innerHTML = hintHtml();
  bindHint();
}

function bindHint() {
  on('#use', 'click', () => {
    const e = $('#text');
    e.value = H.text;
    S.message = H.text;
    post('text', { text: H.text });
    drawHint();
    e.focus();
  });
  on('#ask', 'click', () => post('ask'));
  on('#always', 'change', e => {
    H.auto = e.target.checked;
    post('always', { on: H.auto });
    if (H.auto && !H.by && !H.busy) {
      post('ask');
    }
  });
}

function left() {
  const n = S.staged.length || S.work.length || (S.merging && !S.merge.length ? 1 : 0);
  const what =
    S.merging && !S.merge.length
      ? 'Finish merge'
      : S.staged.length
        ? 'Commit staged (' + n + ')'
        : n
          ? 'Commit all (' + n + ')'
          : 'Commit';
  const num = (S.behind ? ' ↓' + S.behind : '') + (S.ahead ? ' ↑' + S.ahead : '');
  const syn = !S.remotes.length
    ? 'Publish'
    : S.branch && !S.upstream
      ? 'Publish branch'
      : 'Sync' + num;
  const hot = !n && !S.merging && (S.ahead || S.behind || (S.branch && !S.upstream));
  return (
    (S.repos.length > 1
      ? '<div class="top" style="margin-bottom:7px"><select id="repo" aria-label="Project">' +
        S.repos
          .map(
            r =>
              '<option value="' +
              E(r.path) +
              '"' +
              (r.path === S.root ? ' selected' : '') +
              '>' +
              E(r.name) +
              '</option>',
          )
          .join('') +
        '</select></div>'
      : '') +
    '<div class="top">' +
    (making
      ? '<input id="nb" placeholder="Name of the new branch" value="' +
        E(making.name) +
        '"><button id="mk">Create</button><button class="quiet" id="nomk">Cancel</button>'
      : '<select id="br" aria-label="Branch" title="Switch branch"' +
        (S.busy ? ' disabled' : '') +
        '>' +
        (S.detached ? '<option selected value="">At commit ' + E(S.detached) + '</option>' : '') +
        (!S.detached && !S.local.includes(S.branch)
          ? '<option selected value="">' + E(S.branch || 'No branch') + '</option>'
          : '') +
        '<optgroup label="Branches">' +
        S.local
          .map(
            b =>
              '<option value="l:' +
              E(b) +
              '"' +
              (b === S.branch ? ' selected' : '') +
              '>' +
              E(b) +
              '</option>',
          )
          .join('') +
        '</optgroup>' +
        (S.remote.length
          ? '<optgroup label="Only on the server">' +
            S.remote.map(b => '<option value="r:' + E(b) + '">' + E(b) + '</option>').join('') +
            '</optgroup>'
          : '') +
        '</select><button class="quiet" id="new" title="New branch from here">New branch</button>') +
    '</div>' +
    '<textarea id="text" placeholder="What did you change?" aria-label="Commit message">' +
    E(S.message) +
    '</textarea><div id="hint">' +
    hintHtml() +
    '</div><div class="acts"><button id="commit" class="' +
    (hot ? 'quiet' : '') +
    '" ' +
    (S.busy || !n ? 'disabled' : '') +
    ' title="Ctrl+Enter">' +
    what +
    '</button><button id="sync" class="' +
    (hot ? '' : 'quiet') +
    '" ' +
    (S.busy || !S.branch || S.merging ? 'disabled' : '') +
    ' title="' +
    (S.upstream
      ? 'Get new commits from ' + E(S.upstream) + ' and send yours'
      : 'Send this branch to the server') +
    '">' +
    syn +
    '</button></div>' +
    (n && S.remotes.length
      ? '<div class="acts" style="margin-top:7px"><button class="quiet" id="both" ' +
        (S.busy ? 'disabled' : '') +
        '>Commit and sync</button></div>'
      : '') +
    (S.busy ? '<p class="dim" style="margin:9px 0 0">' + E(S.busy) + '…</p>' : '') +
    (err ? '<div id="msg" role="alert">' + E(err) + '</div>' : '') +
    '<div id="files">' +
    (S.merge.length + S.staged.length + S.work.length
      ? sec('merge', 'Needs merging', S.merge, '') +
        sec('staged', 'Staged', S.staged, '<button data-all="unstage">Unstage all</button>') +
        sec(
          'work',
          'Changes',
          S.work,
          '<button data-all="discard">Discard all</button><button data-all="stage">Stage all</button>',
        )
      : '<p class="dim" style="margin-top:12px">No changes. Everything is committed.</p>') +
    '</div><div class="foot"><button class="quiet" id="side">Pull requests and side panel</button></div>'
  );
}

function svg(c, w) {
  const X = i => 13 + i * 14;
  const H = 30;
  const m = 15;
  let s = '';
  for (const [a, b, p, k] of c.lines) {
    const x = X(a);
    const y = X(b);
    const d =
      p === 2
        ? 'M' + x + ' 0V' + H
        : p === 0
          ? x === y
            ? 'M' + x + ' 0V' + m
            : 'M' + x + ' 0C' + x + ' ' + m * 0.8 + ' ' + y + ' ' + m * 0.2 + ' ' + y + ' ' + m
          : x === y
            ? 'M' + x + ' ' + m + 'V' + H
            : 'M' +
              x +
              ' ' +
              m +
              'C' +
              x +
              ' ' +
              (m + m * 0.8) +
              ' ' +
              y +
              ' ' +
              (m + m * 0.2) +
              ' ' +
              y +
              ' ' +
              H;
    s += '<path d="' + d + '" stroke="' + col(k) + '"/>';
  }
  const x = X(c.x);
  const k = col(c.color);
  s += c.head
    ? '<circle cx="' +
      x +
      '" cy="' +
      m +
      '" r="6.5" fill="var(--vscode-editor-background)" stroke="' +
      k +
      '"/><circle cx="' +
      x +
      '" cy="' +
      m +
      '" r="3" fill="' +
      k +
      '" stroke="none"/>'
    : c.parents.length > 1
      ? '<circle cx="' +
        x +
        '" cy="' +
        m +
        '" r="4" fill="var(--vscode-editor-background)" stroke="' +
        k +
        '"/>'
      : '<circle cx="' + x + '" cy="' + m + '" r="4.5" fill="' + k + '" stroke="none"/>';
  return (
    '<svg width="' +
    (X(w - 1) + 13) +
    '" height="' +
    H +
    '" fill="none" stroke-width="2" aria-hidden="true">' +
    s +
    '</svg>'
  );
}

const refs = c =>
  c.refs
    .slice(0, 4)
    .map(
      r =>
        '<span class="r ' +
        r.t +
        (r.on ? ' on' : '') +
        '" style="--k:' +
        col(c.color) +
        '">' +
        E(r.n) +
        '</span>',
    )
    .join('') + (c.refs.length > 4 ? '<span class="dim">+' + (c.refs.length - 4) + ' </span>' : '');

function right() {
  if (view.k === 'diff') {
    const f = view.f;
    return (
      '<div class="bar"><button class="quiet" id="back">Back</button><h2 title="' +
      E(f.rel) +
      '">' +
      E(f.rel) +
      '</h2><button class="quiet" id="ed">Open in editor</button></div><div id="view">' +
      (view.text === undefined
        ? '<p class="dim info">Loading…</p>'
        : body(view.text) +
          (view.cut
            ? '<p class="dim info">This change is very long. Only the first part is shown.</p>'
            : '')) +
      '</div>'
    );
  }
  if (view.k === 'commit') {
    const c = view.c;
    return (
      '<div class="bar"><button class="quiet" id="back">Back</button><h2>' +
      E(c.body.split('\n')[0]) +
      '</h2></div><div id="view"><div class="info">' +
      (c.body.includes('\n')
        ? '<pre>' + E(c.body.split('\n').slice(1).join('\n').trim()) + '</pre>'
        : '') +
      '<p class="dim">' +
      E(c.name) +
      ', ' +
      new Date(c.at * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) +
      ', ' +
      c.id.slice(0, 7) +
      '</p><div class="foot" style="border:0;padding:0;margin:0 0 8px"><button class="quiet" id="from">New branch from here</button><button class="quiet" id="copy">Copy ID</button></div><div class="sec"><span>' +
      c.files.length +
      (c.cut ? '+' : '') +
      (c.files.length === 1 ? ' file' : ' files') +
      ' changed</span></div>' +
      c.files.map((x, i) => file(x, 'commit', i)).join('') +
      '</div></div>'
    );
  }
  const w = Math.min(16, Math.max(1, ...G.map(c => c.width)));
  return (
    '<div class="bar"><h2>History</h2><div class="seg" role="group" aria-label="Which branches"><button data-all2="1" aria-pressed="' +
    all +
    '">All branches</button><button data-all2="" aria-pressed="' +
    !all +
    '">This branch</button></div>' +
    (S.remotes.length
      ? '<button class="quiet" id="fetch" title="Look for new commits on the server" ' +
        (S.busy ? 'disabled' : '') +
        '>Refresh</button>'
      : '') +
    '</div><div id="view">' +
    (G.length
      ? G.map(
          (c, i) =>
            '<div class="c' +
            (c.head ? ' me' : '') +
            '" tabindex="0" data-c="' +
            i +
            '" title="' +
            E(c.title) +
            '">' +
            svg(c, w) +
            '<span class="t">' +
            refs(c) +
            E(c.title) +
            '</span><span class="w">' +
            E(c.name) +
            ', ' +
            ago(c.at) +
            '</span></div>',
        ).join('') +
        (more
          ? '<p style="text-align:center;margin-top:8px"><button class="quiet" id="more">Show older commits</button></p>'
          : '')
      : '<div class="none"><p class="dim">No commits yet. Your first one shows here.</p></div>') +
    '</div>'
  );
}

function body(t) {
  const l = t.split('\n');
  let seen = false;
  const h = l
    .map(x => {
      if (x.startsWith('@@')) {
        seen = true;
        return '<div class="h">' + E(x) + '</div>';
      }
      if (!seen) {
        return /^(Binary files|GIT binary)/.test(x)
          ? '<div>This is not a text file, so the change cannot be shown.</div>'
          : /^(rename|similarity|new file|deleted file|old mode|new mode)/.test(x)
            ? '<div class="dim">' + E(x) + '</div>'
            : '';
      }
      const c = x[0];
      return (
        '<div class="' + (c === '+' ? 'p' : c === '-' ? 'm' : '') + '">' + (E(x) || ' ') + '</div>'
      );
    })
    .join('');
  return h
    ? '<div class="d">' + h + '</div>'
    : '<p class="dim info">Nothing to show. The file may be empty, or only its line endings changed.</p>';
}

function none(w) {
  const T = {
    git: ['Git is not installed or was not found.', 'Install Git', 'install'],
    trust: ['Git is off because this folder is not trusted.', 'Choose trust', 'trust'],
    folder: ['Open a folder to use Git.', 'Open folder', 'open'],
    repo: [
      'This folder is not in Git yet. Git keeps every version of your work.',
      'Start using Git here',
      'init',
    ],
  }[w];
  $('#app').innerHTML =
    '<div class="none"><p>' +
    T[0] +
    '</p>' +
    (err ? '<div id="msg" role="alert">' + E(err) + '</div>' : '') +
    '<div class="row"><button id="go">' +
    T[1] +
    '</button>' +
    (w === 'repo' || w === 'folder'
      ? '<button class="quiet" id="clone">Clone from GitHub</button>'
      : '') +
    '</div></div>';
  $('#go').onclick = () => post(T[2]);
  if ($('#clone')) {
    $('#clone').onclick = () => post('clone');
  }
}

function draw(part) {
  if (!S) {
    return;
  }
  const a = document.activeElement;
  const id = a && a.id;
  const sel = id === 'text' || id === 'nb' ? [a.selectionStart, a.selectionEnd, a.value] : 0;
  if (!$('#left')) {
    $('#app').innerHTML =
      '<div class="two"><aside id="left"></aside><section id="main"></section></div>';
  }
  if (part !== 'right') {
    const old = $('#files');
    const y = old ? old.scrollTop : 0;
    const h = $('#text') && $('#text').style.height;
    $('#left').innerHTML = left();
    $('#files').scrollTop = y;
    if (h) {
      $('#text').style.height = h;
    }
  }
  if (part !== 'left') {
    const v = $('#view');
    if (v && v.dataset.k === 'graph') {
      scroll = v.scrollTop;
    }
    $('#main').innerHTML = right();
    $('#view').dataset.k = view.k;
    if (view.k === 'graph') {
      $('#view').scrollTop = scroll;
    }
  }
  if (id && $('#' + id)) {
    const e = $('#' + id);
    e.focus();
    if (sel) {
      e.value = sel[2];
      e.setSelectionRange(sel[0], sel[1]);
    }
  }
  bind(part);
}

let sent;
const act = (t, d) => {
  err = '';
  if (d && d.text !== undefined) {
    sent = d.text;
  }
  post(t, d);
};
const text = () => $('#text').value;

function bind(part) {
  if (part !== 'right') {
    on('#repo', 'change', e => {
      view = { k: 'graph' };
      post('repo', { path: e.target.value });
    });
    on('#br', 'change', e => {
      const v = e.target.value;
      if (v) {
        act('checkout', { name: v.slice(2), remote: v[0] === 'r' });
      }
    });
    on('#new', 'click', () => {
      making = { name: '' };
      draw('left');
      $('#nb').focus();
    });
    on('#nomk', 'click', () => {
      making = null;
      draw('left');
    });
    on('#nb', 'input', e => {
      making.name = e.target.value;
    });
    const mk = () => {
      if (making.name.trim()) {
        act('branch', { name: making.name.trim(), from: making.from });
      }
    };
    on('#mk', 'click', mk);
    on('#nb', 'keydown', e => {
      if (e.key === 'Enter') {
        mk();
      }
    });
    bindHint();
    on('#text', 'input', e => {
      const was = S.message.trim() === H.text;
      S.message = e.target.value;
      if (was !== (S.message.trim() === H.text)) {
        drawHint();
      }
      post('text', { text: e.target.value });
    });
    on('#text', 'keydown', e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !$('#commit').disabled) {
        act('commit', { text: text() });
      }
    });
    on('#commit', 'click', () => act('commit', { text: text() }));
    on('#sync', 'click', () => act('sync'));
    on('#both', 'click', () => act('both', { text: text() }));
    on('#side', 'click', () => post('side'));
    on('[data-all]', 'click', e => {
      const t = e.target.dataset.all;
      act(t, { paths: (t === 'unstage' ? S.staged : S.work).map(x => x.path) });
    });
  }
  const root = part === 'left' ? '#left ' : part === 'right' ? '#main ' : '';
  const pick = e => {
    const d = e.currentTarget.dataset;
    const x = (d.g === 'commit' ? view.c.files : S[d.g])[+d.i];
    const f = {
      ...x,
      g: d.g,
      staged: d.g === 'staged',
      ...(d.g === 'commit' ? { id: view.c.id, merge: view.c.merge } : {}),
    };
    view = { k: 'diff', f, from: view.k === 'commit' ? view : view.from };
    draw();
    post('diff', f);
  };
  on(root + '.f', 'click', e => {
    const b = e.target.closest('[data-x]');
    if (b) {
      const d = e.currentTarget.dataset;
      act(b.dataset.x, { paths: [S[d.g][+d.i].path] });
    } else {
      pick(e);
    }
  });
  on(root + '.f', 'keydown', key(pick));
  if (part !== 'left') {
    on('#back', 'click', () => {
      view = view.k === 'diff' && view.from ? view.from : { k: 'graph' };
      draw();
    });
    on('#ed', 'click', () => post('editor', view.f));
    on('.c', 'click', e => post('details', { id: G[+e.currentTarget.dataset.c].id }));
    on(
      '.c',
      'keydown',
      key(e => post('details', { id: G[+e.currentTarget.dataset.c].id })),
    );
    on('[data-all2]', 'click', e => post('all', { on: !!e.target.dataset.all2 }));
    on('#fetch', 'click', () => act('fetch'));
    on('#more', 'click', () => post('more'));
    on('#copy', 'click', () => post('copy', { id: view.c.id }));
    on('#from', 'click', () => {
      making = { name: '', from: view.c.id };
      draw('left');
      $('#nb').focus();
    });
  }
}

addEventListener('message', ({ data: m }) => {
  if (m.t === 'none') {
    S = undefined;
    return none(m.why);
  }
  if (m.t === 'state') {
    const mine = document.activeElement && document.activeElement.id === 'text' && S;
    S = m.s;
    if (mine) {
      S.message = $('#text').value;
    }
    if (view.k === 'diff' && !view.f.id && !S[view.f.g].some(x => x.rel === view.f.rel)) {
      view = { k: 'graph' };
    }
    draw(view.k === 'graph' && $('#view') ? 'left' : undefined);
    if (view.k === 'graph' && $('#fetch')) {
      $('#fetch').disabled = !!S.busy;
    }
  }
  if (m.t === 'hint') {
    H = m.keep ? { ...H, err: '', ...m } : m;
    if (S) {
      drawHint();
    }
  }
  if (m.t === 'graph') {
    G = m.l;
    more = m.more;
    all = m.all;
    if (S && view.k === 'graph') {
      draw('right');
    }
  }
  if (m.t === 'commit') {
    view = { k: 'commit', c: m.c };
    draw('right');
  }
  if (m.t === 'diff' && view.k === 'diff' && view.f.rel === m.f.rel) {
    view.text = m.text;
    view.cut = m.cut;
    draw('right');
  }
  if (m.t === 'done') {
    if (m.what === 'branch') {
      making = null;
    }
    if (/commit|both/.test(m.what) && S && $('#text') && $('#text').value === sent) {
      S.message = '';
      $('#text').value = '';
    }
    if (S) {
      draw('left');
    }
  }
  if (m.t === 'error') {
    err = m.m;
    if (S) {
      draw('left');
    }
  }
});
addEventListener('keydown', e => {
  if (e.key !== 'Escape' || e.defaultPrevented) {
    return;
  }
  e.preventDefault();
  if (making) {
    making = null;
    draw('left');
  } else if (view.k !== 'graph') {
    view = view.k === 'diff' && view.from ? view.from : { k: 'graph' };
    draw();
  } else {
    post('close');
  }
});
post('ready');

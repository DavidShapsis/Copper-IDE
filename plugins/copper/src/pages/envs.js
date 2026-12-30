let S = { envs: [], vers: [], presets: {}, open: null, pk: {}, old: {} };
let form = null;
let busy = '';
let need = null;
let pick = {};
const post = (t, d = {}) => vs.postMessage({ t, ...d });
const chips = l =>
  l
    .map(
      (p, i) =>
        '<span class="chip">' +
        E(p) +
        '<button data-rm="' +
        i +
        '" aria-label="Remove ' +
        E(p) +
        '">×</button></span>',
    )
    .join('');

function draw() {
  const f = document.activeElement && document.activeElement.id;
  const v = f && document.activeElement.value;

  const main =
    (busy ? '<section><p>' + E(busy) + '</p><pre id="log"></pre></section>' : '') +
    (form ? newForm() : envBody());
  const top = document.querySelector('main') && document.querySelector('main').scrollTop;
  $('#app').innerHTML =
    '<div class="two"><aside><button id="new" ' +
    (busy || form ? 'disabled' : '') +
    '>New environment</button>' +
    S.envs.map(envHead).join('') +
    '</aside><main>' +
    main +
    '</main></div>';
  if (top) {
    document.querySelector('main').scrollTop = top;
  }
  if (f && $('#' + f)) {
    $('#' + f).focus();
    if (v !== undefined) {
      $('#' + f).value = v;
    }
  }
  bind();
}

function envName(e) {
  return e.where === 'project' ? e.project + ' (this project)' : e.name;
}

function envHead(e) {
  return (
    '<div class="env ' +
    (e.active ? 'on ' : '') +
    (!form && S.open === e.dir ? 'open' : '') +
    '"><button class="head" data-open="' +
    E(e.dir) +
    '" aria-current="' +
    (S.open === e.dir) +
    '"><span class="dot"></span><span class="grow" style="flex:1;min-width:0"><div class="name">' +
    E(envName(e)) +
    '</div><div class="dim">Python ' +
    E(e.version) +
    (e.active ? ', in use' : '') +
    '</div></span></button></div>'
  );
}

function envBody() {
  const e = S.envs.find(x => x.dir === S.open);
  if (!e) {
    return (
      '<p class="dim">' +
      (S.envs.length
        ? 'Choose an environment to see its packages.'
        : "An environment keeps one project's Python version and packages separate from your other projects.") +
      '</p>'
    );
  }
  const p = S.pk[e.dir];
  const old = S.old[e.dir] || {};
  return (
    '<h1>' +
    E(envName(e)) +
    '</h1><p class="dim">Python ' +
    E(e.version) +
    (e.active ? ', in use' : '') +
    '</p><div class="row acts">' +
    (e.active ? '' : '<button data-use="' + E(e.dir) + '">Use this</button>') +
    '<button class="quiet" data-check="' +
    E(e.dir) +
    '">Check for updates</button><button class="quiet" data-del="' +
    E(e.dir) +
    '">Delete</button></div>' +
    (S.folder ? needBox() : '') +
    '<h2>Packages</h2><input id="add" placeholder="Add a package" autocomplete="off"><div class="sug" id="sug" hidden></div><div class="pk">' +
    (p
      ? p.length
        ? '<table>' +
          p
            .map(
              x =>
                '<tr><td>' +
                E(x.name) +
                '</td><td class="dim">' +
                E(x.version) +
                '</td><td>' +
                (old[x.name]
                  ? '<button data-up="' +
                    E(x.name) +
                    '" title="Update to ' +
                    E(old[x.name]) +
                    '">' +
                    E(old[x.name]) +
                    '</button> '
                  : '') +
                '<button class="quiet" data-un="' +
                E(x.name) +
                '" aria-label="Remove ' +
                E(x.name) +
                '">×</button></td></tr>',
            )
            .join('') +
          '</table>'
        : '<p class="dim">No packages yet.</p>'
      : '<p class="dim">Loading packages…</p>') +
    '</div>'
  );
}

const who = x =>
  '<span class="dim" title="' +
  E(x.files.join('\n')) +
  '">' +
  E(x.files[0]) +
  (x.files.length > 1 ? ' and ' + (x.files.length - 1) + ' more' : '') +
  '</span>';

function needBox() {
  if (!need) {
    return '<div class="row acts"><button class="quiet" id="find">Find packages this folder needs</button></div>';
  }
  if (need === '…') {
    return '<p class="dim">Reading the imports in this folder…</p>';
  }
  const n = need.need;
  return (
    '<section class="need"><h2>This folder needs</h2>' +
    (n.length
      ? n
          .map(
            (x, i) =>
              '<label class="row"><input type="checkbox" data-n="' +
              i +
              '" ' +
              (pick[i] ? 'checked' : '') +
              '><b>' +
              E(x.spec) +
              '</b>' +
              (x.optional ? '<span class="dim">optional</span>' : '') +
              who(x) +
              '</label>',
          )
          .join('') +
        '<div class="row acts"><button id="getall" ' +
        (n.some((x, i) => pick[i]) ? '' : 'disabled') +
        '>Install selected</button><button class="quiet" id="find">Check again</button></div>'
      : '<p>Everything it imports is installed.</p><div class="row acts"><button class="quiet" id="find">Check again</button></div>') +
    (need.pi.length
      ? '<p class="dim">Only on the Raspberry Pi, not needed here: ' +
        E(need.pi.map(x => x.name).join(', ')) +
        '</p>'
      : '') +
    (need.unknown.length
      ? '<p class="dim">No known package for: ' +
        E(need.unknown.map(x => x.name).join(', ')) +
        '</p>'
      : '') +
    (need.board.length
      ? '<p class="dim">Skipped ' +
        need.board.length +
        (need.board.length === 1 ? ' file that runs' : ' files that run') +
        ' on a MicroPython board.</p>'
      : '') +
    (need.cut
      ? '<p class="dim">This is a big folder, so only the first part was read. <button class="quiet" id="findall">Read all of it</button></p>'
      : '') +
    '</section>'
  );
}

function gotNeeds(r) {
  need = r;
  pick = Object.fromEntries(r.need.map((x, i) => [i, !x.optional]));
  if (r.form || (!r.env && !form)) {
    form = {
      version: (S.vers.find(v => v.minor === '3.13') || S.vers[0] || {}).minor,
      place: S.folder && !S.hasProject ? 'project' : 'shared',
      name: '',
      packages: [],
    };
  }
  if (form) {
    form.packages = [
      ...new Set([...form.packages, ...r.need.filter(x => !x.optional).map(x => x.spec)]),
    ];
  }
  draw();
}

function newForm() {
  return (
    '<h1>New environment</h1><section><h2>Python version</h2><div class="vers">' +
    (S.vers.length
      ? S.vers
          .map(
            v =>
              '<button class="quiet ' +
              (form.version === v.minor ? 'sel' : '') +
              '" data-v="' +
              v.minor +
              '">' +
              v.minor +
              '<small>' +
              (v.installed ? 'installed' : 'download') +
              '</small></button>',
          )
          .join('')
      : '<span class="dim">Loading…</span>') +
    '</div></section><section><h2>Where</h2><select id="place">' +
    (S.folder
      ? '<option value="project" ' +
        (S.hasProject ? 'disabled' : '') +
        (form.place === 'project' ? ' selected' : '') +
        '>This project' +
        (S.hasProject ? ' (already has one)' : '') +
        '</option>'
      : '') +
    '<option value="shared" ' +
    (form.place === 'shared' ? 'selected' : '') +
    '>Shared between projects</option></select>' +
    (form.place === 'shared'
      ? '<div style="margin-top:8px"><label for="nm">Name</label><input id="nm" value="' +
        E(form.name) +
        '"></div>'
      : '') +
    '</section><section><h2>Packages</h2><select id="preset"><option value="">Start from a preset</option>' +
    Object.keys(S.presets)
      .map(p => '<option>' + E(p) + '</option>')
      .join('') +
    '</select>' +
    (S.folder
      ? '<button class="quiet" id="find" style="margin-top:8px" ' +
        (need === '…' ? 'disabled' : '') +
        '>' +
        (need === '…' ? 'Reading the folder…' : 'Add what this folder needs') +
        '</button>'
      : '') +
    '<div class="chips">' +
    chips(form.packages) +
    '</div><input id="add" placeholder="Add a package" autocomplete="off"><div class="sug" id="sug" hidden></div></section><div class="row"><button id="go" ' +
    (form.version ? '' : 'disabled') +
    '>Create</button><button class="quiet" id="cancel">Cancel</button></div>'
  );
}

const on = (q, ev, fn) => document.querySelectorAll(q).forEach(e => e.addEventListener(ev, fn));

function choose(n) {
  if (!n) {
    return;
  }
  if (form) {
    if (!form.packages.includes(n)) {
      form.packages.push(n);
    }
    $('#add').value = '';
    draw();
    $('#add').focus();
  } else {
    post('install', { dir: S.open, name: n });
    $('#add').value = '';
    $('#sug').hidden = true;
  }
}

function bind() {
  on('#new', 'click', () => {
    form = {
      version: (S.vers.find(v => v.minor === '3.13') || S.vers[0] || {}).minor,
      place: S.folder && !S.hasProject ? 'project' : 'shared',
      name: '',
      packages: [],
    };
    draw();
    post('versions');
  });
  on('#cancel', 'click', () => {
    form = null;
    draw();
  });
  on('[data-v]', 'click', e => {
    form.version = e.currentTarget.dataset.v;
    draw();
  });
  on('#place', 'change', e => {
    form.place = e.target.value;
    draw();
  });
  on('#nm', 'input', e => (form.name = e.target.value));
  on('#preset', 'change', e => {
    form.packages = [...new Set([...form.packages, ...(S.presets[e.target.value] || [])])];
    draw();
  });
  on('[data-rm]', 'click', e => {
    form.packages.splice(+e.currentTarget.dataset.rm, 1);
    draw();
  });
  on('#go', 'click', () => {
    if (form.place === 'shared' && !/^[\w.-]+$/.test(form.name)) {
      $('#nm').focus();
      return post('error', {
        m: 'Give the environment a name using letters, numbers, dots and dashes.',
      });
    }
    post('create', form);
  });
  on('#find', 'click', () => {
    need = '…';
    draw();
    post('needs');
  });
  on('#findall', 'click', () => {
    need = '…';
    draw();
    post('needs', { full: 1 });
  });
  on('[data-n]', 'change', e => {
    pick[e.target.dataset.n] = e.target.checked;
    draw();
  });
  on('#getall', 'click', () =>
    post('installall', {
      dir: S.open,
      names: need.need.filter((x, i) => pick[i]).map(x => x.spec),
    }),
  );
  on('[data-open]', 'click', e => {
    form = null;
    need = null;
    S.open = e.currentTarget.dataset.open;
    draw();
    post('packages', { dir: S.open });
  });
  for (const [k, t] of [
    ['use', 'use'],
    ['del', 'delete'],
    ['check', 'outdated'],
  ]) {
    on('[data-' + k + ']', 'click', e => post(t, { dir: e.currentTarget.dataset[k] }));
  }
  on('[data-un]', 'click', e =>
    post('uninstall', { dir: S.open, name: e.currentTarget.dataset.un }),
  );
  on('[data-up]', 'click', e =>
    post('install', { dir: S.open, name: e.currentTarget.dataset.up, up: 1 }),
  );
  on('#add', 'input', e => post('search', { q: e.target.value }));
  on('#add', 'keydown', e => {
    const b = [...document.querySelectorAll('#sug button')];
    const i = b.findIndex(x => x.classList.contains('hl'));
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      b.forEach(x => x.classList.remove('hl'));
      const n = b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length];
      if (n) {
        n.classList.add('hl');
        n.scrollIntoView({ block: 'nearest' });
      }
    } else if (e.key === 'Enter') {
      choose(i >= 0 ? b[i].dataset.p : e.target.value.trim());
    }
  });
}

addEventListener('message', ({ data: m }) => {
  if (m.t === 'needs') {
    gotNeeds(m.r);
  }
  if (m.t === 'state') {
    Object.assign(S, m.s);
    if (form && !form.version && S.vers.length) {
      form.version = (S.vers.find(v => v.minor === '3.13') || S.vers[0]).minor;
    }
    const a = !S.envs.some(x => x.dir === S.open) && (S.envs.find(x => x.active) || S.envs[0]);
    if (a) {
      S.open = a.dir;
      post('packages', { dir: a.dir });
    }
    draw();
  }
  if (m.t === 'pk') {
    S.pk[m.dir] = m.list;
    draw();
  }
  if (m.t === 'old') {
    S.old[m.dir] = Object.fromEntries(m.list.map(x => [x.name, x.latest_version]));
    draw();
  }
  if (m.t === 'busy') {
    busy = m.m;
    draw();
  }
  if (m.t === 'log' && $('#log')) {
    $('#log').textContent += m.m;
    $('#log').scrollTop = 1e9;
  }
  if (m.t === 'created') {
    form = null;
    S.open = m.dir;
    draw();
    post('packages', { dir: m.dir });
    if (need) {
      post('needs');
    }
  }
  if (m.t === 'found') {
    const s = $('#sug');
    if (!s) {
      return;
    }
    s.hidden = !m.l.length;
    s.innerHTML = m.l.map(p => '<button data-p="' + E(p) + '">' + E(p) + '</button>').join('');
    s.querySelectorAll('button').forEach(b =>
      b.addEventListener('click', () => choose(b.dataset.p)),
    );
  }
});
addEventListener('keydown', e => {
  if (e.key === 'Escape' && !e.defaultPrevented) {
    e.preventDefault();
    const s = $('#sug');
    if (s && !s.hidden) {
      s.hidden = true;
    } else if (form && !busy) {
      form = null;
      draw();
    } else {
      post('close');
    }
  }
});
post('ready');

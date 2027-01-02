let M;
let from = false;
let on = { to: new Set(), from: new Set() };
let start = false;
const size = n => (n < 1024 ? n + ' B' : (n / 1024).toFixed(1) + ' KB');
const WHY = {
  folder: 'you edited it in the folder',
  board: 'it was edited on the board',
  both: 'edited in both places',
};
const groups = () =>
  from
    ? [
        ['Different', f => f.state === 'changed'],
        ['Only on the board', f => f.state === 'board'],
      ]
    : [
        ['Changed', f => f.state === 'changed'],
        ['New', f => f.state === 'new' && f.tick],
        ['Only on the board. Tick to delete', f => f.state === 'board', 'del'],
        ['Left out last time', f => f.state === 'new' && f.usual && !f.tick],
        ['Not usual on a board', f => f.state === 'new' && !f.usual && !f.tick],
      ];

function draw() {
  const mine = on[from ? 'from' : 'to'];
  $('#to').setAttribute('aria-selected', String(!from));
  $('#from').setAttribute('aria-selected', String(from));
  const all = M.list.map((f, i) => [f, i]);
  const rows = groups()
    .map(([title, test, kind]) => {
      const g = all.filter(([f]) => test(f));
      if (!g.length) {
        return '';
      }
      const note = f =>
        f.state === 'changed' && f.by
          ? WHY[f.by]
          : f.state === 'board' && f.gone && !from
            ? 'you deleted it in the folder'
            : size(from ? (f.there ?? f.size) : f.size);
      return (
        '<h2>' +
        E(title) +
        ' (' +
        g.length +
        ')</h2>' +
        g
          .map(
            ([f, i]) =>
              '<div class="f"><label><input type="checkbox" data-i="' +
              i +
              '"' +
              (mine.has(i) ? ' checked' : '') +
              (kind ? ' class="del"' : '') +
              '><span class="n" title="' +
              E(f.rel) +
              '">' +
              E(f.rel) +
              '</span><span class="dim' +
              (/board|both/.test(f.by || '') && !from ? ' look' : '') +
              '">' +
              E(note(f)) +
              '</span></label>' +
              (f.state === 'changed'
                ? '<button class="quiet" data-d="' + i + '">Compare</button>'
                : '') +
              '</div>',
          )
          .join('')
      );
    })
    .join('');
  const same = M.list.filter(f => f.state === 'same').length;
  $('#l').innerHTML =
    (M.locked && !from ? '<p class="warn">' + E(M.locked) + '</p>' : '') +
    (rows || '<p class="ok">Nothing to do. The board and the folder match.</p>') +
    (same && rows
      ? '<p class="dim">' + same + (same === 1 ? ' file is' : ' files are') + ' the same.</p>'
      : '');
  const chosen = [...mine].map(i => M.list[i]);
  const gone = from ? 0 : chosen.filter(f => f.state === 'board').length;
  const files = chosen.length - gone;
  const word = n => n + (n === 1 ? ' File' : ' Files');
  const text = from
    ? 'Copy ' + word(files) + ' to the Folder'
    : [files && 'Send ' + word(files), gone && 'Delete ' + gone].filter(Boolean).join(', ');
  $('#foot').innerHTML =
    '<label class="sw"><input type="checkbox" id="auto"' +
    (M.auto ? ' checked' : '') +
    '><i></i>Sync on save: send each file when you save it</label>' +
    (M.main && !from && !M.locked
      ? '<label><input type="checkbox" id="start"' +
        (start ? ' checked' : '') +
        '>' +
        (M.was ? 'Start the program again afterward' : 'Start the program on the board afterward') +
        '</label>'
      : '') +
    '<div class="row"><span class="grow"></span><button class="quiet" id="no">Close</button>' +
    (chosen.length && !(M.locked && !from)
      ? '<button id="go"' + (gone && !files ? ' class="bad"' : '') + '>' + text + '</button>'
      : '') +
    '</div>';
  document.querySelectorAll('[data-i]').forEach(
    b =>
      (b.onchange = () => {
        const i = +b.dataset.i;
        if (b.checked) {
          mine.add(i);
        } else {
          mine.delete(i);
        }
        draw();
        $('[data-i="' + i + '"]').focus();
      }),
  );
  document
    .querySelectorAll('[data-d]')
    .forEach(b => (b.onclick = () => vs.postMessage({ t: 'diff', i: +b.dataset.d })));
  $('#auto').onchange = e => vs.postMessage({ t: 'auto', on: e.target.checked });
  if ($('#start')) {
    $('#start').onchange = e => (start = e.target.checked);
  }
  $('#no').onclick = () => vs.postMessage({ t: 'close' });
  if ($('#go')) {
    $('#go').onclick = e => {
      e.target.disabled = true;
      vs.postMessage({ t: 'go', from, on: [...mine], start });
    };
  }
}
addEventListener('message', ({ data: m }) => {
  const fresh = !M || JSON.stringify(M.list) !== JSON.stringify(m.list);
  M = m;
  if (fresh) {
    on = { to: new Set(), from: new Set() };
    start = !!m.was;
    m.list.forEach((f, i) => {
      if (f.tick) {
        on.to.add(i);
      }
      if (f.state === 'changed' && /board/.test(f.by)) {
        on.from.add(i);
      }
      if (f.state === 'board' && !f.gone) {
        on.from.add(i);
      }
    });
  }
  draw();
});
$('#to').onclick = () => ((from = false), draw());
$('#from').onclick = () => ((from = true), draw());
$('#folder').onclick = () => vs.postMessage({ t: 'folder' });
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    vs.postMessage({ t: 'close' });
  }
});
vs.postMessage({ t: 'ready' });

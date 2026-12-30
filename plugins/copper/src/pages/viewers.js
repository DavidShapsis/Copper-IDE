let T;
let rows;
let sort = -1;
let dir = 1;
const H = 26;
const box = $('#box');
const head = $('#head');
const body = $('#body');
const num = s => s.trim() !== '' && !isNaN(s);
let W = [];
addEventListener('message', ({ data }) => {
  T = data;
  document
    .querySelectorAll('[data-v]')
    .forEach(b => b.setAttribute('aria-pressed', b.dataset.v === (T.raw ? 'raw' : 'table')));
  $('#tabs').innerHTML = (T.names || [])
    .map(
      (n, i) =>
        '<button class="quiet ' +
        (i === T.at ? 'sel' : '') +
        '" data-i="' +
        i +
        '">' +
        E(n) +
        '</button>',
    )
    .join('');
  document
    .querySelectorAll('[data-i]')
    .forEach(b => (b.onclick = () => vs.postMessage({ at: +b.dataset.i })));
  W = T.head.map((h, c) => {
    let m = h.length + 2;
    for (let r = 0; r < Math.min(200, T.rows.length); r++) {
      m = Math.max(m, (T.rows[r][c] || '').length);
    }
    return Math.min(360, Math.max(46, m * 7.6 + 20));
  });
  sort = -1;
  filter();
});

function filter() {
  const q = $('#q').value.toLowerCase();
  rows = T.rows.filter(r => !q || r.some(c => c.toLowerCase().includes(q)));
  if (sort >= 0) {
    const all = rows.every(r => !r[sort] || num(r[sort]));
    rows.sort(
      (a, b) =>
        dir *
        (all ? (+a[sort] || 0) - (+b[sort] || 0) : (a[sort] || '').localeCompare(b[sort] || '')),
    );
  }
  $('#n').textContent =
    rows.length.toLocaleString() +
    ' rows, ' +
    T.head.length +
    ' columns. ' +
    (T.info || '') +
    (T.cut ? ' Only the first part is shown.' : '');
  draw();
}

let raf;

function draw() {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const X = box.scrollLeft;
    const V = box.clientWidth;
    let l = 0;
    let c0 = 0;
    while (c0 < W.length - 1 && l + W[c0] < X) {
      l += W[c0++];
    }
    let c1 = c0;
    let w = l;
    while (c1 < W.length && w < X + V) {
      w += W[c1++];
    }
    const tot = W.reduce((a, b) => a + b, 0);
    const r0 = Math.max(0, Math.floor(box.scrollTop / H) - 4);
    const r1 = Math.min(rows.length, r0 + Math.ceil(box.clientHeight / H) + 8);
    body.style.height = rows.length * H + 'px';
    body.style.width = head.style.width = tot + 'px';
    let h = '';
    let x = l;
    for (let c = c0; c < c1; c++) {
      h +=
        '<button class="c" data-c="' +
        c +
        '" style="left:' +
        x +
        'px;width:' +
        W[c] +
        'px">' +
        E(T.head[c]) +
        (sort === c ? (dir > 0 ? ' ▲' : ' ▼') : '') +
        '</button>';
      x += W[c];
    }
    head.innerHTML = h;
    h = '';
    for (let r = r0; r < r1; r++) {
      x = l;
      for (let c = c0; c < c1; c++) {
        const v = rows[r][c] || '';
        h +=
          '<div class="c' +
          (num(v) ? ' num' : '') +
          (r % 2 ? ' odd' : '') +
          '" style="left:' +
          x +
          'px;top:' +
          r * H +
          'px;width:' +
          W[c] +
          'px" title="' +
          E(v) +
          '">' +
          E(v) +
          '</div>';
        x += W[c];
      }
    }
    body.innerHTML = h;
  });
}

box.onscroll = draw;
addEventListener('resize', draw);
$('#q').oninput = filter;
head.onclick = e => {
  const c = e.target.dataset.c;
  if (c === undefined) {
    return;
  }
  if (sort === +c) {
    dir = -dir;
  } else {
    sort = +c;
    dir = 1;
  }
  filter();
};
document
  .querySelectorAll('[data-v]')
  .forEach(b => (b.onclick = () => vs.postMessage({ view: b.dataset.v })));
vs.postMessage({ ready: 1 });

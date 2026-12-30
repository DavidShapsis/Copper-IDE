const cv = $('canvas');
const g = cv.getContext('2d');
const C = ['#e09a5b', '#4fb3a5', '#7aa2e8', '#d977a8', '#b7c95a', '#a58be0'];
let D = {};
let t0 = 0;
let span = 30;
let pause = false;
let dirty = true;
$('#pause').onclick = e => {
  pause = !pause;
  e.target.textContent = pause ? 'Resume' : 'Pause';
};
$('#clear').onclick = () => {
  D = {};
  dirty = true;
};
$('#span').onchange = e => {
  span = +e.target.value;
  dirty = true;
};
$('#save').onclick = () =>
  vs.postMessage({ csv: Object.entries(D).flatMap(([k, a]) => a.map(p => [p[0], k, p[1]])) });
addEventListener('message', ({ data: m }) => {
  if (pause) {
    return;
  }
  for (const [t, o] of m) {
    for (const k in o) {
      (D[k] = D[k] || []).push([t, o[k]]);
      if (D[k].length > 20000) {
        D[k].splice(0, 5000);
      }
    }
  }
  dirty = true;
});
addEventListener('resize', () => (dirty = true));

function draw() {
  requestAnimationFrame(draw);
  if (!dirty) {
    return;
  }
  dirty = false;
  const r = devicePixelRatio;
  const w = cv.clientWidth;
  const h = cv.clientHeight;
  cv.width = w * r;
  cv.height = h * r;
  g.setTransform(r, 0, 0, r, 0, 0);
  const ks = Object.keys(D);
  $('#leg').innerHTML =
    ks
      .map(
        (k, i) =>
          '<span style="color:' +
          C[i % 6] +
          '">&#9632;</span> ' +
          E(k) +
          ' <b>' +
          D[k].at(-1)[1] +
          '</b>',
      )
      .join(' &nbsp; ') ||
    '<span class="dim">Waiting for numbers. Print lines such as <code>temp: 21.5, light: 300</code></span>';
  if (!ks.length) {
    return;
  }
  const end = Math.max(...ks.map(k => D[k].at(-1)[0]));
  const st = end - span * 1000;
  let lo = 1 / 0;
  let hi = -1 / 0;
  const V = ks.map(k => D[k].filter(p => p[0] >= st));
  V.flat().forEach(p => {
    lo = Math.min(lo, p[1]);
    hi = Math.max(hi, p[1]);
  });
  if (lo === hi) {
    lo -= 1;
    hi += 1;
  }
  const pad = (hi - lo) * 0.06;
  lo -= pad;
  hi += pad;
  const L = 58;
  const X = t => L + ((t - st) / (span * 1000)) * (w - L - 8);
  const Y = v => h - 22 - ((v - lo) / (hi - lo)) * (h - 30);
  const cs = getComputedStyle(document.body);
  g.font = '11px ' + cs.fontFamily;
  g.fillStyle = cs.color;
  g.strokeStyle = cs.color;
  for (let i = 0; i <= 4; i++) {
    const v = lo + ((hi - lo) * i) / 4;
    const y = Y(v);
    g.globalAlpha = 0.15;
    g.beginPath();
    g.moveTo(L, y);
    g.lineTo(w, y);
    g.stroke();
    g.globalAlpha = 0.7;
    g.textAlign = 'right';
    g.fillText(Math.abs(v) >= 1e4 ? v.toExponential(1) : +v.toPrecision(4), L - 6, y + 4);
  }
  g.textAlign = 'center';
  for (let i = 0; i <= 4; i++) {
    g.fillText(
      i === 4 ? 'now' : '-' + Math.round(span * (1 - i / 4)) + ' s',
      L + ((w - L - 24) * i) / 4 + 8,
      h - 5,
    );
  }
  g.globalAlpha = 1;
  V.forEach((a, i) => {
    g.strokeStyle = C[i % 6];
    g.lineWidth = 1.6;
    g.beginPath();
    a.forEach((p, j) => (j ? g.lineTo(X(p[0]), Y(p[1])) : g.moveTo(X(p[0]), Y(p[1]))));
    g.stroke();
  });
}

draw();

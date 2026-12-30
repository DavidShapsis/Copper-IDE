let S;
let B = {};
const row = x =>
  '<div class="item"><div class="grow"><b>' +
  E(x.name) +
  '</b><div class="dim">' +
  E(x.about) +
  '</div></div>' +
  (x.on
    ? '<span class="ok">Installed</span>'
    : '<button class="' +
      (x.rec ? '' : 'quiet') +
      '" data-i="' +
      x.id +
      '" ' +
      (B[x.id] ? 'disabled' : '') +
      '>' +
      (B[x.id] ? 'Installing…' : 'Install') +
      '</button>') +
  '</div>';

function draw() {
  $('#tools').innerHTML = S.tools.map(row).join('');
  const n = S.tools.filter(x => x.rec && !x.on).length;
  $('#all').hidden = !n;
  document.querySelectorAll('[data-i]').forEach(
    b =>
      (b.onclick = () => {
        B[b.dataset.i] = 1;
        draw();
        vs.postMessage({ i: b.dataset.i });
      }),
  );
}

addEventListener('message', ({ data: m }) => {
  if (m.done) {
    delete B[m.done];
  }
  if (m.s) {
    S = m.s;
  }
  draw();
});
document
  .querySelectorAll('[data-c]')
  .forEach(b => (b.onclick = () => vs.postMessage({ c: b.dataset.c })));
$('#all').onclick = () => {
  for (const x of S.tools) {
    if (x.rec && !x.on) {
      B[x.id] = 1;
    }
  }
  draw();
  vs.postMessage({ all: 1 });
};
vs.postMessage({ ready: 1 });

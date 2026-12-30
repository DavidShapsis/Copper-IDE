const act = (t, i) => vs.postMessage({ t, i });
addEventListener('message', ({ data: m }) => {
  const g = {};
  m.l.forEach((f, i) => (g[f.state] ||= []).push([f, i]));
  $('#l').innerHTML =
    ['different', 'board', 'folder', 'nofolder', 'same']
      .filter(k => g[k])
      .map(
        k =>
          '<div class="g"><h2>' +
          E(m.text[k]) +
          ' (' +
          g[k].length +
          ')</h2>' +
          g[k]
            .map(
              ([f, i]) =>
                '<div class="f"><span class="grow" title="' +
                E(f.path) +
                '">' +
                E(f.path) +
                '</span>' +
                (k === 'different'
                  ? '<button data-a="diff" data-i="' + i + '">Compare</button>'
                  : '') +
                (k === 'different' || k === 'board'
                  ? '<button class="quiet" data-a="take" data-i="' + i + '">Copy to folder</button>'
                  : '') +
                (f.saved && k !== 'different'
                  ? '<button class="quiet" data-a="open" data-i="' + i + '">Open</button>'
                  : '') +
                '</div>',
            )
            .join('') +
          '</div>',
      )
      .join('') || '<p>The board has no files.</p>';
  document
    .querySelectorAll('[data-a]')
    .forEach(b => (b.onclick = () => act(b.dataset.a, +b.dataset.i)));
});
$('#dir').onclick = () => act('dir');
addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    act('close');
  }
});
act('ready');

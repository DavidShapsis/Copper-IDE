// The Updates window. src/update.js sends what to show.
const LOGO = `<div class="mark" aria-hidden="true">↑</div>`;
const MODES = {
  automatic: 'Download by itself',
  notify: 'Only tell me',
  off: 'Never look by itself',
};
const mb = n => Math.round(n / 1e6) + ' MB';
const day = d =>
  d
    ? new Date(d).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })
    : '';
const text = s =>
  E(s)
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`(.+?)`/g, '<code>$1</code>')
    .replace(/\[(.+?)\]\([^)]*\)/g, '$1');
const line = l =>
  l.startsWith('- ')
    ? `<li>${text(l.slice(2))}</li>`
    : l.startsWith('#')
      ? `<h3>${text(l.replace(/^#+\s*/, ''))}</h3>`
      : `<p>${text(l)}</p>`;
const release = r =>
  `<section><h2>Version ${E(r.version)} <span class="dim">${day(r.date)}</span></h2>${r.notes.map(line).join('')}</section>`;

/** For each step: the title, the line below it, and the main button. */
const STEPS = {
  checking: () => ['Looking for updates...', '', ''],
  newest: s => ['Copper is up to date', `Version ${s.own} is the newest one.`, ''],
  available: s => [
    `Copper ${s.version} is available`,
    `You have ${s.own}. The download is ${mb(s.size)}.`,
    'Download, Install and Restart',
  ],
  downloading: s => [
    `Downloading Copper ${s.version}`,
    `${mb((s.size * s.percent) / 100)} of ${mb(s.size)}`,
    '',
  ],
  ready: s => [`Copper ${s.version} is ready`, `You have ${s.own}.`, 'Install and Restart'],
  installing: s => [
    `Installing Copper ${s.version}`,
    'Copper closes and opens again by itself.',
    '',
  ],
  manual: s => [
    `Copper ${s.version} is available`,
    'This copy cannot update itself. Get the new version from the download page.',
    '',
  ],
  error: s => ['Something went wrong', s.message, ''],
};

let s;
function draw() {
  const [title, sub, main] = STEPS[s.step](s);
  const busy = ['checking', 'downloading', 'installing'].includes(s.step);
  const quiet = (t, label) => `<button class="quiet" data-t="${t}">${label}</button>`;
  const progress = busy
    ? `<div class="bar ${s.step === 'downloading' ? '' : 'wait'}" role="progressbar" ${s.step === 'downloading' ? `aria-valuenow="${s.percent}"` : ''}><i style="width:${s.step === 'downloading' ? s.percent : 35}%"></i></div>`
    : '';
  const buttons = [
    main && `<button id="go" data-t="install">${main}</button>`,
    s.step === 'manual' && '<button data-t="page">Open Download Page</button>',
    main && quiet('close', 'Later'),
    s.step === 'downloading' && quiet('close', 'Continue in Background'),
    ['newest', 'error'].includes(s.step) && quiet('check', 'Check Again'),
    s.step !== 'manual' && !busy && quiet('page', 'View on GitHub'),
  ].filter(Boolean);
  const hint =
    main &&
    `<p class="dim hint">Copper asks about unsaved files first. Programs in its terminals stop.${s.asks ? ' Linux may ask for your password.' : ''}</p>`;
  const news = s.step === 'error' || s.step === 'checking' ? [] : s.news || [];
  // The notes keep their place while the progress changes.
  const at = $('.news') ? $('.news').scrollTop : 0;
  $('#update').innerHTML =
    `<header>${LOGO}<div class="grow"><h1>${E(title)}</h1><p class="dim" id="sub">${E(sub)}</p></div></header>
${progress}${buttons.length ? `<div class="row">${buttons.join('')}</div>` : ''}${hint || ''}
<div class="news" tabindex="0">${news.length ? `<h4 class="dim">What's new</h4>${news.map(release).join('')}` : ''}</div>
<footer><label for="mode">New versions</label><select id="mode">${Object.entries(MODES)
      .map(([k, v]) => `<option value="${k}" ${k === s.mode ? 'selected' : ''}>${v}</option>`)
      .join('')}</select></footer>`;
  $('.news').scrollTop = at;
}
addEventListener('message', e => {
  const old = s;
  s = e.data;
  if (old && old.step === 'downloading' && s.step === 'downloading') {
    // Only the numbers change, so buttons keep the focus.
    $('.bar i').style.width = s.percent + '%';
    $('.bar').setAttribute('aria-valuenow', s.percent);
    $('#sub').textContent = STEPS.downloading(s)[1];
    return;
  }
  draw();
});
document.addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) {
    vs.postMessage({ t: b.dataset.t });
  }
});
document.addEventListener('change', e => {
  if (e.target.id === 'mode') {
    s.mode = e.target.value;
    vs.postMessage({ t: 'mode', mode: s.mode });
  }
});
vs.postMessage({ t: 'ready' });

// Gerber and drill view. Draws with gerber-to-svg and pcb-stackup (MIT), bundled by scripts/make-viewers.cjs.
import pcbStackup from 'pcb-stackup';
import { identify } from './layers.js';
const $ = s => document.querySelector(s);
const NAME = {
  copper: 'copper',
  soldermask: 'solder mask',
  silkscreen: 'silkscreen',
  solderpaste: 'paste',
  outline: 'Board outline',
  drill: 'Drill holes',
};
const SIDE = { top: 'Top', bottom: 'Bottom', inner: 'Inner', all: '' };

const COLOR = {
  'top copper': '#d9705f',
  'bottom copper': '#5b9bd5',
  'inner copper': '#d9b44a',
  'top soldermask': '#6fb585',
  'bottom soldermask': '#4fb3a5',
  'top silkscreen': '#e9e4db',
  'bottom silkscreen': '#d58ab0',
  'top solderpaste': '#a9b5b0',
  'bottom solderpaste': '#8a9b96',
  'all outline': '#e09a5b',
  'all drill': '#c9d2ce',
};

const label = l =>
  l.type ? (SIDE[l.side] ? `${SIDE[l.side]} ${NAME[l.type]}` : NAME[l.type]) : l.filename;
let layers = [];
let board;
let tab = 'layers';
let vb;
let base;
let stage = $('#stage');
let art = $('#art');

/** Every layer in one picture, in thousandths of a millimetre, with Y pointing up as in the file. */
function layerSvg() {
  const on = layers.filter(l => l.on);
  return `<svg xmlns="http://www.w3.org/2000/svg" stroke-linecap="round" stroke-linejoin="round" stroke-width="0" fill-rule="evenodd"><defs>${on.map(l => l.c.defs.join('')).join('')}</defs><g transform="scale(1,-1)">${[
    ...on,
  ]
    .reverse()
    .map(
      l =>
        `<g transform="scale(${l.k})" color="${l.color}" fill="currentColor" stroke="currentColor" opacity="${on.length > 1 ? 0.78 : 1}">${l.c.layer.join('')}</g>`,
    )
    .join('')}</g></svg>`;
}

const setBox = () => {
  const s = art.querySelector('svg');
  if (!s) {
    return;
  }
  s.setAttribute('viewBox', vb.join(' '));
  s.setAttribute('width', '100%');
  s.setAttribute('height', '100%');
  s.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  rule();
};

function draw(fit) {
  if (tab === 'layers') {
    art.innerHTML = layerSvg();
    base = all;
  } else {
    art.innerHTML = board[tab].svg;
    const s = art.querySelector('svg');
    base = (s.getAttribute('viewBox') || '0 0 1 1').split(' ').map(Number);
  }
  ruler = [];
  if (fit || !vb) {
    const p = Math.max(base[2], base[3]) * 0.04;
    vb = [base[0] - p, base[1] - p, base[2] + 2 * p, base[3] + 2 * p];
  }
  setBox();
  $('#side').hidden = tab !== 'layers';
  document.querySelectorAll('[data-tab]').forEach(b => {
    b.classList.toggle('sel', b.dataset.tab === tab);
    b.setAttribute('aria-pressed', b.dataset.tab === tab);
  });
  vs.setState({ tab, on: layers.filter(l => l.on).map(l => l.filename) });
}

let all;
const zoom = (k, px = 0.5, py = 0.5) => {
  const w = vb[2] * k;
  const h = vb[3] * k;
  if (w < base[2] / 4000 || w > base[2] * 20) {
    return;
  }
  vb = [vb[0] + (vb[2] - w) * px, vb[1] + (vb[3] - h) * py, w, h];
  setBox();
};

/** Where the pointer is, as a part of the visible box (the picture keeps its shape, so one side has a margin). */
const at = e => {
  const r = stage.getBoundingClientRect();
  const s = Math.min(r.width / vb[2], r.height / vb[3]);
  return [
    (e.clientX - r.x - (r.width - vb[2] * s) / 2) / (vb[2] * s),
    (e.clientY - r.y - (r.height - vb[3] * s) / 2) / (vb[3] * s),
    s,
  ];
};
stage.addEventListener(
  'wheel',
  e => {
    if (!vb) {
      return;
    }
    e.preventDefault();
    const [x, y] = at(e);
    zoom(Math.exp(Math.max(-1, Math.min(1, e.deltaY / 400))), x, y);
  },
  { passive: false },
);
stage.addEventListener('pointerdown', e => {
  if (!vb) {
    return;
  }
  stage.setPointerCapture(e.pointerId);
  let lx = e.clientX;
  let ly = e.clientY;
  const s = at(e)[2];
  const move = m => {
    vb[0] -= (m.clientX - lx) / s;
    vb[1] -= (m.clientY - ly) / s;
    lx = m.clientX;
    ly = m.clientY;
    setBox();
  };
  stage.addEventListener('pointermove', move);
  stage.addEventListener('pointerup', () => stage.removeEventListener('pointermove', move), {
    once: true,
  });
});
stage.addEventListener('pointermove', e => {
  if (!vb || tab !== 'layers') {
    $('#at').textContent = '';
    return;
  }
  const [x, y] = at(e);
  $('#at').textContent =
    `X ${((vb[0] + x * vb[2]) / 1000).toFixed(2)}  Y ${(-(vb[1] + y * vb[3]) / 1000).toFixed(2)} mm`;
});

// Measuring: two clicks. In the layer view a click on a pad or hole goes to its center.
let ruler = [];
let measuring = false;
let tip;
const mmOf = () => (tab === 'layers' ? 1 : board[tab].units === 'in' ? 25.4 : 1);
const where = e => {
  const [x, y] = at(e);
  let p = [vb[0] + x * vb[2], vb[1] + y * vb[3]];
  let pad = false;
  if (tab === 'layers' && !e.shiftKey) {
    const el = document
      .elementsFromPoint(e.clientX, e.clientY)
      .find(n => n.closest && n.closest('#art svg') && (n.localName === 'use' || n.closest('use')));
    if (el) {
      const u = el.closest('use') || el;
      const b = u.getBoundingClientRect();
      const c = at({ clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 });
      p = [vb[0] + c[0] * vb[2], vb[1] + c[1] * vb[3]];
      pad = true;
    }
  }
  return { p, pad };
};

function rule() {
  const o = $('#rule');
  o.toggleAttribute('hidden', !measuring);
  $('#tag').hidden = true;
  if (!measuring || !vb) {
    return;
  }
  const r = stage.getBoundingClientRect();
  const s = Math.min(r.width / vb[2], r.height / vb[3]);
  const px = p => [
    (p[0] - vb[0]) * s + (r.width - vb[2] * s) / 2,
    (p[1] - vb[1]) * s + (r.height - vb[3] * s) / 2,
  ];
  const pts = [...ruler, ...(ruler.length < 2 && tip ? [tip] : [])].map(q => ({
    ...q,
    s: px(q.p),
  }));
  o.innerHTML =
    (pts.length > 1
      ? `<line x1="${pts[0].s[0]}" y1="${pts[0].s[1]}" x2="${pts[1].s[0]}" y2="${pts[1].s[1]}"/>`
      : '') +
    pts.map(q => `<circle cx="${q.s[0]}" cy="${q.s[1]}" r="${q.pad ? 6 : 3.5}"/>`).join('');
  const k = mmOf() / 1000;
  const n = v => v.toFixed(3).replace(/\.?0+$/, '');
  let html = '';
  if (pts.length > 1) {
    const x = Math.abs(pts[1].p[0] - pts[0].p[0]) * k;
    const y = Math.abs(pts[1].p[1] - pts[0].p[1]) * k;
    const d = Math.hypot(x, y);
    $('#tag').hidden = false;
    $('#tag').textContent = `${n(d)} mm`;
    $('#tag').style.transform =
      `translate(${(pts[0].s[0] + pts[1].s[0]) / 2}px,${(pts[0].s[1] + pts[1].s[1]) / 2 - 16}px) translate(-50%,-50%)`;
    html = `<h2>${pts[0].pad && pts[1].pad ? 'Center to center' : 'Distance'}</h2><div class="big">${n(d)} mm</div><div class="dim">${n(d / 25.4)} in, ${(d / 0.0254).toFixed(1)} mil</div><table><tr><td class="dim">X</td><td>${n(x)} mm</td></tr><tr><td class="dim">Y</td><td>${n(y)} mm</td></tr></table>`;
    globalThis.copperRuler = { d, x, y, pads: [pts[0].pad, pts[1].pad] };
  }
  $('#panel').innerHTML =
    html +
    `<p class="dim">${ruler.length === 2 ? 'Click to start again. Esc clears.' : ruler.length ? 'Click the second point.' : tab === 'layers' ? 'Click two points. Pads and holes snap to their center.' : 'Click two points. Use the Layers view to snap to pads.'}</p>`;
}

const measure = on => {
  measuring = on;
  ruler = [];
  tip = undefined;
  $('#measure').classList.toggle('sel', on);
  $('#measure').setAttribute('aria-pressed', on);
  $('#panel').hidden = !on;
  stage.classList.toggle('pick', on);
  rule();
};
let from;
stage.addEventListener('pointerdown', e => {
  from = [e.clientX, e.clientY];
});
stage.addEventListener('pointerup', e => {
  if (!measuring || !vb || e.button || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 4) {
    return;
  }
  const q = where(e);
  ruler = ruler.length === 1 ? [ruler[0], q] : [q];
  tip = undefined;
  rule();
});
let busy = false;
stage.addEventListener('pointermove', e => {
  if (!measuring || !vb || e.buttons || busy || ruler.length === 2) {
    return;
  }
  busy = true;
  requestAnimationFrame(() => {
    busy = false;
    if (measuring) {
      tip = where(e);
      rule();
    }
  });
});
$('#measure').onclick = () => measure(!measuring);
addEventListener('keydown', e => {
  if (e.target.matches('input') || e.ctrlKey || e.metaKey || e.altKey) {
    return;
  }
  if (e.key.toLowerCase() === 'm' && vb) {
    measure(!measuring);
  } else if (e.key === 'Escape' && measuring) {
    if (ruler.length) {
      ruler = [];
      rule();
    } else {
      measure(false);
    }
  }
});

addEventListener('message', async ({ data }) => {
  if (!data || data.t !== 'layers') {
    return;
  }
  try {
    const read = await Promise.all(
      data.files.map(async f => ({
        filename: f.name,
        gerber: await (await fetch(f.url)).text(),
      })),
    );
    const bad = [];
    const input = read.map(f => ({ ...f, ...identify(f.filename, f.gerber) }));
    let out;
    try {
      out = await pcbStackup(input.map(l => ({ ...l, id: undefined })));
    } catch {
      const good = [];
      for (const l of input) {
        try {
          await pcbStackup([{ ...l }]);
          good.push(l);
        } catch (e) {
          bad.push(`${l.filename}: ${e.message}`);
        }
      }
      if (!good.length) {
        throw new Error(`These files could not be read. ${bad[0] || ''}`);
      }
      out = await pcbStackup(good.map(l => ({ ...l })));
    }
    board = out;
    const order = ['silkscreen', 'solderpaste', 'soldermask', 'copper', 'drill', 'outline'];
    const state = vs.getState();
    const saved = state && state.on ? state : undefined;
    layers = out.layers
      .map(l => ({
        filename: l.filename,
        type: l.type,
        side: l.side,
        c: l.converter,
        k: l.converter.units === 'in' ? 25.4 : 1,
        color: COLOR[`${l.side} ${l.type}`] || '#c9d2ce',
      }))
      .filter(l => l.c.layer.length)
      .sort(
        (a, b) =>
          order.indexOf(a.type) - order.indexOf(b.type) ||
          String(b.side).localeCompare(String(a.side)),
      );
    if (!layers.length) {
      throw new Error('There is nothing to show in this file.');
    }
    for (const l of layers) {
      l.on = saved ? saved.on.includes(l.filename) : data.open ? l.filename === data.open : true;
    }
    if (!layers.some(l => l.on)) {
      layers.forEach(l => {
        l.on = true;
      });
    }
    const b = layers.map(l => {
      const v = l.c.viewBox;
      return [v[0] * l.k, v[1] * l.k, (v[0] + v[2]) * l.k, (v[1] + v[3]) * l.k];
    });
    const x0 = Math.min(...b.map(v => v[0]));
    const y0 = Math.min(...b.map(v => v[1]));
    const x1 = Math.max(...b.map(v => v[2]));
    const y1 = Math.max(...b.map(v => v[3]));
    all = [x0, -y1, x1 - x0, y1 - y0];
    const whole =
      layers.some(l => l.type === 'copper') &&
      layers.some(l => l.type === 'outline' || l.type === 'soldermask');
    $('#boards').hidden = !whole;
    tab =
      saved && (saved.tab === 'layers' || whole)
        ? saved.tab
        : data.open || !whole
          ? 'layers'
          : 'top';
    $('#side').innerHTML =
      `<h2>Layers (${layers.length})</h2>` +
      layers
        .map(
          (l, i) =>
            `<label class="tick" title="${E(l.filename)}"><input type="checkbox" data-l="${i}" ${l.on ? 'checked' : ''}><i style="background:${l.color}"></i><span>${E(label(l))}</span></label>`,
        )
        .join('') +
      (layers.length > 1
        ? '<div class="row"><button class="quiet" id="allon">All</button><button class="quiet" id="none">None</button></div>'
        : '') +
      (bad.length ? `<p class="dim">Could not read ${E(bad.join(', '))}</p>` : '');
    $('#side').onchange = e => {
      layers[e.target.dataset.l].on = e.target.checked;
      draw();
    };
    const every = v => {
      layers.forEach(l => {
        l.on = v;
      });
      document.querySelectorAll('[data-l]').forEach(c => {
        c.checked = v;
      });
      draw();
    };
    if ($('#allon')) {
      $('#allon').onclick = () => every(true);
      $('#none').onclick = () => every(false);
    }
    const edge =
      layers.find(l => l.type === 'outline') || layers.find(l => l.type === 'copper') || layers[0];
    const v = edge.c.viewBox;
    $('#facts').innerHTML =
      `<div><span class="dim">${edge.type === 'outline' ? 'Board' : 'Size'} (mm)</span> ${((v[2] * edge.k) / 1000).toFixed(1)} × ${((v[3] * edge.k) / 1000).toFixed(1)}</div>`;
    $('#note').hidden = true;
    $('#tools').hidden = false;
    draw(true);
    vs.postMessage({ t: 'shown', layers: layers.map(l => [l.filename, label(l)]), bad });
  } catch (e) {
    $('#note').hidden = false;
    $('#note').textContent = e.message || String(e);
    vs.postMessage({ t: 'failed', m: String((e && e.stack) || e) });
  }
});
document.querySelectorAll('[data-tab]').forEach(b => {
  b.onclick = () => {
    tab = b.dataset.tab;
    draw(true);
  };
});
$('#fit').onclick = () => draw(true);
$('#text').onclick = () => vs.postMessage({ t: 'text' });
if (!INFO.one) {
  $('#text').hidden = true;
}
vs.postMessage({ t: 'ready' });

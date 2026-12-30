const keep = vs.getState() || { fit: true, q: '6', clip: true };
let rfb;
let last = '';
let utf8 = false;
const save = () => vs.setState(keep);
const status = t => ($('#st').textContent = t);

const say = (t, b) => {
  const m = $('#msg');
  m.hidden = !t;
  m.innerHTML = t
    ? '<div>' + E(t) + '</div>' + (b ? '<button id="again">' + b + '</button>' : '')
    : '';
  if (b) {
    $('#again').onclick = () => vs.postMessage({ again: 1 });
  }
};

const apply = () => {
  $('#fit').setAttribute('aria-pressed', keep.fit);
  $('#clip').setAttribute('aria-pressed', keep.clip);
  $('#q').value = keep.q;
  if (rfb) {
    rfb.scaleViewport = keep.fit;
    rfb.clipViewport = !keep.fit;
    rfb.dragViewport = false;
    rfb.qualityLevel = +keep.q;
    rfb.compressionLevel = 2;
  }
  save();
};

function ask(types) {
  const m = $('#msg');
  m.hidden = false;
  m.innerHTML =
    '<div>This VNC server asks for a sign in.</div><form>' +
    (types.includes('username')
      ? '<input name="username" placeholder="User name" autocomplete="off">'
      : '') +
    '<input name="password" type="password" placeholder="Password"><button>Sign in</button></form>';
  const f = m.querySelector('form');
  f.elements[0].focus();
  f.onsubmit = e => {
    e.preventDefault();
    const c = {};
    for (const i of f.querySelectorAll('input')) {
      c[i.name] = i.value;
    }
    say('Connecting');
    rfb.sendCredentials(c);
  };
}

// Older wayvnc sends the clipboard as UTF-8 inside a message meant for Latin-1. Newer ones say that they support Unicode.
const plain = () => utf8 && rfb && !(rfb._clipboardServerCapabilitiesFormats || {})[1];
const enc = t =>
  plain() ? Array.from(new TextEncoder().encode(t), c => String.fromCharCode(c)).join('') : t;

const dec = t => {
  if (/[^\x00-\xff]/.test(t)) {
    return t;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(
      Uint8Array.from(t, c => c.charCodeAt(0)),
    );
  } catch {
    return t;
  }
};

function start(u) {
  if (rfb) {
    const o = rfb;
    rfb = null;
    o.disconnect();
  }
  say('Connecting');
  status('Connecting');
  const r = (rfb = new RFB($('#scr'), u, { shared: true }));
  r.background = '#0c1110';
  r.focusOnClick = true;
  r.showDotCursor = true;
  apply();
  r.addEventListener('connect', () => {
    if (r !== rfb) {
      return;
    }
    say('');
    status('Connected');
    vs.postMessage({ connected: 1 });
    r.focus();
    sync();
  });
  r.addEventListener('credentialsrequired', e => ask(e.detail.types));
  r.addEventListener('securityfailure', e => {
    status('Sign in failed');
    r.failed = e.detail.reason || 'The sign in was not accepted.';
  });
  r.addEventListener('disconnect', e => {
    if (r !== rfb) {
      return;
    }
    rfb = null;
    status('Disconnected');
    say(r.failed || 'The remote desktop closed.', 'Connect again');
  });
  r.addEventListener('clipboard', e => {
    const t = dec(e.detail.text);
    if (keep.clip && t !== last) {
      last = t;
      vs.postMessage({ copied: t });
    }
  });
}

/** Sends the clipboard of this computer over when you come to the desktop. */
const sync = () => {
  if (rfb && keep.clip) {
    vs.postMessage({ clip: 'sync' });
  }
};

/** Keyboard symbol of a character, as X11 numbers them. */
const sym = c => {
  const n = c.codePointAt(0);
  return c === '\n' || c === '\r' ? 0xff0d : c === '\t' ? 0xff09 : n < 256 ? n : 0x1000000 + n;
};

async function typeOut(t) {
  const r = rfb;
  if (!r) {
    return;
  }
  r.focus();
  for (const c of t.replace(/\r\n/g, '\n')) {
    if (r !== rfb) {
      return;
    }
    const s = sym(c);
    r.sendKey(s, null, true);
    r.sendKey(s, null, false);
    await new Promise(d => setTimeout(d, 8));
  }
  status('Connected');
}

$('#fit').onclick = () => {
  keep.fit = !keep.fit;
  apply();
  rfb && rfb.focus();
};
$('#clip').onclick = () => {
  keep.clip = !keep.clip;
  apply();
  sync();
  rfb && rfb.focus();
};
$('#q').onchange = e => {
  keep.q = e.target.value;
  apply();
  rfb && rfb.focus();
};
$('#cad').onclick = () => {
  if (rfb) {
    rfb.sendCtrlAltDel();
    rfb.focus();
  }
};
$('#type').onclick = () => vs.postMessage({ clip: 'type' });
$('#max').onclick = () => vs.postMessage({ max: 1 });
addEventListener('focus', sync);
$('#scr').addEventListener('pointerenter', sync);
addEventListener('message', ({ data: m }) => {
  if (m.url) {
    utf8 = !!m.wayland;
    start(m.url);
  }
  if (m.wait) {
    say(m.wait);
  }
  if (m.error) {
    status('Not connected');
    say(m.error, m.button || 'Connect again');
  }
  if (m.sync !== undefined && rfb && keep.clip && m.sync && m.sync !== last) {
    last = m.sync;
    rfb.clipboardPasteFrom(enc(m.sync));
  }
  if (m.type !== undefined) {
    if (!m.type) {
      status('The clipboard has no text');
    } else {
      status('Typing');
      typeOut(m.type);
    }
  }
});
apply();
vs.postMessage({ ready: 1 });

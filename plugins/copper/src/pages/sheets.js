let S;
let cur;
let sel;
let filter = '';
let find = '';
const KN = {
  i2c: 'I2C',
  spi: 'SPI',
  uart: 'UART',
  pwm: 'PWM',
  adc: 'Analog',
  i2s: 'I2S audio',
  touch: 'Touch',
  clk: 'Clock',
  power: 'Power',
};

const code = (t, lang) =>
  '<div class="snip"><pre>' +
  E(t) +
  '</pre><div class="row"><button class="quiet" data-copy="' +
  E(t) +
  '">Copy</button>' +
  (lang === 'shell'
    ? ''
    : '<button class="quiet" data-ins="' + E(t) + '">Insert into file</button>') +
  '</div></div>';

const table = r =>
  '<table class="rows">' +
  r
    .map(
      ([a, b]) =>
        '<tr><td><code data-copy="' +
        E(a) +
        '" title="Click to copy" tabindex="0">' +
        E(a) +
        '</code></td><td class="dim">' +
        E(b) +
        '</td></tr>',
    )
    .join('') +
  '</table>';

function nav() {
  const g = {};
  for (const x of S.all) {
    (g[x.group] ||= []).push(x);
  }
  $('nav').innerHTML =
    '<input id="find" placeholder="Search all sheets" aria-label="Search all sheets" value="' +
    E(find) +
    '">' +
    Object.entries(g)
      .map(
        ([n, l]) =>
          '<h2>' +
          n +
          '</h2>' +
          l
            .map(
              x =>
                '<button data-id="' +
                x.id +
                '" class="' +
                (x.id === cur && !find ? 'on' : '') +
                '">' +
                E(x.name) +
                '</button>',
            )
            .join(''),
      )
      .join('');
  $('nav')
    .querySelectorAll('[data-id]')
    .forEach(
      b =>
        (b.onclick = () => {
          find = '';
          show(b.dataset.id);
        }),
    );
  $('#find').oninput = e => {
    find = e.target.value;
    body();
    const p = e.target.selectionStart;
    nav();
    $('#find').focus();
    $('#find').setSelectionRange(p, p);
  };
}

function show(id, quiet) {
  cur = id;
  sel = null;
  filter = '';
  nav();
  body();
  $('main').scrollTop = 0;
  vs.setState({ cur });
}

/** Ready to use code for one pin, in the language of that board. */
function snippet(b, p) {
  const f = (p.fn || []).map(x => x[0]);
  const h = k => f.find(x => x.startsWith(k));
  const o = [];
  const n = p.io;
  const main = (p.fn || []).filter(x => x[2]).map(x => x[0]);
  if (b.lang === 'rp2') {
    o.push('from machine import Pin\n\npin = Pin(' + n + ', Pin.OUT)\npin.value(1)');
    if (h('ADC')) {
      o.push(
        'from machine import ADC, Pin\n\nadc = ADC(Pin(' +
          n +
          '))\nvolts = adc.read_u16() * 3.3 / 65535',
      );
    }
    const i = /^I2C(\d) (\w+)/.exec(h('I2C') || '');
    const a = n - (n % 2);
    if (i && a !== 22 && a !== 28) {
      o.push(
        'from machine import I2C, Pin\n\ni2c = I2C(' +
          i[1] +
          ', sda=Pin(' +
          a +
          '), scl=Pin(' +
          (a + 1) +
          '), freq=400_000)\nprint([hex(x) for x in i2c.scan()])',
      );
    }
    const u = /^UART(\d) (TX|RX)/.exec(f.find(x => /^UART\d (TX|RX)/.test(x)) || '');
    if (u && a !== 28 && a !== 22) {
      o.push(
        'from machine import UART, Pin\n\nuart = UART(' +
          u[1] +
          ', baudrate=115200, tx=Pin(' +
          a +
          '), rx=Pin(' +
          (a + 1) +
          '))',
      );
    }
    const s = /^SPI(\d)/.exec(h('SPI') || '');
    const q = n - (n % 4);
    if (s && q !== 20 && q !== 24 && q !== 28) {
      o.push(
        'from machine import SPI, Pin\n\nspi = SPI(' +
          s[1] +
          ', baudrate=1_000_000, sck=Pin(' +
          (q + 2) +
          '), mosi=Pin(' +
          (q + 3) +
          '), miso=Pin(' +
          q +
          '))\ncs = Pin(' +
          (q + 1) +
          ', Pin.OUT, value=1)',
      );
    }
    o.push('from machine import Pin, PWM\n\npwm = PWM(Pin(' + n + '), freq=1000, duty_u16=32768)');
  }
  if (b.lang === 'esp') {
    const inOnly = /Input only/.test(p.note || '');
    o.push(
      inOnly
        ? 'from machine import Pin\n\npin = Pin(' + n + ', Pin.IN)\nprint(pin.value())'
        : 'from machine import Pin\n\npin = Pin(' + n + ', Pin.OUT)\npin.value(1)',
    );
    if (h('ADC')) {
      o.push(
        'from machine import ADC, Pin\n\nadc = ADC(Pin(' +
          n +
          '), atten=ADC.ATTN_11DB)\nprint(adc.read_uv() / 1_000_000, "V")',
      );
    }
    if (h('TOUCH')) {
      o.push(
        'from machine import Pin, TouchPad\n\ntouch = TouchPad(Pin(' +
          n +
          '))\nprint(touch.read())',
      );
    }
    if (h('DAC')) {
      o.push(
        'from machine import DAC, Pin\n\ndac = DAC(Pin(' + n + '))\ndac.write(128)  # 0 to 255',
      );
    }
    if (!inOnly) {
      o.push(
        'from machine import Pin, PWM\n\npwm = PWM(Pin(' + n + '), freq=1000, duty_u16=32768)',
      );
    }
  }
  if (b.lang === 'samd') {
    o.push('pinMode(' + n + ', OUTPUT);\ndigitalWrite(' + n + ', HIGH);');
    o.push('int value = analogRead(' + n.replace('D', 'A') + ');');
    if (h('DAC')) {
      o.push('analogWriteResolution(10);\nanalogWrite(A0, 512);  // about 1.65 V');
    }
    o.push('from machine import Pin\n\npin = Pin("' + n + '", Pin.OUT)  # MicroPython');
  }
  if (b.lang === 'pi') {
    if (p.warn) {
      return [];
    }
    if (main.some(x => x.startsWith('I2C1'))) {
      o.push(
        'from smbus2 import SMBus\n\nwith SMBus(1) as bus:\n    print(bus.read_byte_data(0x68, 0x75))  # address, register',
      );
    }
    if (main.some(x => x.startsWith('UART0'))) {
      o.push(
        'import serial  # package: pyserial\n\nport = serial.Serial("/dev/serial0", 115200, timeout=1)',
      );
    }
    if (main.some(x => x.startsWith('SPI0'))) {
      o.push(
        'import spidev\n\nspi = spidev.SpiDev()\nspi.open(0, 0)  # bus, chip select\nspi.max_speed_hz = 1_000_000\nprint(spi.xfer2([0x8F, 0]))',
      );
    }
    o.push('from gpiozero import LED\n\nled = LED(' + n + ')\nled.on()');
    o.push(
      'from gpiozero import Button\n\nbutton = Button(' +
        n +
        ')  # other side to GND\nbutton.wait_for_press()',
    );
  }
  return o;
}

const pinId = (b, p) => (b.left.includes(p) ? 'L' : 'R') + p.n;

/** The board with its pins. `fn` gives what stands next to a pin, `hit` says whether the pin matters right now. */
function drawing(b, fn, hit) {
  const head = b.lang === 'pi';
  const id = p => pinId(b, p);

  const lab = p =>
    '<button class="lab t-' +
    p.type +
    (hit(p) ? '' : ' off') +
    (sel === id(p) ? ' sel' : '') +
    '" data-pin="' +
    id(p) +
    '">' +
    (p.warn ? '<span title="' + E(p.warn) + '">\u25b2</span> ' : '') +
    E(p.label) +
    (p.alt ? ' <small>' + E(p.alt) + '</small>' : '') +
    '</button>';
  const n = p => '<div class="pcb"><i>' + p.n + '</i></div>';
  const mid = Math.floor(b.left.length / 2) - 1;
  const cap = (c, u) =>
    '<div></div><div></div><div class="cap ' +
    c +
    '" style="' +
    (c === 'a' ? 'border-top-right-radius:0' : 'border-bottom-right-radius:0') +
    '"></div>' +
    '<div class="cap" style="display:flex;justify-content:center;align-items:' +
    (c === 'a' ? 'flex-start' : 'flex-end') +
    '">' +
    (u
      ? '<div style="width:44px;height:12px;background:#b9c1c6;border-radius:2px;margin:' +
        (c === 'a' ? '-3px 0 0' : '0 0 -3px') +
        '" title="USB"></div>'
      : '') +
    '</div><div class="cap ' +
    c +
    '" style="' +
    (c === 'a' ? 'border-top-left-radius:0' : 'border-bottom-left-radius:0') +
    '"></div><div></div><div></div>';
  return (
    '<div class="pins' +
    (head ? ' h' : '') +
    '" style="--mid:' +
    (head ? '4px' : '104px') +
    '">' +
    cap('a', b.usb === 'top') +
    b.left
      .map((l, i) => {
        const r = b.right[i];
        return (
          fn(l, 'l') +
          lab(l) +
          n(l) +
          '<div class="mid">' +
          (!head && i === mid ? '<div class="chip">' + E(b.chip) + '</div>' : '') +
          '</div>' +
          n(r) +
          lab(r) +
          fn(r, 'r')
        );
      })
      .join('') +
    cap('z', b.usb === 'bottom') +
    '</div>'
  );
}

function pinout(b) {
  const all = [...b.left, ...b.right];
  const kinds = [...new Set(all.flatMap(p => (p.fn || []).map(f => f[1])))];
  const hit = p =>
    !filter || (filter === 'power' ? p.type !== 'io' : (p.fn || []).some(f => f[1] === filter));

  const fn = (p, s) =>
    '<div class="fn ' +
    s +
    '">' +
    (p.fn || [])
      .filter(f => !filter || f[1] === filter)
      .map(
        f =>
          '<span class="tag ' +
          (f[2] ? 'm' : '') +
          '" style="--k:var(--' +
          f[1] +
          ')">' +
          E(f[0]) +
          '</span>',
      )
      [s === 'l' ? 'reverse' : 'slice']()
      .join('') +
    '</div>';
  const id = p => pinId(b, p);
  return (
    '<h1>' +
    E(b.name) +
    '</h1><p class="dim">' +
    E(b.chip) +
    (b.usb
      ? ', seen from above with USB at the ' + b.usb
      : ', header seen from above with pin 1 at the top left') +
    '</p><div class="filters" role="group" aria-label="Show only"><button data-f="" class="' +
    (filter ? '' : 'on') +
    '">All</button>' +
    [...Object.keys(KN).filter(k => kinds.includes(k)), 'power']
      .map(
        k =>
          '<button data-f="' +
          k +
          '" style="--k:var(--' +
          k +
          ',#a92f2f)" class="' +
          (filter === k ? 'on' : '') +
          '">' +
          KN[k] +
          '</button>',
      )
      .join('') +
    '</div><div class="wrap"><div class="board">' +
    drawing(b, fn, hit) +
    '</div><div class="info"><p>Click a pin for its details and ready to use code.</p><ul>' +
    b.notes.map(x => '<li>' + E(x) + '</li>').join('') +
    '</ul><p class="dim" style="margin-top:14px">Sources: ' +
    E(b.source.join(', ')) +
    '</p></div></div>' +
    detail(
      b,
      all.find(p => id(p) === sel),
    )
  );
}

function detail(b, p) {
  if (!p) {
    return '';
  }
  const s = p.type === 'io' ? snippet(b, p) : [];
  return (
    '<section class="pin" aria-live="polite"><button class="quiet x" data-close="1">Close</button><h2>' +
    E(p.label) +
    (p.alt ? ' (' + E(p.alt) + ')' : '') +
    ', pin ' +
    p.n +
    '</h2>' +
    (p.type === 'gnd' ? '<p>Ground.</p>' : '') +
    (p.warn ? '<p class="warn">' + E(p.warn) + '</p>' : '') +
    (p.note ? '<p>' + E(p.note) + '</p>' : '') +
    ((p.fn || []).length ? '<p>' + p.fn.map(f => E(f[0])).join(', ') + '</p>' : '') +
    (s.length ? '<div class="list">' + s.map(x => code(x)).join('') + '</div>' : '') +
    '</section>'
  );
}

const WIRES = [
  '#e0679a',
  '#4a9eea',
  '#45b36b',
  '#e39a3b',
  '#a57be8',
  '#2fb5ad',
  '#c9b037',
  '#d9644a',
];

/** What the open file uses: the same drawing with only its pins, and what to connect to each. */
function wiring() {
  const w = S.wires;
  const fits = S.boards.filter(b => b.lang === (S.boards.find(x => x.id === w.board) || {}).lang);
  const b = S.boards.find(x => x.id === w.board);
  const all = b ? [...b.left, ...b.right] : [];
  const pins = w.pins.map((x, i) => ({
    ...x,
    color: WIRES[i % WIRES.length],
    at: all.find(p => p.io === x.pin || p.label === x.pin),
  }));
  const of = p => pins.find(x => x.at === p);
  const fn = (p, s) => {
    const x = of(p);
    return (
      '<div class="fn ' +
      s +
      '">' +
      (x
        ? '<span class="tag m" style="--k:' + x.color + '">' + E(x.name || x.part) + '</span>'
        : '') +
      '</div>'
    );
  };
  const hit = p => !!of(p) || /^(gnd|3v3|5v)$/.test(p.type);
  const row = x =>
    '<tr><td><i style="background:' +
    x.color +
    '"></i><b>' +
    E(
      x.at
        ? x.at.label
        : typeof x.pin === 'number'
          ? (w.plain && !b ? 'Pin ' : 'GPIO') + x.pin
          : x.pin,
    ) +
    '</b><small>' +
    (x.at ? 'pin ' + x.at.n : b ? 'not on this board' : '') +
    '</small></td><td><button class="quiet" data-line="' +
    x.line +
    '" title="Show it in the code">' +
    E(x.name || 'line ' + (x.line + 1)) +
    '</button><small>' +
    E(x.part) +
    '</small></td><td>' +
    E(x.tell) +
    '</td></tr>';
  return (
    '<h1>Wiring of ' +
    E(w.file) +
    '</h1><p class="dim">Read from your code, and it follows while you type. Check it before you switch on the power.</p>' +
    '<div class="row"><label>Board <select id="wb">' +
    (b ? '' : '<option value="">No drawing for this board</option>') +
    (w.fixed ? fits : S.boards)
      .map(
        x =>
          '<option value="' +
          x.id +
          '"' +
          (x === b ? ' selected' : '') +
          '>' +
          E(x.name) +
          '</option>',
      )
      .join('') +
    '</select></label></div>' +
    '<div class="wrap">' +
    (b && pins.length ? '<div class="board">' + drawing(b, fn, hit) + '</div>' : '') +
    '<div class="wires">' +
    (pins.length
      ? '<table><thead><tr><th>Pin</th><th>In the code</th><th>Connect</th></tr></thead><tbody>' +
        pins.map(row).join('') +
        '</tbody></table>'
      : '') +
    w.notes.map(x => '<p class="note">' + E(x) + '</p>').join('') +
    '</div></div>' +
    (b
      ? detail(
          b,
          all.find(p => pinId(b, p) === sel),
        )
      : '')
  );
}

const COL = [
  ['black', '#1b1b1b'],
  ['brown', '#7a4320'],
  ['red', '#c62828'],
  ['orange', '#ef7d1a'],
  ['yellow', '#f0cf1d'],
  ['green', '#2e8b45'],
  ['blue', '#2660c4'],
  ['violet', '#7f3fb0'],
  ['gray', '#808489'],
  ['white', '#f4f4f4'],
];
const GOLD = ['gold', '#b98a1c'];
const SILVER = ['silver', '#c3c7ca'];

const ohm = t => {
  t = String(t)
    .trim()
    .replace(/\s|ohms?|\u03a9/gi, '');
  let m = /^(\d*)([kKmMrR])(\d+)$/.exec(t);
  if (m) {
    t = (m[1] || '0') + '.' + m[3] + m[2];
  }
  m = /^(\d*\.?\d+)([kKmMrR]?)$/.exec(t);
  return m ? +m[1] * ({ k: 1e3, K: 1e3, M: 1e6, m: 1e6 }[m[2]] || 1) : NaN;
};

const fmt = r =>
  r >= 1e6
    ? +(r / 1e6).toPrecision(4) + ' M\u03a9'
    : r >= 1e3
      ? +(r / 1e3).toPrecision(4) + ' k\u03a9'
      : +r.toPrecision(4) + ' \u03a9';

const E24 = [
  10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91,
];

const std = (r, up) => {
  const e = Math.floor(Math.log10(r));
  const c = [];
  for (const k of [e - 2, e - 1, e, e + 1]) {
    for (const v of E24) {
      c.push((v * 10 ** k) / 1);
    }
  }
  return up
    ? c.filter(v => v >= r * 0.9999).sort((a, b) => a - b)[0]
    : c.sort((a, b) => Math.abs(a - r) - Math.abs(b - r))[0];
};

function bands(r) {
  if (!(r >= 0.1 && r < 1e11)) {
    return null;
  }
  let e = Math.floor(Math.log10(r) + 1e-9) - 1;
  let d = Math.round(r / 10 ** e);
  if (d === 100) {
    d = 10;
    e++;
  }
  const m = e >= 0 ? COL[e] : e === -1 ? GOLD : SILVER;
  return e > 9
    ? null
    : {
        c: [COL[Math.floor(d / 10)], COL[d % 10], m, GOLD],
        exact: Math.abs(d * 10 ** e - r) < r * 1e-6,
      };
}

function smd(t) {
  t = t.trim().toUpperCase();
  if (/^\d*R\d*$/.test(t) && t !== 'R') {
    return +t.replace('R', '.');
  }
  if (/^\d{3}$/.test(t)) {
    return +t.slice(0, 2) * 10 ** +t[2];
  }
  if (/^\d{4}$/.test(t)) {
    return +t.slice(0, 3) * 10 ** +t[3];
  }
  const m = /^(\d\d)([ZYRXSABHCDEF])$/.exec(t);
  if (!m || +m[1] < 1 || +m[1] > 96) {
    return NaN;
  }
  const v = Math.round(100 * 10 ** ((+m[1] - 1) / 96));
  return +(
    v *
    {
      Z: 0.001,
      Y: 0.01,
      R: 0.01,
      X: 0.1,
      S: 0.1,
      A: 1,
      B: 10,
      H: 10,
      C: 100,
      D: 1e3,
      E: 1e4,
      F: 1e5,
    }[m[2]]
  ).toPrecision(6);
}

const fld = (id, l, v) =>
  '<div><label for="' + id + '">' + l + '</label><input id="' + id + '" value="' + v + '"></div>';

const calc = () =>
  '<h1>Resistors and calculators</h1><div class="calc"><h2>Resistor colors</h2><div class="grid">' +
  fld('r1', 'Value, such as 4.7k', '4.7k') +
  '</div><div class="res" id="r1b"></div><p class="out" id="r1o"></p></div><div class="calc"><h2>Marking on a surface mount resistor</h2><div class="grid">' +
  fld('r2', 'Code, such as 472, 4R7 or 01C', '103') +
  '</div><p class="out" id="r2o"></p></div><div class="calc"><h2>Resistor for an LED</h2><div class="grid">' +
  fld('l1', 'Supply (V)', '3.3') +
  fld('l2', 'LED voltage (V)', '2.0') +
  fld('l3', 'Current (mA)', '5') +
  '</div><p class="out" id="lo"></p></div><div class="calc"><h2>Voltage divider</h2><div class="grid">' +
  fld('d1', 'Input (V)', '5') +
  fld('d2', 'Top resistor', '1k') +
  fld('d3', 'Bottom resistor', '2k') +
  '</div><p class="out" id="do"></p></div><div class="calc"><h2>Battery life</h2><div class="grid">' +
  fld('b1', 'Capacity (mAh)', '2000') +
  fld('b2', 'Average current (mA)', '80') +
  '</div><p class="out" id="bo"></p></div>';

function calcs() {
  const v = i => $('#' + i).value;
  const num = i => parseFloat(v(i).replace(',', '.'));
  const r = ohm(v('r1'));
  const b = bands(r);
  $('#r1b').innerHTML = b
    ? '<u></u><div>' +
      b.c.map(c => '<b style="background:' + c[1] + '"></b>').join('') +
      '</div><u></u>'
    : '';
  $('#r1o').textContent = b
    ? b.c.map(c => c[0]).join(', ') + (b.exact ? '' : ' (closest value with two digits)')
    : 'Enter a value between 0.1 \u03a9 and 99 G\u03a9.';
  const s = smd(v('r2'));
  $('#r2o').textContent = isNaN(s) ? 'That is not a known code.' : fmt(s);
  const [a, f, i] = ['l1', 'l2', 'l3'].map(num);
  const R = (a - f) / (i / 1e3);
  $('#lo').textContent =
    !(R > 0) || !isFinite(R)
      ? 'The supply must be higher than the LED voltage.'
      : fmt(R) +
        ', so use ' +
        fmt(std(R, true)) +
        ' (' +
        ((((a - f) * (a - f)) / std(R, true)) * 1e3).toFixed(0) +
        ' mW in the resistor)';
  const [V, t, g] = [num('d1'), ohm(v('d2')), ohm(v('d3'))];
  const O = (V * g) / (t + g);
  $('#do').textContent = isFinite(O)
    ? O.toFixed(2) + ' V out, ' + ((V / (t + g)) * 1e3).toPrecision(3) + ' mA through the resistors'
    : 'Enter three values.';
  const h = num('b1') / num('b2');
  $('#bo').textContent =
    isFinite(h) && h > 0
      ? (h < 48 ? h.toFixed(1) + ' hours' : (h / 24).toFixed(1) + ' days') +
        ' at best. Expect about 80% of that.'
      : 'Enter two values.';
}

function i2c(q) {
  q = q.trim().toLowerCase();
  const a = /^(0x)?[0-7][0-9a-f]$/.test(q) ? '0x' + q.replace('0x', '') : '';
  const l = Object.entries(S.i2c)
    .map(([k, d]) => [k, a ? (k === a ? d : []) : d.filter(x => x.toLowerCase().includes(q))])
    .filter(x => x[1].length);
  return l.length
    ? '<table class="rows"><tbody>' +
        l
          .map(
            ([k, d]) =>
              '<tr><td style="width:70px"><code data-copy="' +
              k +
              '" tabindex="0" title="Click to copy">' +
              k +
              '</code></td><td>' +
              d.map(E).join('<br>') +
              '</td></tr>',
          )
          .join('') +
        '</table>'
    : '<p>No known part matches. Many parts let you change the address with a pin or a solder jumper.</p>';
}

function results() {
  const q = find.trim().toLowerCase();
  const out = [];
  for (const s of S.text) {
    for (const [t, c] of s.blocks) {
      if ((t + ' ' + c).toLowerCase().includes(q)) {
        out.push('<h3>' + E(s.name) + ': ' + E(t) + '</h3>' + code(c, s.lang));
      }
    }
    const r = s.rows.flatMap(x => x[1]).filter(x => x.join(' ').toLowerCase().includes(q));
    if (r.length) {
      out.push('<h3>' + E(s.name) + '</h3>' + table(r));
    }
  }
  const p = S.i2c && q.length > 2 ? i2c(q) : '';
  return (
    '<h1>Results for \u201c' +
    E(find.trim()) +
    '\u201d</h1>' +
    (out.join('') || (p.includes('<table') ? '' : '<p>Nothing found.</p>')) +
    (p.includes('<table') ? '<h3>I2C parts</h3>' + p : '')
  );
}

function body() {
  const M = $('main');
  const b = S.boards.find(x => x.id === cur);
  const s = S.text.find(x => x.id === cur);
  if (find.trim()) {
    M.innerHTML = results();
  } else if (cur === 'wiring') {
    M.innerHTML = wiring();
  } else if (b) {
    M.innerHTML = pinout(b);
  } else if (s.tool === 'calc') {
    M.innerHTML = calc();
    M.oninput = calcs;
    calcs();
  } else if (s.tool === 'i2c') {
    M.innerHTML =
      '<h1>I2C address finder</h1><p class="dim">From the public list that Adafruit keeps.</p><input id="iq" style="max-width:320px;margin:10px 0" placeholder="An address such as 0x68, or a part name"><div id="il">' +
      i2c('') +
      '</div>';
    M.oninput = () => {
      $('#il').innerHTML = i2c($('#iq').value);
      wire();
    };
  } else {
    M.innerHTML =
      '<h1>' +
      E(s.name) +
      '</h1>' +
      s.rows.map(([t, r]) => '<h2>' + E(t) + '</h2>' + table(r)).join('') +
      s.blocks.map(([t, c]) => '<h2>' + E(t) + '</h2>' + code(c, s.lang)).join('');
  }
  if (find.trim() || b || !s || !s.tool) {
    M.oninput = null;
  }
  wire();
}

function wire() {
  const M = $('main');
  M.querySelectorAll('[data-copy]').forEach(e => {
    const go = () => {
      vs.postMessage({ copy: e.dataset.copy });
      const o = e.textContent;
      if (e.tagName === 'BUTTON') {
        e.textContent = 'Copied';
      }
      e.classList.add('done');
      setTimeout(() => {
        e.classList.remove('done');
        if (e.tagName === 'BUTTON') {
          e.textContent = 'Copy';
        }
      }, 900);
    };
    e.onclick = go;
    if (e.tagName === 'CODE') {
      e.onkeydown = k => {
        if (k.key === 'Enter') {
          go();
        }
      };
    }
  });
  M.querySelectorAll('[data-ins]').forEach(
    e => (e.onclick = () => vs.postMessage({ insert: e.dataset.ins })),
  );
  M.querySelectorAll('[data-line]').forEach(
    e => (e.onclick = () => vs.postMessage({ line: Number(e.dataset.line) })),
  );
  if ($('#wb')) {
    $('#wb').onchange = e => vs.postMessage({ board: e.target.value });
  }
  M.querySelectorAll('[data-f]').forEach(
    e =>
      (e.onclick = () => {
        filter = e.dataset.f;
        body();
      }),
  );
  M.querySelectorAll('[data-close]').forEach(
    e =>
      (e.onclick = () => {
        sel = null;
        body();
      }),
  );
  M.querySelectorAll('[data-pin]').forEach(
    e =>
      (e.onclick = () => {
        sel = sel === e.dataset.pin ? null : e.dataset.pin;
        const s = $('.board').scrollLeft;
        body();
        $('.board').scrollLeft = s;
        const n = M.querySelector('[data-pin="' + e.dataset.pin + '"]');
        if (n) {
          n.focus({ preventScroll: true });
          const d = $('.pin');
          if (d) {
            const o = n.getBoundingClientRect().bottom - d.getBoundingClientRect().top;
            if (o > -8) {
              M.scrollTop += o + 16;
            }
          }
        }
      }),
  );
}

/** The list at the left. The wiring of the open file comes first, when there is one. */
function collect() {
  S.all = [
    ...(S.wires ? [{ id: 'wiring', name: 'Wiring of ' + S.wires.file, group: 'This file' }] : []),
    ...S.boards.map(b => ({ id: b.id, name: b.name, group: 'Pinouts' })),
    ...S.text,
  ];
}

addEventListener('message', ({ data: m }) => {
  if (m.s) {
    S = m.s;
    collect();
    if (typeof module !== 'undefined') {
      module.exports = { S };
    }
    const last = m.open || (vs.getState() || {}).cur;
    show(S.all.some(x => x.id === last) ? last : 'pico');
  } else if ('wires' in m) {
    const other = (S.wires || {}).file !== (m.wires || {}).file;
    S.wires = m.wires;
    collect();
    if (m.open || (cur === 'wiring' && (other || !S.wires))) {
      find = '';
      show(S.wires ? 'wiring' : 'pico');
    } else {
      nav();
      if (cur === 'wiring') {
        body();
      }
    }
  } else if (m.open) {
    find = '';
    show(m.open);
  }
});
vs.postMessage({ ready: 1 });

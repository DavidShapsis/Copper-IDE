'use strict';
// Reads which pins a script uses and points out ones used twice, ones the chip does not have, and ones that cannot do the job. Only reads text, so it costs almost nothing.
const vscode = require('vscode');
const path = require('path');
const U = require('./util');
const to = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
/** Pins that exist, pins wired to flash, input-only pins and analog pins. Sources: Raspberry Pi datasheets and Espressif's GPIO pages. */
const CHIPS = {
  pico: { name: 'Pico or Pico W', io: to(0, 29), adc: to(26, 29), rp2: true },
  pico2: { name: 'Pico 2 or Pico 2 W', io: to(0, 29), adc: to(26, 29), rp2: true },
  esp32: {
    name: 'ESP32',
    io: [...to(0, 19), ...to(21, 23), ...to(25, 27), ...to(32, 39)],
    flash: to(6, 11),
    input: to(34, 39),
    adc: [0, 2, 4, ...to(12, 15), ...to(25, 27), ...to(32, 39)],
  },
  esp32s2: {
    name: 'ESP32-S2',
    io: [...to(0, 21), ...to(26, 46)],
    flash: to(26, 32),
    input: [46],
    adc: to(1, 20),
  },
  esp32s3: {
    name: 'ESP32-S3',
    io: [...to(0, 21), ...to(26, 48)],
    flash: to(26, 32),
    adc: to(1, 20),
  },
  esp32c3: { name: 'ESP32-C3', io: to(0, 21), flash: to(12, 17), adc: to(0, 5) },
  esp32c6: { name: 'ESP32-C6', io: to(0, 30), flash: to(24, 30), adc: to(0, 6) },
  pi: { name: 'Raspberry Pi', io: to(0, 27) },
};

/** gpiozero classes and the names of their pin arguments, in order. */
const ZERO = {
  LED: ['pin'],
  PWMLED: ['pin'],
  Buzzer: ['pin'],
  TonalBuzzer: ['pin'],
  Button: ['pin'],
  Servo: ['pin'],
  AngularServo: ['pin'],
  MotionSensor: ['pin'],
  LineSensor: ['pin'],
  LightSensor: ['pin'],
  OutputDevice: ['pin'],
  DigitalOutputDevice: ['pin'],
  PWMOutputDevice: ['pin'],
  InputDevice: ['pin'],
  DigitalInputDevice: ['pin'],
  RGBLED: ['red', 'green', 'blue'],
  Motor: ['forward', 'backward', 'enable'],
  DistanceSensor: ['echo', 'trigger'],
  RotaryEncoder: ['a', 'b'],
};

/** Blanks out comments, and strings that are not pin names, without moving anything. */
function clean(t, cpp) {
  const blank = m => m.replace(/[^\n]/g, ' ');
  return cpp
    ? t.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\.|[^"\\\n])*"/g, blank)
    : t.replace(/("""|''')[\s\S]*?\1|#[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, m =>
        /^["'](GP|GPIO)?\d+["']$/.test(m) ? m : blank(m),
      );
}

/** The arguments of the call whose bracket opens at `i`, with where each one starts. */
function args(t, i) {
  const out = [];
  let d = 0;
  let s = i + 1;
  for (let k = i; k < t.length; k++) {
    const c = t[k];
    if ('([{'.includes(c)) {
      d++;
    } else if (')]}'.includes(c)) {
      if (!--d) {
        out.push([s, t.slice(s, k)]);
        return { list: out.filter(a => a[1].trim()), end: k };
      }
    } else if (c === ',' && d === 1) {
      out.push([s, t.slice(s, k)]);
      s = k + 1;
    }
  }
  return { list: [], end: i };
}

/** All pin uses in a file: { n, at, len, by, name, use }. `by` names what holds the pin, so using one constant twice is not a conflict. */
function uses(text, kind) {
  const t = clean(text, kind === 'cpp');
  const known = new Map();
  const changed = new Set();
  const out = [];
  for (const m of t.matchAll(
    kind === 'cpp'
      ? /^[ \t]*#define[ \t]+(\w+)[ \t]+(\d+)[ \t]*$|\bconst(?:expr)?\s+(?:static\s+)?(?:unsigned\s+)?(?:int|byte|uint8_t|short|long|gpio_num_t)\s+(\w+)\s*=\s*(\d+)\s*;|^(?:static\s+)?(?:int|byte|uint8_t)\s+(\w+)\s*=\s*(\d+)\s*;/gm
      : /^([A-Za-z_]\w*)[ \t]*(?::[ \t]*\w+[ \t]*)?=[ \t]*(\d+)[ \t]*$/gm,
  )) {
    const i = m.findIndex((x, k) => k && x);
    const n = m[i];
    if (known.has(n)) {
      changed.add(n);
    }
    known.set(n, +m[i + 1]);
  }
  if (kind === 'cpp') {
    // several in one line: int red = 9, green = 10;
    for (const m of t.matchAll(
      /^[ \t]*(?:(?:static|const|constexpr|unsigned)\s+)*(?:int|byte|uint8_t|short)\s+(\w+\s*=\s*\d+\s*(?:,\s*\w+\s*=\s*\d+\s*)+);/gm,
    )) {
      for (const [, n, v] of m[1].matchAll(/(\w+)\s*=\s*(\d+)/g)) {
        if (known.has(n)) {
          changed.add(n);
        }
        known.set(n, +v);
      }
    }
  }
  for (const n of changed) {
    known.delete(n);
  }
  const add = (at, raw, use, by) => {
    const lead = raw.length - raw.trimStart().length;
    const s = raw.trim();
    const num = /^(?:["'])?(?:GP|GPIO)?(\d+)["']?$/.exec(s);
    const c = /^[A-Za-z_]\w*$/.test(s) && known.has(s);
    if (num || c) {
      out.push({
        n: num ? +num[1] : known.get(s),
        at: at + lead,
        len: s.length,
        by: c ? 'const ' + s : by,
        name: c ? s : by,
        use,
      });
    }
  };

  const line = i => t.lastIndexOf('\n', i - 1) + 1;
  const target = i => {
    const l = t.slice(line(i), i);
    const m = /^\s*((?:self\.)?[A-Za-z_]\w*)\s*(?::[^=]+)?=[^=]/.exec(l + ' ');
    return m ? m[1].replace('self.', '') : '';
  };

  const kw = (l, name, i) => {
    const k = l.find(a => new RegExp(`^\\s*${name}\\s*=[^=]`).test(a[1]));
    if (k) {
      const e = k[1].indexOf('=') + 1;
      return [k[0] + e, k[1].slice(e)];
    }
    const p = l[i];
    return p && !/^\s*\w+\s*=[^=]/.test(p[1]) ? p : undefined;
  };
  if (kind === 'mpy') {
    for (const m of t.matchAll(/\b(?:machine\.)?Pin\s*\(/g)) {
      const o = m.index + m[0].length - 1;
      const { list } = args(t, o);
      const a = kw(list, 'id', 0);
      if (!a) {
        continue;
      }
      const before = t.slice(Math.max(0, line(m.index)), m.index);
      const role = /\b(sda|scl|tx|rx|sck|mosi|miso)\s*=\s*$/.exec(before);
      const wrap = /\b(PWM|ADC|I2C|SoftI2C|SPI|UART|NeoPixel)\s*\((?:[^()]|\([^()]*\))*$/.exec(
        before,
      );
      const rest = list.map(x => x[1]).join();

      const bus =
        wrap && /^I2C$/.test(wrap[1]) ? /\bI2C\s*\(\s*(?:id\s*=\s*)?(\d)/.exec(before) : null;
      add(
        a[0],
        a[1],
        {
          role: role && role[1],
          in: wrap && wrap[1],
          out: /\bOUT\b/.test(rest),
          pull: (/PULL_(UP|DOWN)/.exec(rest) || [])[1],
          bus: bus ? +bus[1] : undefined,
        },
        `${target(m.index) || 'line ' + t.slice(0, m.index).split('\n').length}${role ? '.' + role[1] : ''}`,
      );
    }
  }
  if (kind === 'pi') {
    for (const m of t.matchAll(/\b(?:gpiozero\.)?([A-Z]\w+)\s*\(/g)) {
      const f = ZERO[m[1]];
      if (!f || /\bclass\s+$/.test(t.slice(line(m.index), m.index))) {
        continue;
      }
      const { list } = args(t, m.index + m[0].length - 1);
      const by = target(m.index) || 'line ' + t.slice(0, m.index).split('\n').length;
      f.forEach((k, i) => {
        const a = kw(list, k, i);
        if (a) {
          // gpiozero turns on a pull-up for buttons, unless the code says otherwise
          const down = /pull_up\s*=\s*False/.test(list.map(x => x[1]).join());
          add(a[0], a[1], { in: m[1], pull: down ? 'DOWN' : '' }, f.length > 1 ? `${by}.${k}` : by);
        }
      });
    }
    if (!/setmode\s*\([^)]*BOARD/.test(t)) {
      for (const m of t.matchAll(/\bGPIO\.setup\s*\(/g)) {
        const { list } = args(t, m.index + m[0].length - 1);
        const a = kw(list, 'channel', 0);
        if (!a) {
          continue;
        }
        const rest = list.map(x => x[1]).join();
        const use = {
          out: /\bOUT\b/.test(rest),
          pull: (/PUD_(UP|DOWN)/.exec(rest) || [])[1],
        };
        if (/^\s*[[(]/.test(a[1])) {
          const o = a[1].search(/[[(]/);
          for (const x of args(a[1], o).list) {
            add(a[0] + x[0], x[1], use, 'pin ' + x[1].trim());
          }
        } else {
          add(a[0], a[1], use, 'pin ' + a[1].trim());
        }
      }
    }
  }
  if (kind === 'cpp') {
    for (const m of t.matchAll(/\bpinMode\s*\(/g)) {
      const { list } = args(t, m.index + m[0].length - 1);
      if (list[0]) {
        add(
          list[0][0],
          list[0][1],
          {
            out: /\bOUTPUT\b/.test((list[1] || [])[1] || ''),
            pull: (/INPUT_PULL_?(UP|DOWN)/.exec((list[1] || [])[1] || '') || [])[1],
          },
          'pin ' + list[0][1].trim(),
        );
      }
    }
  }
  if (kind === 'cpp') {
    for (const m of t.matchAll(/\b(\w+)\.attach\s*\(|\b(analogRead|analogWrite)\s*\(/g)) {
      const { list } = args(t, m.index + m[0].length - 1);
      if (list[0]) {
        const raw = list[0][1].trim();
        // the type of the object tells the part: Servo arm; ... arm.attach(9)
        const type = m[1] && new RegExp(`\\b([A-Z]\\w*)\\s+(?:\\w+\\s*,\\s*)*${m[1]}\\b`).exec(t);
        add(
          list[0][0],
          list[0][1],
          { in: m[1] ? (type ? type[1] : m[1]) : { analogRead: 'ADC', analogWrite: 'PWM' }[m[2]] },
          m[1] || 'pin ' + raw,
        );
      }
    }
  }
  return { t, out: out.sort((a, b) => a.at - b.at) };
}

/** Code under if, else, try or a different function does not have to run together with the rest. */
function branch(t, at) {
  const l = t.slice(0, at).split('\n');
  let ind = /^\s*/.exec(l.at(-1) + 'x')[0].length;
  const own = [];
  for (let i = l.length - 2; i >= 0 && ind > 0; i--) {
    if (!l[i].trim()) {
      continue;
    }
    const n = /^\s*/.exec(l[i])[0].length;
    if (n < ind) {
      ind = n;
      if (
        /^\s*(if|elif|else|except|def)\b/.test(l[i]) &&
        !/__name__/.test(l[i]) &&
        !/def\s+(__init__|main|setup)\b/.test(l[i])
      ) {
        own.push(i);
      }
    }
  }
  return own.join();
}

const kindOf = (lang, text) =>
  lang === 'python'
    ? /^\s*(from|import)\s+(machine|umachine)\b/m.test(text)
      ? 'mpy'
      : /^\s*(from|import)\s+(gpiozero|RPi)\b/m.test(text)
        ? 'pi'
        : null
    : /\bpinMode\s*\(/.test(text)
      ? 'cpp'
      : null;

/** Problems in a file as { at, len, text, error }. */
function check(text, lang, chip) {
  const kind = kindOf(lang, text);
  if (!kind) {
    return [];
  }
  const c = CHIPS[kind === 'pi' ? 'pi' : chip];
  const { t, out } = uses(text, kind);
  const bad = [];
  const P = n => (kind === 'pi' || !c || !c.rp2 ? 'GPIO' : 'GP') + n;
  const first = new Map();
  const slices = new Map();
  const row = i => t.slice(0, i).split('\n').length;
  const say = (u, text, error) => bad.push({ at: u.at, len: u.len, text, error: !!error });
  for (const u of out) {
    if (c) {
      if (!c.io.includes(u.n)) {
        say(u, `${P(u.n)} does not exist on the ${c.name}.`, true);
        continue;
      }
      if (c.flash && c.flash.includes(u.n)) {
        say(
          u,
          `${P(u.n)} is normally wired to the flash memory of the ${c.name}. Using it usually crashes the board.`,
        );
      }
      if (
        c.input &&
        c.input.includes(u.n) &&
        (u.use.out ||
          ['PWM', 'NeoPixel'].includes(u.use.in) ||
          /^(tx|sck|mosi|sda|scl)$/.test(u.use.role || ''))
      ) {
        say(u, `${P(u.n)} can only be an input on the ${c.name}.`, true);
      } else if (c.input && c.input.includes(u.n) && u.use.pull) {
        say(u, `${P(u.n)} has no built-in pull resistor on the ${c.name}. Add one to the circuit.`);
      }
      if (u.use.in === 'ADC' && !c.adc.includes(u.n)) {
        say(
          u,
          `${P(u.n)} cannot read a voltage on the ${c.name}. Use ${c.rp2 ? 'GP26, GP27 or GP28' : 'one of ' + c.adc.filter(n => !(c.flash || []).includes(n)).join(', ')}.`,
          true,
        );
      }
      if (
        c.rp2 &&
        u.use.bus !== undefined &&
        /^(sda|scl)$/.test(u.use.role || '') &&
        u.n % 4 !== u.use.bus * 2 + (u.use.role === 'scl')
      ) {
        say(
          u,
          `${P(u.n)} cannot be ${u.use.role.toUpperCase()} of I2C ${u.use.bus} on the ${c.name}.`,
          true,
        );
      }
    }
    const here = branch(t, u.at);
    const k = first.get(u.n);
    if (!k) {
      first.set(u.n, { ...u, here });
    } else if (k.by !== u.by && k.here === here) {
      say(u, `${P(u.n)} is already used by ${k.name} on line ${row(k.at)}.`);
    }
    if (c && c.rp2 && u.use.in === 'PWM') {
      const s = u.n % 16;
      const o = slices.get(s);
      if (o && o.n !== u.n) {
        say(
          u,
          `${P(u.n)} and ${P(o.n)} share one PWM channel, so both always get the same signal.`,
        );
      } else {
        slices.set(s, u);
      }
    }
  }
  return bad;
}

let out;
const timers = new Map();
const chip = () => U.cfg().get('pins.board', '');

function run(d) {
  if (
    !out ||
    d.uri.scheme === 'git' ||
    (!/^(python|cpp|c|arduino)$/.test(d.languageId) && !/\.ino$/.test(d.uri.path))
  ) {
    return;
  }
  if (!U.cfg().get('pins.check', true) || d.lineCount > 5000) {
    return out.delete(d.uri);
  }
  const l = check(d.getText(), d.languageId === 'python' ? 'python' : 'cpp', chip());
  if (!l.length) {
    return out.delete(d.uri);
  }
  out.set(
    d.uri,
    l.map(b => {
      const x = new vscode.Diagnostic(
        new vscode.Range(d.positionAt(b.at), d.positionAt(b.at + b.len)),
        b.text,
        b.error ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning,
      );
      x.source = 'Pins';
      return x;
    }),
  );
}

function activate(ctx) {
  out = vscode.languages.createDiagnosticCollection('Pins');
  const all = () => vscode.workspace.textDocuments.forEach(run);
  const soon = d => {
    const k = d.uri.toString();
    clearTimeout(timers.get(k));
    timers.set(
      k,
      setTimeout(() => {
        timers.delete(k);
        if (!d.isClosed) {
          run(d);
        }
      }, 600),
    );
  };
  let asked;
  const ask = d => {
    if (
      asked ||
      chip() ||
      d.languageId !== 'python' ||
      kindOf('python', d.getText()) !== 'mpy' ||
      !U.cfg().get('pins.check', true) ||
      !vscode.workspace.workspaceFolders
    ) {
      return;
    }
    asked = true;
    vscode.window
      .showInformationMessage(
        'Which board is this code for? Copper can then warn about pins it does not have.',
        'Choose board',
      )
      .then(a => a && vscode.commands.executeCommand('copper.pins.board'));
  };
  ctx.subscriptions.push(
    out,
    vscode.workspace.onDidOpenTextDocument(run),
    vscode.workspace.onDidChangeTextDocument(e => e.contentChanges.length && soon(e.document)),
    vscode.workspace.onDidSaveTextDocument(ask),
    vscode.workspace.onDidCloseTextDocument(d => out.delete(d.uri)),
    vscode.workspace.onDidChangeConfiguration(e => {
      if (e.affectsConfiguration('copper.pins')) {
        all();
      }
    }),
  );
  all();
  U.command('copper.pins.board', async () => {
    const p = await vscode.window.showQuickPick(
      [
        ...Object.entries(CHIPS)
          .filter(([k]) => k !== 'pi')
          .map(([k, c]) => ({ label: c.name, k, description: k === chip() ? 'in use' : '' })),
        { label: 'Another board', k: '', description: 'Only look for pins that are used twice' },
      ],
      { placeHolder: 'Which board is the code in this folder for?' },
    );
    if (p) {
      await U.cfg().update(
        'pins.board',
        p.k || undefined,
        vscode.workspace.workspaceFolders
          ? vscode.ConfigurationTarget.Workspace
          : vscode.ConfigurationTarget.Global,
      );
    }
  });
}

module.exports = { activate, check, uses, CHIPS };

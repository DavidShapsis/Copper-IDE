'use strict';
// Says in plain words what the end of a Python error means, and where it happened. Rules only, no AI. No VS Code code in
// here, so it is easy to test.
const { distance } = require('./fix');

/** What MicroPython's error numbers mean. Where a number has two usual causes, the line that failed decides. */
const NUMBERS = {
  1: 'This is not allowed here.',
  2: 'A file or folder was not found. Check its name, and whether it is on the board.',
  5: 'A device did not answer. Check its wiring, power and address.',
  12: 'The board ran out of memory for this.',
  13: 'Access was denied.',
  16: 'This part of the board is in use already.',
  17: 'A file or folder with this name exists already.',
  19: 'No device answered. Check its wiring, power and address.',
  22: 'A value is not allowed here.',
  28: 'The storage is full.',
  30: 'The storage is read only.',
  98: 'This network port is still in use. Reset the board, or set SO_REUSEADDR.',
  103: 'The network connection was cut off.',
  104: 'The other side closed the connection.',
  110: 'Something did not answer in time.',
  111: 'The other side refused the connection. Is the server running, with this port?',
  113: 'The other computer cannot be reached. Check the network and the address.',
  116: 'Something did not answer in time.',
};
const BUS = /i2c|readfrom|writeto|sensor|oled|ssd1306|sh1106|lcd|bme|bmp|mpu|bno|scan\(/i;
const NET = /connect|socket|urequests|requests|wlan|recv|send|mqtt|ntptime/i;
/** Modules that only some firmware has, and what they need. */
const FIRMWARE = {
  network:
    'This board has no Wi-Fi, or its firmware does not support it. On a Pico W, install the firmware for the Pico W.',
  bluetooth: 'This board has no Bluetooth, or its firmware does not support it.',
  rp2: 'The module rp2 only exists on the Pico and other boards with an RP2040 or RP2350.',
  esp32: 'The module esp32 only exists on ESP32 boards.',
  machine: 'The module machine only exists on a MicroPython board. Use Run File on Board.',
  numpy: 'numpy does not run on a microcontroller. Some firmware has ulab instead.',
  board: 'The module board belongs to CircuitPython. In MicroPython, use machine.Pin.',
  digitalio: 'The module digitalio belongs to CircuitPython. In MicroPython, use machine.Pin.',
  busio:
    'The module busio belongs to CircuitPython. In MicroPython, use machine.I2C or machine.SPI.',
};

const near = (name, source) => {
  const words = new Set(source.match(/[A-Za-z_]\w*/g) || []);
  words.delete(name);
  let best;
  let top = Math.max(1, Math.floor(name.length / 3)) + 1;
  for (const w of words) {
    const d = w.toLowerCase() === name.toLowerCase() ? 0.5 : distance(w, name);
    if (Math.abs(w.length - name.length) < 3 && d < top) {
      top = d;
      best = w;
    }
  }
  return best;
};

/** [what the error looks like, what to say]. The first one that fits counts. */
const RULES = [
  [
    /^(?:ImportError|ModuleNotFoundError): no module named '?([\w.]+)'?/i,
    (m, c) =>
      c.board && FIRMWARE[m[1]]
        ? FIRMWARE[m[1]]
        : {
            say: `The library ${m[1]} is not ${c.board ? 'on the board' : 'installed'}.`,
            module: m[1],
          },
  ],
  [
    /^ImportError: (?:can't import name (\w+)|cannot import name '(\w+)')/,
    m =>
      `The library has nothing called ${m[1] || m[2]}. Check the spelling, or whether one of your own files has the same name as the library.`,
  ],
  [
    /^NameError: (?:local variable '?(\w+)'? referenced|name '(\w+)' (?:isn't|is not) defined)/,
    (m, c) => {
      const name = m[1] || m[2];
      if (/^(sleep|sleep_ms|time)$/.test(name)) {
        return `${name} is not known here. Add "${name === 'time' ? 'import time' : `from time import ${name}`}" at the top.`;
      }
      const w = near(name, c.source);
      return `${name} is not known here.${w ? ` Did you mean ${w}?` : ' Check the spelling, or define or import it first.'}`;
    },
  ],
  [
    /^UnboundLocalError:.*?'(\w+)'/,
    m =>
      `${m[1]} is used in this function before it has a value. To change the outer one, add "global ${m[1]}" first.`,
  ],
  [
    /^IndentationError: expected an indented block/,
    () => 'The lines after a colon must be indented, with 4 spaces.',
  ],
  [
    /^IndentationError|^TabError/,
    () =>
      'The spaces at the start of this line do not match the lines around it. Use 4 spaces for each level, and no tabs.',
  ],
  [
    /^SyntaxError: '?([([{])'? was never closed/,
    m => `The bracket ${m[1]} is opened here but never closed.`,
  ],
  [/^SyntaxError: expected ':'/, () => 'A colon is missing at the end of this line.'],
  [
    /^SyntaxError: unterminated string|^SyntaxError: EOL while/,
    () => 'A text is not closed. Add the missing quote.',
  ],
  [
    /^SyntaxError/,
    (m, c) =>
      /^\s*(if|elif|else|for|while|def|class|try|except|finally|with)\b[^#]*[^:\s#]\s*(#.*)?$/.test(
        c.line,
      )
        ? 'A colon is missing at the end of this line.'
        : 'Python cannot read this line. Look for a missing bracket, quote, comma or colon here or in the line above.',
  ],
  [
    /^AttributeError: 'NoneType' object has no attribute '(\w+)'/,
    m => `The part before .${m[1]} is None, so an earlier step gave nothing back.`,
  ],
  [
    /^AttributeError: (?:type object |module )?'?([\w.]+)'? (?:object )?has no attribute '(\w+)'/,
    (m, c) => {
      const w = near(m[2], c.source.replace(new RegExp(`\\b${m[2]}\\b`, 'g'), ''));
      return `${m[1]} has nothing called ${m[2]}.${w ? ` Did you mean ${w}?` : ' Check the spelling.'}`;
    },
  ],
  [
    /^TypeError: (?:(\w+)\(\) )?(?:function )?(?:takes|missing|expected).*(?:argument|positional)/,
    () => 'This is called with too many or too few values in the brackets.',
  ],
  [
    /^TypeError: (?:can't convert '?(\w+)'? object to (\w+) implicitly|can only concatenate str \(not "(\w+)"\)|unsupported types? for)/,
    () =>
      'Text and numbers are mixed here. Use str(...) to make text, or int(...) to make a number.',
  ],
  [
    /^TypeError: unsupported operand/,
    () =>
      'These two kinds of values do not work together. Text from input or a file needs int(...) or float(...) first.',
  ],
  [
    /^TypeError: '?NoneType'? object (?:isn't|is not) (\w+)/,
    () => 'This is None, so an earlier step gave nothing back.',
  ],
  [
    /^TypeError: '?(\w+)'? object (?:isn't|is not) callable/,
    m =>
      `This is a ${m[1]}, not a function, so it cannot have () after it. Maybe a variable has the name of a function.`,
  ],
  [
    /^IndexError/,
    () =>
      'The list is shorter than this position. Positions start at 0, so the last one is len(...) - 1.',
  ],
  [
    /^KeyError: (.+)/,
    m => `The dictionary has no entry ${m[1]}. Check the spelling, or use .get(...).`,
  ],
  [/^ZeroDivisionError/, () => 'Something is divided by zero here. Check the value first.'],
  [
    /^ValueError: bad (SCL|SDA|SCK|MOSI|MISO|TX|RX) pin/i,
    m => `This pin cannot be ${m[1].toUpperCase()} for this bus. The pinout shows which pins can.`,
  ],
  [
    /^ValueError: (?:invalid pin|expecting a pin|Pin.*(?:invalid|unknown))/i,
    () => 'This board does not have that pin, or it cannot do this job. Check the pinout.',
  ],
  [
    /^ValueError: (?:invalid syntax for (?:int|integer|number)|could not convert|invalid literal)/,
    () => 'This text is not a number, so it cannot be turned into one.',
  ],
  [
    /^MemoryError/,
    () =>
      'The board ran out of memory. Import less, use smaller lists, or call gc.collect() before this line.',
  ],
  [
    /^RecursionError|^RuntimeError: max(?:imum)? recursion/,
    () => 'A function calls itself without an end.',
  ],
  [
    /^OSError: (?:\[Errno )?-?(\d+)\]?/,
    (m, c) => {
      const n = Number(m[1]);
      if ([5, 19, 110, 116].includes(n) && BUS.test(c.line)) {
        return {
          say: 'The I2C device did not answer. Check SDA, SCL, power and the address.',
          scan: c.board,
        };
      }
      if ([110, 116].includes(n) && NET.test(c.line)) {
        return 'The network did not answer in time. Check the Wi-Fi connection and the address.';
      }
      if (n === 2 && NET.test(c.line) && /getaddrinfo|request|connect/.test(c.line)) {
        return 'The address could not be looked up. Is the board connected to Wi-Fi?';
      }
      return NUMBERS[n];
    },
  ],
  [/^(?:FileNotFoundError|OSError: .*ENOENT)/, () => NUMBERS[2]],
  [/^PermissionError/, () => NUMBERS[13]],
  [
    /^(?:OSError|RuntimeError): .*Wifi/i,
    () =>
      'The Wi-Fi of the board had a problem. Switch it off and on with wlan.active(False), then wlan.active(True).',
  ],
];

/**
 * Explains the last error in a text.
 * @param read gives the text of a file, or '' when it is unknown. "<stdin>" is the script itself.
 * @returns undefined, or { error, say, file, line, module, scan }
 */
function explain(text, { board = false, read = () => '' } = {}) {
  const lines = text.replace(/\r/g, '').split('\n');
  const start = lines.findLastIndex(l => /^\s*Traceback \(most recent call last\)/.test(l));
  // A mistake in the code itself has no "Traceback" line in normal Python.
  const from = start >= 0 ? start : lines.findLastIndex(l => /^\s*File "[^"]+", line \d+/.test(l));
  if (from < 0) {
    return undefined;
  }
  const at = lines.findIndex(
    (l, i) =>
      i > from &&
      /^[A-Z]\w*(?:\.\w+)*(?:Error|Exception|Interrupt|Exit|Iteration)?(?::|$)/.test(l) &&
      !/^Traceback/.test(l),
  );
  const error = at < 0 ? '' : lines[at].trim();
  if (!error || /^(KeyboardInterrupt|SystemExit)/.test(error)) {
    return undefined;
  }
  // The deepest place that is the user's own code says more than one inside a library.
  const places = lines
    .slice(from, at)
    .map(l => /^\s*File "([^"]+)", line (\d+)/.exec(l))
    .filter(Boolean)
    .map(m => ({ file: m[1], line: Number(m[2]) }));
  const own = places.filter(
    p => !/^<(?!stdin)|site-packages|[\\/]lib[\\/]|^lib\/|^\/lib\//.test(p.file),
  );
  const { file, line } = own.at(-1) || places.at(-1) || {};
  const source = (file && read(file)) || '';
  const code = source.split(/\r?\n/)[line - 1] || '';
  for (const [form, tell] of RULES) {
    const m = form.exec(error);
    const r = m && tell(m, { board, source, line: code });
    if (r) {
      return { error, file, line, ...(typeof r === 'string' ? { say: r } : r) };
    }
  }
  return { error, file, line };
}

module.exports = { explain };

'use strict';
// Libraries for MicroPython boards, finding I2C devices, and what to do when a program on a board fails.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const U = require('./util');
const B = require('./boards');
const { explain } = require('./errors');
const { uses } = require('./pincheck');

/** MicroPython's own library index, the one that its "mip" uses. */
const INDEX = 'https://micropython.org/pi/v2';
/** Libraries that are not in the index. Each has a fixed version, whose files were checked. */
let extra;
let official;

const known = () => (extra ||= JSON.parse(fs.readFileSync(U.res('boardlibs.json'), 'utf8')));

async function get(url, json) {
  const host = new URL(url).host;
  const r = await fetch(url, { signal: AbortSignal.timeout(30000) }).catch(() => {
    throw new Error(`Could not reach ${host}. Check your internet connection and try again.`);
  });
  if (!r.ok) {
    throw new Error(
      r.status === 404
        ? `Nothing was found at ${url}.`
        : `${host} answered with error ${r.status}.`,
    );
  }
  return json ? r.json() : Buffer.from(await r.arrayBuffer());
}

async function index() {
  official ||= Object.values((await get(`${INDEX}/index.json`, true)).packages).map(p => ({
    module: p.name,
    about: p.description || 'MicroPython library',
    official: true,
  }));
  return official;
}

/** Turns "github:user/repo/file" and links to a page on GitHub into the address of the file itself. */
function address(link) {
  const raw = (user, repo, ref, file) =>
    `https://raw.githubusercontent.com/${user}/${repo}/${ref}/${file}`;
  const short = /^github:([^/]+)\/([^/@]+)\/?([^@]*?)(?:@(.+))?$/.exec(link);
  if (short) {
    return raw(short[1], short[2], short[4] || 'HEAD', short[3] || 'package.json');
  }
  const page =
    /^https:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?(?:\/(?:blob|tree)\/([^/]+)(?:\/(.+?))?)?\/?$/.exec(
      link,
    );
  if (page) {
    return raw(page[1], page[2], page[3] || 'HEAD', page[4] || 'package.json');
  }
  return link;
}

/** A place below /lib. A list from the internet must not be able to write anywhere else. */
function target(name) {
  const p = path.posix.normalize(name);
  if (p.startsWith('..') || p.startsWith('/') || !/\.(py|mpy)$/.test(p)) {
    throw new Error(`The library wants to write to ${name}, which is not allowed.`);
  }
  return `/lib/${p}`;
}

/** The files of a package list: [[where on the board, from where]]. Follows the packages that it needs. */
async function files(url, seen = new Set()) {
  if (seen.has(url) || seen.size > 20) {
    return [];
  }
  seen.add(url);
  const list = await get(url, true);
  const base = url.slice(0, url.lastIndexOf('/') + 1);
  const out = [
    ...(list.hashes || []).map(([n, h]) => [target(n), `${INDEX}/file/${h.slice(0, 2)}/${h}`]),
    ...(list.urls || []).map(([n, u]) => [
      target(n),
      /^(https:|github:)/.test(u) ? address(u) : new URL(u, base).href,
    ]),
  ];
  for (const [name] of list.deps || []) {
    const next = /^(https:|github:)/.test(name)
      ? address(name)
      : `${INDEX}/package/py/${name}/latest.json`;
    out.push(...(await files(next, seen)));
  }
  return out;
}

const plan = lib =>
  lib.files
    ? lib.files.map(([to, from]) => [
        target(to),
        `https://raw.githubusercontent.com/${lib.repo}/${lib.commit}/${from}`,
      ])
    : files(lib.url || `${INDEX}/package/py/${lib.module}/latest.json`);

/** The library that provides a module, for example umqtt.simple for umqtt. */
async function find(module) {
  const top = module.split('.')[0];
  const own = known().find(l => l.module === top || (l.also || []).includes(top));
  if (own) {
    return own;
  }
  const all = await index();
  return (
    all.find(l => l.module === module) ||
    all.find(l => l.module === top) ||
    all.find(l => l.module.startsWith(`${top}.`))
  );
}

/** Downloads on this computer and copies to the board, so the board needs no Wi-Fi. */
async function install(port, lib) {
  const name = lib.module;
  const n = await U.progress(`Installing ${name} on the board`, async () => {
    const list = await plan(lib);
    if (!list.length) {
      throw new Error(`${name} has no files to install.`);
    }
    const ready = [];
    for (const [to, from] of list) {
      ready.push([to, await get(from)]); // everything first, so that a lost connection leaves nothing half done
    }
    const c = await B.connect(port);
    await B.halt(c);
    const { impl } = await c.board.info();
    if (!/^micropython\b/.test(impl)) {
      throw new Error(
        'This works with MicroPython. For CircuitPython, copy the library to the CIRCUITPY drive.',
      );
    }
    const made = new Set();
    for (const [to, data] of ready) {
      const parts = to.split('/').slice(1, -1);
      for (let i = 1; i <= parts.length; i++) {
        const dir = `/${parts.slice(0, i).join('/')}`;
        if (!made.has(dir)) {
          await c.board.mkdir(dir).catch(() => {}); // there already
          made.add(dir);
        }
      }
      await c.board.write(to, data);
    }
    return ready.length;
  });
  await vscode.commands.executeCommand('copper.board.refresh');
  return n;
}

async function choose(node) {
  const LINK = '$(link) From a link on GitHub...';
  const own = known().map(l => ({ label: l.module, detail: l.about, description: l.repo, l }));
  const all = await U.progress('Reading the list of libraries...', () => index()).catch(e => {
    U.log('Libraries:', e.message);
    return []; // the ones that Copper knows still work, if GitHub can be reached
  });
  const items = [
    ...own,
    ...all.map(l => ({ label: l.module, detail: l.about, description: 'MicroPython', l })),
  ].sort((a, b) => a.label.localeCompare(b.label));
  const pick = await vscode.window.showQuickPick([{ label: LINK }, ...items], {
    placeHolder: 'Library to install on the board. Type a name or a part, such as OLED.',
    matchOnDetail: true,
  });
  if (!pick) {
    return;
  }
  let lib = pick.l;
  if (!lib) {
    const link = await vscode.window.showInputBox({
      prompt: 'Link to a library with a package.json, or to one .py file',
      placeHolder: 'https://github.com/user/library',
      validateInput: v =>
        /^(https:\/\/|github:)\S+$/.test(v.trim()) ? undefined : 'Start with https:// or github:',
    });
    if (!link) {
      return;
    }
    const url = address(link.trim());
    const file = decodeURIComponent(url.split(/[?#]/)[0].split('/').at(-1));
    lib = /\.py$/.test(file)
      ? { module: file.replace(/\.py$/, ''), one: [[file, url]] }
      : { module: link.trim().replace(/\/$/, '').split('/').at(-1), url };
    if (lib.one) {
      lib = {
        module: lib.module,
        url: `data:application/json,${encodeURIComponent(JSON.stringify({ urls: lib.one }))}`,
      };
    }
  }
  const port = await B.pickPort(node);
  if (port) {
    const n = await install(port, lib);
    vscode.window.showInformationMessage(
      `${lib.module} is on the board (${n} ${n === 1 ? 'file' : 'files'} in /lib).`,
    );
  }
}

/** Pins for I2C that are common on each chip, as [SDA, SCL]. */
const PINS = {
  Pico: [...Array(14).keys()].map(i => [i * 2, i * 2 + 1]).filter(([a]) => a !== 22 && a !== 24),
  'ESP32-S3': [
    [8, 9],
    [5, 6],
    [4, 5],
    [17, 18],
    [41, 42],
    [1, 2],
  ],
  'ESP32-S2': [
    [8, 9],
    [5, 6],
    [4, 5],
    [33, 35],
    [1, 2],
  ],
  'ESP32-C3': [
    [8, 9],
    [5, 6],
    [6, 7],
    [4, 5],
    [0, 1],
  ],
  'ESP32-C6': [
    [6, 7],
    [22, 23],
    [4, 5],
  ],
  ESP32: [
    [21, 22],
    [33, 32],
    [4, 5],
    [25, 26],
    [13, 14],
  ], // never 6 to 11, which belong to the flash memory
};

function chipOf(machine) {
  const m = /RP2\d\d\d/i.test(machine) ? 'Pico' : (/ESP32-?([SC]\d)?/i.exec(machine) || [])[0];
  return (
    m &&
    m
      .toUpperCase()
      .replace(/^ESP32-?([SC]\d)$/, 'ESP32-$1')
      .replace('PICO', 'Pico')
  );
}

/** Runs on the board: looks for devices on pairs of pins, and leaves the pins as inputs. */
const scanner = pairs => `from machine import Pin, SoftI2C
for a, b in ${JSON.stringify(pairs)}:
    try:
        r = SoftI2C(scl=Pin(b), sda=Pin(a), freq=100000, timeout=1000).scan()
        print(a, b, *r)
    except Exception as e:
        print(a, b, 'x')
    try:
        Pin(a, Pin.IN); Pin(b, Pin.IN)
    except Exception:
        pass
`;

/** SDA and SCL as the open file uses them. */
function pinsIn(doc) {
  if (!doc || doc.languageId !== 'python') {
    return undefined;
  }
  const all = uses(doc.getText(), 'mpy').out;
  const pin = role => (all.find(u => u.use && String(u.use.role).toLowerCase() === role) || {}).n;
  const [a, b] = [pin('sda'), pin('scl')];
  return a === undefined || b === undefined ? undefined : [a, b];
}

async function scan(node) {
  const port = await B.pickPort(node);
  if (!port) {
    return;
  }
  const c = await B.connect(port);
  await B.halt(c);
  const info = await c.board.info();
  const chip = chipOf(info.machine);
  const doc = (U.editor() || {}).document;
  const own = pinsIn(doc);
  const pick = await vscode.window.showQuickPick(
    [
      ...(own
        ? [
            {
              label: `Pins of ${path.basename(doc.uri.path)}`,
              description: `SDA ${own[0]}, SCL ${own[1]}`,
              pairs: [own],
            },
          ]
        : []),
      ...(PINS[chip]
        ? [
            {
              label: 'Try all usual I2C pins',
              description: chip,
              detail: `Sends short signals on pins ${[...new Set(PINS[chip].flat())].sort((a, b) => a - b).join(', ')}. Do not use it while motors or relays are connected to them.`,
              pairs: PINS[chip],
            },
          ]
        : []),
      { label: 'Other pins...' },
    ],
    { placeHolder: 'Where are the I2C devices connected?' },
  );
  if (!pick) {
    return;
  }
  let { pairs } = pick;
  if (!pairs) {
    const text = await vscode.window.showInputBox({
      prompt: 'Pin numbers of SDA and SCL',
      placeHolder: '4, 5',
      validateInput: v =>
        /^\s*\d{1,2}\s*[, ]\s*\d{1,2}\s*$/.test(v) ? undefined : 'Two numbers, such as 4, 5',
    });
    if (!text) {
      return;
    }
    pairs = [text.match(/\d+/g).map(Number)];
  }
  const { out } = await U.progress('Looking for I2C devices...', () =>
    c.board.session(() => c.board.exec(scanner(pairs), { timeout: 60000 })),
  );
  const names = JSON.parse(fs.readFileSync(U.res('i2c.json'), 'utf8'));
  const found = [];
  let stuck;
  for (const line of out.split(/\r?\n/)) {
    const [a, b, ...r] = line.trim().split(/\s+/);
    if (r.length > 40) {
      stuck = [a, b]; // every address answers when SDA is held low
      continue;
    }
    for (const n of r.filter(x => /^\d+$/.test(x)).map(Number)) {
      const hex = `0x${n.toString(16).padStart(2, '0')}`;
      const maybe = names[hex] || [];
      found.push({
        label: hex,
        description: `SDA ${a}, SCL ${b}`,
        detail: maybe.length
          ? `Maybe ${maybe.slice(0, 4).join(', ')}${maybe.length > 4 ? ` or ${maybe.length - 4} others` : ''}`
          : 'Unknown device',
        code: `i2c = SoftI2C(sda=Pin(${a}), scl=Pin(${b}))  # device at ${hex}`,
      });
    }
  }
  if (!found.length) {
    vscode.window.showWarningMessage(
      stuck
        ? `SDA on pin ${stuck[0]} is always low. Check for a short circuit, and that SDA and SCL are not swapped.`
        : 'No I2C device answered. Check that SDA and SCL are not swapped, that the device has power and ground, and that there are pull-up resistors. Most modules have them.',
    );
    return;
  }
  const chosen = await vscode.window.showQuickPick(found, {
    placeHolder: `${found.length} ${found.length === 1 ? 'device' : 'devices'} found. Choose one to copy the code for it.`,
    matchOnDetail: true,
  });
  if (chosen) {
    await vscode.env.clipboard.writeText(chosen.code);
    vscode.window.setStatusBarMessage('Code copied', 3000);
  }
}

/** Finds the file on this computer that an error names. A script that ran on the board is "<stdin>" there. */
function local(name, script) {
  if (!name || name === '<stdin>') {
    return script;
  }
  const near = [path.dirname(script), U.folder()].filter(Boolean);
  return (path.isAbsolute(name) ? [name] : near.map(d => path.join(d, name))).find(f =>
    fs.existsSync(f),
  );
}

const text = f => {
  try {
    return fs.readFileSync(f, 'utf8');
  } catch {
    return '';
  }
};

/** Shows what an error means, with the buttons that help. Used for boards and for programs on this computer. */
async function tell(output, script, port) {
  if (!U.cfg().get('errors.explain', true)) {
    return;
  }
  const e = explain(output, { board: !!port, read: f => text(local(f, script)) });
  // without a rule for this error, an assistant can still look at it
  const helper = require('./todo').helper();
  if (!e || (!e.say && !port && !helper)) {
    return;
  }
  const file = local(e.file, script);
  if (!file && !port) {
    return; // typed into Python itself, or on another computer
  }
  const place = file && e.line ? `${path.basename(file)}, line ${e.line}: ` : '';
  const buttons = [];
  // The missing library may be a file of this project.
  const mine =
    e.module &&
    port &&
    [path.dirname(script), U.folder()]
      .filter(Boolean)
      .flatMap(d => [path.join(d, `${e.module}.py`), path.join(d, e.module)])
      .find(f => fs.existsSync(f));
  if (mine) {
    buttons.push(`Copy ${path.basename(mine)} to Board`);
  } else if (e.module && port) {
    buttons.push('Install on Board');
  }
  if (e.scan) {
    buttons.push('Find I2C Devices');
  }
  const fix = file && e.line && helper ? `Fix with ${helper}` : '';
  if (fix) {
    buttons.push(fix);
  }
  if (file && e.line) {
    buttons.push('Go to Line');
  }
  const answer = await vscode.window.showWarningMessage(place + (e.say || e.error), ...buttons);
  if (answer && (answer === 'Go to Line' || answer === fix)) {
    const at = new vscode.Position(e.line - 1, 0);
    const uri = vscode.Uri.file(file);
    await vscode.window.showTextDocument(uri, { selection: new vscode.Range(at, at) });
    if (answer === fix) {
      await vscode.commands.executeCommand('copper.todo.error', {
        uri: uri.toString(),
        line: e.line - 1,
        text: e.say || e.error,
        output: output.slice(-3000),
        board: !!port,
        again: true,
      });
    }
  } else if (answer === 'Find I2C Devices') {
    await scan({ kind: 'port', path: port });
  } else if (answer === 'Install on Board') {
    const lib = await find(e.module);
    if (!lib) {
      throw new Error(
        `No library called ${e.module} is known. If you have a link to it, use Install Library on Board.`,
      );
    }
    await install(port, lib);
    await again(`${lib.module} is on the board.`, script);
  } else if (answer) {
    await B.copyTo(port, '/', mine);
    await vscode.commands.executeCommand('copper.board.refresh');
    await again(`${path.basename(mine)} is on the board.`, script);
  }
}

async function again(what, script) {
  if (await vscode.window.showInformationMessage(what, 'Run Again')) {
    await vscode.commands.executeCommand('copper.board.run', vscode.Uri.file(script));
  }
}

function activate() {
  U.command('copper.board.library', choose);
  U.command('copper.board.i2c', scan);
}

module.exports = { activate, tell, find, plan, address, target, chipOf, PINS };

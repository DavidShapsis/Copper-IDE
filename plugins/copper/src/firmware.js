'use strict';
// Installs MicroPython on boards.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const B = require('./boards');
const Envs = require('./envs');

const KIND = [
  {
    label: 'MicroPython',
    description: 'The official builds from micropython.org',
    id: 'micropython',
  },
  {
    label: 'MicroPython from the board maker',
    description: 'Pimoroni and other builds with extra drivers',
    id: 'maker',
  },
  {
    label: 'CircuitPython',
    description: 'For boards that show up as a USB drive',
    id: 'circuitpython',
  },
  { label: 'A firmware file on this computer', description: '.uf2 or .bin', id: 'file' },
];

const COMMON = [
  'RPI_PICO',
  'RPI_PICO_W',
  'RPI_PICO2',
  'RPI_PICO2_W',
  'ESP32_GENERIC',
  'ESP32_GENERIC_S3',
  'ESP32_GENERIC_C3',
  'SEEED_XIAO_SAMD21',
];

const THONNY = 'https://raw.githubusercontent.com/thonny/thonny/master/data/';
const LISTS = {
  maker: 'micropython-variants-uf2.json',
  circuitpython: 'circuitpython-variants-uf2.json',
};

const catalog = () => JSON.parse(fs.readFileSync(U.res('firmware.json'), 'utf8'));
const chip = m =>
  m === 'rp2' ? 'RP2040 or RP2350' : m.replace(/^esp32(\w+)/, 'esp32-$1').toUpperCase();
const family = m => (/^rp2/.test(m) ? 'rp2' : m);

/** Every build of one board on its micropython.org page, newest first. */
function builds(html, board, ext) {
  const re = new RegExp(
    `/resources/firmware/(${board}(?:-([A-Z0-9_]+))?-(\\d{8})-v(\\d[\\d.]*)(-preview\\.\\d+\\.g[0-9a-f]+)?\\.${ext})(?=["'?])`,
    'g',
  );
  const seen = new Set();
  const out = [];
  for (const m of html.matchAll(re)) {
    if (!seen.has(m[1])) {
      seen.add(m[1]);
      out.push({
        name: m[1],
        variant: m[2] || '',
        date: m[3],
        version: m[4],
        preview: !!m[5],
        url: `https://micropython.org/resources/firmware/${m[1]}`,
      });
    }
  }
  return out.sort((a, b) => a.preview - b.preview || b.date.localeCompare(a.date));
}

/** The lists Thonny keeps for maker builds and CircuitPython, in the shape of our own catalog. */
const fromThonny = (list, kind) =>
  list
    .filter(x => kind !== 'maker' || !/^https:\/\/micropython\.org\//.test(x.info_url))
    .map(x => ({
      vendor: x.vendor,
      name: x.model,
      mcu: x.family,
      info: x.info_url,
      files: x.downloads.filter(d => /^https:\/\/.+\.uf2$/.test(d.url)).slice(0, 4),
    }))
    .filter(x => x.files.length);

const reach = (url, o) =>
  fetch(url, o).catch(e => {
    U.log(url, e);
    throw new Error(
      `Could not reach ${new URL(url).host}. Check your internet connection and try again.`,
    );
  });

async function get(url) {
  const r = await reach(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) {
    throw new Error(`${new URL(url).host} answered with error ${r.status}.`);
  }
  return r;
}

async function download(url) {
  const file = path.join(
    U.dataDir('firmware'),
    decodeURIComponent(path.posix.basename(new URL(url).pathname)),
  );
  if (fs.existsSync(file)) {
    return file;
  }
  const r = await reach(url);
  if (!r.ok) {
    throw new Error(`Download failed with error ${r.status}.`);
  }
  fs.writeFileSync(file + '.part', Buffer.from(await r.arrayBuffer()));
  fs.renameSync(file + '.part', file);
  return file;
}

const isUf2 = d => fs.existsSync(path.join(d, 'INFO_UF2.TXT'));

/** What a board in its bootloader says it is. */
function bootInfo(d) {
  const t = fs.readFileSync(path.join(d, 'INFO_UF2.TXT'), 'utf8');
  const f = k => ((new RegExp(`${k}:\\s*(.*)`, 'i').exec(t) || [])[1] || '').trim();
  const id = f('Board-ID');
  const all = `${id} ${f('Model')}`;
  return {
    model: f('Model') || 'board',
    mcu: /RP2350/i.test(all)
      ? 'rp2350'
      : /RPI-RP2|RP2040/i.test(all)
        ? 'rp2040'
        : (/SAMD(21|51)/i.exec(all) ||
            /(ESP32-?S[23])/i.exec(all) ||
            /(nRF52)/i.exec(all) || [''])[0]
            .toLowerCase()
            .replace('-', ''),
  };
}

const pick = (items, title, placeHolder) =>
  vscode.window.showQuickPick(items, {
    title,
    placeHolder,
    matchOnDescription: true,
    matchOnDetail: true,
  });
const line = l => ({ label: l, kind: vscode.QuickPickItemKind.Separator });

/** Asks for board, variant and version. Resolves with { url, mcu, offset, uf2 }. */
async function choose(kind, mcu) {
  const cat = catalog();
  let list = cat[kind];
  if (kind !== 'micropython') {
    try {
      list = fromThonny(await (await get(THONNY + LISTS[kind])).json(), kind);
    } catch (e) {
      U.log('Using the built-in list:', e.message);
    }
  }
  const fits = b => mcu && (b.mcu === mcu || (b.mcu === 'rp2' && family(mcu) === 'rp2'));
  const item = b => ({
    label:
      b.vendor === 'Raspberry Pi' || b.vendor === 'Espressif' ? `${b.vendor} ${b.name}` : b.name,
    description: `${b.vendor}, ${chip(b.mcu)}`,
    b,
  });

  const by = (a, b) => a.label.localeCompare(b.label, 'en', { numeric: true });
  const near = list.filter(fits).map(item).sort(by);
  const rest = list.filter(b => !fits(b)).map(item);
  const top =
    kind === 'micropython' ? COMMON.map(id => rest.find(x => x.b.id === id)).filter(Boolean) : [];

  const auto =
    kind === 'micropython'
      ? [
          {
            label: '$(search) Find my ESP32 for me',
            description: 'Reads the chip over USB',
            auto: true,
          },
        ]
      : [];

  const p = await pick(
    [
      ...(near.length ? [line('Matches the board that is plugged in'), ...near] : []),
      ...(top.length ? [line('Common'), ...top] : []),
      ...auto,
      line(near.length || top.length ? 'All other boards' : 'Boards'),
      ...rest.filter(x => !top.includes(x)).sort(by),
    ],
    'Board',
    'Type to search, for example "Pico W"',
  );
  if (!p) {
    return;
  }
  if (p.auto) {
    return { auto: true };
  }
  return version(p.b, kind);
}

/** Asks which variant and version of a board's firmware to use. */
async function version(b, kind) {
  if (kind !== 'micropython') {
    const f =
      b.files.length === 1
        ? b.files[0]
        : (
            (await pick(
              b.files.map((f, i) => ({ label: f.version, description: i ? '' : 'Latest', f })),
              'Version',
              `${b.name}: which version?`,
            )) || {}
          ).f;
    return f && { url: f.url, mcu: b.mcu, uf2: true, kind };
  }
  const uf2 = b.port !== 'esp32';
  const all = builds(
    await U.progress('Looking up versions', async () =>
      (await get(`https://micropython.org/download/${b.id}/`)).text(),
    ),
    b.id,
    uf2 ? 'uf2' : 'bin',
  );
  if (!all.length) {
    throw new Error(`No MicroPython download was found for ${b.name}.`);
  }
  const vs = [...new Set(all.map(x => x.variant))].filter(
    v =>
      !v || (b.variants || {})[v] || all.some(x => x.variant === v && x.version === all[0].version),
  );
  let v = vs[0];
  if (vs.length > 1) {
    const p = await pick(
      vs.map(v => ({
        label: v ? (b.variants || {})[v] || v : 'Standard',
        description: v ? '' : 'Use this one if you are not sure',
        v,
      })),
      'Variant',
      `${b.name}: which variant?`,
    );
    if (!p) {
      return;
    }
    v = p.v;
  }
  const mine = all.filter(x => x.variant === v);
  const stable = mine.filter(x => !x.preview);
  const pre = mine.filter(x => x.preview);
  const date = d => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;

  const p = await pick(
    [
      ...stable.map((f, i) => ({
        label: f.version,
        description: `${i ? '' : 'Latest, '}${date(f.date)}`,
        f,
      })),
      ...(pre.length
        ? [
            line('Previews, for testing new features'),
            ...pre
              .slice(0, 5)
              .map(f => ({ label: `${f.version} preview`, description: date(f.date), f })),
          ]
        : []),
    ],
    'Version',
    `${b.name}: which version?`,
  );
  return p && { url: p.f.url, mcu: b.mcu, offset: b.offset, uf2, kind };
}

async function flashUf2(file, want, kind) {
  let d = await B.drives(isUf2);
  if (!d.length && B.open.size) {
    const p = [...B.open.keys()][0];
    await B.open.get(p).board.bootloader();
    await B.disconnect(p);
  }
  d = await vscode.window.withProgress(
    {
      location: 15,
      title:
        'Waiting for the board. Hold BOOTSEL while plugging in a Pico, or press reset twice on a SAMD board.',
      cancellable: true,
    },
    async (p, t) => {
      for (let i = 0; i < 120 && !t.isCancellationRequested; i++) {
        const x = await B.drives(isUf2);
        if (x.length) {
          return x;
        }
        await U.sleep(1000);
      }
      return [];
    },
  );
  if (!d.length) {
    return;
  }
  const info = bootInfo(d[0]);
  if (want && info.mcu && want !== info.mcu && !(want === 'rp2' && family(info.mcu) === 'rp2')) {
    throw new Error(
      `This firmware is for the ${chip(want)}, but the board that is plugged in uses the ${chip(info.mcu)}. Nothing was changed.`,
    );
  }
  if (
    (await vscode.window.showWarningMessage(
      `Install ${path.basename(file)} on ${info.model}?`,
      {
        modal: true,
        detail: `This replaces the program on ${d[0]}. A file for a different board will not work.`,
      },
      'Install',
    )) !== 'Install'
  ) {
    return;
  }
  await U.progress('Installing the firmware', async () => {
    try {
      fs.copyFileSync(file, path.join(d[0], path.basename(file)));
    } catch (e) {
      await U.sleep(1500);
      if (isUf2(d[0])) {
        throw e;
      }
    }
  }); // the drive vanishes as the board restarts
  return vscode.window.showInformationMessage(
    kind === 'circuitpython'
      ? 'CircuitPython is installed. Edit its files on the CIRCUITPY drive. The Boards panel gives you the REPL.'
      : 'The firmware is installed. The board will appear in the Boards panel in a few seconds.',
  );
}

async function flashEsp(node, file, want, offset) {
  const port = await B.pickPort(node);
  if (!port) {
    return;
  }
  const esptool = await Envs.tool('esptool', ['esptool'], 'esptool');
  await B.borrow(port, async () => {
    const r = await U.progress('Checking the board', () =>
      U.run(esptool, ['--port', port, 'chip-id']),
    ).catch(e => {
      throw new Error(
        `Could not talk to the ESP32 on ${port}. Hold the BOOT button, press RESET, and try again.\n${e.message}`,
      );
    });
    const m = /ESP32(?:-(S2|S3|C2|C3|C5|C6|H2|P4))?\b/.exec(r.stdout);
    if (!m) {
      throw new Error('This does not look like an ESP32.');
    }
    const mcu = m[0].toLowerCase().replace('-', '');
    if (want && want !== mcu) {
      throw new Error(
        `This firmware is for the ${chip(want)}, but the board that is plugged in uses the ${m[0]}. Nothing was changed.`,
      );
    }
    const b = catalog().micropython.find(x => x.id === 'ESP32_GENERIC' + (m[1] ? '_' + m[1] : ''));
    if (!offset) {
      offset = b.offset;
    }
    if (!file) {
      const v = await version(b, 'micropython');
      if (!v) {
        return;
      }
      file = await U.progress('Downloading MicroPython', () => download(v.url));
    }
    if (
      (await vscode.window.showWarningMessage(
        `Install ${path.basename(file)} on this ${m[0]}?`,
        { modal: true, detail: 'This erases everything on the board, including saved files.' },
        'Erase and install',
      )) !== 'Erase and install'
    ) {
      return;
    }
    const code = await U.runTask('Install MicroPython', esptool, [
      '--port',
      port,
      '--baud',
      '460800',
      'write-flash',
      '--erase-all',
      offset,
      file,
    ]);
    if (code) {
      throw new Error(
        'Installing failed. The terminal shows the reason. A shorter cable or a different USB port often helps.',
      );
    }
    vscode.window.showInformationMessage('MicroPython is installed.');
  });
}

async function flash(node) {
  const kind = await pick(KIND, 'Install firmware', 'What do you want to put on the board?');
  if (!kind) {
    return;
  }
  if (kind.id === 'file') {
    const u = await vscode.window.showOpenDialog({ filters: { Firmware: ['uf2', 'bin'] } });
    if (!u) {
      return;
    }
    const f = u[0].fsPath;
    return f.toLowerCase().endsWith('.uf2') ? flashUf2(f) : flashEsp(node, f);
  }
  const d = await B.drives(isUf2);
  const c = await choose(kind.id, d.length ? bootInfo(d[0]).mcu : '');
  if (!c) {
    return;
  }
  if (c.auto) {
    return flashEsp(node);
  }
  const file = await U.progress('Downloading the firmware', () => download(c.url));
  return c.uf2 ? flashUf2(file, c.mcu, c.kind) : flashEsp(node, file, c.mcu, c.offset);
}

module.exports = {
  activate: () => U.command('copper.board.flash', flash),
  builds,
  bootInfo,
  fromThonny,
};

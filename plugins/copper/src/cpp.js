'use strict';
// C++ for boards: creates, builds and uploads projects through PlatformIO.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const os = require('os');

const U = require('./util');
const B = require('./boards');
const Envs = require('./envs');

const COMMON = [
  ['esp32dev', 'ESP32 Dev Module', 'espressif32'],
  ['esp32-s3-devkitc-1', 'ESP32-S3 DevKitC-1', 'espressif32'],
  ['esp32-c3-devkitm-1', 'ESP32-C3 DevKitM-1', 'espressif32'],
  ['seeed_xiao_esp32s3', 'Seeed XIAO ESP32S3', 'espressif32'],
  ['seeed_xiao_esp32c3', 'Seeed XIAO ESP32C3', 'espressif32'],
  ['seeed_xiao', 'Seeed XIAO SAMD21', 'atmelsam'],
  ['adafruit_feather_m0', 'Adafruit Feather M0', 'atmelsam'],
  ['adafruit_itsybitsy_m0', 'Adafruit ItsyBitsy M0', 'atmelsam'],
  ['adafruit_trinket_m0', 'Adafruit Trinket M0', 'atmelsam'],
  ['zeroUSB', 'Arduino Zero', 'atmelsam'],
  ['nano_33_iot', 'Arduino Nano 33 IoT', 'atmelsam'],
  ['pico', 'Raspberry Pi Pico', 'raspberrypi'],
];

async function pio() {
  const own = path.join(
    os.homedir(),
    '.platformio',
    'penv',
    U.isWin ? 'Scripts' : 'bin',
    U.exe('pio'),
  );
  return fs.existsSync(own) ? own : Envs.tool('platformio', ['platformio'], 'pio');
}

/** The PlatformIO project that holds the active file, or the open folder. */
function project() {
  const e = U.editor();
  let d = e && e.document.uri.scheme === 'file' ? path.dirname(e.document.uri.fsPath) : U.folder();
  for (let p = d; p; p = path.dirname(p)) {
    if (fs.existsSync(path.join(p, 'platformio.ini'))) {
      return p;
    }
    if (p === path.dirname(p)) {
      break;
    }
  }
  const f = U.folder();
  if (f && fs.existsSync(path.join(f, 'platformio.ini'))) {
    return f;
  }
  throw new Error('This folder is not a board project yet. Run "Board C++: New Project" first.');
}

const speed = dir =>
  +(
    (/^\s*monitor_speed\s*=\s*(\d+)/m.exec(
      fs.readFileSync(path.join(dir, 'platformio.ini'), 'utf8'),
    ) || [])[1] || 115200
  );

async function work(target) {
  const dir = project();
  await vscode.workspace.saveAll(false);
  const p = await pio();
  let port;
  if (target === 'upload') {
    port = await B.pickPort();
    if (!port) {
      return;
    }
  }
  const go = () =>
    U.runTask(
      target === 'upload' ? 'Upload to board' : 'Build',
      p,
      ['run', ...(target ? ['-t', target] : []), ...(port ? ['--upload-port', port] : [])],
      { cwd: dir },
    );
  if (target !== 'upload') {
    return go();
  }
  if (B.open.has(port)) {
    await B.disconnect(port);
  }
  if ((await go()) === 0) {
    await U.sleep(2000);
    await B.scan();
    const next = B.ports.some(x => x.path === port)
      ? port
      : B.ports.length === 1
        ? B.ports[0].path
        : null;
    if (next) {
      await B.connect(next, speed(dir));
    }
  } // some boards come back on another port
}

async function create() {
  const list = [
    ...COMMON.map(([id, label, platform]) => ({ label, description: id, id, platform })),
    { label: 'Search all boards', id: '', alwaysShow: true },
  ];
  let b = await vscode.window.showQuickPick(list, {
    placeHolder: 'Which board?',
    matchOnDescription: true,
  });
  if (!b) {
    return;
  }
  const p = await pio();
  if (!b.id) {
    const all = JSON.parse(
      (await U.progress('Loading the board list', () => U.run(p, ['boards', '--json-output'])))
        .stdout,
    ).filter(x => (x.frameworks || []).includes('arduino'));
    b = await vscode.window.showQuickPick(
      all.map(x => ({
        label: x.name,
        description: x.id,
        detail: `${x.mcu}, ${x.vendor}`,
        id: x.id,
        platform: x.platform,
      })),
      { placeHolder: 'Type a board name', matchOnDescription: true, matchOnDetail: true },
    );
    if (!b) {
      return;
    }
  }
  const parent = await vscode.window.showOpenDialog({
    canSelectFolders: true,
    canSelectFiles: false,
    openLabel: 'Create here',
    title: 'Where should the project folder go?',
  });
  if (!parent) {
    return;
  }
  const name = await vscode.window.showInputBox({
    prompt: 'Project name',
    value: 'my-board-project',
    validateInput: v => (/^[\w-]+$/.test(v) ? undefined : 'Use letters, numbers and dashes'),
  });
  if (!name) {
    return;
  }
  const dir = path.join(parent[0].fsPath, name);
  if (fs.existsSync(dir)) {
    throw new Error(`${dir} already exists.`);
  }
  for (const d of ['src', 'include', 'lib']) {
    fs.mkdirSync(path.join(dir, d), { recursive: true });
  }
  fs.writeFileSync(
    path.join(dir, 'platformio.ini'),
    `[env:${b.id}]\nplatform = ${b.platform}\nboard = ${b.id}\nframework = arduino\nmonitor_speed = 115200\n`,
  );
  fs.writeFileSync(path.join(dir, '.gitignore'), '.pio/\ncompile_commands.json\n.cache/\n');
  fs.writeFileSync(
    path.join(dir, 'src', 'main.cpp'),
    '#include <Arduino.h>\n\n#ifndef LED_BUILTIN\n#define LED_BUILTIN 2\n#endif\n\nvoid setup() {\n    Serial.begin(115200);\n    pinMode(LED_BUILTIN, OUTPUT);\n}\n\nvoid loop() {\n    digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));\n    Serial.println(millis());\n    delay(500);\n}\n',
  );
  await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(dir));
}

function activate(ctx) {
  const C = U.command;
  C('copper.cpp.new', create);
  C('copper.cpp.build', () => work());
  C('copper.cpp.upload', () => work('upload'));
  C('copper.cpp.clean', () => work('clean'));
  C('copper.cpp.monitor', async n => {
    const p = await B.pickPort(n);
    if (!p) {
      return;
    }
    let s = 115200;
    try {
      s = speed(project());
    } catch {
      const v = await vscode.window.showQuickPick(
        ['115200', '9600', '57600', '74880', '230400', '460800', '921600'],
        { placeHolder: 'Speed' },
      );
      if (!v) {
        return;
      }
      s = +v;
    }
    await B.disconnect(p);
    await B.connect(p, s);
  });
  C('copper.cpp.library', async () => {
    const dir = project();
    const name = await vscode.window.showInputBox({
      prompt: 'Library to add',
      placeHolder: 'adafruit/Adafruit BNO055',
    });
    if (
      name &&
      (await U.runTask('Add library', await pio(), ['pkg', 'install', '--library', name], {
        cwd: dir,
      })) === 0
    ) {
      await index(dir);
    }
  });
  const index = async dir => {
    await U.progress(
      'Preparing C++ autocomplete. The first time downloads the board tools.',
      async () => U.run(await pio(), ['run', '-t', 'compiledb'], { cwd: dir }),
    );
    vscode.commands.executeCommand('clangd.restart').then(undefined, () => {});
  };
  C('copper.cpp.index', () => index(project()));
  const f = U.folder();
  if (
    f &&
    fs.existsSync(path.join(f, 'platformio.ini')) &&
    !fs.existsSync(path.join(f, 'compile_commands.json'))
  ) {
    vscode.window
      .showInformationMessage('Set up C++ autocomplete for this board project?', 'Set up')
      .then(a => a && vscode.commands.executeCommand('copper.cpp.index'));
  }
}

module.exports = { activate, speed };

'use strict';
// Reads the end of a terminal and works out what a failed command was meant to be. No VS Code code in here, so it is easy to test.
/** What people type or import, and the package they want. Every name was checked on PyPI. */
const PKG = {
  opencv: 'opencv-python',
  cv2: 'opencv-python',
  cv: 'opencv-python',
  'open-cv': 'opencv-python',
  'python-opencv': 'opencv-python',
  sklearn: 'scikit-learn',
  pil: 'pillow',
  serial: 'pyserial',
  yaml: 'pyyaml',
  bs4: 'beautifulsoup4',
  beautifulsoup: 'beautifulsoup4',
  dotenv: 'python-dotenv',
  usb: 'pyusb',
  skimage: 'scikit-image',
  crypto: 'pycryptodome',
  dateutil: 'python-dateutil',
  jwt: 'pyjwt',
  docx: 'python-docx',
  pptx: 'python-pptx',
  fitz: 'pymupdf',
  git: 'gitpython',
  zmq: 'pyzmq',
  gi: 'pygobject',
  rpi: 'rpi-lgpio',
  gpio: 'rpi-lgpio',
  win32api: 'pywin32',
  win32com: 'pywin32',
  win32gui: 'pywin32',
  win32con: 'pywin32',
  telegram: 'python-telegram-bot',
  discord: 'discord.py',
  magic: 'python-magic',
  mysqldb: 'mysqlclient',
  mysql: 'mysql-connector-python',
  psycopg2: 'psycopg2-binary',
  opengl: 'pyopengl',
  wx: 'wxpython',
  'speech-recognition': 'speechrecognition',
  can: 'python-can',
  board: 'adafruit-blinka',
  busio: 'adafruit-blinka',
  digitalio: 'adafruit-blinka',
  websocket: 'websocket-client',
  'mpl-toolkits': 'matplotlib',
  nacl: 'pynacl',
  openssl: 'pyopenssl',
  ffmpeg: 'ffmpeg-python',
  slugify: 'python-slugify',
  jose: 'python-jose',
  multipart: 'python-multipart',
  mpu6050: 'mpu6050-raspberrypi',
  socketio: 'python-socketio',
  decouple: 'python-decouple',
  barcode: 'python-barcode',
  xlib: 'python-xlib',
  pytorch: 'torch',
};

/** Installs without an error, but is not the package its name suggests. */
const DECOY = new Set([
  'serial',
  'usb',
  'docx',
  'fitz',
  'jwt',
  'crypto',
  'websocket',
  'telegram',
  'pytorch',
  'board',
  'gpio',
  'can',
  'slugify',
  'multipart',
  'decouple',
  'socketio',
  'cv',
  'jose',
  'barcode',
  'ffmpeg',
]);

const APT = {
  numpy: 'numpy',
  'opencv-python': 'opencv',
  flask: 'flask',
  pyserial: 'serial',
  smbus2: 'smbus2',
  pillow: 'pil',
  requests: 'requests',
  gpiozero: 'gpiozero',
  picamera2: 'picamera2',
  pandas: 'pandas',
  scipy: 'scipy',
  matplotlib: 'matplotlib',
  'rpi-lgpio': 'rpi-lgpio',
  lgpio: 'lgpio',
  spidev: 'spidev',
  pyyaml: 'yaml',
  psutil: 'psutil',
};

const ON_BOARD = new Set([
  'machine',
  'micropython',
  'rp2',
  'network',
  'uasyncio',
  'utime',
  'uos',
  'ustruct',
  'esp32',
  'neopixel',
  'framebuf',
  'bluetooth',
  'ubluetooth',
  'umqtt',
]);
const ON_PI = new Set(['rpi', 'gpiozero', 'lgpio', 'spidev', 'picamera2', 'smbus', 'pigpio']);

const COMMANDS =
  'git pip python cd ls npm uv ssh pip3 python3 py node npx scp mkdir clear echo cat code claude dir cls copy move del rm mv cp java javac gcc g++ cmake make pytest flask ruff pio platformio mpremote esptool jupyter docker gh curl wget ping tar winget choco code ipconfig exit'.split(
    ' ',
  );

const LINUX =
  'sudo apt apt-get systemctl journalctl nano vim chmod chown grep find tail head less touch tmux htop top df du free ps kill reboot raspi-config pinctrl i2cdetect vcgencmd libcamera-hello rpicam-still ip ifconfig hostname service man which source export gpio-test'.split(
    ' ',
  );

const SUB = {
  pip: 'install uninstall list show freeze download check cache config search wheel hash index inspect debug help',
  git: 'status add commit push pull clone checkout switch branch merge log diff stash fetch reset restore rebase init remote tag show rm mv cherry-pick revert blame config clean bisect worktree submodule reflog',
  npm: 'install run start test uninstall init update ci list audit publish exec view outdated create login',
  uv: 'pip venv run add remove sync lock init python tool cache self',
  apt: 'install update upgrade remove purge autoremove search show list full-upgrade edit-sources',
  systemctl:
    'status start stop restart enable disable daemon-reload reload list-units is-active mask unmask cat edit',
  docker:
    'run ps build pull push images exec logs stop start rm rmi compose volume network inspect restart kill login',
  pio: 'run device init test check pkg lib home upgrade system settings',
  winget: 'install search upgrade uninstall list show source',
};
SUB.pip3 = SUB.pip;
SUB['apt-get'] = SUB.apt;
SUB.platformio = SUB.pio;
for (const k of Object.keys(SUB)) {
  if (typeof SUB[k] === 'string') {
    SUB[k] = SUB[k].split(' ');
  }
}
const PS = {
  which: a => `Get-Command ${a}`,
  touch: a => `New-Item ${a}`,
  export: a => a.replace(/^(\w+)=["']?(.*?)["']?$/, '$env:$1 = "$2"'),
  nano: a => `notepad ${a}`,
  vim: a => `notepad ${a}`,
  ifconfig: () => 'ipconfig',
  open: a => `Invoke-Item ${a}`,
  unzip: a => `Expand-Archive ${a}`,
  grep: a => {
    const m = /^(?:-\w+ )*("[^"]+"|'[^']+'|\S+)(?: (.+))?$/.exec(a);
    return m && `Select-String ${m[1]}${m[2] ? ' ' + m[2] : ''}`;
  },
  ll: () => 'ls',
  sudo: a => a,
};

const CMD = {
  ls: a => `dir ${a}`,
  ll: a => `dir ${a}`,
  clear: () => 'cls',
  cat: a => `type ${a}`,
  rm: a => (/^-/.test(a) ? '' : `del ${a}`),
  cp: a => (/^-/.test(a) ? '' : `copy ${a}`),
  mv: a => `move ${a}`,
  pwd: () => 'cd',
  which: a => `where ${a}`,
  export: a => `set ${a}`,
  nano: a => `notepad ${a}`,
  vim: a => `notepad ${a}`,
  ifconfig: () => 'ipconfig',
  open: a => `start ${a}`,
  touch: a => `type nul > ${a}`,
  sudo: a => a,
};

const INSTALL = {
  git: ['Git.Git', 'git'],
  node: ['OpenJS.NodeJS.LTS', 'nodejs'],
  npm: ['OpenJS.NodeJS.LTS', 'npm'],
  npx: ['OpenJS.NodeJS.LTS', 'npm'],
  java: ['EclipseAdoptium.Temurin.21.JDK', 'default-jdk'],
  javac: ['EclipseAdoptium.Temurin.21.JDK', 'default-jdk'],
  gcc: ['BrechtSanders.WinLibs.POSIX.UCRT', 'build-essential'],
  'g++': ['BrechtSanders.WinLibs.POSIX.UCRT', 'build-essential'],
  make: [null, 'build-essential'],
  cmake: ['Kitware.CMake', 'cmake'],
  gh: ['GitHub.cli', 'gh'],
  tmux: [null, 'tmux'],
  htop: [null, 'htop'],
  vim: [null, 'vim'],
  i2cdetect: [null, 'i2c-tools'],
  pip3: [null, 'python3-pip'],
};

/** Number of typing slips between two words. Swapped neighbors count as one. */
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= b.length; j++) {
    d[0][j] = j;
  }
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(
        d[i - 1][j] + 1,
        d[i][j - 1] + 1,
        d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

/** The closest word in a list that is ordered by how common the words are. */
function nearest(word, list, most = word.length <= 4 ? 1 : 2) {
  let best;
  let score = most + 0.9;
  const w = word.toLowerCase();
  const same = s => [...s].sort().join('');
  for (const x of list) {
    if (Math.abs(x.length - w.length) > most) {
      continue;
    }
    const n = distance(w, x.toLowerCase());
    if (n > most) {
      continue;
    }
    const s = n + (x[0] === w[0] ? 0 : 0.5) - (n && same(x) === same(w) ? 0.3 : 0);
    if (s < score) {
      score = s;
      best = x;
    }
  }
  return best;
}

/** The right name for a package, or nothing if the name looks fine or unknown. */
function betterPackage(spec, names, guess = true) {
  const m = /^([A-Za-z0-9][\w.-]*)(.*)$/.exec(spec);
  if (!m) {
    return;
  }
  const n = m[1].toLowerCase().replace(/_/g, '-');
  if (PKG[n]) {
    return PKG[n] + (PKG[n] === n ? '' : m[2]);
  }
  if (!guess || n.length < 4 || names.includes(n)) {
    return;
  }
  const x = nearest(n, names, n.length < 7 ? 1 : 2);
  return x && x + m[2];
}

const flag = a => a.startsWith('-') || /[\\/]|\.whl$|\.txt$|^git\+/.test(a);

/** Fixes the command word, its subcommand and package names in one go. */
function repair(line, env, bad) {
  const parts = line.trim().split(/(\s*(?:;|&&|\|\|?)\s*)/);
  const out = parts.map((p, i) => (i % 2 ? p : repairOne(p, env, bad) || p)).join('');
  return out === line.trim() ? undefined : out;
}

function repairOne(line, env, bad) {
  const words = line.trim().split(/\s+/);
  let i = words[0] === 'sudo' ? 1 : 0;
  if (!words[i]) {
    return;
  }
  const known = [...COMMANDS, ...(env.remote || !env.win ? LINUX : [])];
  const has = c => !env.which || env.remote || env.which(c);
  const arg = words[i + 1] || '';
  if (bad && words[i] === bad && !known.includes(bad)) {
    const close = known.filter(
      k =>
        Math.abs(k.length - bad.length) <= 2 &&
        distance(bad.toLowerCase(), k) <= (bad.length <= 4 ? 1 : 2),
    );
    const byArg = close.filter(k => SUB[k] && (SUB[k].includes(arg) || nearest(arg, SUB[k], 1)));

    const c =
      nearest(bad, byArg.filter(has)) ||
      nearest(bad, byArg) ||
      nearest(bad, close.filter(has)) ||
      (bad.length > 3 && nearest(bad, close));
    if (!c) {
      return;
    }
    words[i] = c;
  }
  let c = words[i];
  let j = i + 1;
  if (/^(python3?|py)$/.test(c) && words[j] === '-m' && /^pip3?$/.test(words[j + 1])) {
    c = 'pip';
    j += 2;
  }
  if (c === 'uv' && words[j] === 'pip') {
    c = 'pip';
    j++;
  }
  if (SUB[c] && words[j] && !flag(words[j]) && !SUB[c].includes(words[j])) {
    const s = nearest(words[j], SUB[c]);
    if (s) {
      words[j] = s;
    }
  }
  if ((/^pip3?$/.test(c) && words[j] === 'install') || (c === 'uv' && words[j] === 'add')) {
    for (let k = j + 1; k < words.length; k++) {
      if (
        /^-[rce]$|^--(index-url|extra-index-url|find-links|target|requirement|editable)$/.test(
          words[k],
        )
      ) {
        k++;
        continue;
      }
      if (!flag(words[k])) {
        words[k] = betterPackage(words[k], env.names, !bad) || words[k];
      }
    }
  }
  const out = words.join(' ');
  return out === line.trim().replace(/\s+/g, ' ') ? undefined : out;
}

/** Joins rows that the terminal wrapped. Rows arrive padded to the full width of the terminal. */
function lines(text) {
  const rows = text.split('\n');
  const out = [];
  let joining = false;
  for (const r of rows) {
    const t = r.replace(/\s+$/, '');
    if (joining) {
      out[out.length - 1] += t;
    } else {
      out.push(t);
    }
    joining = r.length >= 40 && t.length === r.length;
  }
  return out;
}

const PROMPT = String.raw`^(?:\(.+?\) )?(?:PS )?[^\n]*?[>$#%❯➜]\s?`;

/** The command line that was typed, looked up above the error. */
function typed(L, at, word) {
  const w = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(?:^|${PROMPT}\\s*|^\\+ )(?:((?:sudo )?${w}(?:[\\s;&|].*)?)|(\\S.*(?:;|&&|\\|)\\s*(?:sudo )?${w}(?:\\s.*)?))$`,
  );
  for (let i = at + 8; i >= Math.max(0, at - 25); i--) {
    if (i > at && !/^\+ /.test(L[i] || '')) {
      continue;
    }
    const m = re.exec(L[i] || '');
    if (m) {
      return (m[1] || m[2].replace(/^\+ /, '').replace(new RegExp(PROMPT), '')).trim();
    }
  }
}

function prompted(L, at, test) {
  for (let i = at; i >= Math.max(0, at - 60); i--) {
    const m = new RegExp(`${PROMPT}\\s*(\\S.*)$`).exec(L[i]);
    if (m && test.test(m[1])) {
      return m[1].trim();
    }
  }
}

const ERRORS = [
  { re: /The term '([^']+)' is not\s+recognized/, sh: 'ps', word: 1 },
  { re: /^'([^']+)' is not recognized as an internal or external command/, sh: 'cmd', word: 1 },
  { re: /^(?:-?\w*sh: )(?:line \d+: |\d+: )?([^\s:]+): (?:command )?not found/, sh: 'sh', word: 1 },
  { re: /^zsh: command not found: (\S+)/, sh: 'sh', word: 1 },
  { re: /^Command '([^']+)' not found/, sh: 'sh', word: 1 },
  { re: /^sudo: ([\w.+-]+): command not found/, sh: 'sh', word: 1 },
  { re: /^git: '([^']+)' is not a git command/, sub: 'git' },
  { re: /^ERROR: unknown command "([^"]+)"/, sub: 'pip' },
  { re: /^Unknown command: "([^"]+)"/, sub: 'npm' },
  { re: /^E: Invalid operation (\S+)/, sub: 'apt' },
  { re: /^Unknown (?:command verb|operation) '?([\w-]+)'?/, sub: 'systemctl' },
  { re: /^error: unrecognized subcommand '([^']+)'/, sub: 'uv' },
  { re: /unknown command: docker (\S+)|'([^']+)' is not a docker command/, sub: 'docker' },
  { re: /^ERROR: No matching distribution found for (\S+)/, pip: 1 },
  { re: /Because (\S+) was not found in the package registry/, pip: 1 },
  { re: /^Successfully installed (.+)$/, done: 1 },
  { re: /^error: externally-managed-environment/, managed: 1 },
  { re: /^(?:ModuleNotFoundError|ImportError): No module named '?([\w.]+)'?/, module: 1 },
  { re: /can't open file '(.+?)': \[Errno 2\]/, file: 1 },
  { re: /Cannot find path '(.+?)' because it does\s+not exist/, path: 1 },
  { re: /The token '&&' is not a valid statement separator/, and: 1 },
  { re: /^fatal: The current branch (\S+) has no upstream branch/, upstream: 1 },
  { re: /^E: Could not open lock file .*Permission denied|are you root\?/, root: 1 },
  { re: /cannot be loaded because running scripts is disabled/, policy: 1 },
  { re: /^Python was not found; run without arguments/, nopython: 1 },
];
/** One broad pattern for the terminal watcher, so that nothing is sent over until something looks like an error. */
const WATCH = String.raw`(?<![\s\S])(?=[\s\S]*?(?:not\s+recognized as|not found|is not a git command|unknown command|Unknown command|Unknown operation|Invalid operation|unrecognized subcommand|No matching distribution|Successfully installed|externally-managed-environment|No module named|can't open file|Cannot find path|statement separator|no upstream branch|are you root|running scripts is disabled|Python was not found|Traceback \(most recent call last\)|(?:Syntax|Indentation|Tab)Error:))[\s\S]*`; // looks from the very start only once: without that, output with no error took 400 ms to check

/** The latest problem on screen: { id, count, say, run } or { id, count, say, action }. `run` is a list of commands to type. */
function suggest(text, env) {
  const L = lines(text);
  while (L.length && !L[L.length - 1]) {
    L.pop();
  }
  let hit;
  for (let i = L.length - 1; i >= 0 && !hit; i--) {
    for (const e of ERRORS) {
      const m =
        e.re.exec(L[i]) ||
        (/recognized|exist/.test(L[i + 1] || '') && e.re.exec(`${L[i]} ${L[i + 1]}`));
      if (m) {
        hit = { e, m, i };
        break;
      }
    }
  }
  if (!hit || L.slice(hit.i + 1).filter(Boolean).length > 16) {
    return;
  }
  const { e, m, i } = hit;
  const id = L[i];
  const count = L.filter(l => l === id).length;

  const mk = (say, x) => ({ id, count, say, ...x });
  const means = c => mk('Did you mean this?', { run: [].concat(c) });
  if (e.word) {
    const bad = m[1];
    const line = typed(L, i, bad) || bad;
    const rest = (bad === 'sudo' ? line : line.replace(/^sudo /, '')).slice(bad.length).trim();
    const sh = e.sh === 'ps' ? PS : e.sh === 'cmd' ? CMD : {};
    const same =
      Object.hasOwn(sh, bad) &&
      (bad === 'sudo' || line.replace(/^sudo /, '').startsWith(bad)) &&
      !/[;|&]/.test(rest) &&
      sh[bad](rest);
    if (same) {
      return means(same.trim());
    }
    if (/[\\/]/.test(bad)) {
      return;
    }
    if (/^pip3?$/.test(bad) && !env.remote) {
      const py = ['python', 'py', 'python3'].find(p => env.which(p));
      return py && !env.win
        ? means(
            `${py} -m ${repair(line.replace(/^pip3/, 'pip'), env) || line.replace(/^pip3/, 'pip')}`,
          )
        : mk(
            'Pip comes with a Python environment. Choose or create one, then open a new terminal.',
            { action: 'env' },
          );
    }
    if (bad === 'python3' && env.win && env.which('python')) {
      return means(line.replace(/^python3/, 'python'));
    }
    if (bad === 'python' && !env.win) {
      return means(line.replace(/^python/, 'python3'));
    }
    if (/^(python3?|py)$/.test(bad)) {
      return mk(
        'Python is not set up yet. Choose or create an environment, then open a new terminal.',
        { action: 'env' },
      );
    }
    if (INSTALL[bad]) {
      const [w, a] = INSTALL[bad];
      return env.win && !env.remote
        ? w
          ? mk(`${bad} is not installed.`, { run: [`winget install -e --id ${w}`] })
          : undefined
        : mk(`${bad} is not installed.`, { run: [`sudo apt install ${a}`] });
    }
    const c = repair(line, env, bad);
    return c && means(c);
  }
  if (e.sub) {
    const bad = m[1] || m[2];
    const line = prompted(L, i, new RegExp(`(^|\\s)${bad.replace(/[^\w-]/g, '')}(\\s|$)`));
    const c = line && repair(line, env);
    return c && means(c);
  }
  const pipLine = () => prompted(L, i, /\b(pip3?|uv)\b.*\b(install|add)\b/);
  if (e.pip) {
    const line = pipLine();
    const c = line && repair(line, env);
    if (c) {
      return means(c);
    }
    const n = m[1].replace(/[=<>!~[;].*/, '').toLowerCase();
    if (!env.names.includes(n.replace(/_/g, '-'))) {
      return;
    }
    if (/==/.test(m[1])) {
      return (
        line &&
        mk(
          `That version of ${n} is not available for your Python. The newest one that fits may work.`,
          { run: [line.replace(m[1], n)] },
        )
      );
    }
    return mk(
      `${n} has no build for this Python version. An environment with an older Python usually fixes it.`,
      { action: 'env' },
    );
  }
  if (e.done) {
    const line = pipLine();
    if (!line) {
      return;
    }
    const wrong = line
      .split(/\s+/)
      .slice(2)
      .filter(p => DECOY.has(p.toLowerCase()) && new RegExp(`(^| )${p}-\\d`, 'i').test(m[1]));
    if (!wrong.length) {
      return;
    }
    const pip = line.slice(0, line.search(/\binstall\b/));
    const good = wrong.map(p => PKG[p.toLowerCase()]);
    return mk(
      `${wrong.join(' and ')} is a different package. You probably want ${good.join(' and ')}.`,
      { run: [`${pip}uninstall -y ${wrong.join(' ')}`, `${pip}install ${good.join(' ')}`] },
    );
  }
  if (e.managed) {
    const line = pipLine();
    if (!line) {
      return;
    }
    const ps = line
      .slice(line.search(/\binstall\b/) + 7)
      .trim()
      .split(/\s+/)
      .filter(p => !flag(p))
      .map(p => (betterPackage(p, env.names) || p).toLowerCase());
    if (!ps.length) {
      return;
    }
    return ps.every(p => APT[p])
      ? mk('This system keeps its own Python packages. Install it with apt instead.', {
          run: [`sudo apt install -y ${ps.map(p => 'python3-' + APT[p]).join(' ')}`],
        })
      : mk('This system does not allow pip outside an environment. This makes one in ~/.venv.', {
          run: [
            'python3 -m venv --system-site-packages ~/.venv',
            `~/.venv/bin/pip install ${ps.join(' ')}`,
          ],
        });
  }
  if (e.module) {
    const top = m[1].split('.')[0];
    const k = top.toLowerCase().replace(/_/g, '-');
    if (env.local && env.local(top)) {
      return;
    }
    if (ON_BOARD.has(k)) {
      return env.remote
        ? undefined
        : mk(`${top} only exists on a MicroPython board.`, { action: 'board' });
    }
    if (ON_PI.has(k) && env.win && !env.remote) {
      return mk(`${top} only works on a Raspberry Pi.`, { action: 'pi' });
    }
    if (k === 'tkinter') {
      return env.remote || !env.win
        ? mk('tkinter is a separate system package here.', {
            run: ['sudo apt install -y python3-tk'],
          })
        : undefined;
    }
    const p =
      PKG[k] ||
      (/^adafruit-(?!blinka|io)/.test(k) && `adafruit-circuitpython-${k.slice(9)}`) ||
      (env.names.includes(k) && k);
    if (!p) {
      return;
    }
    if (env.remote) {
      return APT[p]
        ? mk(`${top} is not installed on this computer.`, {
            run: [`sudo apt install -y python3-${APT[p]}`],
          })
        : mk(`${top} is not installed on this computer.`, { run: [`python3 -m pip install ${p}`] });
    }
    return mk(`${top} is not installed in this environment. It comes from the package ${p}.`, {
      action: 'install',
      package: p,
    });
  }
  if (e.file || e.path) {
    if (env.remote || !env.list) {
      return;
    }
    const full = m[1].replace(/\\\\/g, '\\');
    const cut = Math.max(full.lastIndexOf('/'), full.lastIndexOf('\\'));
    const base = full.slice(cut + 1);
    const n = nearest(
      base,
      env.list(full.slice(0, cut + 1)).filter(x => x !== base),
    );
    const line = n && prompted(L, i, new RegExp(base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    return line && means(line.replace(base, /\s/.test(n) && !/["']/.test(line) ? `"${n}"` : n));
  }
  if (e.and) {
    const line = prompted(L, i, /&&/);
    if (!line) {
      return;
    }
    const [a, ...b] = line.split(/\s*&&\s*/);
    return mk('Windows PowerShell does not know &&. This does the same.', {
      run: [`${a}; ${b.map(x => `if ($?) { ${x}`).join('; ')}${' }'.repeat(b.length)}`],
    });
  }
  if (e.upstream) {
    return mk('This branch is not on GitHub yet.', {
      run: [`git push --set-upstream origin ${m[1]}`],
    });
  }
  if (e.root) {
    const line = prompted(L, i, /^(apt|apt-get|dpkg)\b/);
    return (
      line && mk('This needs administrator rights.', { run: [`sudo ${repair(line, env) || line}`] })
    );
  }
  if (e.policy) {
    return /activate/i.test(L.slice(Math.max(0, i - 4), i + 2).join(''))
      ? mk(
          'There is no need to activate it. Choose the environment here and new terminals use it.',
          { action: 'env' },
        )
      : undefined;
  }
  if (e.nopython) {
    return mk(
      'Python is not set up yet. Choose or create an environment, then open a new terminal.',
      { action: 'env' },
    );
  }
}

module.exports = {
  suggest,
  repair,
  nearest,
  betterPackage,
  distance,
  lines,
  WATCH,
  PKG,
  ON_BOARD,
  ON_PI,
};

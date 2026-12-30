'use strict';
// Finds which Python packages a folder needs, by reading its imports and requirement files. Nothing in the folder is run.
const vscode = require('vscode');
const fs = require('fs');
const path = require('path');

const U = require('./util');
const { PKG, ON_BOARD, ON_PI } = require('./fix');

const STD = new Set(
  'abc annotationlib antigravity argparse array ast asynchat asyncio asyncore atexit base64 bdb binascii bisect builtins bz2 cProfile calendar cmath cmd code codecs codeop collections colorsys compileall compression concurrent configparser contextlib contextvars copy copyreg csv ctypes curses dataclasses datetime dbm decimal difflib dis distutils doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http idlelib imaplib imp importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math mimetypes mmap modulefinder msvcrt multiprocessing netrc nt ntpath nturl2path numbers opcode operator optparse os pathlib pdb pickle pickletools pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve shlex shutil signal site smtpd smtplib socket socketserver sqlite3 sre_compile sre_constants sre_parse ssl stat statistics string stringprep struct subprocess symtable sys sysconfig syslog tabnanny tarfile tempfile termios textwrap this threading time timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types typing unicodedata unittest urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo __future__'.split(
    ' ',
  ),
);

const SKIP = /^(\.|node_modules$|__pycache__$|site-packages$|build$|dist$|venv$|env$)/;
const MAX = 3000;
const BUDGET = 4000;
const HEAVY =
  /\.(mp4|mov|avi|mkv|zip|7z|rar|gz|iso|img|csv|h5|hdf5|pt|pth|onnx|tflite|pkl|npy|npz|parquet|db|sqlite3?|wav|psd|bin|exe|step|stp|stl|f3d|f3z)$/i;

/** Modules that only exist on, or only work on, a Raspberry Pi. */
const PI_ONLY = new Set([
  ...ON_PI,
  'picamera',
  'libcamera',
  'pykms',
  'rpi-lgpio',
  'rpi-ws281x',
  'sense-hat',
  'smbus2',
  'pigpio',
  'hailo-platform',
  'w1thermsensor',
  'board',
  'busio',
  'digitalio',
  'analogio',
  'pwmio',
  'neopixel-write',
  'adafruit-blinka',
  'rplcd',
  'mfrc522',
  'libgpiod',
  'gpiod',
  'evdev',
  'prctl',
  'adafruit-extended-bus',
  'waveshare-epd',
  'bme280',
  'sensehat',
  'explorerhat',
  'gfxhat',
  'unicornhat',
  'wiringpi',
  'pinpong',
  'imx500',
  'neopixel',
]);

/** True for a Python environment of any name: venv, conda, or an old virtualenv. `names` is what the folder holds. */
const isEnv = (dir, names) =>
  names.includes('pyvenv.cfg') ||
  names.includes('conda-meta') ||
  ['bin/activate', 'Scripts/activate', 'Scripts/activate.bat'].some(
    a => names.includes(a.split('/')[0]) && fs.existsSync(path.join(dir, a)),
  );

const norm = s => s.toLowerCase().replace(/[_.]+/g, '-');
const top = s => s.split('.')[0];

/** Modules from adafruit_* libraries drive hardware through Blinka, so they belong to the Pi as well. */
const onPi = m => {
  const k = norm(top(m));
  return (
    PI_ONLY.has(k) ||
    /^adafruit-(?!io$)/.test(k) ||
    (U.cfg().get('pi.modules', []) || []).some(x => norm(x) === k)
  );
};

/** Import names in Python source. An import inside try is optional. */
function imports(text) {
  const out = new Map();
  const lines = text
    .replace(/\r/g, '')
    .replace(/("""|''')[\s\S]*?\1/g, m => '\n'.repeat(m.split('\n').length - 1))
    .split('\n');
  let tryAt = -1;
  for (const l of lines) {
    const ind = l.search(/\S/);
    if (ind < 0) {
      continue;
    }
    if (tryAt >= 0 && ind <= tryAt && !/^\s*try\s*:/.test(l)) {
      tryAt = -1;
    }
    if (/^\s*try\s*:/.test(l)) {
      tryAt = ind;
      continue;
    }
    let m = /^\s*from\s+([A-Za-z_][\w.]*)\s+import\b/.exec(l);
    let names = m ? [m[1]] : [];
    if (!m && (m = /^\s*import\s+([^#;]+)/.exec(l))) {
      names = m[1]
        .split(',')
        .map(x => x.trim().split(/\s+/)[0])
        .filter(x => /^[A-Za-z_][\w.]*$/.test(x));
    }
    for (const n of names) {
      const t = top(n);
      const opt = tryAt >= 0;
      if (!out.has(t) || !opt) {
        out.set(t, opt);
      }
    }
  }
  return out;
}

const notebook = t => {
  try {
    return JSON.parse(t)
      .cells.filter(c => c.cell_type === 'code')
      .map(c => [].concat(c.source).join(''))
      .join('\n')
      .replace(/^\s*[%!].*$/gm, '');
  } catch {
    return '';
  }
};

const spec = s => {
  const m =
    /^\s*([A-Za-z0-9][\w.-]*)\s*(\[[\w,\s.-]+\])?\s*((?:[=<>!~]=?=?\s*[\w.*+!-]+\s*,?\s*)*)/.exec(
      s.replace(/\s[#;].*|;.*/, ''),
    );
  return m && { name: m[1], spec: (m[1] + (m[2] || '') + m[3]).replace(/\s+/g, '') };
};

/** Reads the folder: import name -> { files, optional }, and the packages its requirement files name. */
async function scan(root, full) {
  const uses = new Map();
  const asked = new Map();
  const local = new Set();
  const board = new Set();

  const ext = new Map();
  const seen = new Set();
  const envs = [];
  const big = [];
  const start = Date.now();
  let count = 0;
  let cut = false;
  let n = 0;
  const dirs = [[root, 0]];
  while (dirs.length) {
    const [d, depth] = dirs.shift();
    let l;
    try {
      l = await fs.promises.readdir(d, { withFileTypes: true });
    } catch {
      continue;
    }
    if (
      isEnv(
        d,
        l.map(e => e.name),
      )
    ) {
      envs.push(path.relative(root, d));
      continue;
    }
    if (!full && (Date.now() - start > BUDGET || n > 40000)) {
      cut = true;
      break;
    }
    n += l.length;
    if (d !== root && l.some(e => /\.pyi?$/.test(e.name))) {
      local.add(path.basename(d));
    } // a folder with Python files can be imported by name
    for (const e of l) {
      const f = path.join(d, e.name);
      const rel = path.relative(root, f);
      if (e.isDirectory()) {
        seen.add(e.name + '/');
        if (!SKIP.test(e.name) && depth < 8) {
          dirs.push([f, depth + 1]);
        }
        continue;
      }
      if (!e.isFile()) {
        continue;
      }
      seen.add(e.name.toLowerCase());
      const x = path.extname(e.name).toLowerCase();
      ext.set(x, (ext.get(x) || 0) + 1);
      if (HEAVY.test(e.name) && big.length < 20) {
        try {
          const z = (await fs.promises.stat(f)).size;
          if (z > 5e7) {
            big.push({ file: rel, size: z });
          }
        } catch {
          /* gone */
        }
      }
      const py = /\.pyw?$/i.test(e.name);
      const nb = /\.ipynb$/i.test(e.name);
      const req = /^requirements.*\.txt$/i.test(e.name);
      const toml = e.name === 'pyproject.toml';
      if (!(py || nb || req || toml)) {
        continue;
      }
      if (count++ >= MAX && !full) {
        cut = true;
        dirs.length = 0;
        break;
      }
      if (py) {
        local.add(e.name.replace(/\.pyw?$/i, ''));
      }
      let t;
      try {
        if ((await fs.promises.stat(f)).size > (nb ? 2e7 : 1e6)) {
          continue;
        }
        t = await fs.promises.readFile(f, 'utf8');
      } catch {
        continue;
      }
      if (req) {
        for (const x of t.split('\n')) {
          if (!/^\s*(#|-|$|https?:|git\+|\.|\/)/.test(x)) {
            const s = spec(x);
            if (s) {
              asked.set(norm(s.name), { ...s, file: rel });
            }
          }
        }
        continue;
      }
      if (toml) {
        const sec =
          (/^\[project\]\s*$([\s\S]*?)(?=^\[[\w"]|(?![\s\S]))/m.exec(t.replace(/\r/g, '')) ||
            [])[1] || '';
        const m = /^\s*dependencies\s*=\s*\[((?:\s|"[^"]*"|'[^']*'|#[^\n]*|,)*)\]/m.exec(sec);
        if (m) {
          for (const x of m[1].matchAll(/"([^"]+)"|'([^']+)'/g)) {
            const s = spec(x[1] || x[2]);
            if (s) {
              asked.set(norm(s.name), { ...s, file: rel });
            }
          }
        }
        continue;
      }
      const found = imports(nb ? notebook(t) : t);
      const hw = [...found.keys()].some(
        n => ON_BOARD.has(norm(n)) && !['neopixel', 'network', 'bluetooth'].includes(n),
      );
      if (hw) {
        board.add(rel);
        continue;
      } // runs on a MicroPython board, not on this computer
      for (const [n, opt] of found) {
        const o = uses.get(n);
        if (o) {
          o.files.push(rel);
          o.optional = o.optional && opt;
        } else {
          uses.set(n, { files: [rel], optional: opt });
        }
      }
    }
  }
  return {
    uses,
    asked,
    local,
    board: [...board],
    cut,
    count,
    ext,
    seen,
    envs,
    big,
    ms: Date.now() - start,
  };
}

const PROBE = `import json,sys,importlib.util as u,importlib.metadata as m
q=json.loads(sys.argv[1]);r={}
for n in q["m"]:
    try: r[n]=u.find_spec(n) is not None
    except Exception: r[n]=False
d=sorted({(x.metadata["Name"] or "").lower().replace("_","-").replace(".","-") for x in m.distributions()})
print(json.dumps({"m":r,"d":d}))`;

/** What the folder needs and the given Python does not have. Without a Python, everything outside the standard library counts. */
async function missing(root, python, names, s) {
  s ||= await scan(root);
  const mods = [...s.uses.keys()].filter(n => !STD.has(n) && !s.local.has(n) && n !== '__main__');
  let have = { m: {}, d: [] };
  if (python && (mods.length || s.asked.size)) {
    const r = await U.run(python, ['-I', '-c', PROBE, JSON.stringify({ m: mods })], {
      cwd: require('os').tmpdir(),
      allowFail: true,
    });
    if (r.code === 0) {
      have = JSON.parse(r.stdout);
    } else {
      U.log('Package check:', r.stderr);
    }
  }
  const known = new Set(names);
  const need = new Map();
  const pi = [];
  const unknown = [];
  const inst = new Set(have.d.map(norm));
  const local = process.platform === 'linux' && /^arm/.test(process.arch);
  for (const n of mods) {
    if (have.m[n]) {
      continue;
    }
    const u = s.uses.get(n);
    const k = norm(n);
    if (!local && onPi(n)) {
      pi.push({ name: n, files: u.files });
      continue;
    }
    const p =
      PKG[k] || (/^adafruit-/.test(k) ? `adafruit-circuitpython-${k.slice(9)}` : known.has(k) && k);
    if (!p) {
      unknown.push({ name: n, files: u.files, optional: u.optional });
      continue;
    }
    if (inst.has(norm(p))) {
      continue;
    }
    const o = need.get(norm(p));
    if (o) {
      o.files.push(...u.files);
    } else {
      need.set(norm(p), { name: p, spec: p, files: [...u.files], optional: u.optional });
    }
  }
  for (const [k, a] of s.asked) {
    if (inst.has(k)) {
      continue;
    }
    if (!local && (onPi(k) || PI_ONLY.has(k))) {
      if (!pi.some(x => norm(PKG[norm(x.name)] || x.name) === k)) {
        pi.push({ name: a.name, files: [a.file] });
      }
      continue;
    }
    const o = need.get(k);
    if (o) {
      o.spec = a.spec;
      o.optional = false;
      o.files.push(a.file);
    } else {
      need.set(k, { name: a.name, spec: a.spec, files: [a.file], optional: false });
    }
  }
  const tidy = l =>
    l
      .map(x => ({ ...x, files: [...new Set(x.files)] }))
      .sort((a, b) => !!a.optional - !!b.optional || a.name.localeCompare(b.name));
  return {
    need: tidy([...need.values()]),
    pi: tidy(pi),
    unknown: tidy(unknown),
    board: s.board,
    count: s.count,
    cut: s.cut,
    ms: s.ms,
  };
}

module.exports = { isEnv, scan, missing, imports, onPi, STD, spec, notebook };

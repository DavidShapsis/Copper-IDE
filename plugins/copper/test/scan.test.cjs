// The folder scan must never look inside a Python environment, whatever it is called.
const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? {} : o(r, ...a));
const N = require('../src/needs.js');
const fs = require('fs');
const p = require('path');
const os = require('os');
(async () => {
  const d = fs.mkdtempSync(os.tmpdir() + '/v');
  const put = (f, t = '') => {
    f = p.join(d, f);
    fs.mkdirSync(p.dirname(f), { recursive: true });
    fs.writeFileSync(f, t);
  };
  put('app.py', 'import numpy\n');
  const big = (e, lib) => {
    for (let i = 0; i < 3500; i++) {
      put(`${e}/${lib}/pkg${i % 50}/m${i}.py`, `import inside_${e.replace(/\W/g, '_')}\n`);
    }
  };

  const kinds = {
    '.venv': 'cfg',
    venv: 'cfg',
    'my-robot-env': 'cfg',
    'sub/tools/py311': 'cfg',
    venv3: 'none',
    condaenv: 'conda',
    oldenv: 'activate',
    winenv: 'winactivate',
  };
  for (const [e, k] of Object.entries(kinds)) {
    big(e, k === 'winactivate' ? 'Lib/site-packages' : 'lib/python3.11/site-packages');
    if (k === 'cfg') {
      put(e + '/pyvenv.cfg');
    }
    if (k === 'conda') {
      put(e + '/conda-meta/history');
    }
    if (k === 'conda') {
      for (let i = 0; i < 300; i++) {
        put(e + `/lib/python3.11/std${i}.py`, 'import inside_conda_std\n');
      }
    }
    if (k === 'activate') {
      put(e + '/bin/activate');
      put(e + '/lib/python3.11/os2.py', 'import inside_old\n');
    }
    if (k === 'winactivate') {
      put(e + '/Scripts/activate.bat');
    }
  }
  const s = await N.scan(d);
  require('assert').deepEqual([s.count, s.cut, [...s.uses.keys()]], [1, false, ['numpy']]);
  console.log('scan ok', s.ms, 'ms,', s.envs.length, 'environments skipped');
  fs.rmSync(d, { recursive: true });
})();

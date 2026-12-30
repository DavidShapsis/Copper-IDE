const assert = require('assert');
const path = require('path');
const { suggest, WATCH } = require('../src/fix');
const names = require('../resources/packages.json');
const pad = (t, w = 120) =>
  t
    .split('\n')
    .flatMap(l => {
      const o = [];
      do {
        o.push(l.slice(0, w).padEnd(w));
        l = l.slice(w);
      } while (l);
      return o;
    })
    .join('\n');

const W = {
  win: true,
  names,
  which: c => ['git', 'pip', 'python', 'npm', 'node'].includes(c),
  list: () => ['main.py', 'src', 'My Files'],
};
const R = { remote: true, names, which: () => false };
const LX = {
  names,
  which: c => ['git', 'python3', 'pip', 'apt', 'top'].includes(c),
  list: () => ['main.py'],
};

const run = (t, env, want, w) => {
  const p = pad(t, w);
  assert(new RegExp(WATCH, 'm').test(p), 'not watched: ' + t);
  const r = suggest(p, env);
  if (want === null) {
    return assert.equal(r, undefined, JSON.stringify(r));
  }
  assert(r, 'no suggestion for: ' + t);
  assert.deepEqual(r.run || r.action, want);
  return r;
};

const ps = (l, bad = l.split(' ')[0]) =>
  `PS C:\\Users\\david\\proj> ${l}\n${bad} : The term '${bad}' is not recognized as the name of a cmdlet, function, script file, or operable program. Check the \nspelling of the name, or if a path was included, verify that the path is correct and try again.\nAt line:1 char:1\n+ ${l}\n+ ~~~\n    + CategoryInfo          : ObjectNotFound: (${bad}:String) [], CommandNotFoundException\n    + FullyQualifiedErrorId : CommandNotFoundException\n \nPS C:\\Users\\david\\proj> `;

const nd = (l, p) =>
  `PS C:\\x> ${l}\nERROR: Could not find a version that satisfies the requirement ${p} (from versions: none)\nERROR: No matching distribution found for ${p}\nPS C:\\x> `;
run(ps('pyhton main.py'), { ...W, which: () => false }, ['python main.py']);
run(ps('foo'), W, null);
// the two examples David gave
run(ps('pop install opencv'), W, ['pip install opencv-python']);
run(nd('pip install opencv', 'opencv'), W, ['pip install opencv-python']);
run(ps('gti status'), W, ['git status']);
run(ps('gti status'), W, ['git status'], 60);
run(ps('pyhton main.py'), W, ['python main.py']);
run(ps('pip3 install flask'), { ...W, which: () => false }, 'env');
run(ps('gh pr list'), W, ['winget install -e --id GitHub.cli']);
run(ps('which python'), W, ['Get-Command python']);
run(ps('export A=1'), W, ['$env:A = "1"']);
run(ps('sudo pip install x'), W, ['pip install x']);
run(ps('zzqqx'), W, null);
run(ps('python3 a.py'), W, ['python a.py']);
run(
  `C:\\x>gti push\n'gti' is not recognized as an internal or external command,\noperable program or batch file.\n\nC:\\x>`,
  W,
  ['git push'],
);
run(
  `C:\\x>ls\n'ls' is not recognized as an internal or external command,\noperable program or batch file.\n\nC:\\x>`,
  W,
  ['dir'],
);
run(
  `gti: The term 'gti' is not recognized as a name of a cmdlet, function, script file, or executable program.\nCheck the spelling of the name, or if a path was included, verify that the path is correct and try again.\nPS C:\\x> `,
  W,
  ['git'],
);
run(
  `PS C:\\x> git psuh\ngit: 'psuh' is not a git command. See 'git --help'.\n\nThe most similar command is\n\tpush\nPS C:\\x> `,
  W,
  ['git push'],
);
run(
  `PS C:\\x> pip instal numpy\nERROR: unknown command "instal" - maybe you meant "install"\nPS C:\\x> `,
  W,
  ['pip install numpy'],
);
run(`$ npm isntall\nUnknown command: "isntall"\n\nDid you mean this?\n  npm install\n$ `, W, [
  'npm install',
]);
run(nd('pip install nunpy requests', 'nunpy'), W, ['pip install numpy requests']);
run(nd('python -m pip install cv2', 'cv2'), W, ['python -m pip install opencv-python']);
run(nd('pip install tensorflow', 'tensorflow'), W, 'env');
run(nd('pip install numpy==9.9', 'numpy==9.9'), W, ['pip install numpy']);
run(nd('pip install my-private-thing-xyz', 'my-private-thing-xyz'), W, null);
run(
  `PS C:\\x> pip install serial\nCollecting serial\nSuccessfully installed future-1.0.0 iso8601-2.1.0 pyyaml-6.0.2 serial-0.0.97\nPS C:\\x> `,
  W,
  ['pip uninstall -y serial', 'pip install pyserial'],
);
run(`PS C:\\x> pip install pyserial\nSuccessfully installed pyserial-3.5\nPS C:\\x> `, W, null);
const mod = m =>
  `Traceback (most recent call last):\n  File "C:\\x\\main.py", line 1, in <module>\n    import ${m}\nModuleNotFoundError: No module named '${m}'\n`;
assert.equal(run(mod('cv2'), W, 'install').package, 'opencv-python');
assert.equal(run(mod('sklearn.svm'), W, 'install').package, 'scikit-learn');
assert.equal(run(mod('flask'), W, 'install').package, 'flask');
assert.equal(run(mod('adafruit_bno055'), W, 'install').package, 'adafruit-circuitpython-bno055');
run(mod('machine'), W, 'board');
run(mod('RPi'), W, 'pi');
run(mod('helpers'), { ...W, local: () => true }, null);
run(mod('zz_my_mod'), W, null);
run(mod('cv2'), R, ['sudo apt install -y python3-opencv']);
run(mod('flask_cors'), R, ['python3 -m pip install flask-cors']);
run(`pi@zero:~ $ sl\n-bash: sl: command not found\npi@zero:~ $ `, R, ['ls']);
run(`pi@zero:~ $ sudo atp update\nsudo: atp: command not found\npi@zero:~ $ `, R, [
  'sudo apt update',
]);
run(
  `pi@zero:~ $ systemctl statsu ssh\nUnknown command verb 'statsu', did you mean 'status'?\npi@zero:~ $ `,
  R,
  ['systemctl status ssh'],
);
run(`pi@zero:~ $ git status\n-bash: git: command not found\npi@zero:~ $ `, R, [
  'sudo apt install git',
]);
run(`$ python a.py\nbash: python: command not found\n$ `, LX, ['python3 a.py']);
run(
  `david@pi:~ $ pip install opencv-python\nerror: externally-managed-environment\n\n× This environment is externally managed\n╰─> To install Python packages system-wide, try apt install\n    python3-xyz, where xyz is the package you are trying to\n    install.\n    \n    If you wish to install a non-Debian-packaged Python package,\n    create a virtual environment using python3 -m venv path/to/venv.\ndavid@pi:~ $ `,
  R,
  ['sudo apt install -y python3-opencv'],
);
run(`david@pi:~ $ pip install bmp280x\nerror: externally-managed-environment\ndavid@pi:~ $ `, R, [
  'python3 -m venv --system-site-packages ~/.venv',
  '~/.venv/bin/pip install bmp280x',
]);
run(
  `david@pi:~ $ apt install git\nE: Could not open lock file /var/lib/dpkg/lock-frontend - open (13: Permission denied)\nE: Unable to acquire the dpkg frontend lock (/var/lib/dpkg/lock-frontend), are you root?\ndavid@pi:~ $ `,
  R,
  ['sudo apt install git'],
);
run(
  `PS C:\\x> python mian.py\nC:\\x\\.venv\\Scripts\\python.exe: can't open file 'C:\\\\x\\\\mian.py': [Errno 2] No such file or directory\nPS C:\\x> `,
  W,
  ['python main.py'],
);
run(
  `PS C:\\x> cd scr\ncd : Cannot find path 'C:\\x\\scr' because it does not exist.\nAt line:1 char:1\n+ cd scr\n+ ~~~~~~\nPS C:\\x> `,
  W,
  ['cd src'],
);
run(
  `PS C:\\x> cd a && ls\nAt line:1 char:6\n+ cd a && ls\n+      ~~\nThe token '&&' is not a valid statement separator in this version.\nPS C:\\x> `,
  W,
  ['cd a; if ($?) { ls }'],
);
run(
  `PS C:\\x> git push\nfatal: The current branch dev has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream origin dev\n\nPS C:\\x> `,
  W,
  ['git push --set-upstream origin dev'],
);
run(
  `PS C:\\x> .venv\\Scripts\\activate\n.venv\\Scripts\\activate : File C:\\x\\.venv\\Scripts\\Activate.ps1 cannot be loaded because running scripts is disabled on this system.\nPS C:\\x> `,
  W,
  'env',
);
run(ps('gti add -A; gti commit -m "x"', 'gti'), W, ['git add -A; git commit -m "x"']);
run(`$ cd a && gti status\nbash: gti: command not found\n$ `, LX, ['cd a && git status']);
run(`$ cat x | gerp y\nbash: gerp: command not found\n$ `, { ...LX, which: c => c === 'grep' }, [
  'cat x | grep y',
]);
const twice = ps('gti status') + ps('gti status').slice(0);
assert.equal(suggest(pad(ps('gti status')), W).count, 1);
assert.equal(suggest(pad(twice), W).count, 2);
assert.equal(suggest(pad(ps('gti status') + 'ls\n' + 'file\n'.repeat(30)), W), undefined);
{
  const plain = pad('some ordinary output here ok\n'.repeat(90), 160);
  const re = new RegExp(WATCH, 'm');
  const t = Date.now();
  for (let i = 0; i < 20; i++) {
    assert(!re.test(plain));
  }
  assert(Date.now() - t < 200, 'the terminal watcher is slow');
}
console.log('fix ok');

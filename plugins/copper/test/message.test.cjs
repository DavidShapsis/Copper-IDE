// Commit message suggestions for typical changes.
const { suggest, forClaude } = require('../src/message.js');
const assert = require('assert');

const d = (p, body, head = '') =>
  `diff --git a/${p} b/${p}\n${head}--- a/${p}\n+++ b/${p}\n@@ -1,3 +1,4 @@\n${body}\n`;
const N = 'new file mode 100644\n';
const ok = (diff, want, recent) => assert.equal(suggest(diff, recent), want);
ok(d('motor.py', '-speed = 2\n+speed = 3'), 'Change speed from 2 to 3 in motor.py');
ok(
  d('a/motor.py', '+class Motor:\n+    def run(self):\n+        pass', N),
  'Add motor.py with Motor and run',
);
ok(d('m.py', ' x = 1\n+def stop():\n+    pass'), 'Add stop to m.py');
ok(d('m.py', '-def a():\n+def b():'), 'Rename a to b in m.py');
ok(d('requirements.txt', '+flask>=3\n+numpy'), 'Add flask and numpy to requirements.txt');
ok(d('requirements.txt', '-numpy==1\n+numpy==2'), 'Change the version of numpy');
ok(d('m.py', '-x=1\n+x = 1'), 'Clean up formatting in m.py');
ok(d('m.py', '-# a\n+# b'), 'Update comments in m.py');
ok(d('m.py', '+import time'), 'Import time in m.py');
ok(d('m.py', ' def run(self):\n-    go()\n+    go(1)\n+    wait()'), 'Update run in m.py');
ok(
  'diff --git a/x.py b/y.py\nsimilarity index 100%\nrename from x.py\nrename to y.py\n',
  'Rename x.py to y.py',
);
ok(d('old.py', '-x', 'deleted file mode 100644\n'), 'Remove old.py');
ok('diff --git a/p.png b/p.png\n' + N + 'Binary files /dev/null and b/p.png differ\n', 'Add p.png');
ok(d('blink.ino', '-#define LED 5\n+#define LED 6'), 'Change LED from 5 to 6 in blink.ino');
ok(d('a.py', '+x', N) + d('b.py', '+y', N), 'Add a.py and b.py');
ok(
  d('m.py', '+def stop():\n+    pass') + d('README.md', '-a\n+b'),
  'Add stop to m.py, update README.md',
);
ok(d('m.py', '+def stop():'), 'feat: add stop to m.py', [
  'fix: a',
  'feat: b',
  'docs: c',
  'chore: d',
]);
ok('', '');
assert(
  suggest(Array.from({ length: 30 }, (_, i) => d(`some_long_name_${i}.py`, '-a\n+b')).join(''))
    .length <= 72,
);
const f = forClaude(d('.env', '+KEY=abc') + d('k/server.pem', '+x') + d('m.py', '+ok'));
assert(!/KEY|pem/.test(f.text) && /ok/.test(f.text) && f.left === 2);
console.log('message ok');

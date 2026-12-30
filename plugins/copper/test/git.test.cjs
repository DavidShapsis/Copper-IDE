// Checks the branch diagram on random histories: every line must arrive where the next row expects it.
const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? {} : o(r, ...a));
const { lanes, parse } = require('../src/git.js');
const assert = require('assert');
let seed = 7;
const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
for (let t = 0; t < 400; t++) {
  const n = 2 + rnd(40);
  const l = Array.from({ length: n }, (_, i) => ({
    id: 'c' + i,
    parents:
      i === n - 1
        ? []
        : [
            ...new Set(
              Array.from(
                { length: rnd(4) === 0 ? 2 + rnd(2) : rnd(12) === 0 ? 0 : 1 },
                () => 'c' + (i + 1 + rnd(Math.min(6, n - i - 1))),
              ),
            ),
          ],
    refs: [],
  }));
  const g = lanes(l);
  let below = new Set();
  g.forEach((c, i) => {
    const top = new Set(c.lines.filter(x => x[2] !== 1).map(x => x[0]));
    const bottom = new Set(c.lines.filter(x => x[2] !== 0).map(x => x[1]));
    assert.deepEqual([...top].sort(), [...below].sort(), `row ${i} of history ${t}`);
    assert.equal(c.lines.filter(x => x[2] === 1).length, c.parents.length);
    assert(
      c.lines.every(x => x[2] !== 0 || x[1] === c.x) &&
        c.lines.every(x => x[2] !== 1 || x[0] === c.x),
    );
    assert(!c.lines.some(x => x[2] === 2 && x[0] === c.x), 'a line runs through a commit');
    assert(c.width > c.x);
    below = bottom;
  });
  assert.equal(below.size, 0);
}
const [c] = parse(
  'a1\x1fb1 b2\x1fAnn, B\x1f5\x1fHEAD -> refs/heads/main, tag: refs/tags/v1, refs/remotes/origin/main, refs/remotes/origin/HEAD\x1fFix: "x", y\x1e\n',
);
assert.deepEqual(c.parents, ['b1', 'b2']);
assert(c.head);
assert.deepEqual(
  c.refs.map(r => r.t + ':' + r.n),
  ['branch:main', 'tag:v1', 'remote:origin/main'],
);
assert.equal(c.title, 'Fix: "x", y');
console.log('git ok');

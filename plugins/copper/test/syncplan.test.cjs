'use strict';
const assert = require('assert');
const P = require('../src/syncplan');
const f = (rel, text) => ({ rel, ...P.print(Buffer.from(text)) });
assert.equal(P.crc32(Buffer.from('123456789')), 'cbf43926');
const say = l => l.map(x => `${x.rel} ${x.state}${x.by ? ':' + x.by : ''}${x.tick ? ' +' : ''}`);

// never synced before: what differs goes to the board, what is only there stays
assert.deepEqual(
  say(
    P.plan(
      [f('main.py', 'a'), f('lib/x.py', 'x'), f('README.md', 'r'), f('s.py', 's')],
      [f('main.py', 'b'), f('old.py', 'o'), f('s.py', 's')],
    ),
  ),
  ['lib/x.py new +', 'main.py changed +', 'old.py board', 'README.md new', 's.py same'],
);
// after a sync it is clear on which side a file was edited, and an edit on the board is not lost by default
const last = {
  'a.py': P.print(Buffer.from('1')),
  'b.py': P.print(Buffer.from('1')),
  'c.py': P.print(Buffer.from('1')),
  'd.py': P.print(Buffer.from('1')),
};
const now = P.plan(
  [f('a.py', '2'), f('b.py', '1'), f('c.py', '2')],
  [f('a.py', '1'), f('b.py', '3'), f('c.py', '3'), f('d.py', '1')],
  last,
);
assert.deepEqual(say(now), [
  'a.py changed:folder +',
  'b.py changed:board',
  'c.py changed:both',
  'd.py board',
]);
assert.equal(now[3].gone, true);
// a board that only knows the short fingerprint
const short = ({ rel, size, crc }) => ({ rel, size, crc });
assert.deepEqual(
  say(P.plan([f('a.py', '1'), f('b.py', '2')], [short(f('a.py', '1')), short(f('b.py', '3'))])),
  ['a.py same', 'b.py changed +'],
);
// no fingerprint at all is never taken for the same
assert.equal(P.equal({ size: 1 }, { size: 1 }), false);
// a tick that was taken away stays away, but never for the program itself
assert.deepEqual(say(P.plan([f('main.py', '1')], [], {}, { 'main.py': false })), ['main.py new +']);
assert.deepEqual(say(P.plan([f('t.py', '1')], [], {}, { 't.py': false })), ['t.py new']);
for (const [n, y] of [
  ['main.py', 1],
  ['lib/a.mpy', 1],
  ['data.json', 1],
  ['requirements.txt', 0],
  ['setup.py', 0],
  ['photo.jpg', 0],
  ['sub/README.txt', 0],
  ['notebook.ipynb', 0],
])
  assert.equal(P.useful(n, 10), !!y, n);
assert.equal(P.useful('big.bin', 300000), false);
for (const [n, y] of [
  ['boot_out.txt', 1],
  ['.Trashes', 1],
  ['lib/.DS_Store', 1],
  ['System Volume Information/x', 1],
  ['main.py', 0],
  ['sd/placeholder.txt', 1],
])
  assert.equal(P.hidden(n), !!y, n);
assert.deepEqual(P.order(['main.py', 'a.py', 'boot.py', 'lib/main.py']), [
  'a.py',
  'lib/main.py',
  'main.py',
  'boot.py',
]);
assert.equal(P.room([{ size: 10 }, { size: 5000 }]), 4096 * 3);
assert.equal(P.room([{ size: 10, there: 10 }]), 4096);
console.log('syncplan ok');

const assert = require('assert');
const { add, changes, page, chart } = require('../../../scripts/stats.cjs');
const a = (name, download_count) => ({ name, download_count });
let days = add([], [a('active-0.5.5-win32-x64.txt', 1), a('opted-out.txt', 1)], '2027-01-01');
days = add(
  days,
  [a('active-0.5.5-win32-x64.txt', 4), a('active-0.5.5-linux-arm64.txt', 2), a('opted-out.txt', 2)],
  '2027-01-02',
);
const again = add(days, [a('active-0.5.5-win32-x64.txt', 5)], '2027-01-02');
assert.equal(again.length, 2);
const rows = changes(days);
assert.deepEqual(rows, [
  {
    day: '2027-01-01',
    people: 1,
    systems: { 'win32-x64': 1 },
    versions: { '0.5.5': 1 },
    out: 1,
  },
  {
    day: '2027-01-02',
    people: 5,
    systems: { 'win32-x64': 3, 'linux-arm64': 2 },
    versions: { '0.5.5': 5 },
    out: 1,
  },
]);
assert.match(
  page(rows, days),
  /2027-01-02\):\*\* 5[^]*total:\*\* 2[^]*Windows \| 3[^]*0\.5\.5 \| 5/,
);
assert.match(chart(rows), /2027-01-02: 5/);
assert.match(page(changes([]), []), /Last day \(-\):\*\* 0/);
assert.ok(!/NaN|undefined/.test(chart([]) + page([], [])));
console.log('count ok');

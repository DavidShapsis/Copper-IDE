const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? {} : o(r, ...a));
const v = require('../src/viewers');
const fs = require('fs');
const a = require('assert');
const d = process.argv[2] + '/';
a.deepEqual(v.csv('a,b\r\n"x, ""q""\nz",2\n\n3,\n'), [
  ['a', 'b'],
  ['x, "q"\nz', '2'],
  ['3', ''],
]);
a.deepEqual(v.csv('a;b\n1;2'), [
  ['a', 'b'],
  ['1', '2'],
]);
const c = v.npy(fs.readFileSync(d + 'c.npy'));
a.deepEqual(c.rows[4], ['[1, 1]', '16', '17', '18', '19']);
const f = v.npy(fs.readFileSync(d + 'f.npy'));
a.equal(f.rows[4][1], String(+(16 / 3).toPrecision(7)));
a.deepEqual(v.npy(fs.readFileSync(d + 'one.npy')).rows, [
  ['0', '1.5'],
  ['1', 'NaN'],
]);
a.equal(v.npy(fs.readFileSync(d + 's.npy')).rows[0][1], 'héy');
a.deepEqual(v.npy(fs.readFileSync(d + 'h.npy')).rows[0], ['0', '1.5', '-2']);
a.equal(v.npy(fs.readFileSync(d + 'sc.npy')).rows[0][1], '3');
for (const z of ['z.npz', 'zc.npz']) {
  const u = v.unzip(fs.readFileSync(d + z));
  a.equal(u[0].name, 'x.npy');
  a.equal(v.npy(u[0].data()).rows[5][4], '23');
}
console.log('viewers ok');

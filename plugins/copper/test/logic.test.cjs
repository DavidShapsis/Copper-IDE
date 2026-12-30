const assert = require('assert');
const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? new Proxy({}, { get: () => ({}) }) : o(r, ...a));
const { Predictor, clean } = require('../src/predict');
const { parse } = require('../src/plot');
const { builds } = require('../src/firmware');
const p = new Predictor();
p.add(
  'a',
  'python',
  'from machine import Pin\nled = Pin(2, Pin.OUT)\nwhile True:\n    led.value(not led.value())\n    time.sleep_ms(500)\n',
);
p.add(
  'b',
  'python',
  'sensor = BNO055(i2c)\nprint(sensor.read_euler())\nprint(sensor.read_accel())\n',
);
assert.equal(p.suggest('python', 'c', 'sensor = BN', ''), 'O055(i2c)');
assert.equal(
  p.suggest('python', 'c', 'print(', ''),
  '',
  'two equal options and little typed: stay quiet',
);
assert.equal(p.suggest('python', 'c', 'if __na', ''), 'me__ == "__main__":');
assert.equal(p.suggest('python', 'c', '# sensor = BN', ''), '');
assert.equal(p.suggest('java', 'c', 'sensor = BN', ''), '');
p.add('b', 'python', 'x = 1\n');
assert.equal(p.suggest('python', 'c', 'sensor = BN', ''), '', 'forgets removed lines');
for (const f of ['a', 'b']) {
  p.remove(f);
}
assert([...p.lines.values()].every(m => !m.size));
assert.equal(clean('```py\nfoo()\nbar()\nend()\n```', '\nend()\n', 4), 'foo()\nbar()');
assert.equal(clean('x)', ')', 1), 'x');
assert.deepEqual(parse('temp: 21.5, light=300'), { temp: 21.5, light: 300 });
assert.deepEqual(parse('1, -2.5 3e2'), { 'value 1': 1, 'value 2': -2.5, 'value 3': 300 });
assert.equal(parse('hello 5 world'), null);
assert.equal(parse('v1.29.0 ready'), null);
assert.deepEqual(parse('(1, 2)'), { 'value 1': 1, 'value 2': 2 });
{
  const f = builds(
    [
      'ESP32_GENERIC-20260824-v1.29.0.bin',
      'ESP32_GENERIC-20261220-v1.30.0-preview.5.g1.bin',
      'ESP32_GENERIC-20260824-v1.29.0.app-bin',
      'ESP32_GENERIC-20250809-v1.26.0.bin',
      'ESP32_GENERIC-SPIRAM-20260824-v1.29.0.bin',
      'ESP32_GENERIC_S3-20260824-v1.29.0.bin',
    ]
      .map(x => `<a href="/resources/firmware/${x}">`)
      .join(''),
    'ESP32_GENERIC',
    'bin',
  );
  assert.deepEqual(
    f.map(x => [x.variant, x.version, x.preview]),
    [
      ['', '1.29.0', false],
      ['SPIRAM', '1.29.0', false],
      ['', '1.26.0', false],
      ['', '1.30.0', true],
    ],
  );
}
console.log('logic ok');
// Examples: every script says what it needs, links to a part when it needs one, and its wiring matches the pinout.
{
  const fs = require('fs');
  const path = require('path');
  const { list } = require('../src/samples');
  const pico = JSON.parse(fs.readFileSync(path.join(__dirname, '../resources/pins.json')))[0];
  const pin = Object.fromEntries([...pico.left, ...pico.right].map(p => [p.n, p.label]));
  for (const s of list()) {
    const t = fs.readFileSync(path.join(__dirname, '../samples/pico', s.file), 'utf8');
    const none = /No parts/.test(s.part);
    assert(s.title && /^Works on:/m.test(t) && /^Wiring:/m.test(t), s.file);
    assert.equal(
      /^Example:[\s\S]*?https:\/\/www\.amazon\.com\/dp\/[A-Z0-9]{10}$/m.test(t),
      !none,
      s.file,
    );
    for (const [, l, n] of t.matchAll(/(GP\d+|A?GND|VBUS|3V3\(OUT\)) \(pin (\d+)\)/g)) {
      assert.equal(pin[n], l, s.file + ' pin ' + n);
    }
  }
}
console.log('examples ok');
// A copy next to other files must not hide a module that some script imports.
{
  const { list } = require('../src/samples');
  const fs = require('fs');
  const path = require('path');
  const top = require('path').join(__dirname, '../../../vendor/micropython-stubs');
  for (const s of list()) {
    assert(
      !fs.existsSync(path.join(top, s.name + 'i')) &&
        !['time', 'socket', 'random'].includes(s.name.slice(0, -3)),
      s.name + ' hides a module',
    );
  }
}

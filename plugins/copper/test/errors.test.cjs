const assert = require('assert');
const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? new Proxy({}, { get: () => ({}) }) : o(r, ...a));
const { explain } = require('../src/errors');
const { address, target, chipOf, PINS } = require('../src/boardlibs');

const source = [
  'import time',
  'from machine import Pin, I2C',
  'i2c = I2C(0, sda=Pin(4), scl=Pin(5))',
  'temperature = 20',
  'i2c.readfrom(0x68, 2)',
  'print(temprature)',
  'if temperature > 3',
  's.connect(("10.0.0.2", 80))',
].join('\n');
const board = (line, error) =>
  explain(
    `Traceback (most recent call last):\r\n  File "<stdin>", line ${line}, in <module>\r\n${error}\r\n`,
    {
      board: true,
      read: f => (f === '<stdin>' ? source : ''),
    },
  );
for (const [line, error, form] of [
  [1, "ImportError: no module named 'ssd1306'", /ssd1306 is not on the board/],
  [1, "ImportError: no module named 'network'", /no Wi-Fi/],
  [1, "ImportError: no module named 'board'", /CircuitPython/],
  [5, 'OSError: [Errno 5] EIO', /I2C device did not answer/],
  [5, 'OSError: [Errno 19] ENODEV', /I2C device did not answer/],
  [5, 'OSError: [Errno 110] ETIMEDOUT', /I2C device did not answer/],
  [8, 'OSError: [Errno 110] ETIMEDOUT', /network did not answer/],
  [8, 'OSError: [Errno 113] EHOSTUNREACH', /cannot be reached/],
  [1, 'OSError: [Errno 2] ENOENT', /was not found/],
  [1, 'OSError: 28', /full/],
  [6, "NameError: name 'temprature' isn't defined", /Did you mean temperature/],
  [6, "NameError: name 'sleep' isn't defined", /from time import sleep/],
  [7, 'SyntaxError: invalid syntax', /colon is missing/],
  [3, 'SyntaxError: invalid syntax', /cannot read this line/],
  [3, 'ValueError: bad SCL pin', /cannot be SCL/],
  [3, 'ValueError: invalid pin', /pinout/],
  [3, 'MemoryError: memory allocation failed, allocating 2048 bytes', /out of memory/],
  [3, "AttributeError: 'NoneType' object has no attribute 'read'", /is None/],
  [3, 'ZeroDivisionError: divide by zero', /zero/],
  [3, "TypeError: can't convert 'int' object to str implicitly", /Text and numbers/],
]) {
  const e = board(line, error);
  assert.match(e.say || '', form, error);
  assert.equal(e.line, line);
}
assert.equal(board(5, 'OSError: [Errno 5] EIO').scan, true);
assert.equal(board(1, "ImportError: no module named 'ssd1306'").module, 'ssd1306');
assert.equal(board(1, 'KeyboardInterrupt: '), undefined, 'stopping a program is not an error');
assert.equal(explain('all fine\n'), undefined);
assert.equal(board(2, 'MyError: 4').say, undefined, 'does not make things up');

// Normal Python: the user's own file counts, not the library in which it fails.
const py = explain(
  'Traceback (most recent call last):\n  File "/home/me/app.py", line 3, in <module>\n    requests.get(url)\n    ~~~~^^^\n  File "/x/site-packages/requests/api.py", line 73, in get\n    return 1\nKeyError: \'name\'\n$ ',
);
assert.deepEqual([py.file, py.line], ['/home/me/app.py', 3]);
assert.match(py.say, /no entry 'name'/);
const syntax = explain(
  '  File "/home/me/app.py", line 7\n    if x > 3\n            ^\nSyntaxError: expected \':\'\n',
);
assert.equal(syntax.line, 7);
assert.match(syntax.say, /colon/);

assert.equal(
  address('https://github.com/a/b'),
  'https://raw.githubusercontent.com/a/b/HEAD/package.json',
);
assert.equal(
  address('https://github.com/a/b/blob/main/lib/x.py'),
  'https://raw.githubusercontent.com/a/b/main/lib/x.py',
);
assert.equal(address('github:a/b/x.py@v1'), 'https://raw.githubusercontent.com/a/b/v1/x.py');
assert.equal(target('umqtt/simple.py'), '/lib/umqtt/simple.py');
for (const bad of ['../main.py', '/main.py', 'a/../../main.py', 'boot.txt']) {
  assert.throws(() => target(bad), /not allowed/, bad);
}
assert.equal(chipOf('Raspberry Pi Pico W with RP2040'), 'Pico');
assert.equal(chipOf('Generic ESP32S3 module with ESP32S3'), 'ESP32-S3');
assert.equal(chipOf('Generic ESP32 module with ESP32'), 'ESP32');
assert.equal(chipOf('Seeed XIAO with SAMD21G18A'), undefined);
assert(!PINS.ESP32.flat().some(p => p >= 6 && p <= 11), 'flash pins of the ESP32');
console.log('errors ok');

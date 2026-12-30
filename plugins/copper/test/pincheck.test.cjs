// Checks the pin rules, and that no Pico sample gets a false warning.
const M = require('module');
const o = M._load;
M._load = (r, ...a) => (r === 'vscode' ? {} : o(r, ...a));
const P = require('../src/pincheck.js');
const fs = require('fs');
const c = (t, chip = 'pico', l = 'python') => P.check(t, l, chip).map(x => x.text);
let bad = 0;
const ok = (n, g, w) => {
  const y = JSON.stringify(g) === JSON.stringify(w);
  if (!y) {
    bad++;
  }
  y || console.log('FAIL', n, JSON.stringify(g));
};
const H = 'from machine import Pin, PWM, ADC, I2C\n';
ok('twice', c(H + 'led = Pin(15, Pin.OUT)\nbutton = Pin(15, Pin.IN)'), [
  'GP15 is already used by led on line 2.',
]);
ok('two constants', c(H + 'LED = 5\nBTN = 5\na = Pin(LED)\nb = Pin(BTN)'), [
  'GP5 is already used by LED on line 4.',
]);
ok('one constant twice is fine', c(H + 'B = 5\nPin(B, Pin.OUT)\nx = PWM(Pin(B))'), []);
ok('same name again is fine', c(H + 'led = Pin(15)\nled = Pin(15, Pin.OUT)'), []);
ok('missing pin', c(H + 'x = Pin(35)'), ['GP35 does not exist on the Pico or Pico W.']);
ok('string names', c(H + 'x = Pin("GP40")\nl = Pin("LED")'), [
  'GP40 does not exist on the Pico or Pico W.',
]);
ok('comment and text ignored', c(H + '# Pin(40)\ns = "Pin(40)"\n"""\nPin(41)\n"""'), []);
ok('adc', c(H + 'a = ADC(Pin(5))'), [
  'GP5 cannot read a voltage on the Pico or Pico W. Use GP26, GP27 or GP28.',
]);
ok('i2c wrong', c(H + 'i = I2C(0, sda=Pin(2), scl=Pin(3))'), [
  'GP2 cannot be SDA of I2C 0 on the Pico or Pico W.',
  'GP3 cannot be SCL of I2C 0 on the Pico or Pico W.',
]);
ok(
  'i2c right',
  c(H + 'i = I2C(1, sda=Pin(2), scl=Pin(3))\nk = I2C(0, sda=Pin(4), scl=Pin(5))'),
  [],
);
ok('i2c same pin', c(H + 'i = I2C(0, sda=Pin(4), scl=Pin(4))').length, 2);
ok('pwm pair', c(H + 'a = PWM(Pin(0))\nb = PWM(Pin(16))'), [
  'GP16 and GP0 share one PWM channel, so both always get the same signal.',
]);
ok('esp32 missing', c(H + 'x = Pin(24)', 'esp32'), ['GPIO24 does not exist on the ESP32.']);
ok(
  'esp32 input only',
  c(H + 'x = Pin(34, Pin.OUT)\ny = Pin(35, Pin.IN)\nz = Pin(36, Pin.IN, Pin.PULL_UP)', 'esp32'),
  [
    'GPIO34 can only be an input on the ESP32.',
    'GPIO36 has no built-in pull resistor on the ESP32. Add one to the circuit.',
  ],
);
ok('esp32 flash', c(H + 'x = Pin(8)', 'esp32').length, 1);
ok('no board: only double use', c(H + 'x = Pin(99)\ny = Pin(99)', ''), [
  'GPIO99 is already used by x on line 2.',
]);
ok('branches', c(H + 'if A:\n    x = Pin(3)\nelse:\n    y = Pin(3)'), []);
ok(
  'gpiozero',
  c(
    'from gpiozero import LED, Button, DistanceSensor\nled = LED(17)\nb = Button(17)\nd = DistanceSensor(echo=18, trigger=30)',
  ),
  ['GPIO17 is already used by led on line 2.', 'GPIO30 does not exist on the Raspberry Pi.'],
);
ok(
  'RPi.GPIO',
  c(
    'import RPi.GPIO as GPIO\nA = 4\nB = 4\nGPIO.setup(A, GPIO.OUT)\nGPIO.setup(A, GPIO.IN)\nGPIO.setup(B, GPIO.OUT)',
  ),
  ['GPIO4 is already used by A on line 4.'],
);
ok(
  'board numbering is left alone',
  c('import RPi.GPIO as GPIO\nGPIO.setmode(GPIO.BOARD)\nGPIO.setup(40, GPIO.OUT)'),
  [],
);
ok(
  'Arduino',
  c(
    '#define LED 5\nconst int BTN = 5;\nvoid setup(){\n  pinMode(LED, OUTPUT); // x\n  pinMode(BTN, INPUT);\n}',
    '',
    'cpp',
  ),
  ['GPIO5 is already used by LED on line 4.'],
);
ok('plain Python is not touched', c('class Pin: pass\nPin(99)'), []);
const d = require('path').join(__dirname, '../samples/pico/');
for (const f of fs.readdirSync(d)) {
  for (const b of ['pico', 'pico2']) {
    ok(f + ' ' + b, c(fs.readFileSync(d + f, 'utf8'), b), []);
  }
}
console.log(bad ? 'pincheck FAILED' : 'pincheck ok');
process.exitCode = bad ? 1 : 0;

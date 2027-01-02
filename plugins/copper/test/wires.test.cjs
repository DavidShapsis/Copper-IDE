const assert = require('assert');
const Module = require('module');
const load = Module._load;
Module._load = (r, ...a) => (r === 'vscode' ? {} : load(r, ...a));
const { wiring } = require('../src/wires');
const { check } = require('../src/pincheck');
const list = (code, lang = 'python', chip) => {
  const w = wiring(code, lang, chip);
  return w && [w.board, ...w.pins.map(p => `${p.pin} ${p.name || '-'}@${p.line + 1}: ${p.part}`)];
};
const tell = (code, pin, lang = 'python') => wiring(code, lang).pins.find(p => p.pin === pin).tell;

const PICO = `from machine import Pin, PWM, ADC, I2C
import neopixel
BUZZ = 9
led = Pin(15, Pin.OUT)
button = Pin(14, Pin.IN, Pin.PULL_UP)
door = Pin(13, Pin.IN)
i2c = I2C(0, sda=Pin(4), scl=Pin(5))
servo = PWM(Pin(16))
pot = ADC(Pin(26))
np = neopixel.NeoPixel(Pin(28), 8)
buzzer = Pin(BUZZ, Pin.OUT)
onboard = Pin("LED", Pin.OUT)
# Pin(22)
`;
assert.deepEqual(list(PICO), [
  'pico',
  '15 led@4: LED',
  '14 button@5: Button',
  '13 door@6: Input',
  '4 i2c.sda@7: I2C data',
  '5 i2c.scl@7: I2C clock',
  '16 servo@8: Servo',
  '26 pot@9: Potentiometer',
  '28 np@10: LED strip (NeoPixel)',
  '9 BUZZ@11: Buzzer',
]);
assert.match(tell(PICO, 14), /other side goes to GND\. No resistor/);
assert.match(wiring(PICO, 'python').notes.join(), /LED on the board itself/);
assert.match(tell('from machine import Pin\nbutton = Pin(1, Pin.IN)\n', 1), /no pull resistor/);
assert.match(
  tell('from machine import Pin\nbutton = Pin(1, Pin.IN, Pin.PULL_DOWN)\n', 1),
  /goes to 3\.3 V/,
);
assert.match(
  wiring('from machine import I2C\ni2c = I2C(0)\n', 'python').notes.join(),
  /without naming/,
);
assert.equal(wiring('from machine import Pin\nx = Pin(33, Pin.OUT)\n', 'python').board, 'esp32');
assert.equal(
  wiring('from machine import Pin\nx = Pin(3, Pin.OUT)\n', 'python', 'esp32c3').board,
  '',
);

const PI = `from gpiozero import LED, Button, DistanceSensor, Motor
led = LED(17)
stop = Button(2)
go = Button(3, pull_up=False)
eye = DistanceSensor(echo=24, trigger=23)
m = Motor(5, 6)
`;
assert.deepEqual(list(PI), [
  'pi4',
  '17 led@2: LED',
  '2 stop@3: Button',
  '3 go@4: Button',
  '24 eye.echo@5: Distance sensor, echo',
  '23 eye.trigger@5: Distance sensor, trigger',
  '5 m.forward@6: Motor driver',
  '6 m.backward@6: Motor driver',
]);
assert.match(tell(PI, 2), /goes to GND\. No resistor/);
assert.match(tell(PI, 3), /goes to 3\.3 V/);
assert.match(tell(PI, 24), /voltage divider/);

// a file like the FlatSat one: I2C through Blinka, and a camera
const SAT = `import board\nfrom picamera2 import Picamera2\ni2c = board.I2C()\n`;
assert.deepEqual(list(SAT), ['pi4', '2 -@3: I2C data', '3 -@3: I2C clock']);
assert.match(wiring(SAT, 'python').notes.join(), /CAM connector/);
assert.deepEqual(
  list(
    'import board, digitalio, busio\nled = digitalio.DigitalInOut(board.GP15)\nled.direction = digitalio.Direction.OUTPUT\ni2c = busio.I2C(board.GP5, board.GP4)\n',
  ),
  ['pico', '15 led@2: LED', '5 i2c@4: I2C clock', '4 i2c@4: I2C data'],
);
assert.deepEqual(
  list(
    'const int ledPin = 2;\nvoid setup() {\n  pinMode(ledPin, OUTPUT);\n  pinMode(4, INPUT_PULLUP);\n  myservo.attach(13);\n}\nvoid loop() { analogRead(34); }\n',
    'cpp',
  ),
  [
    'esp32',
    '2 ledPin@3: LED',
    '4 -@4: Button or switch',
    '13 myservo@5: Servo',
    '34 -@7: Analog input',
  ],
);
const UNO = `#include <Servo.h>
#define LDR A2
const int pot = A1;
int red = 9, motor = 10;
Servo arm; // analogRead(A7)
void setup() {
  arm.attach(5);
  pinMode(red, OUTPUT);
  pinMode(motor, OUTPUT);
}
void loop() { int level = analogRead(A0); analogRead(pot); analogRead(LDR); }
`;
assert.deepEqual(list(UNO, 'cpp'), [
  '',
  '5 arm@7: Servo',
  '9 red@8: LED',
  '10 motor@9: Motor driver',
  'A2 LDR@2: Light sensor',
  'A1 pot@3: Potentiometer',
  'A0 level@11: Analog input',
]);
assert.match(wiring(UNO, 'cpp').notes.join(), /no drawing of Arduino/);
const COLORS = ['red', 'green', 'blue'].map((c, i) => `${c} = Pin(${i}, Pin.OUT)\n`);
const parts = code => wiring(`from machine import Pin\n${code}`, 'python').pins.map(p => p.part);
assert.deepEqual(parts(COLORS.join('')), ['RGB LED', 'RGB LED', 'RGB LED']);
assert.deepEqual(parts(COLORS.slice(0, 2).join('')), ['LED', 'LED']);
assert.equal(wiring('print(1)', 'python'), undefined);
assert.equal(wiring('int main() { return 0; }', 'cpp'), undefined);
// the pin check still says the same
assert.deepEqual(
  check(
    'const int S = 9;\nvoid setup() { pinMode(S, OUTPUT); s.attach(S); pinMode(5, OUTPUT); analogWrite(5, 3); }',
    'cpp',
    'esp32',
  ).map(x => x.text),
  [
    'GPIO9 is normally wired to the flash memory of the ESP32. Using it usually crashes the board.',
    'GPIO9 is normally wired to the flash memory of the ESP32. Using it usually crashes the board.',
  ],
);
console.log('wires ok');

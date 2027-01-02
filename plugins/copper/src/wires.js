'use strict';
// Reads from the code which pins a program uses, and says what to connect to each one. Rules only, no AI. Plain text in and
// data out, so it can be tested without the app.
const { uses } = require('./pincheck');

/** Names and types that give away the part: [what it looks like, the part, what to do with this pin]. The first one counts. */
const PARTS = [
  [
    /neopixel|ws2812|ledstrip|led_strip|pixels?\b/i,
    'LED strip (NeoPixel)',
    'To DIN of the strip. The strip also needs 5 V and GND. For more than a few LEDs, use a separate 5 V supply and connect its GND to the board.',
  ],
  [
    /rgbled|(?:^|_)(?:red|green|blue|rgb)(?:$|_|led)/i,
    'RGB LED',
    'Through a resistor (220 to 470 \u03a9) to this color of the LED. The common leg goes to GND, or to 3.3 V if it is a common anode LED.',
  ],
  [
    /echo/i,
    'Distance sensor, echo',
    'To ECHO. An HC-SR04 that runs on 5 V sends 5 V here, which damages the pin. Put a voltage divider in between, for example 1 k\u03a9 to the sensor and 2 k\u03a9 to GND.',
  ],
  [/trig/i, 'Distance sensor, trigger', 'To TRIG of the sensor. It also needs power and GND.'],
  [
    /servo/i,
    'Servo',
    'To the signal wire (orange, yellow or white). Red goes to 5 V, and brown or black to GND. Larger servos need their own 5 V supply, with its GND connected to the board.',
  ],
  [
    /buzz|speaker|piezo|tonal/i,
    'Buzzer',
    'To the plus leg of a small buzzer. The other leg goes to GND.',
  ],
  [
    /relay|pump|solenoid|fan\b|heater/i,
    'Relay or driver',
    'To the input of a relay module or a transistor. Never connect the load itself to the pin.',
  ],
  [
    /motor|stepper|(?:^|_)(?:in[1-4]|en[ab]|dir|step)(?:$|_)|forward|backward/i,
    'Motor driver',
    'To this input of the motor driver. Never connect a motor to a pin. The driver needs its own supply, with its GND connected to the board.',
  ],
  [
    /dht|am2302/i,
    'DHT temperature sensor',
    'To DATA. A bare sensor needs a 10 k\u03a9 resistor between DATA and 3.3 V, most modules have it already. Also connect 3.3 V and GND.',
  ],
  [
    /ds18|onewire|one_wire/i,
    'DS18B20 temperature sensor',
    'To DATA, with a 4.7 k\u03a9 resistor between DATA and 3.3 V. Also connect 3.3 V and GND.',
  ],
  [
    /motion|pir\b/i,
    'Motion sensor',
    'To OUT of the sensor. Many motion sensors run on 5 V. Check that OUT gives at most 3.3 V, as the common HC-SR501 does.',
  ],
  [
    /encoder|rotary/i,
    'Rotary encoder',
    'To this output of the encoder. Its common pin goes to GND.',
  ],
  [/button|btn|switch|(?:^|_)key/i, 'Button', ''],
  [
    /(?:^|_|pwm|i)led(?:$|_|s|\d)|^led|lamp|light$|(?:^|_)(?:red|green|blue|yellow)(?:$|_)/i,
    'LED',
    '',
  ],
  [/pot|knob|slider|joy/i, 'Potentiometer', ''],
  [
    /ldr|light_?sensor|photo/i,
    'Light sensor',
    'To the point between the light sensor and a resistor of about 10 k\u03a9. The other end of one goes to 3.3 V, of the other to GND.',
  ],
];

const ROLES = {
  sda: ['I2C data', 'To SDA of each I2C device. Also connect 3.3 V and GND.'],
  scl: ['I2C clock', 'To SCL of each I2C device.'],
  tx: ['Serial out', 'To RX of the other device. Also connect GND with GND.'],
  rx: ['Serial in', 'To TX of the other device, which may send at most 3.3 V.'],
  sck: ['SPI clock', 'To SCK (or CLK) of the device. Also connect 3.3 V and GND.'],
  mosi: ['SPI data out', 'To MOSI (or SDI, DIN) of the device.'],
  miso: ['SPI data in', 'To MISO (or SDO, DO) of the device.'],
  cs: ['SPI chip select', 'To CS (or SS) of the device.'],
};

/** What to connect to one pin. `zero` is gpiozero, where buttons go to GND unless the code says otherwise. */
function advice(u, zero) {
  const { use } = u;
  const role = use.role || (/^(?:cs|ss|csn|nss)$|_cs$|^cs_/i.test(u.name) ? 'cs' : '');
  if (ROLES[role]) {
    return { part: ROLES[role][0], tell: ROLES[role][1] };
  }
  const words = `${u.name} ${use.in || ''}`.split(/[ .]/);
  const found = PARTS.find(
    ([look, part]) =>
      words.some(w => look.test(w)) &&
      // a pin called "red" alone is an ordinary red LED
      (part !== 'RGB LED' || u.colors > 1 || words.some(w => /rgb/i.test(w))),
  );
  const [, part, tell] = found || [];
  if (tell) {
    return { part, tell };
  }
  if (part === 'LED') {
    return {
      part,
      tell: 'Through a resistor (220 to 470 \u03a9) to the long leg of the LED. The short leg goes to GND.',
    };
  }
  if (part === 'Potentiometer' || use.in === 'ADC') {
    return part
      ? { part, tell: 'To the middle leg. The outer legs go to 3.3 V and GND.' }
      : {
          part: 'Analog input',
          tell: 'To the output of the sensor, which may give at most 3.3 V. Also connect 3.3 V and GND.',
        };
  }
  if (part === 'Button' || use.pull) {
    const up = use.pull === 'UP' || (zero && use.pull !== 'DOWN');
    return {
      part: part || 'Button or switch',
      tell: up
        ? 'To one side of the button. The other side goes to GND. No resistor is needed.'
        : use.pull === 'DOWN'
          ? 'To one side of the button. The other side goes to 3.3 V. No resistor is needed.'
          : 'To one side of the button, the other side goes to GND. The code turns on no pull resistor, so use PULL_UP, or add 10 k\u03a9 between this pin and 3.3 V.',
    };
  }
  if (use.out || use.in === 'PWM' || /Output|PWM/.test(use.in || '')) {
    return {
      part: 'Output',
      tell: 'To the input of your part. A pin gives only a few milliamps, so use a driver for anything that needs more.',
    };
  }
  return { part: 'Input', tell: 'To the output of your part, which may give at most 3.3 V.' };
}

const ESP = { esp32: 'esp32', esp32s3: 'esp32s3' };

/**
 * The pins of a file: { board, pins: [{ pin, name, line, part, tell }], notes }, or undefined when it uses none.
 * `pin` is the number, or the label such as D2. `chip` is the board that the user chose for the pin check.
 */
function wiring(text, lang, chip = '') {
  const python = lang === 'python';
  const has = r => r.test(text);
  const on = (...names) =>
    python && new RegExp(`^\\s*(?:from|import)\\s+(?:${names.join('|')})\\b`, 'm').test(text);
  const micro = on('machine', 'umachine');
  const zero = on('gpiozero');
  const pi = zero || on('RPi', 'picamera2', 'picamera', 'smbus', 'smbus2', 'spidev', 'sense_hat');
  const circuit = on('board');
  const cpp = !python && has(/\b(?:pinMode|attach|analogRead|analogWrite)\s*\(/);
  if (!micro && !pi && !circuit && !cpp) {
    return undefined;
  }
  const row = at => text.slice(0, at).split('\n').length - 1;
  const pins = [];
  const notes = [];
  const add = (pin, name, line, what) => {
    if (!pins.some(p => p.pin === pin)) {
      pins.push({ pin, name, line, ...what });
    }
  };
  const kind = micro ? 'mpy' : pi ? 'pi' : cpp ? 'cpp' : '';
  // red, green and blue together are one LED with three colors
  const color = s => (/(?:^|[_.])(red|green|blue)(?:$|_|led)/i.exec(s) || [])[1];
  if (kind) {
    const found = uses(text, kind).out;
    const colors = new Set(found.map(u => color(u.name)).filter(Boolean)).size;
    const rgb = colors === 3;
    for (const u of found) {
      const line = row(u.at);
      const name = /^(?:line|pin) /.test(u.name) ? '' : u.name;
      add(
        u.n,
        name,
        line,
        advice(
          { ...u, name, colors: rgb && color(name) ? 3 : 0 },
          zero && /Button|Digital|Input/.test(u.use.in || ''),
        ),
      );
    }
  }
  const clean = uses(text, cpp ? 'cpp' : 'none').t;
  const bus = (look, list) => {
    const m = look.exec(clean);
    if (m) {
      for (const [n, role] of list) {
        add(n, '', row(m.index), { part: ROLES[role][0], tell: ROLES[role][1] });
      }
    }
  };
  if (cpp) {
    // A0 and its friends have a name on the board, and no number here
    for (const m of clean.matchAll(
      /(?:\b(\w+)[ \t]*(?:=[ \t]*|[ \t])|\banalogRead\s*\(\s*)(A\d{1,2})\b/g,
    )) {
      const own = m[1] && m[1] !== 'return' ? m[1] : '';
      const by = new RegExp(`\\b(\\w+)\\s*=\\s*analogRead\\s*\\(\\s*${own || m[2]}\\b`).exec(clean);
      add(
        m[2],
        own || (by ? by[1] : ''),
        row(m.index),
        advice({ name: own || (by ? by[1] : ''), use: { in: 'ADC' } }),
      );
    }
  }
  let board = '';
  if (circuit) {
    // CircuitPython, and the same way of writing on a Raspberry Pi (Blinka): board.D18, board.GP15
    for (const m of clean.matchAll(
      /(?:^[ \t]*(?:self\.)?(\w+)[ \t]*=[^\n=]*?)?\bboard\.(GP|GPIO|IO|D|A)(\d+)\b/gm,
    )) {
      const at = m.index + m[0].lastIndexOf('board.');
      const before = clean.slice(clean.lastIndexOf('\n', at) + 1, at);
      const all = clean.slice(clean.lastIndexOf('\n', at) + 1).split('\n')[0];
      const own = m[1] || (/^\s*(?:self\.)?(\w+)\s*=/.exec(before) || [])[1] || '';
      const i2c = /I2C\s*\(/.test(before) && (/,/.test(before.split('(').pop()) ? 'sda' : 'scl');
      const pull =
        own &&
        new RegExp(`\\b${own}\\.(?:pull\\s*=|switch_to_input).*Pull\\.(UP|DOWN)`).exec(clean);
      const use = {
        role: i2c || undefined,
        in: /AnalogIn/.test(all) ? 'ADC' : (/(\w+)\s*\([^()]*$/.exec(before) || [])[1],
        out:
          !!own &&
          new RegExp(`\\b${own}\\.(?:direction\\s*=.*OUTPUT|switch_to_output)`).test(clean),
        pull: pull ? pull[1] : false,
      };
      const samd = /^[DA]$/.test(m[2]) && !pi && chip === '' && !has(/picamera|RPi/);
      add(samd ? `${m[2]}${m[3]}` : Number(m[3]), own, row(at), advice({ name: own, use }));
      board ||= m[2] === 'GP' ? 'pico' : '';
    }
    if (pi || !board) {
      bus(/\bboard\.(?:I2C|STEMMA_I2C)\s*\(|board\.SCL\s*,\s*board\.SDA/, [
        [2, 'sda'],
        [3, 'scl'],
      ]);
      bus(/\bboard\.SPI\s*\(|board\.(?:SCK|SCLK)\b/, [
        [11, 'sck'],
        [10, 'mosi'],
        [9, 'miso'],
      ]);
    }
  }
  if (pi) {
    bus(/\bSMBus\s*\(\s*1\s*\)/, [
      [2, 'sda'],
      [3, 'scl'],
    ]);
    bus(/\bSpiDev\s*\(/, [
      [11, 'sck'],
      [10, 'mosi'],
      [9, 'miso'],
    ]);
    if (has(/\/dev\/(?:serial0|ttyS0|ttyAMA0)/)) {
      add(14, '', row(text.search(/\/dev\/(?:serial0|ttyS0|ttyAMA0)/)), {
        part: ROLES.tx[0],
        tell: ROLES.tx[1],
      });
      add(15, '', row(text.search(/\/dev\/(?:serial0|ttyS0|ttyAMA0)/)), {
        part: ROLES.rx[0],
        tell: ROLES.rx[1],
      });
    }
  }
  if (on('picamera2', 'picamera')) {
    notes.push(
      'The camera goes into the CAM connector of the Pi with its flat cable, not onto these pins. Switch the Pi off first.',
    );
  }
  if (on('sense_hat')) {
    notes.push('The Sense HAT sits on all 40 pins.');
  }
  if (micro && has(/\b(?:I2C|SPI)\s*\(\s*\d?\s*(?:,\s*(?:freq|baudrate)\s*=[^()]*)?\)/)) {
    notes.push(
      'The code opens I2C or SPI without naming its pins, so the firmware chooses them. Name them in the code to see them here, for example I2C(0, sda=Pin(4), scl=Pin(5)).',
    );
  }
  if (has(/\bPin\s*\(\s*["'](?:LED|WL_GPIO0)["']/) || has(/\bLED_BUILTIN\b|board\.LED\b/)) {
    notes.push('The LED on the board itself needs no wire.');
  }
  if (!pins.length && !notes.length) {
    return undefined;
  }
  const big = pins.some(p => p.pin > 28);
  const esp = big || has(/\b(?:WiFi\.h|BLEDevice|ESP32|esp_\w+|ledc[A-Z]\w+|touchRead)\b/);
  const uno = cpp && !esp && !chip;
  if (uno) {
    notes.push(
      'Copper has no drawing of Arduino boards such as the Uno. The pins are named as they are printed on the board. If yours is another board, choose it above.',
    );
  }
  board ||= pi
    ? 'pi4'
    : ESP[chip] ||
      (/^pico2?$/.test(chip) ? chip : '') ||
      (chip
        ? ''
        : typeof (pins[0] || {}).pin === 'string' && !cpp
          ? 'xiao'
          : (cpp ? esp : big || on('esp32'))
            ? 'esp32'
            : micro
              ? 'pico'
              : circuit && !big
                ? 'pi4'
                : '');
  return { board, plain: uno, sure: pi || !!chip || on('rp2') || on('esp32'), pins, notes };
}

module.exports = { wiring };

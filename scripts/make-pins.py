"""Builds resources/pins.json and resources/i2c.json from official sources, so that no pin function is typed by hand.
Usage: python3 scripts/make-pins.py <folder with checkouts of micropython, raspberrypi/utils, espressif/esp-dev-kits and adafruit/I2C_Addresses>"""
import csv, json, pathlib, re, sys
src = pathlib.Path(sys.argv[1]); out = pathlib.Path(__file__).parent / '../plugins/copper/resources'
GND = lambda l='GND': {'label': l, 'type': 'gnd'}
PWR = lambda l, note, t='3v3': {'label': l, 'type': t, 'note': note}
CTL = lambda l, note: {'label': l, 'type': 'ctl', 'note': note}

# ---- Pico: chip functions from MicroPython's tables, physical order from the Pico datasheet
def rp2(table):
    r = {}
    for row in csv.reader(open(src / f'micropython/ports/rp2/boards/{table}')):
        if not row[0].startswith('GPIO'): continue
        n = int(row[0][4:]); f = []
        for c in row[1:]:
            m = re.fullmatch(r'(SPI|UART|I2C|PWM)(\d+)_(\w+)', c)
            if m: f.append([f'{m[1]}{m[2]} {m[3]}', {'SPI': 'spi', 'UART': 'uart', 'I2C': 'i2c', 'PWM': 'pwm'}[m[1]]])
        if 26 <= n <= 28: f.insert(0, [f'ADC{n - 26}', 'adc'])
        r[n] = f
    return r
ORDER = [0, 1, 'g', 2, 3, 4, 5, 'g', 6, 7, 8, 9, 'g', 10, 11, 12, 13, 'g', 14, 15, 16, 17, 'g', 18, 19, 20, 21, 'g', 22,
  CTL('RUN', 'Connect to ground to reset the board.'), 26, 27, GND('AGND'), 28, PWR('ADC_VREF', 'Reference voltage for the ADC, made from the 3.3 V supply.', 'ctl'), PWR('3V3(OUT)', 'Powers your parts. Keep the load below 300 mA.'),
  CTL('3V3_EN', 'Connect to ground to turn off the 3.3 V supply and the chip.'), 'g', PWR('VSYS', 'Main power input, 1.8 V to 5.5 V.', '5v'), PWR('VBUS', '5 V from USB. Only live while USB is plugged in.', '5v')]
# Defaults in the MicroPython quick reference and mpconfigboard files for the Pico
RP_MAIN = {0: ['UART0 TX'], 1: ['UART0 RX'], 4: ['I2C0 SDA', 'UART1 TX'], 5: ['I2C0 SCL', 'UART1 RX'], 6: ['I2C1 SDA'], 7: ['I2C1 SCL'], 8: ['SPI1 RX'], 10: ['SPI1 SCK'], 11: ['SPI1 TX'], 16: ['SPI0 RX'], 18: ['SPI0 SCK'], 19: ['SPI0 TX']}
def pico(id, name, chip, table, match, notes):
    af = rp2(table); pins = []
    for i, p in enumerate(ORDER):
        if p == 'g': p = GND()
        elif isinstance(p, int): p = {'label': f'GP{p}', 'type': 'io', 'io': p, 'fn': [[a, k, 1] if a in RP_MAIN.get(p, []) or k == 'adc' else [a, k] for a, k in af[p]]}
        pins.append({'n': i + 1, **p})
    assert len(pins) == 40
    return {'id': id, 'name': name, 'chip': chip, 'match': match, 'usb': 'top', 'lang': 'rp2', 'left': pins[:20], 'right': pins[20:][::-1], 'notes': notes, 'source': ['MicroPython pin tables', 'Raspberry Pi Pico datasheet']}
common = ['Every GP pin is 3.3 V. 5 V on a GP pin can damage the chip.', 'SPI names: TX is MOSI, RX is MISO, CS is chip select.', 'GP23, GP24, GP25 and GP29 are used on the board itself and are not on the header.', 'PIO works on every GP pin, so it can add more serial ports, LED strips or I2S anywhere.']
led = 'The LED is Pin("LED") in MicroPython on every Pico. On boards without Wi-Fi it is also GP25.'
boards = [pico('pico', 'Pico and Pico W', 'RP2040', 'rp2040_af.csv', 'RP2040', common + [led]),
          pico('pico2', 'Pico 2 and Pico 2 W', 'RP2350', 'rp2350_af.csv', 'RP2350', common + [led, 'Early RP2350 chips (revision A2) can hold a pin near 2 V when it only uses the internal pull-down. Use an external resistor of 8.2 k\u03a9 or less.'])]

# ---- Raspberry Pi: alternate functions from Raspberry Pi's own pinctrl tool
def alts(file, table):
    t = (src / 'utils/pinctrl' / file).read_text(); b = t[t.index(f'*{table}['):]; b = b[:b.index('\n};')]
    return [re.findall(r'"([^"]+)"', l) for l in b.split('\n') if l.strip().startswith('{ ')][:28]
def nice(f, rp1):
    m = re.fullmatch(r'(SDA|SCL)(\d)', f)
    if m: return [f'I2C{m[2]} {m[1]}', 'i2c']
    m = re.fullmatch(r'(TXD|RXD|CTS|RTS)(\d)', f)
    if m: return [f'UART{m[2]} {m[1][:2] if m[1][1:] == "XD" else m[1]}', 'uart']
    m = re.fullmatch(r'SPI(\d)_(CE\d|MISO|MOSI|SCLK|SIO\d)(?:_N)?', f)
    if m: return [f'SPI{m[1]} {m[2]}', 'spi'] if m[2] not in ('SIO2', 'SIO3') else None
    m = re.fullmatch(r'PWM(\d)(?:_(?:CHAN)?(\d))?', f)
    if m: return [f'PWM0 {m[1]}' if m[2] is None else f'PWM{m[1]} {m[2]}', 'pwm']
    if f.startswith('PCM_'): return ['PCM ' + f[4:], 'i2s']
    if f.startswith('I2S0_'): return ['I2S0 ' + f[5:], 'i2s']
    if f.startswith('GPCLK'): return [f, 'clk']
MAIN = {'I2C1 SDA', 'I2C1 SCL', 'UART0 TX', 'UART0 RX', 'SPI0 MOSI', 'SPI0 MISO', 'SPI0 SCLK', 'SPI0 CE0', 'SPI0 CE1'}
HEAD = {1: '3', 2: '5', 3: 2, 4: '5', 5: 3, 6: 'g', 7: 4, 8: 14, 9: 'g', 10: 15, 11: 17, 12: 18, 13: 27, 14: 'g', 15: 22, 16: 23, 17: '3', 18: 24, 19: 10, 20: 'g', 21: 9, 22: 25, 23: 11, 24: 8, 25: 'g', 26: 7, 27: 0, 28: 1, 29: 5, 30: 'g', 31: 6, 32: 12, 33: 13, 34: 'g', 35: 19, 36: 16, 37: 26, 38: 20, 39: 'g', 40: 21}
def header(id, name, chip, tab, match, notes, rp1=False):
    def pin(n):
        p = HEAD[n]
        if p == 'g': return {'n': n, **GND()}
        if p == '3': return {'n': n, **PWR('3V3', 'Powers small parts from the 3.3 V supply.')}
        if p == '5': return {'n': n, **PWR('5V', '5 V straight from the power supply. It can also power the Pi.', '5v')}
        fn = []
        for a in tab[p]:
            f = nice(a, rp1)
            if f and f not in [x[:2] for x in fn]: fn.append(f + ([1] if f[0] in MAIN and p in (2, 3, 7, 8, 9, 10, 11, 14, 15) and not (f[1] == 'i2c' and p > 3) or f[1] == 'pwm' and p in (12, 13, 18, 19) else []))
        d = {'n': n, 'label': f'GPIO{p}', 'type': 'io', 'io': p, 'fn': sorted(fn, key=lambda x: -len(x))}
        if p in (0, 1): d.update(warn='Reserved for the ID chip on HAT boards. Leave it free.')
        if p in (2, 3): d.update(note='Has a 1.8 k\u03a9 pull-up resistor on the board.')
        return d
    return {'id': id, 'name': name, 'chip': chip, 'match': match, 'usb': None, 'lang': 'pi', 'left': [pin(n) for n in range(1, 41, 2)], 'right': [pin(n) for n in range(2, 41, 2)], 'notes': notes, 'source': ['Raspberry Pi pinctrl source', 'Raspberry Pi documentation']}
pi = ['Every GPIO pin is 3.3 V. 5 V on a GPIO pin can damage the Pi.', 'One pin can supply up to 16 mA, and all pins together up to 50 mA.', 'Pin 1 is the corner next to the microSD card end of the header. Run "pinout" in a terminal to see it on your board.', 'I2C, SPI and serial are off at first. Turn them on in "sudo raspi-config" under Interface Options.', 'Solid labels are the usual use of the pin. The others need a dtoverlay line in /boot/firmware/config.txt.']
z = alts('gpiochip_bcm2835.c', 'bcm2835_gpio_alt_names'); p4 = alts('gpiochip_bcm2835.c', 'bcm2711_gpio_alt_names'); p5 = alts('gpiochip_rp1.c', 'rp1_gpio_fsel_names'); assert len(z) == len(p4) == len(p5) == 28
boards += [header('zero', 'Pi Zero, Zero 2 W and Pi 3', 'BCM2835 to BCM2837', z, 'Raspberry Pi (Zero|3|2|Model|1)', pi + ['UART1 is the small "mini UART". Its speed follows the core clock.']),
           header('pi4', 'Pi 4 and Pi 400', 'BCM2711', p4, 'Raspberry Pi (4|400|Compute Module 4)', pi + ['The Pi 4 has four more serial ports, four more I2C buses and four more SPI buses than older models.', 'UART1 is the small "mini UART". Its speed follows the core clock.']),
           header('pi5', 'Pi 5 and Pi 500', 'RP1', p5, 'Raspberry Pi (5|500|Compute Module 5)', pi + ['On the Pi 5 the pins belong to the RP1 chip. RPi.GPIO does not work there. Use gpiozero or lgpio.', 'SPI2 to SPI5: SIO0 sends (MOSI) and SIO1 receives (MISO).', 'The I2S pins can also act as I2S1, which follows an outside clock.'], True)]

# ---- ESP32 boards: header tables from Espressif's board guides
def esp_fn(names, main):
    fn = []
    for f in names:
        f = re.sub(r'\s*\[\d\]_', '', f).strip()
        if re.match(r'ADC\d_CH', f): fn.append([f.replace('_CH', ' ch'), 'adc', 1] if f[3] == '1' else [f.replace('_CH', ' ch'), 'adc'])
        elif f.startswith('TOUCH'): fn.append(['TOUCH' + re.sub(r'\D', '', f), 'touch'])
        elif f.startswith('DAC'): fn.append([f.replace('_', ''), 'adc'])
        elif re.match(r'U\d(TXD|RXD)', f): fn.append([f'UART{f[1]} {f[2:4]}', 'uart', 1])
    return [[a, k, 1] for a, k in main] + fn
ED = {18: [('I2C0 SCL', 'i2c'), ('SPI2 SCK', 'spi')], 19: [('I2C0 SDA', 'i2c'), ('SPI2 MISO', 'spi')], 23: [('SPI2 MOSI', 'spi')], 14: [('SPI1 SCK', 'spi')], 13: [('SPI1 MOSI', 'spi')], 12: [('SPI1 MISO', 'spi')], 25: [('I2C1 SCL', 'i2c')], 26: [('I2C1 SDA', 'i2c')], 17: [('UART2 TX', 'uart')], 16: [('UART2 RX', 'uart')]}
EW = {**{n: 'Connected to the flash chip. Do not use it.' for n in range(6, 12)}, 0: 'Boot mode pin. Low at power up starts the bootloader. The BOOT button is on it.', 2: 'Boot mode pin. Must be low or free while flashing.', 12: 'Boot mode pin. High at power up selects 1.8 V flash and can stop the board from starting.', 15: 'Boot mode pin. Low at power up hides the boot messages.', 5: 'Boot mode pin. Read at power up.', 1: 'Used by USB serial.', 3: 'Used by USB serial.'}
EN = {**{n: 'Input only, without internal pull-up or pull-down.' for n in (34, 35, 36, 39)}, 16: 'In use on modules with PSRAM (WROVER).', 17: 'In use on modules with PSRAM (WROVER).'}
def esp(no, label, funcs, main, warn, note):
    if label in ('GND', 'G'): return {'n': no, **GND()}
    if label in ('3V3', '5V', 'VIN'): return {'n': no, **PWR(label, '3.3 V supply.' if label == '3V3' else '5 V supply. Live from USB, or feed it here.', '3v3' if label == '3V3' else '5v')}
    if label in ('EN', 'RST'): return {'n': no, **CTL(label, 'Connect to ground to reset the board.')}
    io = int(next(f for f in funcs if re.match(r'GPIO\d', f))[4:].split(' ')[0]); d = {'n': no, 'label': f'GPIO{io}', 'type': 'io', 'io': io, 'fn': esp_fn(funcs, main.get(io, []))}
    if label not in (str(io), f'IO{io}'): d['alt'] = label
    if io in warn: d['warn'] = warn[io]
    if io in note: d['note'] = note[io]
    return d
t = (src / 'esp-dev-kits/docs/en/esp32-devkitc/user_guide.rst').read_text(); dev = {}
for h in ('J2', 'J3'):
    b = t[re.search(rf'\n{h}\n\^+', t).end():]; b = b[:re.search(r'\n\.\. \[|\n\w+\n[\^-]+', b).start()]
    dev[h] = [(int(a), l.strip(), [x.strip() for x in f.split(',')]) for a, l, _, f in re.findall(r'\* - (\d+)\n\s+- (.*)\n\s+- (.*)\n\s+- (.*)', b)]; assert len(dev[h]) == 19
mk = lambda rows: [esp(a, l, f, ED, EW, EN) for a, l, f in rows]; D2, D3 = mk(dev['J2']), mk(dev['J3'])
en = ['Every pin is 3.3 V. 5 V on a pin can damage the chip.', 'PWM, I2C, SPI and UART can use almost any pin. The labels show the MicroPython defaults.', 'ADC2 pins do not work while Wi-Fi is on. Use ADC1 pins.', 'Pins marked with a triangle have a job at power up or on the board. Avoid them if you can.']
boards.append({'id': 'esp32', 'name': 'ESP32 DevKitC (38 pins)', 'chip': 'ESP32', 'match': r'\bESP32\b(?![- ]?[SCHP]\d)', 'usb': 'bottom', 'lang': 'esp', 'left': D2, 'right': D3, 'notes': en, 'source': ['Espressif DevKitC V4 user guide', 'MicroPython ESP32 quick reference']})
by = {p['io']: p for p in D2 + D3 if p['type'] == 'io'}; mini = lambda l: [({**by[x], 'n': i + 1} if isinstance(x, int) else esp(i + 1, x, [], {}, {}, {})) for i, x in enumerate(l)]
boards.append({'id': 'esp32-30', 'name': 'ESP32 DevKit V1 (30 pins)', 'chip': 'ESP32', 'match': '^$', 'usb': 'bottom', 'lang': 'esp', 'left': mini(['EN', 36, 39, 34, 35, 32, 33, 25, 26, 27, 14, 12, 13, 'GND', 'VIN']), 'right': mini([23, 22, 1, 3, 21, 19, 18, 5, 17, 16, 4, 2, 15, 'GND', '3V3']), 'notes': en + ['This is the common 30 pin board from many sellers. Compare the labels on yours before you wire it, because clones differ.'], 'source': ['Wokwi board model', 'Espressif documentation']})
t = (src / 'esp-dev-kits/docs/en/esp32-s3-devkitc-1/user_guide_v1.1.rst').read_text(); s3 = {}
for h in ('J1', 'J3'):
    b = t[re.search(rf'\n{h}\n\^+', t).end():]; s3[h] = [(int(m[1]), m[2], [x.strip() for x in m[3].split(',')]) for m in re.finditer(r'^(\d+)\s+(\S+)\s+(?:I/O/T|I|P|G)\s+(.*)$', b.split('\n\n\n')[0], re.M)]; assert len(s3[h]) == 22, (h, len(s3[h]))
SW = {0: 'Boot mode pin. Low at power up starts the bootloader. The BOOT button is on it.', 3: 'Boot mode pin. Read at power up.', 45: 'Boot mode pin. Selects the flash voltage at power up.', 46: 'Boot mode pin. Read at power up.', 19: 'USB D-. Used by the USB port.', 20: 'USB D+. Used by the USB port.', 35: 'Connected to the PSRAM on modules with octal PSRAM (R8).', 36: 'Connected to the PSRAM on modules with octal PSRAM (R8).', 37: 'Connected to the PSRAM on modules with octal PSRAM (R8).', 43: 'Used by USB serial.', 44: 'Used by USB serial.'}
mk = lambda rows: [esp(a, l, f, {}, SW, {38: 'RGB LED on board version 1.1.', 48: 'RGB LED on board version 1.0.'}) for a, l, f in rows]
boards.append({'id': 'esp32s3', 'name': 'ESP32-S3 DevKitC-1', 'chip': 'ESP32-S3', 'match': r'ESP32-?S3', 'usb': 'bottom', 'lang': 'esp', 'left': mk(s3['J1']), 'right': mk(s3['J3']), 'notes': [en[0], 'PWM, I2C, SPI and UART can use almost any pin.', *en[2:]], 'source': ['Espressif ESP32-S3-DevKitC-1 v1.1 user guide']})

# ---- XIAO SAMD21: pad names from MicroPython's pins.csv
pa = {}
for row in csv.reader(open(src / 'micropython/ports/samd/boards/SEEED_XIAO_SAMD21/pins.csv')):
    if len(row) == 2 and not row[0].startswith('#'): pa.setdefault(row[1], []).append(row[0])
pad = {v: k for k, l in pa.items() for v in l}; X = {4: [['I2C SDA', 'i2c', 1]], 5: [['I2C SCL', 'i2c', 1]], 6: [['UART TX', 'uart', 1]], 7: [['UART RX', 'uart', 1]], 8: [['SPI SCK', 'spi', 1]], 9: [['SPI MISO', 'spi', 1]], 10: [['SPI MOSI', 'spi', 1]]}
for d, a in ((4, 'SDA'), (5, 'SCL'), (6, 'TX'), (7, 'RX'), (8, 'SCK'), (9, 'MISO'), (10, 'MOSI')): assert pad[f'D{d}'] == pad[a], (d, a)
xp = lambda n, i: {'n': n, 'label': f'D{i}', 'alt': pad[f'D{i}'], 'type': 'io', 'io': f'D{i}', 'fn': X.get(i, []) + [[f'A{i}', 'adc', 1]] + ([['DAC', 'adc', 1]] if i == 0 else [['PWM', 'pwm']])}
boards.append({'id': 'xiao', 'name': 'Seeed XIAO SAMD21', 'chip': 'SAMD21G18', 'match': 'SAMD21|XIAO', 'usb': 'top', 'lang': 'samd', 'left': [xp(i + 1, i) for i in range(7)], 'right': [{'n': 14, **PWR('5V', '5 V from USB, or a power input.', '5v')}, {'n': 13, **GND()}, {'n': 12, **PWR('3V3', '3.3 V supply for small parts.')}, xp(11, 10), xp(10, 9), xp(9, 8), xp(8, 7)],
  'notes': ['Every pin is 3.3 V. A higher voltage can damage the chip.', 'D0 is the only pin with a real analog output (DAC). It has no PWM.', 'To start the bootloader, connect the RST pads twice quickly. The board then shows up as a USB drive.', 'LEDs on the board: D13 (user), D12 and D11 (serial). They light up when the pin is low.'], 'source': ['MicroPython board files', 'Seeed Studio wiki']})
for b in boards: assert all(p.get('n') for p in b['left'] + b['right']); assert len({p['n'] for p in b['left'] + b['right']}) == len(b['left'] + b['right']) or b['lang'] == 'esp', b['id']
(out / 'pins.json').write_text(json.dumps(boards, separators=(',', ':'), ensure_ascii=False))

# ---- I2C addresses, from Adafruit's public list (MIT)
addr, cur = {}, None
for f in sorted((src / 'I2C_Addresses').glob('0x*.md')):
    for l in f.read_text().split('\n'):
        m = re.match(r'## (0x[0-9A-Fa-f]{2})\s*$', l)
        if m: cur = m[1].lower(); addr[cur] = []
        elif l.startswith('- ') and cur and int(cur, 16) >> 4 == int(f.name[2:4], 16) >> 4:
            n = re.sub(r'\[([^\]]+)\]\([^)]*\)', r'\1', l[2:]); n = re.sub(r'\s*\((?=[^()]*0x)[^()]*\)\s*\.?$', '', n).strip()
            if n and 'Special Cases' not in n and n not in addr[cur]: addr[cur].append(n)
addr = {k: v for k, v in addr.items() if v}; (out / 'i2c.json').write_text(json.dumps(addr, separators=(',', ':'), ensure_ascii=False))
for b in boards:
    if b['lang'] == 'pi': # the defaults of Raspberry Pi OS, checked by hand
        assert {(p['io'], f[0]) for p in b['left'] + b['right'] if p['type'] == 'io' for f in p['fn'] if len(f) > 2 and f[1] != 'pwm'} == {(2, 'I2C1 SDA'), (3, 'I2C1 SCL'), (14, 'UART0 TX'), (15, 'UART0 RX'), (10, 'SPI0 MOSI'), (9, 'SPI0 MISO'), (11, 'SPI0 SCLK'), (8, 'SPI0 CE0'), (7, 'SPI0 CE1')}, b['id']
print(len(boards), 'boards,', len(addr), 'I2C addresses')

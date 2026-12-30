'use strict';
// The text cheat sheets. Each row is [what to type, what it does]. Blocks are whole snippets.
const mp = 'python';
const sh = 'shell';
const cpp = 'cpp';
module.exports = [
  {
    id: 'micropython',
    group: 'Code',
    name: 'MicroPython',
    lang: mp,
    blocks: [
      [
        'Blink',
        'from machine import Pin\nimport time\n\nled = Pin("LED", Pin.OUT)  # Pico. Use a number on other boards\nwhile True:\n    led.value(not led.value())\n    time.sleep(0.5)',
      ],
      [
        'Button with an interrupt',
        'from machine import Pin\n\nbutton = Pin(15, Pin.IN, Pin.PULL_UP)  # other side to GND, so pressed reads 0\nbutton.irq(lambda p: print("pressed"), Pin.IRQ_FALLING)',
      ],
      [
        'Dim an LED',
        'from machine import Pin, PWM\n\npwm = PWM(Pin(0), freq=1000, duty_u16=32768)  # 0 to 65535\npwm.duty_u16(10000)',
      ],
      [
        'Move a servo',
        'from machine import Pin, PWM\n\nservo = PWM(Pin(0), freq=50, duty_u16=0)\ndef angle(d):  # 0 to 180, 0.5 ms to 2.5 ms\n    servo.duty_ns(500_000 + d * 2_000_000 // 180)\nangle(90)',
      ],
      [
        'Read a voltage',
        'from machine import ADC, Pin\n\nadc = ADC(Pin(26))\nvolts = adc.read_u16() * 3.3 / 65535\nprint(volts)',
      ],
      [
        'Read a voltage on an ESP32',
        'from machine import ADC, Pin\n\nadc = ADC(Pin(34), atten=ADC.ATTN_11DB)  # useful up to about 2.45 V\nprint(adc.read_uv() / 1_000_000)',
      ],
      [
        'Find I2C devices',
        'from machine import I2C, Pin\n\ni2c = I2C(0, sda=Pin(4), scl=Pin(5), freq=400_000)\nprint([hex(a) for a in i2c.scan()])',
      ],
      [
        'Read an I2C register',
        'data = i2c.readfrom_mem(0x68, 0x75, 1)  # address, register, bytes\ni2c.writeto_mem(0x68, 0x6B, b"\\x00")',
      ],
      [
        'SPI',
        'from machine import SPI, Pin\n\ncs = Pin(17, Pin.OUT, value=1)\nspi = SPI(0, baudrate=1_000_000, sck=Pin(18), mosi=Pin(19), miso=Pin(16))\ncs(0); spi.write(b"\\x8f"); data = spi.read(1); cs(1)',
      ],
      [
        'Serial port',
        'from machine import UART, Pin\n\nuart = UART(1, baudrate=9600, tx=Pin(4), rx=Pin(5))\nuart.write("hello\\n")\nif uart.any():\n    print(uart.readline())',
      ],
      [
        'Do something every second',
        'from machine import Timer\n\n# Pico. On an ESP32: tim = Timer(0), then tim.init(...) with the same options\ntim = Timer(period=1000, mode=Timer.PERIODIC, callback=lambda t: print("tick"))',
      ],
      [
        'LED strip (WS2812, NeoPixel)',
        'from machine import Pin\nfrom neopixel import NeoPixel\n\nstrip = NeoPixel(Pin(0), 8)\nstrip.fill((20, 0, 0))\nstrip[0] = (0, 0, 40)\nstrip.write()',
      ],
      [
        'Distance sensor (HC-SR04)',
        'from machine import Pin, time_pulse_us\nimport time\n\ntrig = Pin(3, Pin.OUT, value=0)\necho = Pin(2, Pin.IN)  # the sensor sends 5 V, so use a voltage divider\ntrig(1); time.sleep_us(10); trig(0)\nus = time_pulse_us(echo, 1, 30_000)\nprint(us / 58, "cm") if us > 0 else print("nothing in range")',
      ],
      [
        'Temperature and humidity (DHT22)',
        'import dht\nfrom machine import Pin\n\nsensor = dht.DHT22(Pin(15))\nsensor.measure()\nprint(sensor.temperature(), sensor.humidity())',
      ],
      [
        'Connect to Wi-Fi',
        'import network, time\n\nwlan = network.WLAN(network.WLAN.IF_STA)\nwlan.active(True)\nwlan.connect("name", "password")\nwhile not wlan.isconnected():\n    time.sleep(0.2)\nprint(wlan.ipconfig("addr4"))',
      ],
      [
        'Get a web page',
        'import requests  # needs Wi-Fi\n\nr = requests.get("http://example.com")\nprint(r.status_code, r.text[:80])\nr.close()',
      ],
      [
        'Save and load settings',
        'import json\n\nwith open("settings.json", "w") as f:\n    json.dump({"speed": 5}, f)\nwith open("settings.json") as f:\n    settings = json.load(f)',
      ],
      [
        'Two things at once',
        'import asyncio\n\nasync def blink():\n    while True:\n        print("blink")\n        await asyncio.sleep(0.5)\n\nasync def main():\n    asyncio.create_task(blink())\n    while True:\n        print("main")\n        await asyncio.sleep(2)\n\nasyncio.run(main())',
      ],
    ],
    rows: [
      [
        'Useful one-liners',
        [
          ['help("modules")', 'List the built-in modules'],
          ['import os; os.listdir()', 'Files on the board'],
          ['import gc; gc.mem_free()', 'Free memory in bytes'],
          ['import machine; machine.freq()', 'Clock speed in Hz'],
          ['machine.reset()', 'Restart the board'],
          ['machine.bootloader()', 'Start the bootloader for new firmware'],
          ['import mip; mip.install("ssd1306")', 'Install a driver. Needs Wi-Fi'],
          [
            'machine.WDT(timeout=8000)',
            'Restart by itself if the program hangs. Call feed() on it often',
          ],
          ['time.ticks_diff(time.ticks_ms(), start)', 'Milliseconds since start = time.ticks_ms()'],
        ],
      ],
      [
        'Files with a meaning',
        [
          ['boot.py', 'Runs first at every start'],
          ['main.py', 'Runs after boot.py. Put your program here to run without a computer'],
          ['lib/', 'Drivers and libraries go here'],
        ],
      ],
    ],
  },
  {
    id: 'arduino',
    group: 'Code',
    name: 'Arduino C++',
    lang: cpp,
    blocks: [
      [
        'Blink',
        '#include <Arduino.h>\n\nvoid setup() {\n  pinMode(LED_BUILTIN, OUTPUT);\n}\n\nvoid loop() {\n  digitalWrite(LED_BUILTIN, !digitalRead(LED_BUILTIN));\n  delay(500);\n}',
      ],
      [
        'Do something every 100 ms without delay',
        'static uint32_t last = 0;\nif (millis() - last >= 100) {\n  last += 100;\n  // work here\n}',
      ],
      [
        'Button with an interrupt',
        'volatile bool pressed = false;\nvoid onPress() { pressed = true; }  // ESP32: add IRAM_ATTR before the name\n\n// in setup():\npinMode(2, INPUT_PULLUP);\nattachInterrupt(digitalPinToInterrupt(2), onPress, FALLING);',
      ],
      [
        'Find I2C devices',
        '#include <Wire.h>\n\n// in setup(): Serial.begin(115200); Wire.begin();\nfor (uint8_t a = 1; a < 127; a++) {\n  Wire.beginTransmission(a);\n  if (Wire.endTransmission() == 0) Serial.println(a, HEX);\n}',
      ],
      [
        'Read an I2C register',
        'uint8_t readReg(uint8_t addr, uint8_t reg) {\n  Wire.beginTransmission(addr);\n  Wire.write(reg);\n  Wire.endTransmission(false);\n  Wire.requestFrom(addr, (uint8_t)1);\n  return Wire.read();\n}',
      ],
      [
        'Print for the live plot',
        'Serial.print("angle:"); Serial.print(angle);\nSerial.print(",target:"); Serial.println(target);',
      ],
    ],
    rows: [
      [
        'Pins',
        [
          ['pinMode(pin, INPUT_PULLUP)', 'Input that reads HIGH until connected to ground'],
          ['digitalWrite(pin, HIGH)', 'Turn a pin on'],
          ['analogRead(pin)', '0 to 1023, or 0 to 4095 on an ESP32'],
          ['analogWrite(pin, 128)', 'PWM, 0 to 255'],
          ['map(x, 0, 1023, 0, 180)', 'Rescale a whole number'],
          ['constrain(x, 0, 255)', 'Keep a value in a range'],
        ],
      ],
      [
        'platformio.ini',
        [
          ['monitor_speed = 115200', 'Speed of the serial monitor'],
          ['lib_deps = adafruit/Adafruit BNO055', 'Add a library'],
          ['build_flags = -DDEBUG=1', 'Set a compiler define'],
          ['upload_port = COM5', 'Always use this port'],
        ],
      ],
    ],
  },
  {
    id: 'gpiozero',
    group: 'Code',
    name: 'Python on a Pi',
    lang: mp,
    blocks: [
      [
        'LED and button',
        'from gpiozero import LED, Button\nfrom signal import pause\n\nled = LED(17)\nbutton = Button(2)  # other side to GND\nbutton.when_pressed = led.on\nbutton.when_released = led.off\npause()',
      ],
      [
        'Fade an LED',
        'from gpiozero import PWMLED\n\nled = PWMLED(18)\nled.value = 0.3\nled.pulse()',
      ],
      [
        'Motor with an H-bridge',
        'from gpiozero import Motor\n\nmotor = Motor(forward=4, backward=14)\nmotor.forward(0.5)\nmotor.stop()',
      ],
      ['Servo', 'from gpiozero import Servo\n\nservo = Servo(17)  # -1 to 1\nservo.mid()'],
      [
        'Distance sensor',
        'from gpiozero import DistanceSensor\n\nsensor = DistanceSensor(echo=24, trigger=23)  # voltage divider on echo\nprint(sensor.distance * 100, "cm")',
      ],
      [
        'I2C',
        'from smbus2 import SMBus\n\nwith SMBus(1) as bus:\n    value = bus.read_byte_data(0x68, 0x75)\n    bus.write_byte_data(0x68, 0x6B, 0)',
      ],
      [
        'Serial port',
        'import serial  # package: pyserial\n\nwith serial.Serial("/dev/serial0", 115200, timeout=1) as port:\n    port.write(b"hello\\n")\n    print(port.readline())',
      ],
      [
        'Take a photo',
        'from picamera2 import Picamera2\n\ncam = Picamera2()\ncam.start_and_capture_file("photo.jpg")',
      ],
    ],
    rows: [],
  },
  {
    id: 'pi',
    group: 'Commands',
    name: 'Raspberry Pi',
    lang: sh,
    blocks: [
      [
        'Start a program at boot. Save as /etc/systemd/system/app.service',
        '[Unit]\nDescription=My app\nAfter=network-online.target\nWants=network-online.target\n\n[Service]\nUser=pi\nWorkingDirectory=/home/pi/app\nExecStart=/home/pi/app/.venv/bin/python -u main.py\nRestart=always\n\n[Install]\nWantedBy=multi-user.target',
      ],
    ],
    rows: [
      [
        'Setup and health',
        [
          ['sudo raspi-config', 'Turn on I2C, SPI, serial and more'],
          ['pinout', 'Show the pins and the model'],
          ['cat /proc/device-tree/model', 'Which Pi is this?'],
          ['vcgencmd measure_temp', 'Chip temperature'],
          [
            'vcgencmd get_throttled',
            '0x0 is good. Bit 0: low voltage now. Bit 16: low voltage since boot',
          ],
          ['sudo nano /boot/firmware/config.txt', 'Hardware settings. Restart after a change'],
          ['sudo apt update && sudo apt full-upgrade', 'Update everything'],
        ],
      ],
      [
        'Pins and buses',
        [
          ['pinctrl get 17', 'What is GPIO17 doing?'],
          ['pinctrl set 17 op dh', 'Make GPIO17 an output and set it high'],
          ['i2cdetect -y 1', 'Find I2C devices (package i2c-tools)'],
          ['ls /dev/ttyAMA* /dev/ttyUSB* /dev/ttyACM*', 'Serial ports'],
          [
            'sudo usermod -aG dialout $USER',
            'Allow your user to use serial ports. Log out and in after',
          ],
        ],
      ],
      [
        'Network and camera',
        [
          ['hostname -I', 'IP addresses'],
          ['nmcli device wifi list', 'Wi-Fi networks nearby'],
          ['sudo nmcli device wifi connect "name" password "pass"', 'Join Wi-Fi'],
          ['rpicam-still -o photo.jpg', 'Take a photo'],
          ['rpicam-hello --list-cameras', 'Is the camera found?'],
        ],
      ],
      [
        'Your service',
        [
          ['sudo systemctl daemon-reload', 'After you edit the service file'],
          ['sudo systemctl enable --now app', 'Start it now and at every boot'],
          ['systemctl status app', 'Is it running?'],
          ['journalctl -u app -f', 'Follow its output'],
          ['sudo systemctl restart app', 'Restart it after a code change'],
        ],
      ],
    ],
  },
  {
    id: 'linux',
    group: 'Commands',
    name: 'Linux and SSH',
    lang: sh,
    blocks: [],
    rows: [
      [
        'Files',
        [
          ['ls -lah', 'List with sizes and hidden files'],
          ['cp -r a b', 'Copy a folder'],
          ['find . -name "*.py"', 'Find files by name'],
          ['grep -rn "text" .', 'Find text in files'],
          ['du -sh * | sort -h', 'What takes up space here?'],
          ['df -h', 'Free disk space'],
          ['chmod +x run.sh', 'Make a script runnable'],
          ['tar czf a.tgz folder', 'Pack a folder'],
          ['tar xzf a.tgz', 'Unpack it'],
        ],
      ],
      [
        'Programs',
        [
          ['htop', 'What is using the CPU and memory?'],
          ['pkill -f main.py', 'Stop a program by name'],
          ['ss -tlnp', 'Which ports are in use?'],
          ['nohup python3 main.py > log.txt 2>&1 &', 'Keep running after you log out'],
          ['tail -f log.txt', 'Follow a log'],
          ['free -h', 'Memory'],
        ],
      ],
      [
        'tmux: sessions that survive a lost connection',
        [
          ['tmux new -s work', 'Start one'],
          ['Ctrl+B, then D', 'Leave it running'],
          ['tmux attach -t work', 'Come back to it'],
          ['Ctrl+B, then %', 'Split side by side'],
        ],
      ],
      [
        'SSH',
        [
          ['ssh pi@raspberrypi.local', 'Connect'],
          ['scp file.txt pi@host:~/', 'Copy a file there'],
          ['scp -r pi@host:~/folder .', 'Copy a folder back'],
          ['ssh -L 8080:localhost:5000 pi@host', 'Open port 5000 of the Pi at localhost:8080 here'],
          ['ssh-keygen -R host', 'Forget the old key after you reinstall the Pi'],
        ],
      ],
      [
        'Same thing in PowerShell',
        [
          ['Get-Command python', 'which python'],
          ['Get-Content log.txt -Wait', 'tail -f log.txt'],
          ['Select-String "text" *.py', 'grep "text" *.py'],
          ['Remove-Item folder -Recurse -Force', 'rm -rf folder'],
          ['$env:NAME = "value"', 'export NAME=value'],
          ['Get-ChildItem -Recurse *.py', 'find . -name "*.py"'],
        ],
      ],
    ],
  },
  {
    id: 'git',
    group: 'Commands',
    name: 'Git',
    lang: sh,
    blocks: [],
    rows: [
      [
        'Every day',
        [
          ['git status', 'What changed?'],
          ['git add -A && git commit -m "message"', 'Save all changes'],
          ['git push', 'Send to GitHub'],
          ['git pull --rebase', 'Get the newest version, your commits on top'],
          ['git log --oneline --graph -20', 'Recent history'],
          ['git diff --staged', 'What will be committed?'],
        ],
      ],
      [
        'Branches',
        [
          ['git switch -c feature', 'Start a new branch'],
          ['git switch main', 'Go back'],
          ['git merge feature', 'Bring a branch in'],
          ['git push -u origin feature', 'Publish a new branch'],
          ['git branch -d feature', 'Delete a merged branch'],
        ],
      ],
      [
        'Fix mistakes',
        [
          ['git restore file.py', 'Throw away changes to a file. They are gone for good'],
          ['git restore --staged file.py', 'Take a file out of the next commit'],
          ['git commit --amend', 'Change the last commit, if it is not pushed yet'],
          ['git reset --soft HEAD~1', 'Undo the last commit and keep the changes'],
          ['git revert <commit>', 'Undo a pushed commit with a new one'],
          ['git stash', 'Put changes aside'],
          ['git stash pop', 'Bring them back'],
          ['git reflog', 'Find a commit you lost'],
          ['git rm --cached file', 'Stop tracking a file but keep it. Add it to .gitignore too'],
        ],
      ],
    ],
  },
  {
    id: 'python',
    group: 'Commands',
    name: 'Python packages',
    lang: sh,
    blocks: [],
    rows: [
      [
        'pip',
        [
          ['pip install flask', 'Install'],
          ['pip install -r requirements.txt', 'Install a list'],
          ['pip freeze > requirements.txt', 'Save the list'],
          ['pip install -U flask', 'Update'],
          ['pip list --outdated', 'What has updates?'],
          [
            'python -m venv .venv',
            'New environment by hand. The Environments panel does this for you',
          ],
        ],
      ],
      [
        'Names that differ from the import',
        [
          ['pip install opencv-python', 'import cv2'],
          ['pip install scikit-learn', 'import sklearn'],
          ['pip install pyserial', 'import serial'],
          ['pip install pillow', 'import PIL'],
          ['pip install pyyaml', 'import yaml'],
          ['pip install beautifulsoup4', 'import bs4'],
          ['pip install python-dotenv', 'import dotenv'],
          ['pip install pyusb', 'import usb'],
          ['pip install scikit-image', 'import skimage'],
        ],
      ],
      [
        'Run things',
        [
          ['python -m http.server 8000', 'Share this folder as a web page'],
          ['python -m pdb main.py', 'Debug in the terminal'],
          ['python -m timeit "sum(range(100))"', 'Time a line of code'],
          ['flask --app app run --debug', 'Run a Flask site with reload'],
          ['pytest -q', 'Run tests'],
        ],
      ],
    ],
  },
  {
    id: 'electronics',
    group: 'Electronics',
    name: 'Resistors and calculators',
    tool: 'calc',
    blocks: [],
    rows: [],
  },
  {
    id: 'i2c',
    group: 'Electronics',
    name: 'I2C address finder',
    tool: 'i2c',
    blocks: [],
    rows: [],
  },
];

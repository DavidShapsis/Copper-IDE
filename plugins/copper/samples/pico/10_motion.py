"""
Detect motion
Works on: every Pico
Part:     HC-SR501 PIR motion sensor. It runs on 5 V, and its signal is 3.3 V, so it is safe for the Pico.
Example:  Stemedu HC-SR501 PIR sensor, 3 pieces
          https://www.amazon.com/dp/B0897BMKR3
Wiring:   VCC -> VBUS (pin 40), 5 V from USB
          OUT -> GP21 (pin 27)
          GND -> GND (pin 38)
Note:     the two small knobs on the sensor set how far it sees and how long it stays on.
"""

from machine import Pin
import time

WARM_UP_SECONDS = 60  # the sensor gives false alarms until it settles

led = Pin("LED", Pin.OUT, value=0)
sensor = Pin(21, Pin.IN)

print("Warming up for", WARM_UP_SECONDS, "seconds")
time.sleep(WARM_UP_SECONDS)
print("Ready")

was_moving = False
while True:
    moving = sensor.value() == 1
    if moving != was_moving:
        led.value(moving)
        print("Motion" if moving else "Quiet")
        was_moving = moving
    time.sleep_ms(50)

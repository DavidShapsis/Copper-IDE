"""
Night light: turn on the LED when it gets dark
Works on: every Pico
Part:     GL5528 photoresistor (LDR) and one 10 kilohm resistor
Example:  Juried Engineering GL5528 photoresistor, 10 pieces
          https://www.amazon.com/dp/B08CD5BVP7
Wiring:   3V3(OUT) (pin 36) -> photoresistor -> GP27 (pin 32)
          GP27 (pin 32) -> 10 kilohm resistor -> AGND (pin 33)
"""

from machine import ADC, Pin
import time

DARK_BELOW = 25  # percent. Cover the sensor, watch the numbers, then pick your own
LIGHT_ABOVE = 35  # higher than DARK_BELOW, so the LED does not flicker in between

led = Pin("LED", Pin.OUT, value=0)
light = ADC(Pin(27))

while True:
    percent = sum(light.read_u16() for _ in range(16)) / 16 * 100 / 65535
    if percent < DARK_BELOW:
        led.on()
    elif percent > LIGHT_ABOVE:
        led.off()
    print("light:{:.0f}".format(percent))
    time.sleep(0.2)

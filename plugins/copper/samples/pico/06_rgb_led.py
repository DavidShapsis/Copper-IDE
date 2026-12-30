"""
Mix colors with an RGB LED
Works on: every Pico
Part:     5 mm RGB LED, common cathode, 4 legs, and three 220 to 470 ohm resistors
Example:  DIYables RGB LED, common cathode, 50 pieces
          https://www.amazon.com/dp/B0D2K8MT7N
Wiring:   GP18 (pin 24) -> resistor -> red leg
          GP19 (pin 25) -> resistor -> green leg
          GP20 (pin 26) -> resistor -> blue leg
          longest leg (cathode) -> GND (pin 23)
"""

from machine import Pin, PWM
import time

COMMON_ANODE = False  # True if the longest leg goes to 3V3 instead of GND
channels = [PWM(Pin(n), freq=1000, duty_u16=65535 if COMMON_ANODE else 0) for n in (18, 19, 20)]


def color(red, green, blue):
    """Each value goes from 0 to 255."""
    for channel, value in zip(channels, (red, green, blue)):
        duty = value * 257
        channel.duty_u16(65535 - duty if COMMON_ANODE else duty)


def wheel(position):
    """A rainbow color for a position from 0 to 255."""
    if position < 85:
        return 255 - position * 3, position * 3, 0
    if position < 170:
        position -= 85
        return 0, 255 - position * 3, position * 3
    position -= 170
    return position * 3, 0, 255 - position * 3


try:
    while True:
        for i in range(256):
            color(*wheel(i))
            time.sleep_ms(15)
finally:
    color(0, 0, 0)

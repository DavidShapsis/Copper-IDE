"""
Rainbow on addressable LEDs
Works on: every Pico
Part:     WS2812B (NeoPixel compatible) ring, stick or short strip, 5 V
Example:  DIYmall ring with 8 WS2812B LEDs, 2 pieces
          https://www.amazon.com/dp/B08PCPJSRF
Wiring:   5V / VCC -> VBUS (pin 40)
          GND      -> GND (pin 38)
          DI / IN  -> GP28 (pin 34)
Note:     each LED can draw up to 60 mA at full white. Use a separate 5 V supply for more than
          about 8 LEDs at full brightness, and connect the grounds.
          If the colors flicker, add a 3.3 V to 5 V level shifter on the data wire.
"""

from machine import Pin
from neopixel import NeoPixel
import time

LED_COUNT = 8
BRIGHTNESS = 0.15  # 0.0 to 1.0

strip = NeoPixel(Pin(28), LED_COUNT)


def wheel(position):
    """A rainbow color for a position from 0 to 255."""
    position &= 255
    if position < 85:
        rgb = (255 - position * 3, position * 3, 0)
    elif position < 170:
        position -= 85
        rgb = (0, 255 - position * 3, position * 3)
    else:
        position -= 170
        rgb = (position * 3, 0, 255 - position * 3)
    return tuple(int(value * BRIGHTNESS) for value in rgb)


try:
    offset = 0
    while True:
        for i in range(LED_COUNT):
            strip[i] = wheel(i * 256 // LED_COUNT + offset)
        strip.write()
        offset = (offset + 2) & 255
        time.sleep_ms(20)
finally:
    strip.fill((0, 0, 0))
    strip.write()

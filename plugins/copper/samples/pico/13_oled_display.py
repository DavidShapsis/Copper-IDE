"""
Show text on a small display
Works on: every Pico
Part:     0.96 inch OLED display, 128x64, SSD1306 driver, I2C (4 pins)
Example:  UCTRONICS 0.96 inch SSD1306 I2C OLED
          https://www.amazon.com/dp/B072Q2X2LL
Wiring:   VCC -> 3V3(OUT) (pin 36)
          GND -> GND (pin 38)
          SDA -> GP4 (pin 6)
          SCL -> GP5 (pin 7)
          Some displays have VCC and GND swapped, so follow the labels on yours.
"""

from machine import I2C, Pin
import framebuf
import time


class Display(framebuf.FrameBuffer):
    """A small SSD1306 driver. Draw with text(), line(), rect() and so on, then call show()."""

    def __init__(self, i2c, address=0x3C):
        self.i2c, self.address = i2c, address
        self.pixels = bytearray(128 * 64 // 8)
        super().__init__(self.pixels, 128, 64, framebuf.MONO_VLSB)
        self.command(
            0xAE,
            0x20,
            0x00,
            0x40,
            0xA1,
            0xA8,
            0x3F,
            0xC8,
            0xD3,
            0x00,
            0xDA,
            0x12,
            0xD5,
            0x80,
            0xD9,
            0xF1,
            0xDB,
            0x30,
            0x81,
            0xCF,
            0xA4,
            0xA6,
            0x8D,
            0x14,
            0xAF,
        )

    def command(self, *values):
        for value in values:
            self.i2c.writeto(self.address, bytes((0x80, value)))

    def show(self):
        self.command(0x21, 0, 127, 0x22, 0, 7)
        self.i2c.writevto(self.address, (b"\x40", self.pixels))


i2c = I2C(0, sda=Pin(4), scl=Pin(5), freq=400_000)
found = [address for address in i2c.scan() if address in (0x3C, 0x3D)]
if not found:
    raise SystemExit("No display found. Check the wiring.")

display = Display(i2c, found[0])
start = time.ticks_ms()
while True:
    seconds = time.ticks_diff(time.ticks_ms(), start) // 1000
    display.fill(0)
    display.text("Hello from", 0, 0)
    display.text("Copper", 0, 12)
    display.text("Up: {} s".format(seconds), 0, 32)
    display.rect(0, 50, 128, 10, 1)
    display.fill_rect(2, 52, (seconds % 60) * 124 // 59, 6, 1)
    display.show()
    time.sleep(0.2)

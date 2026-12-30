"""
Blink the LED on the board
Works on: every Pico (Pico, Pico W, Pico 2, Pico 2 W)
Part:     none, the LED is already on the board
Wiring:   none
"""

from machine import Pin
import time

BLINK_SECONDS = 0.5

led = Pin("LED", Pin.OUT)

try:
    while True:
        led.toggle()
        time.sleep(BLINK_SECONDS)
finally:
    led.off()  # leave the LED off when you press Stop

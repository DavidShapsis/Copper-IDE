"""
Turn the LED on and off with a push button
Works on: every Pico
Part:     any momentary push button (tactile switch)
Example:  eMagTech 50 piece momentary tactile button set
          https://www.amazon.com/dp/B0BNXC1DB9
Wiring:   one side of the button -> GP14 (pin 19)
          other side             -> GND (pin 18)
          No resistor is needed, because the Pico has one inside.
"""

from machine import Pin
import time

BUTTON_PIN = 14
DEBOUNCE_MS = 30  # contacts bounce for a few milliseconds, so wait before trusting a change

led = Pin("LED", Pin.OUT, value=0)
button = Pin(BUTTON_PIN, Pin.IN, Pin.PULL_UP)  # reads 1 when open and 0 when pressed


def pressed():
    """True once for each press."""
    if button.value() == 1:
        return False
    time.sleep_ms(DEBOUNCE_MS)
    if button.value() == 1:
        return False
    while button.value() == 0:  # wait for the release
        time.sleep_ms(5)
    time.sleep_ms(DEBOUNCE_MS)
    return True


count = 0
while True:
    if pressed():
        count += 1
        led.toggle()
        print("Presses:", count)
    time.sleep_ms(5)

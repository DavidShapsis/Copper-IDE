"""
Fade an LED in and out
Works on: every Pico
Part:     any 5 mm LED and one 220 to 470 ohm resistor
Example:  Gikfun LED kit, 30 LEDs with 220 ohm resistors
          https://www.amazon.com/dp/B01G3FCMVA
Wiring:   GP15 (pin 20) -> resistor -> long leg of the LED
          short leg of the LED -> GND (pin 18)
"""

from machine import Pin, PWM
import time

LED_PIN = 15
STEPS = 100

led = PWM(Pin(LED_PIN), freq=1000, duty_u16=0)


def set_brightness(level):
    """level goes from 0.0 (off) to 1.0 (full). Squared, because eyes notice changes in dim light more."""
    led.duty_u16(int(level * level * 65535))


try:
    while True:
        for step in list(range(STEPS + 1)) + list(range(STEPS, -1, -1)):
            set_brightness(step / STEPS)
            time.sleep(0.01)
finally:
    led.duty_u16(0)

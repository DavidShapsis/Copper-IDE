"""
Move a servo
Works on: every Pico
Part:     SG90 or another 5 V hobby servo
Example:  Dorhea SG90 micro servo, 5 pieces
          https://www.amazon.com/dp/B07Q6JGWNV
Wiring:   red            -> VBUS (pin 40), 5 V from USB
          brown or black -> GND (pin 38)
          orange         -> GP17 (pin 22)
Note:     one small servo is fine on USB power. For more, use a separate 5 V supply
          and connect its ground to the Pico.
"""

from machine import Pin, PWM
import time

SERVO_PIN = 17
MIN_US, MAX_US = 500, 2400  # pulse for 0 and 180 degrees. Use 1000 and 2000 if yours buzzes at the ends

servo = PWM(Pin(SERVO_PIN), freq=50, duty_u16=0)


def angle(degrees):
    degrees = max(0, min(180, degrees))
    servo.duty_ns(int((MIN_US + (MAX_US - MIN_US) * degrees / 180) * 1000))


try:
    while True:
        for target in (0, 90, 180, 90):
            print("Angle:", target)
            angle(target)
            time.sleep(1)
finally:
    servo.duty_u16(0)  # stop the pulses, so the servo relaxes

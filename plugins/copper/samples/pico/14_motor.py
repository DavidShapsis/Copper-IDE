"""
Drive a small DC motor in both directions
Works on: every Pico
Part:     DRV8833 motor driver module and a 3 V to 6 V DC motor
          Never connect a motor straight to a Pico pin.
Example:  HiLetgo DRV8833 dual motor driver, 3 pieces
          https://www.amazon.com/dp/B00UYIFYCW
Wiring:   IN1         -> GP10 (pin 14)
          IN2         -> GP11 (pin 15)
          OUT1, OUT2  -> the two motor wires
          VCC or VM   -> plus of a separate 3 V to 6 V battery
          GND         -> battery minus AND GND (pin 13)
          EEP or SLP  -> 3V3(OUT) (pin 36), if your module has this pin
"""

from machine import Pin, PWM
import time

in1 = PWM(Pin(10), freq=20_000, duty_u16=0)  # 20 kHz is too high to hear
in2 = PWM(Pin(11), freq=20_000, duty_u16=0)


def drive(speed):
    """speed goes from -1.0 (full reverse) to 1.0 (full forward). 0 lets the motor coast."""
    speed = max(-1.0, min(1.0, speed))
    duty = int(abs(speed) * 65535)
    in1.duty_u16(duty if speed > 0 else 0)
    in2.duty_u16(duty if speed < 0 else 0)


try:
    while True:
        for speed in (0.5, 1.0, 0, -0.5, -1.0, 0):
            print("Speed:", speed)
            drive(speed)
            time.sleep(2)
finally:
    drive(0)

"""
Measure distance with sound
Works on: every Pico
Part:     HC-SR04P ultrasonic sensor. The P version runs on 3.3 V.
          The older HC-SR04 needs 5 V and sends 5 V back, which can damage the Pico.
          With that one, put a voltage divider on Echo, for example
          two 10 kilohm resistors: Echo -> resistor -> GP2 -> resistor -> GND.
Example:  HC-SR04P ultrasonic sensor, 3 V to 5.5 V, 2 pieces
          https://www.amazon.com/dp/B0GL8NJCVT
Wiring:   VCC  -> 3V3(OUT) (pin 36)
          Trig -> GP3 (pin 5)
          Echo -> GP2 (pin 4)
          GND  -> GND (pin 3)
"""

from machine import Pin, time_pulse_us
import time

trigger = Pin(3, Pin.OUT, value=0)
echo = Pin(2, Pin.IN)


def distance_cm():
    """Distance in centimeters, or None if nothing is in range."""
    trigger.value(0)
    time.sleep_us(5)
    trigger.value(1)
    time.sleep_us(10)
    trigger.value(0)
    microseconds = time_pulse_us(echo, 1, 30_000)  # gives up after 30 ms, about 5 m
    return microseconds * 0.0343 / 2 if microseconds > 0 else None  # sound goes there and back


while True:
    d = distance_cm()
    print("Out of range" if d is None else "{:.1f} cm".format(d))
    time.sleep(0.2)

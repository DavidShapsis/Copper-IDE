"""
Read a knob (potentiometer)
Works on: every Pico
Part:     10 kilohm linear potentiometer, marked B10K or 103
Example:  HELLOYEE 10K breadboard potentiometer with knob, 10 pieces
          https://www.amazon.com/dp/B01IK6GT1E
Wiring:   outer leg  -> 3V3(OUT) (pin 36)
          middle leg -> GP26 (pin 31)
          outer leg  -> AGND (pin 33)
Tip:      run "Board: Plot Live Data" in Copper to see the value move.
"""

from machine import ADC, Pin
import time

knob = ADC(Pin(26))


def read_average(samples=16):
    """The average of a few readings is much steadier than one."""
    return sum(knob.read_u16() for _ in range(samples)) // samples


while True:
    raw = read_average()
    print("volts:{:.2f},percent:{:.0f}".format(raw * 3.3 / 65535, raw * 100 / 65535))
    time.sleep(0.1)

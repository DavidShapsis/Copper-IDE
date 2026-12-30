"""
Read the temperature sensor inside the chip
Works on: every Pico
Part:     none, the sensor is inside the chip
Wiring:   none
Note:     it is a rough reading of the chip itself, usually a bit warmer than the room.
"""

from machine import ADC
import time

sensor = ADC(ADC.CORE_TEMP)

while True:
    volts = sum(sensor.read_u16() for _ in range(32)) / 32 * 3.3 / 65535
    celsius = 27 - (volts - 0.706) / 0.001721  # formula from the Raspberry Pi datasheet
    print("chip:{:.1f}".format(celsius))
    time.sleep(1)

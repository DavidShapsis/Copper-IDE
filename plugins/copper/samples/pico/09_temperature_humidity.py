"""
Temperature and humidity
Works on: every Pico
Part:     DHT22 (AM2302) sensor module with 3 pins
          A DHT11 also works: change dht.DHT22 to dht.DHT11 below.
Example:  DWEII DHT22 / AM2302 module, 3 pieces
          https://www.amazon.com/dp/B09VZFRL56
Wiring:   + (VCC)    -> 3V3(OUT) (pin 36)
          OUT (DATA) -> GP22 (pin 29)
          - (GND)    -> GND (pin 28)
          The pin order differs between modules, so follow the labels on yours.
"""

from machine import Pin
import dht
import time

sensor = dht.DHT22(Pin(22))

while True:
    time.sleep(2)  # the sensor needs 2 seconds between readings
    try:
        sensor.measure()
    except OSError:
        print("No answer from the sensor. Check the wiring.")
        continue
    celsius = sensor.temperature()
    print("{:.1f} C  {:.1f} F  {:.0f} % humidity".format(celsius, celsius * 9 / 5 + 32, sensor.humidity()))

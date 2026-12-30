"""
Play a melody on a buzzer
Works on: every Pico
Part:     PASSIVE buzzer module, 3 pins, 3.3 V to 5 V
          An active buzzer only makes one tone, so it cannot play a melody.
Example:  Oiyagai passive buzzer module, 5 pieces, low level trigger
          https://www.amazon.com/dp/B0777P6FN5
Wiring:   VCC -> 3V3(OUT) (pin 36)
          GND -> GND (pin 38)
          I/O -> GP16 (pin 21)
"""
from machine import Pin, PWM
import time

BUZZER_PIN = 16
LOW_LEVEL_TRIGGER = True  # False for a bare passive buzzer between the pin and GND

NOTES = {"C4": 262, "D4": 294, "E4": 330, "F4": 349, "G4": 392, "A4": 440, "B4": 494, "C5": 523}
MELODY = [("C4", 1), ("C4", 1), ("G4", 1), ("G4", 1), ("A4", 1), ("A4", 1), ("G4", 2),
          ("F4", 1), ("F4", 1), ("E4", 1), ("E4", 1), ("D4", 1), ("D4", 1), ("C4", 2)]
BEAT_MS = 350

SILENT = 65535 if LOW_LEVEL_TRIGGER else 0
buzzer = PWM(Pin(BUZZER_PIN), freq=1000, duty_u16=SILENT)


def tone(frequency, ms):
    buzzer.freq(frequency)
    buzzer.duty_u16(32768)  # half on, half off is the loudest
    time.sleep_ms(ms)
    buzzer.duty_u16(SILENT)


try:
    for note, beats in MELODY:
        tone(NOTES[note], int(BEAT_MS * beats * 0.9))
        time.sleep_ms(int(BEAT_MS * beats * 0.1))  # a short gap, so repeated notes sound separate
finally:
    buzzer.deinit()
    Pin(BUZZER_PIN, Pin.OUT, value=1 if LOW_LEVEL_TRIGGER else 0)

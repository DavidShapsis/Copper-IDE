"""
Control the LED from your phone
Works on: Pico W and Pico 2 W only, because it needs Wi-Fi
Part:     none
Wiring:   none
Use:      fill in your Wi-Fi name and password, run it, then open the address it prints on
          a phone or computer in the same network. Anyone in that network can open it.
"""

from machine import Pin
import network
import socket
import time

WIFI_NAME = "your network"
WIFI_PASSWORD = "your password"

led = Pin("LED", Pin.OUT, value=0)
PAGE = """HTTP/1.0 200 OK\r\nContent-Type: text/html\r\n\r\n<!doctype html>
<meta name="viewport" content="width=device-width">
<body style="font: 20px sans-serif; text-align: center; padding: 40px">
<p>The LED is {}</p><p><a href="/on">Turn on</a> &nbsp; <a href="/off">Turn off</a></p>"""


def connect(timeout_seconds=20):
    wlan = network.WLAN(network.WLAN.IF_STA)
    wlan.active(True)
    wlan.connect(WIFI_NAME, WIFI_PASSWORD)
    for _ in range(timeout_seconds * 10):
        if wlan.isconnected():
            return wlan.ipconfig("addr4")[0]
        time.sleep(0.1)
    raise SystemExit("Could not join the Wi-Fi. Check the name and password. The Pico only sees 2.4 GHz networks.")


address = connect()
server = socket.socket()
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind(("0.0.0.0", 80))
server.listen(2)
print("Open http://" + address)

try:
    while True:
        client, _ = server.accept()
        try:
            client.settimeout(3)
            request = client.recv(512)
            if request.startswith(b"GET /on "):
                led.on()
            elif request.startswith(b"GET /off "):
                led.off()
            client.sendall(PAGE.format("on" if led.value() else "off").encode())
        except OSError:
            pass  # a browser that leaves early is no problem
        finally:
            client.close()
finally:
    server.close()
    led.off()

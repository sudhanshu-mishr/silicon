"""Execute generated MicroPython against a simulated I2C bus, including CRC failure."""
import runpy
import sys
import time
from types import SimpleNamespace

commands = []
outputs = []
sensors = iter([bytes.fromhex("beef92000081"), bytes(6)])
class Pin:
    OUT = 1

    def __init__(self, number, *args, **kwargs):
        self.number = number

    def value(self, state):
        outputs.append((self.number, state))

    def off(self):
        self.value(0)


class Bus:
    def __init__(self, sda, scl, freq):
        pins = (4, 5) if sys.argv[2] == 'pico' else (0, 1)
        assert (sda.number, scl.number) == pins
        assert freq == 400000

    def writeto(self, addr, command):
        assert (addr, command) == (0x44, bytes([0x24, 0]))
        commands.append(command)

    def readfrom(self, addr, count):
        assert (addr, count) == (0x44, 6)
        return next(sensors)


sys.modules["machine"] = SimpleNamespace(Pin=Pin, SoftI2C=Bus)
time.sleep_ms = lambda ms: None
try:
    runpy.run_path(sys.argv[1])
except StopIteration:
    pass
assert len(commands) == 3
led = 6 if sys.argv[2] == 'pico' else 10
assert outputs == ([(led, 1), (led, 0)] if sys.argv[3] == 'true' else []), outputs

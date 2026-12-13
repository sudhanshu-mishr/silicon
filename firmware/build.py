"""Rebuild the checked-in browser image with avr-gcc and avr-objcopy."""
import json
import subprocess
import tempfile
from pathlib import Path

root = Path(__file__).resolve().parent
with tempfile.TemporaryDirectory() as tmp:
    elf = Path(tmp) / "alarm.elf"
    binary = Path(tmp) / "alarm.bin"
    source = root / "alarm.c"
    subprocess.run(["avr-gcc", "-Os", "-mmcu=atmega328p", source, "-o", elf], check=True)
    subprocess.run(["avr-objcopy", "-O", "binary", "-j", ".text", elf, binary], check=True)
    data = dict(source=source.read_text(), image=list(binary.read_bytes()))
    (root.parent / "web/avr-image.js").write_text(
        "const AlarmImage = " + json.dumps(data) + ";\n"
        "if(typeof module!=='undefined')module.exports=AlarmImage;\n"
    )

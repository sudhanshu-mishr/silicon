"""Package only the AVR8js CPU modules required by the browser."""
from pathlib import Path


def bundle():
    root = Path(__file__).parent / "node_modules/avr8js"
    license_text = (root / "LICENSE").read_text()
    modules = []
    for name in ("interrupt", "cpu", "instruction"):
        text = (root / f"dist/esm/cpu/{name}.js").read_text()
        modules.append(text.replace("import { avrInterrupt } from './interrupt';", ""))
    return "/*\n" + license_text + "\n*/\n" + "\n".join(modules)

# Hardware agent 4.1 • review preview

Open PCB Studio → Hardware agent, or #hardware-agent. The default brief builds a USB-powered SHT31 monitor. Try “switch to ESP32, no LED and 400 pF”. The session keeps previous values until reset or navigation. This is a constrained parser with rules for board, sensor, indicator polarity, threshold, period, clock and bus capacitance. Unrecognized clauses can be missed. Review the entire interpreted specification. Unsupported features like batteries or radios require a separate design.

## Engineering scope

* The PCB accepts a complete development board on sockets. No bare-chip regulator, flash, crystal, RF, USB routing or programming circuit is generated. The original Pico and ESP32-C3-DevKitM-1 use different J1 orders. Verify the actual module and cable against pins.csv. Never transfer a harness blindly.
* Use an external, decoupled SHT31 at 3.3 V without pull-ups on the breakout. The optional red LED indicates a temperature crossing. Serial output includes relative humidity. The firmware clears the LED on sensor error. This is unsuitable as a safety alarm.
* PDF.js reads local text layers in the first 60 pages up to 300,000 characters. Only simple lines such as “VDD 2.15 to 5.5 V”, “I2C address 0x45” and “SCL max 100 kHz” are recognized. Review the original section, operating conditions and unit before accepting any value. Scans, columns, footnotes and absolute ratings can be misread. No OCR or full datasheet interpretation.
* The optimizer tries five E-series pull-ups against the assumed capacitance and ±1% resistance. It can reduce the requested clock and rebuild the firmware. ngspice independently checks one ideal 30–70% bus rise. It does not simulate the MCU, timing under load, power integrity, sensor or entire PCB. Measure rise, sink current and actual SoftI2C timing on the bench.
* Enter supplier minimum trace and drill constraints manually, then rebuild. No CAM report import or fabrication signoff. The example sockets assume a 2.54 mm pitch. KiCad DRC checks copper and connectivity, not parts fit or the correctness of the circuit. Check footprints, clearances, antenna overhang, cable and enclosure in the real assembly.
* Extract the full ZIP before opening carrier.kicad_pro. The standalone PCB has an embedded project library. There is no linked schematic, commercial EDA plug-in, automatic synchronization or generated fabrication release. Inspect main.py, pins.csv, bom.csv, rise.cir and review.json alongside the board. Re-run DRC on every change. Do not release to manufacturing from this preview.

## Regression

Run npm ci, then node --test tests/carrier41.cjs tests/pcb40.cjs and python -m unittest discover -s tests -p test_carrier_training.py. Install kicad-cli for external checks. The firmware tests use CPython and a simulated I2C peripheral. Test cases cover both modules with and without an LED, nominal and wider traces, and nominal and larger drills. Package the static site with python studio.py dist --recorded.

## Training boundary

The shipped placement prior uses eight training layouts and one held-out layout. See placement-notices.txt and training/layout.py. It selects one of three resistor offsets. No user designs are collected.

Run python training/carrier41.py sources.json candidate.json to train a separate candidate from local EAGLE XML. Supply a JSON array with file (relative to manifest), sha256, family, split (train or test), author, url, revision, license (CC-BY-SA-3.0) and reviewed (true) per board. Only include designs after reviewing actual license evidence and recording credits. The flag records human review and does not establish rights. Matching normalized component positions and cross-split families are rejected. Mini-batch learning compares real R/C/J origins to random positions. Held-out ranking is not a board quality score. Preserve attribution and share-alike terms. Candidates require evaluation and separate promotion. The synthetic training unit test is not a data source.

## Reference material

- [Pico datasheet](https://datasheets.raspberrypi.com/pico/pico-datasheet.pdf)
- [Espressif DevKitM-1 header tables](https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32c3/esp32-c3-devkitm-1/user_guide.html)
- [SHT3x-DIS](https://sensirion.com/media/documents/213E6A3B/63A5A569/Datasheet_SHT3x_DIS.pdf)
- [TI I2C pull-up sizing](https://www.ti.com/lit/an/slva689/slva689.pdf)

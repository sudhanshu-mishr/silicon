# PCB engineer · v4.0 preview

Open **PCB Studio** or `#pcb-ai`. The signal workflow runs in a worker using local weights, a constraint search and the packaged ngspice WebAssembly binary. No AI inference API or local installation is needed. The application loads assets from its own origin. Datasheet links open vendor sites only on request.

## Try a complete design

1. Enter “Scale a 5 V signal to 3.3 V for an ADC, four layers, 42 × 30 mm”.
2. Choose **Interpret brief**. Check input voltage, output ceiling, dimensions, layer count and current budget. The form asks for missing values. Edit anything that the parser missed.
3. Select **Route & simulate**. Inspect each copper layer, nominal voltage, worst-case tolerance interval, circuit and frequency response.
4. Try “Make it two layers and 40 × 28 mm” in **Refine this design**. The solver retains the voltage and current targets. Use the original form for a different circuit.
5. Export the KiCad project. Extract the complete ZIP before opening `interface.kicad_pro`. Keep the supplied symbol and footprint libraries alongside it.

Two further examples are “Remove noise from a 3.3 V signal with a 1 kHz low-pass” and “Block DC with a 120 Hz high-pass at 5 V”. **Sensor alarm** opens the separate [passive adapter workflow](ai39.md). Its behavioral simulation and exports differ from the analog tool.

## Supported scope

The signal workflow synthesizes unloaded resistor dividers and first-order RC filters with two connectors and two passive parts. It accepts 0.5–12 V input, 2 Hz to 100 kHz filter targets and 26–100 mm rectangular sides. A component pair or route may be infeasible inside those ranges. The structured parser recognizes selected English and Hinglish phrases and units. It has no general language model. Unsupported requirements may be missed. Check all interpreted values.

- The component catalog links [Vishay MRS25](https://www.vishay.com/docs/28724/mrs16m25.pdf), [WIMA MKS 2](https://wima.de/wp-content/uploads/media/e_WIMA_MKS_2.pdf) and [Samtec TSW](https://suddendocs.samtec.com/prints/tsw-xxx-xx-x-x-xx-xxx-footprint.pdf). These are family references and a header pattern. Resistor and capacitor orderable suffixes, availability and body fit need review. There is no live stock or automatic datasheet ingestion.
- Divider selection constrains upper voltage at 1% resistor corners and maximum current. A nominally closer pair can be rejected. The default example reaches about 3.269 V nominal. Filters use 1% resistors and a requested 5% capacitor grade. The frequency tolerance interval is a corner calculation.
- Placement scores combine a small neural model with separation and wire-length terms. Candidate layouts and alternate net orders are searched on a 0.5 mm grid. The orthogonal router can use two or four copper layers with transitions at plated through-holes. It has no blind vias, return planes, differential pairs, impedance control, dense BGA or general-purpose board import. Retry and value substitution are bounded to these circuit families.
- ngspice evaluates the generated electrical netlist at DC and 81 logarithmically spaced AC frequencies. All samples are compared with the nominal analytical response. The source is ideal and the output is unloaded. A real ADC, source impedance, temperature coefficients, tolerances, parasitics and calibration can change operation. An ADC signal divider cannot power a device.
- Power screening assumes 35 µm copper on all routed layers, 0.35 mm traces and an estimated 150 K/W per resistor at 25 °C. Calculations use the full track length and worst-case current or step current. They exclude contacts, vias and external harnesses. This is a first-order estimate. No field solver, transient power integrity or physical thermal validation is included.

## Real board training

The source manifest pins eight [Adafruit](https://github.com/adafruit) EAGLE repositories. Run `python training/layout.py /path/to/board-cache` with Python, NumPy and Git to reproduce the weights. Missing source repositories are cloned. The output includes board names, revisions and counts. [Attribution and terms](../web/placement-notices.txt) accompany the modified placement data and weights under CC BY-SA 3.0.

Training uses 130 selected connector, resistor and capacitor origins across eight boards in seven projects. A 10-unit hidden layer learns a score from the component class and normalized distances to rectangular board edges. Each real position has one seeded uniform negative. A ninth board from the held-out Metro M0 Express repository produced 21 preferences for the true position over the random one in 26 comparisons. This small metric does not measure routing quality, electrical function, manufacturability or improvement over deterministic placement. The model did not learn language or whole schematics from these files.

## Export and verification

The prototype package adds RS-274X copper, positive mask openings, front silk, board outline and metric plated Excellon drill data. Local checks include copper clearance, board edges, connectivity, schematic consistency, power screens and simulation matching. Changing a requirement clears the previous result. The fabrication ZIP requires passing checks and an explicit prototype acknowledgement. The editable KiCad export is available before sign-off.

The release tests cover the three signal topologies with two and four layers. Run `npm ci` then `node --test tests/pcb40.cjs` with KiCad CLI 10 for ERC, DRC and schematic parity. Tests skip external checks with a diagnostic when KiCad is unavailable. The browser itself does not run KiCad. Gerbonara was used independently to parse plots and drill files from the three default samples.

Before ordering, review loading, actual part numbers, pitch, pad and drill dimensions, outline, mechanical clearance, supply boundaries, stackup and manufacturing constraints. Regenerate files from KiCad after edits, compare the final CAM files and validate a prototype on the bench. No physical board was fabricated or tested for this release.

### Runtime

The locked npm dependency `@o.z/ngspice-wasm` provides the browser simulator. The site packages the binary as an ES module together with LICENSE and COPYING. See [wrapper source](https://github.com/z-wasm/ngspice-wasm) and [ngspice source](https://ngspice.sourceforge.io/download.html). The virtual filesystem provides a synthetic /proc/meminfo for ngspice sizing. No device memory measurements are read.

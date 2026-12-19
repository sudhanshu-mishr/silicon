# Silicon AI · Hardware workbench

## Bare-chip reference lab · v4.2 preview

Open **PCB Studio → Bare-chip references** or `#reference-lab`. Generate RP2040 or ESP32-C3 KiCad variants, check pin assignments and compare edited pairs. ESP32-C3 is blocked for fabrication. See [validation, source licenses and known issues](docs/reference42.md).

## Hardware agent · v4.1 preview

Open **PCB Studio → Hardware agent** or `#hardware-agent` for Pico and ESP32-C3 SHT31 carrier prototypes, local PDF review, ngspice bus checks, KiCad and MicroPython. Read the [scope, training and verification limits](docs/carrier41.md) before using exports.

## PCB engineer · v4.0 preview

Open **PCB Studio** or `#pcb-ai` to specify a passive divider or RC filter, review interpreted values, simulate in ngspice and export an editable KiCad project. See [training data, prototype checks and limitations](docs/pcb40.md).

## PCB AI mode and structural repair · v3.9

Open `#pcb-ai` for a routed low-voltage sensor interface with a matching KiCad schematic. Open `#repair-lab` to compare repair engines and inspect counterexamples. See [setup, training, results and hardware limits](docs/ai39.md).

## Validation lab · v3.8

Open **Validation lab** or `#validate` to replay historical SERV and UART failures, trace RISC-V hazards, expand directed tests and screen clock crossings. See the [measured results and limitations](docs/validation.md).

## RTL Intelligence · v3.7

Open **RTL Intelligence → Counterexample lab** to see a weak test accept an incorrect edit, a solver generate a failing input and the repair loop add a regression test. Try **Sequential controller**, **Learned bus repair** and **Historical AXI bugs**. See [results, proof scope and upload instructions](docs/temporal.md).

## RTL Intelligence · v3.6

Open **RTL Intelligence** and run the two-fault datapath. Inspect waveform-based rankings, simulate paired edits, prove the repair against reference RTL and optionally remember regressions. Historical AXI bugs separate blind search from upstream patch replay. See [v3.6 results and limitations](docs/wave.md).

## RTL Intelligence · v3.5

Open **RTL Intelligence** or `#diagnose` and choose **Diagnose & repair**. Trace failed checks across modules, compare ranked lines with Icarus-tested edits and optionally remember a passing repair on this device. Upload Verilog or SystemVerilog with separate self-checking benches. The model and simulator run in the browser with no external AI API. See [testbench format, limits and held-out results](docs/diagnosis.md).

## Failure Atlas · v3.4

Open **Failure Atlas** or `#atlas`. Search 118 open RTL projects, inspect a bit-level fingerprint and replay both source revisions on this device. **Model scores** trains four local classifiers with project-separated evaluation. **Historical fixes** replays four upstream regressions. **Synthetic cases** offers 100,000 simulator-checked pipeline variants.

The open-project corpus contains 1,211 distinct injected edits and 261,761 differing cycles. Repeated observations from one source change count once for model evaluation. Download a single case, full corpus or failure CSV. See the [dataset card](docs/failure-atlas.md) for provenance, licensing, limits and reproduction.

## RTL benchmarks · v3.3

Open **Benchmarks** or `#benchmark` and choose **Run 49 simulations**. Select **Frame length → Before fix** and inspect check 1. Two consecutive single-beat frames carry one and two bytes. The older counter reports three bytes for the second frame. The high bit of the packed result marks a valid count. Select **Test a repair → Verify candidate** for the parent revision. Select **Load reference → Verify candidate** to replay the upstream fix on the same three seeds. You can edit the current module, load a matching replacement, or open the workload in My RTL. Download candidate edits before switching workloads.

The free browser worker runs Icarus on the actual source, with no inference API. Every built-in bench uses an independent expected-value model. The ZIP contains runnable source files, tests, logs, revisions, diffs, annotated stimuli, CSV and JSON. See [the benchmark guide](docs/benchmarks.md) for coverage, scoring, custom benches and CI.

## Autonomous design exploration · v3.2 preview

Open **Explore** or `#explore` and choose **Run search**. The default eight-weight dot product compares three designs. Select a row, then a block on the canvas to inspect its addresses and bus events. Use **Export trial ZIP** for RTL, testbenches, assembler listings, both programs, cell models, the mapped netlist, logs, search history and replay commands. Every computation runs locally in a browser worker. No paid service or external AI endpoint is involved.

- Start with a preset or enter a supported brief such as `Accelerate my classifier, 8-bit F4` or `8-sample moving average, 12-bit, 2 lanes`. Set deadlines and area separately. Use **Local model** for a compatible FP32 dense ONNX or TFLite classifier with embedded weights (4 MiB, 32 channels per layer, 256 weights maximum). Reattach the model after loading a saved project. The ZIP includes model-derived parameters and vectors.
- Each search trains a fresh LinUCB contextual bandit. Its actions select one of 1/2/4/8 MAC lanes with direct or registered products. After the smallest candidate it selects by predicted reward plus exploration bonus. The objective minimizes core cycles, accelerator cell area or the product of accelerator area and custom program cycles. A missed limit, failed check or class divergence excludes a design. A limited run can miss a better design. Use eight trials for all unrestricted combinations.
- The generated RV32 subset processor supports three optional CUSTOM-0 instructions (opcode 0x0b). XPUSH uses funct3 0, rs1 and a 12-bit input index. XSTART uses funct3 1. XWAIT uses funct3 2 and rd, holding the PC until completion. The custom firmware unrolls transfers, so cycle savings include software changes. Both CPU programs run vector zero. The integrated diagram exposes this fixed topology for inspection.
- The evidence score credits RTL replay (25), baseline and custom CPU runs with bus audits (15 each), complete cell mapping (10), gate replay (25) and independent arithmetic or floating class agreement (10). A stopped trial has no score. The score summarizes bounded tests only. The classifier uses six synthetic vectors, which cannot establish accuracy on deployment data.
- Yosys and ABC map the accelerator alone. [SKY130 HD](https://github.com/google/skywater-pdk-libs-sky130_fd_sc_hd) area and function data for ten cells at TT 25 °C, 1.8 V are extracted in `web/sky-cells.json` with source paths and Git blob hashes. See `web/sky-LICENSE.txt`. Area excludes placement, wiring, CPU and SoC memory. Gate replay uses zero-delay behavioral cells. Timing, power and physical signoff require further work. Large configurations may hit browser limits, including a 4 MB gate replay cap.
- Run `node --test tests/explore.cjs` after `npm ci` for developer checks.

## Design Intelligence · v3.1 preview

Open **Design IDE → Sequential RTL** or `#learn`. Start with **FIFO → Reset + wiring → Generate & verify**. The editor shows both implicated modules after each individual trial fails and a joint replacement passes. Open **Experience graph**, export the regression or replay it against the editor. Return to **Workbench** to save the regression and replace both modules. Check the source first. A joint replacement restores both generated modules in full. Undo restores your working files.

### What the workbench learns

- **Experience graph** links architecture settings, the first observed divergence, implicated modules and the regression that checks the replacement. Select a related case to follow another failure involving the same module. Physical board constraints appear separately by profile and build ID.
- **Regression replay** stores up to 16 opt-in recipes in the same local memory as approved repairs. No RTL is required in a recipe. Each matching diagnosis regenerates the single-fault prefix or both full traces for a joint failure, plus 40 deterministic stress cycles. It runs these against the current files and requires every proposed fix to pass. Exported benches use a nonzero exit on mismatch. A passing simulation is limited to its stimulus and checked signals.
- **Preventive warnings** flag recognized fault patterns during editing if you previously saved a corresponding single-module repair. Click the warning to inspect the file. Disabling and erasing memory removes the saved recipes and local history. Joint trials stay out of single-label graph model training.
- **Imported RTL** in Architecture IDE → Locate fault also supports two changes. After up to 24 single operator trials find no match, the search tests up to 36 cross-file pairs. Each match must preserve the original CHECK record count, signal names, cycles, times and expected values. It does not overwrite the imported source. The search is bounded and cannot establish a unique cause.

### Open RTL training

**RTL training** fits eight logistic classifiers per design directly in the browser. Pick any held-out bar to inspect the predicted and observed detection counts and per-fault results. The exported model includes weights, mutation labels and source blob. Features are a bias, eight bits from LSB upward, fraction of set bits, one-hot and zero indicators, seven adjacent XORs and seven adjacent ANDs. Each model fits for 32 passes over 192 bytes. The other 64 bytes satisfy `(73*x+19)%256 < 64` and are reserved for evaluation.

Rebuild the included response matrix with `node training/field.cjs` from the repo root with Git and native Icarus installed. It checks the source blob hashes, independently checks every unmodified output, then simulates eight source changes per design for all 256 bytes. The original notices are retained in [priority_encoder.v](training/priority_encoder.v) from [verilog-axis](https://github.com/alexforencich/verilog-axis/blob/master/rtl/priority_encoder.v) and [simpleuart.v](training/simpleuart.v) from [PicoSoC](https://github.com/YosysHQ/picorv32/blob/main/picosoc/simpleuart.v).

The 4,096 comparisons use injected changes on real upstream RTL, with no industrial failure records. The first selected encoder input (0x90) and transmitter byte (0x89) each exposed all eight corresponding changes. Uniform random expectations over the same held-out bytes were 6.86 and 7.34 respectively. The split evaluates unseen inputs on these fixed faults, with no claim of generalization to new circuits or failure classes.

### RV32 firmware and accelerator review

Open **RV32 + MAC → Dot product → Generate system → Compare accelerators**. The simulator boots up to eight eligible lane and pipeline configurations with the same assembly and input vector. It reviews launch, input writes, observed completion, score transfers, RAM and GPIO. Findings link to assembly line numbers where available. Waiting polls are omitted from the trace. The launch-to-ready interval includes firmware overhead. The ranking reports ties using verified total cycles for that input. Absolute speed, energy and board timing require physical measurements.

## Design Intelligence · v3.0 preview

Open **Design IDE → Sequential RTL** or `#learn`. Choose FIFO, depth 4 and **Reset fault**, then **Generate & verify**. Inspect the failing cycle, signal path, source change and review. Choose **Enable & save repair** if you want this observation remembered. Generate the same fault with depth 8. A matching saved rule is tried before whole-module replacement and must pass both simulations on the new design. **Apply edit** keeps unrelated lines. **Apply module** replaces the entire indicated file with the generated version. Undo restores the previous source. Export a kit for the RTL, combined testbench and JSON review.

### Scope and evidence

- The single-clock generators implement a FIFO (2–16 entries), timeout handshake FSM, 8N1 UART TX and RX with external bit timing, and a stallable valid/data delay pipeline (2–16 stages). FIFO and pipeline widths are 4, 8 or 16 bits. The review explains the interface, synchronous reset, data packing, latency and tradeoffs. UART RX assumes synchronized samples at bit centers. Check physical timing and integration separately.
- A JavaScript reference drives expected values for 48 discovery cycles and 96 regression cycles with a different seed. Icarus checks enable, state, decoded data and the output. All 576 comparisons must pass for a repair to be eligible. The checks cover finite traces. A wrong or incomplete specification can still produce passing tests.
- The graph ranker consumes four nodes on a fixed directed path. Each node receives local, predecessor and successor mismatch statistics. One shared hidden layer produces relative scores for the order of repair trials. Only changed modules are tried. The system can reuse recognized gate, reset, decode, output shift and FIFO count edits. Unrecognized changes can fall back to restoring a generated module. Two independently broken modules may remain unresolved.
- For imported projects use **Architecture IDE → Import RTL**, select the testbench top, then **Locate fault**. Use a separate testbench file that prints `CHECK cycle time signal expected actual` lines. Up to 24 single-operator edits are simulated against the same check sequence, preserving the original files. Matches are hypotheses for manual review. This separate search does not train the fixed-graph model.

### Learning and control

Run `node training/experience.cjs` to regenerate the base checkpoint with Icarus WebAssembly. Training uses 60 simulated faults with successful repairs. Validation and test use 20 each. The model ranked the corrected module first on 20 of 20 test examples. These are related synthetic templates with recurring injection types. The score cannot establish accuracy on arbitrary designs or field failures.

Memory starts off. Explicitly saved cases include settings, the failing signal and cycle, a repair category, corrected module index and normalized graph statistics. Each diagnosis starts with the base checkpoint and tries up to ten local training passes on approved examples. Acceptable updates must lower saved-case cross-entropy, preserve validation top-1 accuracy and stay within 0.005 of base validation loss. **Model** shows whether an update qualified. Improvement on saved cases alone does not predict improvement on unseen designs.

Memory uses browser local storage across projects on this origin and retains up to 64 repairs and 64 board records. **Memory → Disable & erase history** removes both and restores base behavior. The memory store excludes source text. Project saves and exported ZIPs separately include RTL and must be managed separately. Browser storage is device-local and can be cleared.

### Physical feedback for architecture search

Enable memory, open **Architecture IDE → FPGA calibration & feedback** and choose a board/workload profile. Manually select each architecture, build, program the exported FPGA kit separately, connect via Web Serial and save the physical replay. The optional nJ per operation value must come from an external measurement under comparable conditions. The app cannot measure watts over the serial bridge. Each new result replaces the previous record for that profile and RTL build ID.

Automatic selection excludes builds with recorded mismatches. The low-switching objective minimizes measured energy only when every eligible build has a reading. Otherwise it uses the switching proxy. Manual calibration can retest an excluded build. The architecture feedback applies to the combinational search. The sequential generator uses its own simulation and learning workflow. Physical ranking logic was tested with fixtures. Physical hardware validation remains outstanding.

## Design Intelligence · v2.9 preview

Open **Design IDE** or `#ide`. Choose **Sensor max → Build & verify → Board → Try simulated fault**. On this example, changing the first comparator to addition (`s0→sum`) initially matches three fault hypotheses. A follow-up input of `0x1443c47f` isolates one. Click the match to inspect the instance. This exercise uses Icarus outputs and sends nothing to a device.

### From a brief to a testbench

- Try “Find the largest of four 8-bit sensor readings, prioritize speed”, “Sum six unsigned 6-bit inputs for low power” or “Build a 5-input 4-bit XOR with at most 30 cells”. Check the parsed specification before building. The controlled grammar covers unsigned combinational sum, min, max, XOR, AND and OR with 3–6 inputs of 2–8 bits. Sum wraps at the input width. Input 0 occupies the low bits of x.
- Each brief generates serial, balanced and outside-in RTL. Yosys SAT checks each against a separate procedural reference. A proof applies to the parsed specification. Unproved designs and candidates above the cell cap cannot win. The objective minimizes generic cells, logic levels, average internal bit flips over a fixed 64-vector trace or the mean of the three metrics normalized to eligible maxima. Ties use cells, levels, then flips. These are proxies. Physical area, timing and power require target-specific implementation and measurement.
- The winning layout gets five alternative operators per combination node. Icarus compares actual outputs across structured inputs and deterministic pseudorandom vectors. A learned scorer chooses the first test. The next test maximizes newly detected substitutions, then redundant tests are pruned. A separate run checks the compact SystemVerilog bench against the original. Review survivors in **Tests**. Full mutation coverage is limited to this fault family.
- Import up to 32 flat files totaling 1 MiB. **Graph** links resolved modules and direct instantiations to source lines using a lightweight parser. Macros and generate constructs may be incomplete. Set the simulation top and use **Simulate** or send a copy to **My RTL** for waveforms. Architecture search and fault generation operate on supported briefs. Building replaces working files on success. Editing invalidates verification. Saving stores the brief and working files locally. Export the kit before editing to preserve evidence.
- The local assistant uses rules and the current comparison, test results, simulation log and board observations. Ask “Lower power?” to compare the measured alternatives. No external AI service, API key or installation is required for the browser workflow.

### Silicon Vector 1

This custom 77-weight linear model learns the fraction of mutants exposed by each input using bit statistics and operation-specific features. Run `node training/challenge.cjs` with native Icarus and Node to reproduce `web/challenge.json`. The corpus digest covers simulated observations, including the held-out split. All examples are synthetic operator substitutions. No customer RTL or physical failure records are included.

Across 504 layouts, 798,930 input–mutant comparisons produced 448,780 mismatches. Training used 31,806 input observations on three- to five-input layouts. On 12,438 observations across 126 held-out six-input layouts, the first ranked vector per layout exposed 2,099 of 3,150 substitutions (66.6%). Uniform random selection from each identical pool would expose about 1,599 in expectation (50.8%). This evaluates first-test selection within the generator family. It does not measure diagnosis accuracy on real hardware.

### FPGA replay

**Export kit** includes root RTL and testbench, evidence JSON with the simulated fault responses, and a separate fpga directory. Simulate only the fpga directory with top tb for accelerated UART checks. For hardware synthesize only its .v files with top board_top. Assign the correct clk (12 MHz), rx and tx pins and program the FPGA separately. The bridge expects 115200 baud, 8N1 and a compatible USB serial connection. Use a secure, Web Serial capable browser and select only the intended port. The browser reads a 32-bit RTL identifier before writing test inputs. This guards against accidental mix-ups, not malicious devices.

The replay adds zero and all-ones guard vectors. On a mismatch, exact observed outputs narrow the candidate list. If ambiguous, up to four further probes maximize the number of remaining hypothesis pairs separated by the next input. The probe stops if the pool cannot discriminate further. A matching signature is a hypothesis. Unmodelled defects and transport errors may look identical. **Simulate UART**, **Try simulated fault** and physical board reports are labeled separately.

## RTL scan · v2.8 preview

Open **RTL scan** or `#scan`, then **Run scan**. The example controller has a contradictory exit condition at line 9. Explore the input sequence that reaches state 2, click a source finding, and compare the proposed edit with the original under **Repair** and **PPA**. **Apply & rescan** changes only the scan editor. Undo restores the previous revision. **Tests → Open in My RTL → Run & verify** runs the generated SystemVerilog testbench and opens waveforms. A passing replay means the source agreed with its gate model for those vectors. The design can still contain a bug.

Paste a module, upload a flat set of design files or import a copy from My RTL. Confirm the top, reset name and polarity. Save project persists inputs and settings in browser storage. Export report includes source files, vectors and observations. The browser runs Yosys and Icarus locally in workers with no external AI service.

### Reachability and test generation

- The scanner accepts a synthesizable subset with up to 32 data input bits, 32 register bits, 64 output bits and 3,500 mapped logic gates. Individual ports are limited to 32 bits. Use one direct rising-edge clock, synchronous reset or combinational logic. Leave the testbench out. The comparison engine's elaboration checks also apply.
- Binary simulation assumes zero initial state, one reset edge with zero data, then unrestricted data with reset released. For at most 12 combined state and data bits and at most two million gate evaluations across the full domain, breadth-first search enumerates reachable states and all outgoing transitions. A state with only self-loops is a possible deadlock. Intentional terminal states and reserved encodings are valid design choices. Multi-state livelocks are outside this check. Larger supported designs use sampling and cannot establish unreachability.
- The generator targets shortest paths to absorbing states and witnesses for rare output values, then prioritizes new output bit values, states and transitions. A fixed seed makes runs repeatable. Coverage measures zero and one observed separately per output bit. Even 100% leaves other functional behavior unchecked.
- Inferred properties cover constant outputs, bounds, one-hot-or-zero and pairwise mutual exclusion. The generated testbench contains immediate assertions and output comparisons. Properties learned from a design can encode its defects. Review the assumptions before adopting them as requirements.

### Repair and cost

The scanner flags contradictory conditions, constant output assignments and register source locations for absorbing states. It tries up to eight local edits, rejecting incompatible interfaces, increased trap or unreachable counts and edits without observed output differences. A suggestion needs fewer absorbing states or a newly varying output and a successful Icarus replay against its own mapped trace. The score is a heuristic, with 30 points for replay, 25 for exhaustive search, 15 for reducing traps and up to 20 for retaining existing vector outputs. It is not a calibrated probability of correctness.

Compare sampled output flips, generic logic levels and generic cells for the same input sequence. These proxies omit internal switching, glitches, routing and target libraries. With no suggested edit the table compares baseline and optimized mapping of the original source and reuses the same RTL output activity. Use **Verify** when an independent reference is available.

Development checks after `npm ci` include `node --test tests/scout.cjs`, which exercises the controller, a combinational adder, a sampled active-low accumulator and rare-input coverage.

## Compare RTL · v2.7 preview

Open **Verify** or the `#verify` link. Try **Compare outputs → Find repair → Apply & recheck → Replay original failure on repair**. In My RTL, click **Run & verify** to run the generated testbench and inspect its waveform. **Component bench** still opens the six v2.6 examples.

### Your own design

1. Paste a known-good implementation on the left and a candidate on the right, or upload each source set. Each upload replaces that side. Choose up to 32 flat files totalling 1 MiB per side. Use design files only. The My RTL shortcut copies sources and excludes files containing recognized testbenches.
2. Check both top names. Hierarchies and module names may differ. The two interfaces must have identical port names, directions and bit widths. Up to 48 simple input/output ports of 1–32 bits are supported. Use ordinary identifiers with letters, digits and underscores.
3. For a clocked design, set the synchronous reset name, polarity and bound before comparing. Read the failing inputs and output differences in hexadecimal. The XOR column marks changed bits. Click the numbered steps for earlier inputs. The highlighted failure is the first in that particular trace.
4. Review the proposed source diff. A search tries up to 16 single edits in the candidate hierarchy, prioritizing lines associated with failing outputs. A passing edit is applied only on request. The tool checks the edited design again. Undo is available until further changes. Save project persists sources and settings locally. Evidence JSON includes both source sets, including the pre-edit candidate and counterexample when available.

### Proof scope

The browser worker elaborates the revisions separately with Yosys, checks the flattened ports and operators, then creates an equivalence miter and checks its mismatch signal using SAT. Combinational checks cover all binary input combinations. Sequential checks require a common single positive-edge clock. Registers start at zero, reset is asserted only at step 1 and outputs are compared before the rising edge at steps 2 through N (4, 8, 12 or 24). You are responsible for selecting the actual reset and ensuring it initializes relevant state. A four-state Icarus replay may expose uninitialized values. A match establishes agreement with the supplied reference only under these assumptions. Longer sequences, independent specification correctness and physical timing remain unchecked.

The supported subset excludes asynchronous resets, multiple clocks, latches, retained memories, unsupported operators and residual unknowns. Inconclusive edits are skipped. A timeout never authorizes a repair. There is no remote AI call. Run `node --test tests/equivalence.cjs` after `npm ci` to exercise the solver and independent replay tests.

## Verify · v2.6 preview

Open **Verify → Component bench** or use the `#bench` link. A faulty two-entry FIFO opens in the browser. Click **First mismatch** and step back to see which input led to the difference. Select a block or waveform to inspect its value. **Find repair** checks up to three alternate operators at the marked expression. **Open in My RTL** copies the generated source and a replay testbench into the editor. **Export evidence** includes the comparison, stimulus, verdict and any earlier failure from this repair. All runs use local WebAssembly. No API key, external AI provider or user installation is required.

### What is checked

The design assistant recognizes FIFO, FSM, UART, SPI, I²C and RV32I ADDI requests and opens a fixed template. Verify also has a component menu. The UART transmitter uses 8N1. The SPI transmitter uses mode 0. The I²C byte writer exposes open-drain enables and samples ACK. It requires external START, STOP and bus control. Serial components expose the remaining count on y[11:8] for debugging. The processor example executes ADDI x1,x1,imm only. These examples cover selected functions of the protocols and ISA.

Yosys builds a comparison circuit from the candidate and unedited template. SAT checks all 32 output bits under unrestricted binary inputs at steps 2 through the selected bound (8, 12 or 24). Registers start at zero and synchronous reset is high only at step 1. The diagram shows comparison paths at the selected step, with values sampled before the rising edge. The first mismatch refers to the returned trace. A matching design shows one example stimulus. Repair always uses 24 steps. An inconclusive solve cannot approve an edit. Results establish bounded agreement with a template. They give no guarantee beyond that bound, no protocol certification and no proof of arbitrary uploaded RTL. The separate tests in `tests/sequence.cjs` replay traces in Icarus and check specific expected behavior for each template.

**Proof scope & project learning** defaults to off. Opting in tracks successful operator edits by component and tries them first. Save the project to persist the counts in IndexedDB. Switch learning off and save to clear those counts in the current project. Saved copies remain independent. The feature does not modify model weights or upload source code.

### Structural ranking in My RTL

Upload synthesizable files with automatic analysis enabled or select a top and click **Synthesize**. Select a ranked operator or **Computed maximum** in the elaborated graph. Select a port to filter the current simulation by signal name. Check the source hash and hierarchy when comparing runs. Name filtering may match several instances.

A separate graph transformer learns to rank likely deepest combinational operators. Directed unit-depth traversal supplies the training target and the computed comparison. It cuts at ports, memories, latches and flip-flops. Inputs include local connectivity, width, boundary flags, mux type and counts of upstream walks of lengths 2, 4 and 8. Inference skips cyclic graphs, graphs without combinational operators and designs over 6,000 nodes or 30,000 connections. Model ranking measures structural depth only. It cannot localize an actual malfunction or predict physical delay.

The source manifest and weights are in `web/structure.json`. There are 279 flattened graph fingerprints across eight repositories, including small Yosys regression cases. Several sources share authors and design families. A fingerprint compares operator types, levels and directed edge widths and can merge structurally similar cases. Counts do not imply 279 independent projects.

| Split | Graphs | First pick at maximum depth |
| --- | ---: | ---: |
| Training, six repositories | 226 | — |
| Ethernet validation | 35 | 21 |
| PCIe test | 18 | 13 |

The highest-fanout baseline scored 0/18 on PCIe. This small comparison is exploratory. An earlier local-feature prototype used PCIe in training and scored 7/35 on Ethernet. The final model was initialized from scratch with PCIe excluded from training and Ethernet reserved for development.

To reproduce, check out the eight repositories at their manifest revisions under one directory using each repository basename. With Yosys 0.52 on PATH, run the following from the project root. Use an empty graph directory. Extraction skips files that need external dependencies or exceed the four-second limit, so counts may vary with the machine.

```sh
python training/extract-structure.py /path/to/checkouts /tmp/silicon-graphs
node training/structure.cjs /tmp/silicon-graphs
node --test tests/sequence.cjs
```

## Engineer · v2.5 preview

Open **Engineer → Design & prove** or use the #engine link. The preview runs locally in your browser. No keys, paid models or GPU are required.

### Generate and verify

Enter `sum 4 8-bit inputs` or `max 5 6-bit values`. The language supports unsigned sum (add), XOR, AND, OR, min and max over 3–6 inputs of 2–8 bits. Sum wraps at the selected width. The compiler builds serial, balanced and outside-in reductions. The Yosys SAT solver checks equivalence against a separately emitted procedural reference over every binary input combination. The proof covers the generated combinational functions only. It excludes unknowns, delays, sequential properties and arbitrary uploaded modules.

The optimizer filters candidates without a proof or complete metrics. It minimizes internal transitions per stimulus step, generic logic levels or generic cell count. Balanced mode averages the three metrics after dividing each by its maximum with a denominator floor of one. The deterministic 64-vector trace uses a software model of operator values. It omits glitches, technology libraries and routing. Physical power, delay and area require additional measurement.

Select a node, choose another operation and click **Prove edit**. Each edit starts from the original architecture. If the solver returns a counterexample, the viewer checks it and puts it at vector zero. **Open in My RTL** transfers Verilog and a CHECK bench with the same vector for independent replay. **Export evidence** includes the generated reference, candidate, architecture metrics and traces.

### Train and audit

**Fault model** uses a compact single-head graph transformer with learned query, key and value projections over directed neighborhoods, a residual path, tanh and a shared site scoring layer. Inputs are mismatch-mask statistics and graph degrees. The upstream divergence rule from v2.3 is excluded. The test requires four internal signals with paired reference and faulty traces. It does not diagnose arbitrary uploaded RTL.

Native Icarus simulated 100,800 single-site transient fault examples across the six v2.3 blocks. Each family uses 4,200 deterministic stimulus sequences and four sites. Each case has 32 cycles. The extractor checks sample ordering, fully defined values and an observable mismatch at the injected site. These are synthetic injections in six designs, not 100,800 distinct hardware designs. Each record stores four little-endian 32-bit mismatch masks. The family archives include SHA-256 checksums.

| Split | Seeds per family | Examples |
| --- | --- | ---: |
| Train | 0–3359 | 80,640 |
| Validation | 3360–3779 | 10,080 |
| Test | 3780–4199 | 10,080 |

Training selects the lowest validation cross-entropy across six epochs. The bundled checkpoint localized 10,027 of 10,080 test cases. The largest mismatch count baseline localized 8,793. Filtering exact repeats of family plus masks against earlier splits and within test leaves 9,986 correct out of 10,039 for the model and 8,752 for the baseline. Test stimuli differ while the underlying circuits remain familiar. Four families tie the baseline. Errors occur in FIFO and FSM. Use **Find a miss** to examine a failure or **Retrain locally** to reproduce training. Export weights before refreshing.

Run `node training/corpus.cjs` with native Icarus to rebuild the corpus, then `node training/attention.cjs` to retrain. After installing pinned dependencies, `node --test tests/engine.cjs` checks proofs, witness replay, archive checksums, test metrics and Icarus WASM trace agreement on a sample from every family.

### Studio review

The local rule-based assistant reads current workspace state and routes requests across My RTL, PCB Studio, ML Studio and FPGA lab. Try `build a water purifier alarm after 500 L` to preview a board and its behavioral checks before replacing the current PCB. ML rankings depend on model samples, budgets and board settings. The FPGA action opens the existing deployment lab. The assistant does not flash hardware.

## RTL workspace · v2.4 preview

Open **My RTL → Try two faults → Find repairs**. The example checks every pair of four-bit operands for sum and XOR. The original two modules fail 399 of 512 comparisons. Apply the passing pair to rerun the same bench. Undo restores both sources. Restore previous workspace returns to the editor state from before the example.

### Uploaded designs and repair evidence

Upload design files and a CHECK testbench, choose the bench as simulation top and run it. Diagnosis groups comparisons by signal, then traces up to 12 source paths using a lightweight Verilog parser. Several failing signals can share a cause. Macros, generate constructs, aliases and complex port expressions may hide paths. The separate Yosys graph is available after synthesis.

The search tries up to 16 single edits and, if none passes, up to 12 nonoverlapping pairs ranked by combined corrected comparisons and regressions. It can cross file boundaries. A trial must preserve the ordered cycle, time, signal and expected values of every CHECK. Search stops scheduling trials after 30 seconds. The report highlights limited coverage, incomplete searches and multiple possible fixes. The result is test evidence, with no calibrated probability or formal proof. A changed input distribution or a missing assertion can change which patch looks best.

**Historical examples.** The local nearest-neighbor model matches up to three tokens on each side of an operator with normalized identifiers. It generates additional edits and links back to the matched commit. Its 44 examples come from 22 fix-labelled commits across 18 files in verilog-axis, verilog-pcie, PicoRV32, CV32E40P and Ibex. These weak labels can include incidental edits. The original RTL and private user files are not sent to an AI service. No training API is required.

Run `node training/evaluate-history.cjs` for leave-one-commit-out evaluation. Given a known location, the model offered changes for 28 of 44 contexts and recovered the historical replacement first in 19. This evaluates token recovery, not complete bug repair. For reproduction, use local Git checkouts at the repository revisions in web/history.json in the listed order, including verilog-ethernet which contributed zero surviving edits. Run `python training/history.py PATH1 PATH2 PATH3 PATH4 PATH5 PATH6`. The extractor stores context tokens, repository, commit and source path. The lab's cross-family graph network remains a separate experiment.

### Engineering checks

Choose a synthesizable top and exclude the testbench from the synthesis files. **Synthesize** exports a flattened Yosys graph with operators, directional connections, bit counts and source locations where available. Constants are omitted. A connection count is a count of linked cell pairs, not a count of physical wires.

**FPGA timing → Map and route** runs Yosys and nextpnr locally for iCE40 UP5K SG48 or HX8K CT256. The report uses automatic pin placement and seed 1. It provides exploratory clock estimates without producing a programming file. No Fmax is claimed when there is no timed register path. The board power calculator requires supply voltage and two frequency/current measurements on the same device and workload. It interpolates total board input power within the measured range. It cannot derive power consumption from RTL alone.

Developer checks run with `node --test tests/workbench.cjs` after installing the pinned dependencies.

## Cross-family Research Lab · v2.3 preview

Open **Research Lab → Cross-family** and pick a family to exclude. **Train and compare** runs locally in a worker. **Continue training** adds new stimuli twice, replaying earlier cases. Each family has its own browser-local checkpoint. Export the checkpoint before clearing site data. **Replay with Icarus** recomputes all four sites for the selected seed and compares the resulting features. Download the instrumented block and testbench for inspection.

The corpus contains 1,536 simulated injections across six fixed blocks, with 32 sampled cycles per case. Five are small teaching blocks covering an ALU, partial-product multiplier, FIFO occupancy logic, handshake state machine and RV32I ADDI datapath. The sixth instruments Alex Forencich's [verilog-axis priority encoder](https://github.com/alexforencich/verilog-axis/blob/master/rtl/priority_encoder.v). Its original MIT notice and source are in training/priority_encoder.v, Git blob cf82512ba84c43cfddc7728782493241b563b8f3. Faults are transient XOR masks at one of four predefined signals. The graph edges and clock dependencies are specified manually. This task requires paired internal reference and faulty observations. It does not localize arbitrary uploaded designs.

Each split trains on five families using seeds 0–7, then 0–15, then 0–23. Seeds 24–31 select checkpoints on those same families. Only the excluded family supplies test data, with seeds 32–63. A directed graph convolution pools incoming and outgoing neighbors separately. The first round tests widths 6 and 12 at learning rates 0.025 and 0.1 for 12 epochs. Continuation preserves the selected width and compares both rates against the saved checkpoint using validation loss. Each round reports the same test set. Repeated scores are correlated.

### What explains accuracy?

Round three accuracy on 128 cases per excluded family, using the bundled stimuli.

| Family | Most mismatches | Graph model | Upstream rule alone | Graph retrained without upstream divergence |
| --- | ---: | ---: | ---: | ---: |
| FIFO | 50.8% | 100% | 100% | 52.3% |
| FSM | 73.4% | 100% | 100% | 64.1% |
| ALU, multiplier, ADDI and encoder (each) | 100% | 100% | 100% | 100% |

The UI baseline picks the node with the largest mismatch rate, resolving ties in signal order. The additional rule picks the node with the most mismatches unexplained by its inputs, accounting for the prior cycle on registered dependencies. This feature alone solves the benchmark. The results show the value of signal instrumentation and dependency information. They establish no advantage over that rule. These are controlled synthetic faults, with one topology per family and no independent industrial validation.

Run `node training/compare.cjs` to reproduce the comparison. `node training/graphs.cjs` regenerates the data using native Icarus. `node --test tests/graph.cjs` checks split integrity, checkpoint behavior, simulator replay and calibration.

### FPGA resource calibration

**Architecture search** adds an iCE40 model using Yosys synth_ice40 on 120 configurations. The table compares predictions with stored mapping counts where available. The 20 held-out 16-bit configurations gave mean absolute errors of 1.06 LUTs, 0.47 carry cells and 0.0013 flip-flops before refitting all rows. Regenerate with `node training/ice.cjs`. Generic validation remains separate. Actual clock frequency, watts and physical area require further implementation and measurement.

## Research Lab · v2.2 preview

Open **Research Lab → Generate and train** in the browser. No installation, account with an AI provider or API key is needed for training. Save the model JSON before reloading. **Download dataset** uses the current controls, so keep the same settings to reproduce a run.

### Fault localization

Generate 1,024 to 8,192 single-fault variants of four-stage 8-bit rotate/add circuits. Each JSONL record contains golden and mutated Verilog, the injection stage (zero-based), constants, 32 inputs and paired output traces. The UI numbers stages from one. The network sees bitwise mismatch and difference rates, overall mismatch rate and three rotation features. Each circuit's four variants stay together across the approximately 70/15/15 train, validation and test split.

The 20 → 16 → 4 network learns inversions first. Full tuning updates 404 parameters on all four fault types, including increments and stuck bits. Rank-2 LoRA learns 112 parameters across both layers with the original weights and biases frozen. Checkpoints minimize validation cross-entropy. Test accuracy measures localization given a fault in this family. It cannot establish performance on unrelated RTL or identify a fault-free design.

| Seed | Base | Full | Rank-2 LoRA |
| --- | ---: | ---: | ---: |
| 42 | 86.4% | 100% | 100% |
| 7 | 86.9% | 100% | 99.8% |
| 19 | 87.6% | 100% | 100% |

Each run used 4,096 variants, ten epochs per phase and 612 held-out examples. **Replay with Icarus** independently compares a selected pair of traces. To reuse the exported weights outside the site, save one line from designs.jsonl as trace.json and run `node training/predict.cjs silicon-localizer-42.json trace.json`. It recomputes features from expected, actual and constants and returns zero-based stages and scores for each version.

### Architecture search

Compare four unsigned modular adder reductions across two topologies and one or two cycles of latency. Ridge regression estimates switching activity, generic cells and logic depth from 120 simulated and synthesized configurations. The benchmark withholds 20 configurations of width 16 before refitting on all rows. **Validate all four** runs 64 vectors per candidate with Icarus and reranks with fresh activity and Yosys results. Stars indicate nondominated choices across those three metrics and latency. Check the latency before integrating RTL. These proxies depend on stimulus and synthesis settings. Physical power, timing and area require technology-specific tools and constraints.

Developer checks use `node --test tests/research.cjs`. Run `node training/check-faults.cjs` with native Icarus to check the default dataset or `node training/reductions.cjs` to regenerate the adder data with the project's simulation and synthesis dependencies.

## Silicon Intelligence Engine · v2.1 preview

Open **Projects → Silicon Intelligence → Learn on this device**. Learning starts off and uses future runs across projects in this browser. To include an older project, reopen it and repeat the relevant experiment. No external AI service or installation is needed.

- **Train and evaluate** runs Icarus on six 3-bit logic faults and both candidate edits per fault. It measures first-choice repairs on six separate 4-bit variants with the same operator pairs. Only the 3-bit evidence enters memory. The comparison isolates calibration from personal history. This small synthetic benchmark cannot predict accuracy on arbitrary RTL.
- **My RTL → Run & verify → Find repairs** uses quantized mismatch features to rank edits within the existing signal-path priority. Similar passing edits gain weight, failed edits lose weight, and regressions receive a larger penalty. Inconclusive trials and paired edits are excluded. A candidate must still pass the unchanged testbench. Add independent cases before accepting a change.
- **SoC Studio → Compare designs** uses distance-weighted history for the same board, operation, precision and schedule with similar layer dimensions. Previous resource overflows reduce priority. An untested alternative gets a slot when available. History can influence the shortlist. Only fresh simulation and synthesis qualify a result. Incomplete jobs and tool errors supply no training labels.
- **Firmware** recognizes recurring categories such as CPU traps and missing result stores. Check the trace before attributing a root cause.

The engine keeps up to 256 distinct summaries in local storage. These include hardware dimensions, aggregated metrics, edit types, timestamps and outcomes. It does not store source code, model weights, names, raw vectors or logs in that history. Use **Export evidence** to inspect the records. Pausing retains them. **Clear history** removes this engine's cases separately from project snapshots and the older Design DNA preferences. Clearing site data removes all local data. Run `node --test tests/intelligence.cjs` to reproduce the learning tests.

## Projects · v2.0 preview

The default page is now **Projects**. Open a studio directly with `#rtl`, `#pcb`, `#ml`, `#compare` or `#soc`. The local assistant recognizes supported board templates, project checks, RTL debugging, classifier exploration and SoC briefs. It uses deterministic rules and the existing compilers. It requires no model download, remote inference or API key.

Try **Build a water filter alarm at 650 L with Pico**. Review the plan and build the board. Return to Projects, select the sensor board and choose **Compare threshold on FPGA**. Open Firmware to run the inputs or choose **Generate board RTL** from the canvas for a behavioral testbench. The FPGA handoff copies the rising threshold. Sensor interfaces, power faults and physical wiring remain separate. Falling soil thresholds use the board RTL path. The canvas shows available workflows between studios.

**Save project** writes a named snapshot to IndexedDB for this site and browser profile. Save a copy to branch, or open a saved entry to restore it. Save before switching or refreshing. Snapshots include RTL files and top, board and baseline, model and validation inputs, design settings, comparison brief, firmware draft and notes. They can contain private source and model weights. The project URL identifies a local record and cannot transfer it to another device. Browser storage quotas apply. Clearing site data removes saved projects. Re-run simulations and synthesis to regenerate temporary results. Concurrent saves use revision checks to protect newer edits.

## Compare SoC designs · v1.9 preview

Open **SoC Studio → Compare designs** (`#compare`), select a brief and choose **Run comparison**. Recorded examples are in the sidebar under **Recorded demos**. ML Studio groups its tools under Model, Hardware and Review. Use **Model files** to load a supported classifier.

The explorer tests up to four lane and pipeline configurations per FPGA family. It respects the compiler's accelerator deadline and optionally repeats the experiment on the other board. Icarus boots each supplied vector. Only passing candidates proceed to Yosys synthesis with the first boot image. Resource fit, optional INR budget and the chosen objective determine the shortlist. Change priority or supplier prices to rank completed runs again. Export JSON before leaving the screen. **Open in firmware** transfers the winning schedule.

Cycles include firmware. Peak utilization is the maximum share of any one device resource. Switching counts sampled bit transitions on the PC, accumulator and partial sum across the test set. This is a partial activity proxy. Clock timing, energy and physical power require separate validation. Prices are entered by the user and cover the FPGA board only. No remote AI calls or credentials are required.

## SoC Studio · v1.8 preview

Open `#soc` or choose **Build SoC** after verification in Chip architect. The browser compiles the brief locally and connects the first eligible accelerator to an RV32I subset CPU, 512-byte instruction ROM, 1 KiB data RAM, cycle timer and GPIO over a 32-bit memory-mapped bus. Choose the threshold alarm, moving average, dot product or a supported dense classifier. No installation, API key or external inference service is required.

1. Choose **Run all vectors**. Each vector boots a fresh system in Icarus. The default alarm at 500 L takes 39 system cycles on vector 4, including firmware overhead. Brief deadlines apply to accelerator cycles only.
2. Inspect the bus trace and machine code. Try replacing the result store `sw x7, 0(x2)` with `addi x0, x0, 0`. The testbench checks writes even for expected zeros. Restore generated code before continuing.
3. After a pass, **Download SoC ZIP** exports the selected boot image, assembly, RTL, weights, testbench, trace and Yosys script. **Synthesize SoC** adds the mapped netlist and resource counts. The ZIP includes model parameters and an input sample. Keep it private.

The editor accepts a limited RV32I subset with integer registers, labels and 12-bit immediates. EBREAK halts. Invalid bus accesses trap. Simulation is cycle bounded and checks final state against the quantized reference on supplied inputs. It cannot prove equivalence for every input or validate physical sensors. RAM loads wait one extra cycle for synchronous block RAM. The trace shows completed bus accesses. Resource counts exclude routing, timing closure and board pin checks. This preview does not generate a complete SoC bitstream. Run `node --test tests/soc.cjs` for assembler, RTL, fault and export tests.

## Chip architect · v1.7 preview

Open `/#architect` and choose **Generate & verify**. This local, rule-based compiler accepts four prompt families. Edit an example to change the data width, core deadline, target, lane count or pipeline. Unsupported requirements and impossible deadlines produce an error.

| Example brief | Host contract |
| --- | --- |
| Build a water filter alarm at 500 L, 12-bit on UP5K, within 10 cycles | Write cumulative litres. Read the inclusive threshold result from class register 0x04. |
| Build an 8-sample moving average, 12-bit, 2 lanes on HX8K | Write the entire window each time. Read the signed mean rounded down from 0x400. |
| Dot product with weights [1, -2, 3, 1], 16-bit, minimize area | Write a vector of four signed values. Read the saturated signed result from 0x400. |
| Accelerate my classifier on UP5K, 12-bit F6, within 100 cycles | Uses the current supported dense model. Read class and fixed-point logits. |

Both boards assume 12 MHz and 115200 baud. The host supplies data over UART. There is no direct sensor acquisition or actuator driver. Arithmetic uses 8, 12 or 16 signed bits. Window lengths are powers of two from 2 to 64. Up to 64 fixed dot-product coefficients must be exactly representable. F specifies fractional bits.

The compiler ranks up to eight schedules by cycles, logical ROM or multiplier lane count (area proxy). It simulates up to three eligible cores and verifies the selected board interface on one probe. Core latency excludes communication. Simulation checks the generated test vectors. Use FPGA lab to measure mapped resources and check routing and timing.

The ZIP includes the board build, a standalone core test suite under `core/`, constraints, model parameters, input examples, original brief, register map and JSON results. Keep private examples and weights confidential. Optional INR batch estimates use entered kit, assembly and setup prices. They exclude unentered costs and ASIC fabrication.

## Repair lab and Board twin · v1.6 preview

**Try the demo** at `/#repair`. Run optimization with the default score protection, then choose RTL + board synthesis to include real iCE40 resource counts. All analysis runs on the client. The search uses local deterministic rules and simulation. It needs no external AI service.

### What a passing repair means

- Start with the current Accelerator Studio configuration. The optimizer considers up to 576 dense classifier configurations. The baseline plus up to two alternatives run in Icarus. The shortlist favors a second width or lane count for diversity. Optional Yosys mapping checks device limits and your LUT budget. Area ranking then uses measured LUT counts on this shortlist. This does not guarantee global optimality, routing success or a power reduction.
- The first 100 labeled inputs are eligible, limited to 1,000 output scores. With five or more inputs, the last fifth (rounded up) is reserved for one check of the selected candidate. The split is deterministic and is not stratified. Upload a separate representative evaluation set for production decisions. Without data, six probes produce provisional results only.
- Each simulated implementation must match its own integer model. A second check compares quantized classes with the floating model, rejects new disagreements on previously matching rows and enforces accuracy and agreement floors. Default score protection additionally rejects increased score RMSE, parameter clips, input clips or saturation count on either split. If the final check fails, the optimizer withholds the handoff and does not try a second candidate on those rows.
- Counterfactuals change lane count, word length or product staging in isolation where possible. The JSON report includes model name, settings, predictions, validation and selected resources. The RTL ZIP contains weights and quantized examples. Keep both private when appropriate.
- Design DNA is off by default. Enable it per run and click **Remember selection** after validation to store one of up to 64 recent decisions in this browser. Accepted architecture frequencies for the same layer shapes, FPGA and objective break ties. No weights or examples are stored by this memory. Clear saved decisions to remove it.
- For your own RTL, run a self-checking bench in **My RTL** and select **Find repairs**. The search tries up to 16 single edits and, when needed, up to 12 non-overlapping pairs in a single source file under a shared 30-second search budget. Tests must retain the same ordered CHECK identifiers, times and expected values. Review candidates before applying. Rerun independent tests, since a passing bench is not a formal proof.

### Board twin and India sourcing

At `/#twin`, feed a numeric CSV without headers into the AVR alarm reference and generated dense RTL. Columns are reading, observed LED (0 or 1), predicted class and accelerator cycles. Only the reading is mandatory. Use up to 32 rows within the score limit. A reading is normalized by subtracting the offset and dividing by the scale. Other features come from the first included example or zeros. Confirm the channel mapping for your model. This is synchronized replay with optional user observations, not a physical board connection. The AVR model uses equivalent ports for non-Uno profiles.

Enter one local quote per line as `ESP32,390,25,7` (illustrative INR price, available units and lead days). **Require quotes** excludes missing entries. The comparison uses compatible controller and module substitutions, per-unit assembly, aggregate component area and batch budget. It has no live inventory feed and does not check board routing or manufacturing tolerances. FPGA, programming, enclosure, taxes and shipping are excluded. Applying an option changes the current PCB working design.

## Design advisor · v1.5 preview

Open `/#advisor` or choose ML Studio → Design advisor. The browser searches supported dense classifiers locally. With the demo, 36 signed fixed-point formats × four lane counts × two product stages × two ROM read modes give 576 configurations. A worker evaluates each numeric format once because these schedules share arithmetic. Only the requested shortlist is simulated or synthesized.

- Set limits on float agreement, labeled accuracy, cycles, lanes and logical ROM bytes. If no candidate passes, the advisor reports the smallest independent limit changes where possible. Try 60 cycles with the defaults. Raising the deadline to 63 restores feasibility.
- Ranking uses the selected metric, then multiplier area proxy, cycles, ROM, agreement, accuracy, score error and product switching. The frontier compares these metrics before board mapping. Multiplier area is lanes × bits². Switching counts product bit changes per lane across MAC groups from zero per input. Neither accounts for routing, clocks, capacitance or physical power.
- **Replay both in RTL** checks both generated designs against their own fixed-point references. Demo row 43 exposes a class change at 8 bits with 5 fractional bits. The 12-bit selection agrees with the floating reference on all 100 rows, with 97 correct labels. Check saturations and score error separately. Selection data cannot establish held-out performance.
- **Map 2 designs** compares board resources when a second candidate is available. Prefetch reads the first ROM word at start and advances during MAC cycles. Resource inference depends on synthesis. Open a design in FPGA lab to route it. The UART estimate assumes one fresh input and a full result readout with one status poll, excluding setup and host delays.
- **Export evidence JSON** captures constraints, rankings, prediction differences and any completed checks for this run. It omits model weights and raw input features. Keep the original model and validation data for replay. Uploaded labeled rows require opt-in. Otherwise the advisor uses six synthetic probes. Labeled evaluation uses up to the first 100 rows, capped at 1,000 output scores.

## FPGA lab · v1.4 preview

Open `/#fpga` with the demo, or load a supported dense network in Accelerator Studio. All computation stays in the browser. The routing worker downloads the selected device database (~20–27 MB compressed) on demand. Use a desktop browser with WebAssembly and gzip stream support.

1. Choose [iCEBreaker UP5K](https://github.com/YosysHQ/icestorm/blob/main/examples/icebreaker/icebreaker.pcf) or [HX8K Breakout](https://github.com/YosysHQ/nextpnr/blob/main/ice40/benchmark/hx8kdemo.pcf). Match the oscillator and UART baud. The clock constraint does not generate a new clock.
2. Test UART + AXI with the first quantized vector. Inspect the generated register map for control, status, inputs, cycle count, class and signed scores.
3. **Map FPGA** synthesizes the complete board design with Yosys. **Compare lanes** ranks candidates within the accelerator constraints and device resource counts by cycles or LUTs. Passing these counts still requires placement and timing checks.
4. **Route + pack** runs nextpnr and IceStorm. Download the ZIP with RTL, testbench, constraints, build script, mapped netlist, routed design, timing and bitstream after a successful build.
5. Verify your board revision and pins, then use a compatible programmer separately. **Connect & benchmark** requires an already programmed board and Web Serial permission. It compares five runs of one vector against the reference. Host elapsed time includes serial overhead.

The four-lane 12-bit demo takes 63 compute cycles (5.25 µs at 12 MHz). Seed 1 produced these tool results. Fmax is a post-route estimate. Physical timing and power remain unmeasured.

| Target | LUT4 | FF | BRAM | DSP | Packed logic cells | Fmax |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| UP5K | 2153 | 962 | 0 | 4 | 2858 / 5280 | 19.89 MHz |
| HX8K | 4455 | 962 | 0 | 0 | 5162 / 7680 | 31.33 MHz |

For development, run `npm ci`, then `node --test tests/fpga.cjs` and `python -m unittest discover -s tests -p test_pnr_bundle.py`.

## Accelerator Studio · v1.3 preview

Open `/#accelerator` or choose ML Studio → Accelerator Studio. Start with the demo or open a supported ONNX or TFLite classifier. Select a word length, fractional precision, cycle limit, product stage and multiplier budget. **Verify network** runs the whole generated classifier in Icarus. **Synthesize** maps the datapath, parameter memories, activation banks and controller with Yosys. **Open in My RTL** transfers an editable copy with trace capture initially off. **Download ZIP** includes SystemVerilog, ROMs, test vectors, a self-checking bench, exact replay instructions and a JSON report. Local ZIP compression uses [fflate](https://github.com/101arrowz/fflate).

- The generator accepts a single batch-one FP32 chain with embedded dense weights, optional vector biases, Identity, post-dense ReLU and optional final Softmax. Scores are pre-Softmax and prediction is the first maximal class. Limits are 12 dense layers, 128 inputs or outputs per layer and 16,384 total weight uses per inference. A CNN or transformer cannot be compiled by this generator.
- One shared bank of 1, 2, 4 or 8 parallel signed multipliers processes one neuron at a time. Two activation banks alternate between layers. Unused lanes and spare ROM addresses are zero-filled. A 48-bit accumulator adds products and the scaled bias. Registering the products adds a drain clock per neuron. A stage with K inputs and N neurons takes N × (ceil(K / lanes) + 1 + registered) clocks from acceptance, with one write per neuron. The selector minimizes cycles or lanes among feasible designs at the chosen pipeline setting. Timing in seconds needs a measured target clock.
- Inputs and weights use 8, 12 or 16 signed bits with F fractional bits. Scale by 2^F, round to nearest with ties toward positive infinity, then clamp. Bias uses 2^(2F). Each layer shifts its sum right by F, applies optional ReLU and saturates. Compare clipping, saturation, score RMSE, class agreement and labeled accuracy separately. These figures differ from Model's weight-only experiments.
- Uploaded data defaults to six synthetic probes. To check real samples, load a labeled CSV and select **Include CSV features**. The first 100 rows or 1,000 scores, whichever limit comes first, are used. Model parameters are always included in the project. Including CSV features embeds quantized inputs in the files. Keep sensitive exports private.
- With the synthetic demo, four direct lanes, 12 bits and F = 6, the processor takes 63 cycles. The registered variant takes 82. Each passes 500 comparisons over 100 inferences covering all three scores, class and cycles. The fixed-point model correctly labels 96 samples versus 97 for floating point. Icarus checks the reference vectors only. Hardware deployment requires supported ROM initialization and target-specific interface, resource and timing checks.

Run `node --test tests/dense.cjs` after `npm ci` for architecture selection, TFLite parity, archive integrity, Icarus execution and Yosys tests.


## Browser synthesis · v1.2 preview

In **My RTL**, load Verilog or supported SystemVerilog, select the design top and design files, exclude testbenches, and choose **Synthesize**. The synthesis top is independent of the simulation top. The default adder intentionally drops its carry. A smaller implementation can still be incorrect, so rerun the testbench after source changes.

In **ML Studio → Array lab**, choose precision and an array size. Enable the comparison checkbox to synthesize three datapaths in one run. Return to **Design search** to inspect optimized cell counts and longest paths. Set a positive cell budget to exclude unmeasured or oversized implementations. Zero disables this constraint. The same generated hardware accepts different streamed weights and is reused across layers and projected clocks. Editing a copy in My RTL creates a separate result.

### Reading the report

The pinned [YoWASP Yosys](https://github.com/YoWASP/yosys) 0.60 runtime loads on demand from this site (about 12 MiB compressed). It runs in a dedicated worker and virtual filesystem using WebAssembly, gzip DecompressionStream and Web Crypto. Use HTTPS or localhost. Closing the panel by navigating away terminates the job. Each design has a two-minute limit. Designs with large memories may exceed browser resources.

The common flow lowers processes, flattens the hierarchy, removes unused logic, checks connections and records pre-mapping operators. It maps memories and saves that state. The baseline uses techmap and opt_clean. The optimized branch adds full optimization and word-width reduction before mapping and full optimization afterward. Both branches run check, stat and ltp -noff. Changes compare those two pass sequences on the same RTL. Neither flow edits your source or proves functional equivalence.

| INT8 array | Baseline cells | Optimized cells | Flip-flop bits | Multiplier operators | Logic levels before → after |
|---|---:|---:|---:|---:|---:|
| 2×2 | 6,000 | 2,864 | 160 | 4 | 53 → 39 |
| 4×4 | 21,920 | 11,520 | 704 | 16 | 53 → 39 |
| 8×8 | 85,728 | 46,208 | 2,944 | 64 | 53 → 39 |

These are generic mapped datapaths without SoC integration, host buffers or an external controller. The longest topological path is a structural depth estimate. Counts do not establish target DSP usage, physical area, clock closure or power. Use a target library and constrained implementation for those decisions.

**Export runs** saves up to 20 recent records in the silicon.synthesis.v1 JSON format. Each contains the Yosys version, selected units, SHA-256 of the ordered input file map encoded as UTF-8 JSON, pass commands, resource counts and path excerpts. The export can seed a benchmark dataset. Internal names, paths and diagnostics may be sensitive. No automatic collection or model training takes place. Reloading clears history.

Developers can run `npm ci`, `node --test tests/synthesis.cjs` and `python studio.py dist --recorded` to reproduce the synthesis checks and package the static site.


## ML Studio · v1.1 preview

Choose **Design search** for an 18-point layer sweep. Set resource, accuracy and timing constraints, inspect the Pareto set, verify eligible RTL in a batch and open a result in Array lab. Export report captures constraints, rankings and simulation checks. The TFLite importer reads single-subgraph batch-one FP32 dense chains. Download the demo in either graph format to try the same validation CSV.

Open **ML Studio** or use `/#ml`. Explore the included classifier or open a local ONNX graph or SafeTensors weight file. Inspect the graph, MACs, FLOPs and live memory. Validate dense models against labeled CSV, compare weight precisions and rank board configurations under explicit constraints. Send a choice to PCB Studio, save a C classifier or generate a systolic tile and testbench for My RTL. The LLM calculator estimates weights and KV cache across context lengths.

The browser preview uses local deterministic calculations and Icarus WASM with no external AI service. Hardware performance is projected. [Read the evaluation guide](examples/ml/README.md) for reproducible checks, format limits, scoring and references.

## PCB Studio · v0.9

Open PCB Studio and start with a filter, temperature or moisture project. This release runs entirely in the browser, without remote inference. The following tools extend the original behavioral model.

- **Wire** assigns each installed module's digital signal to a controller GPIO. Supply and ground are shared. Choose among 17 module profiles and enter your own INR prices. Disconnected inputs, conflicting assignments, mismatched rails and excessive modeled direct loads block instrument runs and wiring exports. These preliminary rules are not electrical sign-off.
- **Instruments** runs the compiled ATmega328P reference kernel on a local [AVR8js](https://github.com/wokwi/avr8js) CPU. A host adapter supplies the decoded whole reading, VALID and RESET. Output faults are applied downstream. Inspect the sampled digital scope, ideal output voltages, modeled active current and CPU cycles for each sample. Power loss suspends the CPU. ESP32 and Pico selections use equivalent AVR slots, without native execution of those architectures. The CSV export uses Review's three-column format.
- **Optimize** compares eligible controllers at 5, 50 and 500 ms intervals. Enable alternate parts for a larger search. Choose a goal, alarm duty and response deadline. Review the proposed changes before applying. Applied profiles remap GPIOs by slot. Save project retains wiring, part choices and price edits. Export comparison includes all results.
- **Assumptions** are illustrative. Power uses nominal voltage and duty-weighted currents, assuming two active milliseconds per poll. Response is worst-case polling delay excluding sensor and processing latency. Area is summed module area without clearances. Prices exclude assembly, fabrication, shipping and taxes. Balanced scoring weights normalized power, delay, area and cost at 35%, 30%, 20% and 15%. Pareto results have no competitor as good on every metric and better on at least one. Verify part capabilities and actual measurements independently.
- **Downloads** include a KiCad module schematic with embedded symbols and named nets, plus C application code. KiCad may warn about the unregistered Silicon library. Connector numbers are logical, with no footprints. The decoded data path is a host interface outside the schematic. Supply the sensor adapter and, for Pico/ESP32, platform I/O and timer functions before linking firmware. No manufacturing or physical hardware validation is implied.

Developer checks use Node 20.19+ and Python 3.10+. Run `npm ci --ignore-scripts`, then `node --test tests/{board,inspect,rtl,electronics}.cjs` in Bash. The optional toolchain checks use KiCad CLI, GCC and AVR GCC. The tracked CPU image was built with AVR GCC 14.2 and avr-libc. Regenerate with `python firmware/build.py` after editing the kernel. The static packaging command below includes the local emulator and its MIT license.

## Original PCB Studio workflow · v0.8

Choose **PCB Studio** or open the studio with the `#pcb` fragment. Everything runs in your browser without an external AI service. Try “Water purifier alarm after 20 L with Arduino Uno, LED and buzzer”.

- **Design** uses a local rule-based parser for filter usage, temperature and soil moisture alarms. Specify whole litres, °C or %. Inspect the generated threshold and components before use. Operate shares a behavioral model across controller profiles. Unrecognized requirements such as a budget or wireless connectivity are ignored. Drag blocks to move them, toggle components and restore missing required blocks.
- **Operate** changes sensor readings. For flow, one second represents one minute at the chosen rate. Changing tabs within the studio pauses flow. Service reset clears accumulated litres. The buzzer is visual only.
- **Faults** activates one fault at a time. Return to normal operation to clear the fault. Power loss freezes the stored flow count. Sensor loss requests an alarm.
- **Review** checks model behavior, compares changes against a session baseline and exports a Markdown report. For normal-operation observations, import a CSV with the header `reading,led,buzzer` followed by up to 1,000 numeric readings and 0/1 output states. For example, `20,1,0` represents an active LED and silent buzzer at 20 units.
- **Simulate RTL** runs generated SystemVerilog through Icarus WebAssembly, comparing output logic against model-generated expectations at threshold boundaries under different faults. **Save SystemVerilog** exports the logic and bench together. Use top module `tb` in My RTL. This checks consistency between two implementations of the same specification. The flow reading is supplied externally.
- **Save project** downloads board settings and positions as JSON. Use **Open project** to reload. Measurements, simulated state and revision baselines are session only.

The original behavioral model excludes physical pin mapping, firmware emulation, electrical simulation, PCB routing and manufacturing export. A filter service reminder cannot establish water safety. Run `node --test tests/board.cjs tests/inspect.cjs tests/rtl.cjs` for the browser engine regressions.

## Local design analysis · v0.7

In **My RTL**, start with the included adder and choose **Run & verify**, **Find repairs**, then review a passing edit. Alternatively, upload just examples/counter/counter.sv and choose **Generate testbench → Counter → Generate & run**.

- **Generate testbench** creates editable SystemVerilog from simple literal-width input/output ports up to 64 bits each. Choose unsigned two-input arithmetic or logic, or a rising-edge up counter. Confirm the displayed contract, especially output order, reset polarity and enable. Only the first output is checked. Small combinational designs use every input combination up to eight total input bits. Larger designs use 64 vectors. Stimulus only prints observations.
- **Architecture** maps the selected top and its instantiated modules. Click a node to see port bindings, assignments and source. Static parsing supports common ANSI and legacy declarations and simple named, positional and wildcard connections. Macros, generate elaboration, interfaces and complex expressions can be missed. Display limits are 16 levels and 128 nodes.
- **Failure tracing** follows the first failed CHECK signal through assignments and ports. These are potential dependencies, not proof of causality. Use the signal name as the CHECK label.
- **Find repairs** explores up to 16 single edits to modules beneath the selected testbench. The local bitwise classifier in training/ranker.json prioritizes substitutions using features of incorrect values. Rebuild the weights with Python, NumPy and training/train.py. Other trials use structural heuristics. No model service or external AI key is used. Candidates must pass with matching CHECK counts, cycle, time, signal and expected values. Apply explicitly, rerun and optionally undo. Always review the patch and use independent tests.
- **Test the bench** injects temporary changes into a passing design and reports detected, surviving and inconclusive trials. Survivors can represent equivalent logic or a gap in the bench. Each trial has a three-second deadline and new trials stop after 30 seconds. Results are sampled, not a coverage guarantee. Save the report for trial details.

Run `node --test tests/rtl.cjs tests/inspect.cjs` after installing the pinned dependency for development. The hosted version needs no installation.

## Browser simulation · v0.6

Open **My RTL** on the hosted preview. No installation, cloud simulation service, API key or paid license is needed. The browser runs Icarus Verilog 12 in a WebAssembly worker. Source files and results stay in the tab. Download edits before refreshing.

1. Upload a design and its self-checking bench together, or drag them into the workspace. The first upload replaces the adder example. Later uploads add files. Compile order follows selection order. Include headers by basename. Use up to 32 flat UTF-8 files (1 MiB total) with lowercase .v, .sv, .vh, .svh, .mem, .hex or .dat extensions.
2. Confirm the top module. Use **Compile** for syntax and elaboration, or **Run & verify** with a testbench. Execution has an eight-second deadline. Finish clocked simulations with `$finish`. Use modest traces and logs to avoid exhausting browser memory.
3. Use `$fatal` or `$error` on failures. A standalone PASS line is a bench-reported success. For individual comparisons, print `$display("CHECK %0d %0d sum %0d %0d", i, $time, expected, sum);`. Unknown values fail. Without recognized markers a successful simulation is unchecked. Passing only covers checks that ran.
4. Select a diagnostic to jump to the source line. Edit and rerun. Auto VCD inserts a temporary dump block for a recognized top when no dumps are detected. Alternatively provide your own VCD commands. Filter for up to 32 of the first 256 unique signals. The viewer skips traces larger than 6 MB or 200,000 tracked changes. Save the VCD or JSON report for more detail.

Icarus implements a subset of SystemVerilog in 2012 mode. Full UVM and SVA are unsupported. Formal, synthesis and timing pages use recorded examples. The optional Linux editor supports additional native analysis.

### Rebuild the static site

For maintainers with Node 20+ and Python 3.10+, run `npm ci --ignore-scripts`, `node --test tests/rtl.cjs` and `python3 studio.py /tmp/silicon-demo --recorded`. Serve that directory over HTTP with support for module workers and WebAssembly. The recorded flag reuses the six sample reports. My RTL always executes fresh runs. The local /studio route also uses the npm dependency for My RTL.

The site includes the unmodified [iverilog-wasm distribution](https://github.com/aimarket/iverilog-wasm) under GPL-2.0-or-later, including its COPYING, NOTICE and build files. [Icarus source v12_0](https://github.com/steveicarus/iverilog/tree/v12_0).

![Silicon AI debugging an inverted counter enable](docs/workbench.png)

## Live ALU lab and replay · v0.5

In **Studio → ALU lab**, edit a four-operation unsigned ALU in the browser. Each sweep checks every operand pair for ADD, SUB, XOR and AND at 4, 6 or 8 bits. The live model accepts a, b, parentheses and the operators ~, +, -, &, ^ and | with Verilog precedence. It wraps outputs to the selected width and supports only binary values. No expressions are uploaded or evaluated as JavaScript. The other six designs use recorded simulator output.

Start with the seeded OR-for-XOR error, inspect the 16×16 failure map and click **Use reference & retest**. Each square aggregates a range of operand pairs. The report stores up to 32 examples per operation and full error counts. **Export SystemVerilog** saves the edited circuit plus an optional self-checking bench. Run it from the download directory with Icarus:

```sh
iverilog -g2012 -DTEST -s tb -o lab.out alu.sv
vvp lab.out
```

The RTL debugger now reuses the waveform drawing during playback, offers ¼× through 2× speeds, and marks failed timestamps. Click **Next error** to jump. With focus outside controls, press Space to play or pause, left/right to move across checks or Shift with either arrow to jump between failures.

The local regression runner preserves result order and uses up to three independent simulator processes by default. Set SILICON_WORKERS=1 on memory-constrained systems or choose up to four workers. Run `node tests/logic.cjs` to cross-check nine exports with Icarus in addition to the Python suite.

## Design studio

Open **Studio** from the local editor to explore six designs. No additional software is needed to view the recorded runs. Drag the waveform cursor, replay the trace, select a check, apply the recorded fix, inspect the formal verdict and compare ABC mappings. **State machine** switches to the four-state transfer controller. Its highlighted node is the simulated register value and the arrows describe the intended transitions. Export report saves the current snapshot. Preview edits are temporary.

For live analysis install Yosys with ABC (tested with Yosys 0.52). In the local editor choose **Hardware**, set the design top, and run **Synthesize**. The design files exclude the selected testbench. The optional Ollama button sends measured values and RTL to the configured local model for experiments. Advice is never executed. The studio's mapping selector compares measured runs with a deterministic objective.

- **Area and timing.** ABC fast and standard map the same generic netlist. Area uses illustrative NAND2 equivalents. The timing view accumulates fixed nominal delays through the longest combinational gate chain to a port or sequential input. The period slider changes model slack. See hardware.py for the cost table. This excludes wiring, loads, setup/hold, clock trees, clock-to-Q, false paths and PVT. Do not use these numbers as silicon area or sign-off timing.
- **Bounded formal comparison.** Select independent reference RTL with matching top and ports in the Hardware panel. The Yosys SAT miter compares outputs with zero initial registers and shared unconstrained inputs for 1–12 steps. Restrict this to compatible single-clock designs. Preview references contain the reviewed one-line edits defined in studio.py. A match against these references is a consistency check, not independent proof of design intent. The repaired RV32 simulation passes, but the recorded three-step solver run was inconclusive.
- **Reproducibility.** The samples directory holds recorded data. Run `python3 studio.py /tmp/silicon-demo` to generate a standalone static directory with fresh results. Serve it over HTTP. Long SAT or synthesis jobs may exceed the local time budget. The static demo does not execute arbitrary RTL or contact Ollama.

## Run on Ubuntu

Install Git, Python 3.10+ and Icarus Verilog (tested with 12.0).

```sh
sudo apt update
sudo apt install -y git python3 iverilog
git clone https://github.com/sudhanshu-mishr/silicon.git
cd silicon
python3 silicon.py
```

Open http://127.0.0.1:8765 if a browser doesn't launch. Use `python3 silicon.py --no-browser` on a headless machine. Set PORT to change the port. Stop with Ctrl+C.

**Only run trusted HDL.** The server listens on loopback. Simulations use temporary directories and timeouts. The core Icarus runner also sets resource limits. Code executes with your user's filesystem permissions. This is not a sandbox. Do not expose the server to a network or use it for untrusted uploads.

## Multi-module debugging and regressions · v0.3

1. Select **pipeline → Debug RTL**. The first failed result is downstream of a register in a different file. With the lab packages installed, the diagnosis follows core.result back to core.execute.value. The execute stage advances during stalls and freezes when it should advance.
2. Choose **Test on more seeds → Run suite**. The four default seeds each generate 32 cycles with two output checks per cycle. Compare the current and proposed designs on identical stimuli without changing your files. The original bench is replaced only in temporary copies.
3. Download the JSON report for the source hash, proposed edit, specification, per-seed results, and first mismatches. **Apply & rerun** still runs your original bench. Use **Verify → Regressions** to test your current design separately.

The suite needs a reference specification, available for pipeline, counter and ALU. For imports, first edit the JSON under Test generator. A project can use 1–12 distinct seeds. Fixed stimulus can cause different seeds to produce identical tests, so the suite reports distinct completed baseline traces. Failures are grouped by first failing signal. A missing, extra or changed check signature is an error. Input coverage counts bits observed at both logic levels on completed baseline runs. It does not establish branch coverage or functional correctness.

For a trusted flat project directory with spec.json and tb.sv, run the same checks from the command line. The seeded pipeline has a deliberate fault, so the first command exits 1. The second returns 0 if the candidate passes every generated run. Neither command applies changes.

```sh
python3 regression.py examples/pipeline --seeds 1 7 42 99
python3 regression.py examples/pipeline --compare > comparison.json
```

## Verification lab · v0.2

Use Python 3.12 for the pinned lab packages and Verilator 5 with timing support. The original Icarus workflow still runs without Python packages. Tested on Linux with Icarus 12.0, Verilator 5.032, cocotb 1.9.2 and pyslang 8.1.0. In the repository, install the full lab once.

```sh
sudo apt install -y build-essential python3-venv iverilog verilator
python3.12 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python silicon.py
```

If your distro uses a newer default Python and you have uv, substitute `uv venv --python 3.12 --seed .venv` for the venv command. Check `verilator --version` if the distro's package is older than 5. No GPU or AI key is required. After setup the app and its tests run offline.

### Reproduce an assertion failure

1. Select **alu**, reset the example, then choose **Verify → Test generator**. Its editable [spec](examples/alu/spec.json) defines independent expected outputs. Choose **Run cocotb** to see a failure for 3 XOR 3. This runs a Python test through Icarus on the DUT, excluding the selected bench.
2. Choose **Generate bench + SVA**. Download the generated file or replace the selected testbench in the browser and debug. The replacement overwrites that browser copy, so download any custom bench first. On the broken RTL, **Verify → Run Verilator** builds and runs the generated concurrent SystemVerilog assertions with --timing and --assert. Expect an assertion failure. The first C++ build may take a minute.
3. Apply the repair, then repeat both verification runs. **Lint** checks the current project with Verilator. A successful tool exit alone doesn't guarantee coverage or even that a custom bench has assertions. Inspect the log.
4. Try **counter** for a clocked example. **Signal graph** uses Slang to elaborate the DUT files. Pick a signal, then follow its drivers or loads across assignments, controls, events and module ports. The graph is a conservative signal-level view. It does not resolve individual bits, all language constructs or dynamic causality.

### Specification format

The generator accepts JSON, not free-form text. See [clocked example](examples/counter/spec.json). Use unsigned 1–64 bit inputs and outputs, a separate optional rising-edge clock name, and reference expressions using input names, integer constants, +, -, &, |, ^, comparisons and Python-style conditional expressions. Previous expected outputs are available as state for clocked designs and start at zero. Each output wraps to its width. Explicit stimulus rows override generated inputs. Remaining samples use a deterministic seed. Include reset in your first row for clocked designs. The model covers a single edge per sample with no hidden state. Use custom benches for FIFOs and processors. Limits are 32 data ports and 256 samples, subject to the overall request limit. The generated SVA checks output equality on a sample strobe after settling. Icarus uses immediate assertions and CHECK rows.

### Processor debugging

Choose **rv32 → Debug RTL → Verify → RV32 trace**. At PC 0x08, the seeded SUB fault writes 13 instead of 5 to x3. A dependent ADD and BEQ diverge afterward. Repair and rerun to check 24 comparisons over eight steps. The educational single-cycle subset covers ADDI, ADD, SUB, AND, OR, XOR and BEQ. It has no memory subsystem, stalls, traps or ISA compliance suite. To annotate other testbenches emit `RETIRE <cycle> <8-digit-hex-pc> <8-digit-hex-instruction>` and same-cycle CHECK rows. The label is the testbench's cycle tag.

### Training and evaluation

[SiliconBench notebook](training/SiliconBench.ipynb) runs locally or as an imported Kaggle notebook. Run all cells on CPU. Optionally set use_gpu to True in a compatible CuPy GPU session within free quota. If network is disabled attach operator_faults.jsonl and training/faults.jsonl.gz as inputs. Otherwise the notebook fetches and verifies the two public files. Download ranker.json into training/ and restart the app. The repository already includes CPU-trained weights.

```sh
.venv/bin/python training/generate.py
.venv/bin/python training/train.py
FULL_TESTS=1 .venv/bin/python -m unittest discover -s tests -v
```

The [compressed corpus](training/faults.jsonl.gz) has 10,000 seeded synthetic operator cases of 16 input pairs each. The Icarus batch evaluates five operators. Python independently checks the 16-bit answers and masks them to widths 8–16. Each JSON line stores seed, width, faulty and target operator, and expected/actual pairs. Reconstruct operands with training/generate.py. The cases share one template and are not independent RTL projects.

Three logistic classifiers start on the bitwise subset of the original 104 cases, then fine-tune on widths 8–14. For a known faulty bitwise operator, the two-choice classifier selected the target in 1,578 of 1,662 held-out cases at widths 15–16. Arithmetic substitutions have one alternative and are excluded. This evaluates operator selection only. It does not measure localization, complete repair or real-world accuracy. The model prioritizes simulation attempts and never bypasses the checks.

## First session

1. On first visit the counter demo runs Debug RTL automatically. At 26 ns, cycle 2, count is 0 instead of 1. Click anywhere on the waveform to inspect values. Open Checks for each comparison.
2. Inspect the proposed change to the enable condition. **Apply & rerun** updates your browser copy. Expect 16/16 passing comparisons. Undo or reset to reproduce.
3. Choose **fifo** or **alu** and click **Debug RTL**. The FIFO drops the fourth write. The ALU uses OR for XOR. Their supplied testbenches have 48 and 20 checks respectively.
4. Use the download icon to save a source file. Export report includes source code, log, checks and waveform data. Treat reports as private. The last 12 run summaries per project and browser edits persist in local storage. Clear site data to remove them. Reloading clears the current result and undo.

## Try your design

Use the folder icon to select all flat .v and .sv files together (up to 32 files, request under 1 MB). Set the top module and select the testbench to exclude from mutation. Keep verification logic in that one file. **Run** compiles with Icarus -g2012 and shows the console. SystemVerilog support depends on Icarus. No UVM, vendor libraries, nested include trees, or custom compile flags in this release.

For trace display, use a 1 ns testbench time unit and dump top-level signals. The viewer reads up to 40 top-level signals and 20,000 events. Use a short simulation window.

```verilog
$dumpfile("trace.vcd");
$dumpvars(0, tb);
```

For automated comparison, print one line per sample using decimal integers. Sample after outputs settle. Keep expected values independent of DUT outputs.

```verilog
$display("CHECK %0d %0d count %0d %0d", i, $time, expected, count);
```

Fields are cycle, time in ns, signal, expected, actual. Unknown values fail. Without CHECK lines the run is unchecked. See [counter testbench](examples/counter/tb.sv).

Generate an alternative combinational testbench from unsigned vectors (1–64 bits) with:

```sh
python3 vectors.py examples/alu/vectors.json > /tmp/tb.sv
```

Import /tmp/tb.sv and examples/alu/alu.sv together. Adapt the JSON to your own module, widths and known answers.

## How diagnosis works

The engine tries condition, boundary and operator edits. When Slang resolves the first failing signal, it prioritizes upstream assignments and controls, then falls back to source order. A five-nearest-neighbor baseline and the fine-tuned classifiers order alternative operator replacements within a line using the expected/actual error patterns. The baseline’s 104 synthetic examples cover eight operator substitutions and thirteen input seeds in a single combinational template. This is a narrow heuristic, with no claimed industrial accuracy.

Search stops at the first passing candidate, 64 trials or a 12-second search budget checked between trials. A candidate must reproduce the original cycle, time, signal and expected values for every check. The first mismatch is an observation, not necessarily the root cause. A patch may overfit the stimulus. Review the diff and test independent cases before adoption. There is no formal proof or sign-off.

### Optional local AI assistant

With Ollama installed and running locally:

```sh
ollama pull qwen2.5-coder:1.5b
python3 silicon.py
```

Or reuse a locally installed model with `SILICON_MODEL=gemma3:4b python3 silicon.py`. Choose **Ask AI** to send a question and up to 14,000 characters of context to the local Ollama endpoint. Use a local model with cloud features disabled for private designs. Initial model download requires internet and disk space. Answers are advisory and never executed. The simulator and repair search run independently of Ollama.

## Development

```sh
python3 -m unittest discover -s tests -v
python3 siliconbench.py
```

SiliconBench regenerates operator_faults.jsonl from paired correct and mutated simulations. Each row records the seed, operators and twenty decimal expected/actual pairs. Don't use this training set as a held-out test. The six included demos are smoke tests.

The Python standard library serves a static HTML/CSS/JavaScript client. engine.py runs Icarus and reads VCD, ranker.py scores substitutions, and silicon.py serves the UI and local model adapter. No telemetry or remote assets.

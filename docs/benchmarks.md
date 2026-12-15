# Silicon RTL benchmark 3.3

## Reproducible scope

A full run has nine reference workloads from four repositories, four historical revisions and four injected faults per workload. The default seed 33 executed 4,836 observations across 49 simulations. Native Icarus and the Node WebAssembly build returned identical output vectors for each variant on that seed. Browser replay independently returned 9/9 passing references, 4/4 historical detections and 36/36 mutation detections. These figures are test sensitivity on a curated suite. They do not measure an AI model, field failure rates or generalization to unseen designs. The same FIFO appears twice with distinct revisions and configurations. Do not count workloads or random seeds as independent projects.

| Workload | Contract | Source |
|---|---|---|
| Frame length | Byte count on accepted beats with stalls and consecutive frame endings | [Historical fix](https://github.com/alexforencich/verilog-axis/commit/0b2066abe3d8983a120cb8afe598c2710f2e5be6) |
| Stream adapter | Equal-width bypass, disabled input TKEEP, enabled output TKEEP | [Historical fix](https://github.com/alexforencich/verilog-axis/commit/c1c3dc0b66e98a186878b32a4d65cdcd00eaa358) |
| Bad frame filter | Two user bits with a one-bit mask, good/bad status | [Historical fix](https://github.com/alexforencich/verilog-axis/commit/ccc15324a6aea80d6790a0f4f4bc125e8d5bfa9c) |
| FIFO backpressure | Output stability, pause acknowledgement and resume | [Historical fix](https://github.com/alexforencich/verilog-axis/commit/e493c6cdb4fd20939b7b9a613e9ab6fd7395ada2) |
| AXI-Lite RAM | Four byte strobes, accepted writes, readback and responses | [verilog-axi](https://github.com/alexforencich/verilog-axi) |
| Arbiter | Four-port round-robin grant, valid bit and index | [verilog-axis](https://github.com/alexforencich/verilog-axis) |
| CRC-32 | Serial reflected polynomial oracle and 123456789 check vector | [verilog-lfsr](https://github.com/alexforencich/verilog-lfsr) |
| Priority encoder | 256 input patterns, with index and one-hot ignored for idle | [verilog-axis](https://github.com/alexforencich/verilog-axis) |
| SimpleUART | 8N1 transmitter, default divider, 64 frames | [PicoRV32](https://github.com/YosysHQ/picorv32) |

Historical pairs contain the affected file at the upstream commit and its first parent. Source headers and permission notices are retained in web/benchmarks.json and the ZIP. Rebuild with `python training/benchmark.py /path/to/clones` using full local Git checkouts named verilog-axis, verilog-axi and verilog-lfsr. SimpleUART is the existing training/simpleuart.v pinned by Git blob hash. Mutation IDs M1–M4 edit one unique source location per run. Directed and pseudorandom checks use the same inputs across variants. Priority encoding is exhaustive at eight bits. Seeds do not constitute a hidden test split.

The reference must pass before other results count. A faulty variant must execute its complete trace, report a mismatch and exit with the expected failure status. Unknown outputs fail exact comparisons. Compile errors, timeouts, incomplete output and broken references are reported separately and cannot earn a detection. Partial runs display the counts attempted. Check numbers are zero-based observations, sometimes several per transaction. The first mismatch indicates where the test observed a difference. It does not establish the causal source line. This suite exercises specific function and cycle contracts, without formal equivalence or timing signoff.

## My regression

Load the example or select trusted Verilog/SystemVerilog files, headers and data files in one flat namespace. The browser runs one isolated simulation per module named tb or tb_name. Each bench should print lines with whitespace-separated cycle, time, signal, expected and observed values, then an exact final check count.

```verilog
$display("CHECK %0d %0t sum %0h %0h", i, $time, expected, sum);
$display("COMPLETE 1");
$finish;
```

Use matching numeric formats and bare values without 0x prefixes. Unknown bits fail. The user's own bench supplies the oracle and count. Output cannot establish correctness against a malicious or incomplete bench. Maximum 32 files, 1 MiB total, 16 tops. Browser results are temporary. Save reports before leaving. Source replacement in the built-in candidate editor is limited to a single compatible main module with the supplied dependencies.

## CI and reproducibility

After npm ci with Node 22 or newer, run from the repository root. Each destination must be new.

```sh
node training/run-benchmark.cjs results-33 33
node training/run-benchmark.cjs results-local --files design.v tb.sv
node --test tests/benchmark.cjs
```

The runner emits summary.json with SHA-256 fingerprints and junit.xml for CI. Built-in runs also emit evidence.zip. A detected historical or injected fault is an expected result. A surviving fault, wrong reference, failing custom bench or simulation error yields exit 1. Setup errors yield exit 2. With native iverilog and vvp on PATH, the test suite additionally checks every default-seed trace against the WebAssembly simulator. Both builds share the Icarus engine. Native agreement checks portability and is not an independent simulator proof.

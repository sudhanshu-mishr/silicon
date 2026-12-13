# Silicon AI · Local RTL workbench

Run a Verilog testbench, inspect its first reported mismatch and try a one-line repair in a temporary copy. This Linux alpha runs on a CPU. No account, API key, paid EDA license, build step or subscription is needed.

![Silicon AI debugging an inverted counter enable](docs/workbench.png)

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

**Only run trusted HDL.** The server listens on loopback. Each simulation gets a temporary directory, time and resource limits, but executes with your user's filesystem permissions. This is not a sandbox. Do not expose the server to a network or use it for untrusted uploads.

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

The engine tries small condition, boundary and operator edits in source order. A five-nearest-neighbor ranker orders alternative operator replacements within a line using the expected/actual error patterns. Its 104 synthetic examples cover eight operator substitutions and thirteen input seeds in a single combinational template. This is a narrow heuristic, with no claimed industrial accuracy.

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

SiliconBench regenerates operator_faults.jsonl from paired correct and mutated simulations. Each row records the seed, operators and twenty decimal expected/actual pairs. Don't use this training set as a held-out test. The three included demos are smoke tests.

The Python standard library serves a static HTML/CSS/JavaScript client. engine.py runs Icarus and reads VCD, ranker.py scores substitutions, and silicon.py serves the UI and local model adapter. No telemetry or remote assets.

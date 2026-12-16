# RTL Intelligence v3.6

Start with **Two-fault datapath → Diagnose & repair**. Two benches report 62 failures out of 64. Changing subtraction to addition and OR to XOR together passes all 64. Under **Formal equivalence**, select **Check original** to see a counterexample and **Check repair** to prove the combinational result. The review ZIP includes completed proof results.

## What the engine measures

- A 16-unit neural layer adjusts graph scores from assignment features and 15 summary statistics of the expected and observed output traces. These include eight error windows, transitions, bit direction and first mismatch position. The model uses output checks in bench order. It does not read internal VCD nets. Use matching hexadecimal formatting up to 32 bits. Unsupported values fall back to the graph ranker.
- The trainer freezes the v3.5 graph model, fits on 1,073 usable injections and selects a checkpoint by validation top-one and top-five accuracy. The four historical cases stay separate from training. See the [original testbench and data specification](diagnosis.md).
- Up to 24 single edits run first. The engine orders eligible pairs of distinct lines by combined remaining mismatch counts and tests up to 12. A pair must pass every original check. The first passing candidate wins.
- **Remember regressions** stores embeddings and edit rules for single edits that increased mismatch counts. Similar proposals receive a penalty and remain eligible. **Remember this repair** independently approves successful changes. The nearest approved example per rule affects future ranking on this browser. **Forget all** clears both. No weights are retrained on user projects.
- Formal checks use local Yosys SAT against bundled or uploaded reference RTL. Exclude benches from reference files and match top and ports. Combinational proofs cover binary inputs. Supported positive-edge sequential logic uses eight steps from zero state, reset asserted at step one only and comparison beginning at step two. Asynchronous resets, unsupported cells, errors or timeouts can leave a result inconclusive.

## Project-disjoint tests

| Held-out cases | First line v3.5 → v3.6 | Top five v3.6 | Passed both traces | Exact source restored |
| --- | --- | --- | --- | --- |
| Atlas wrappers | 200 → 200 of 214 | 210 | 210 | 210 |
| Operator substitutions | 14 → 16 of 52 | 38 | 40 | 39 |

The operator gain is two cases. Overall simulation passes stayed at 250 of 266 and exact restorations fell from 250 to 249. The alternate edit on `tt_um_maheredia` changed line 41 instead of line 31. It matched four more seeds but uses asynchronous logic outside the solver's supported subset. Source-divergent synthetic candidates are excluded from positive memory. Success on injected faults does not establish general engineering accuracy.

## Historical AXI Stream failures

Select **Historical AXI bugs** to reproduce four pinned failures from the benchmark collection with seeds 36 and 417. Blind search solved zero of four. The independent replay checked each known upstream fix and greedily removed patch hunks, retaining a removal only when both benches still passed. A retained range is a diff hunk including context. Removal order and coverage matter.

| Case | Original mismatches | Passing upstream fix | Retained hunk starts |
| --- | --- | --- | --- |
| Frame length | 22/192 | Yes | 73, 81 |
| Stream adapter | 38/128 | Yes | 124 |
| Mask | 23/96 | Yes | 208 |
| Pause | 48/96 | Yes | 518 |

## Reproduce

With repository dependencies installed, run the following commands from the project root. The first regenerates the waveform checkpoint.

```sh
node training/wave.cjs
node training/evaluate-diagnosis.cjs
node --test tests/diagnosis.cjs tests/wave.cjs
```

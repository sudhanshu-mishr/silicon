# RTL Intelligence v3.7

Open **RTL Intelligence → Counterexample lab → Diagnose & repair**. The testbench checks only the input pair (1, 1). Both OR and AND satisfy it. The first edit replaces XOR with OR. SAT finds an input where OR disagrees with the AND specification. The worker replays the witness in Icarus against both versions, adds a self-checking bench and tries another edit. AND passes the strengthened suite and the binary equivalence proof. Download the review ZIP to inspect the generated bench in both folders.

## Use your own design

Choose **Upload files** or **My RTL workspace** and supply a design and deterministic [CHECK benches](diagnosis.md). Select the design top. For automatic proof, expand **Optional automatic proof and counterexample search** and select matching reference RTL with the same module name and ports, excluding testbenches. Choose the synchronous reset signal and polarity if applicable.

- Without a reference, the engine tests a limited set of structural and historical proposals followed by the existing ranked search. It reports simulation evidence.
- With a reference, the worker requires successful equivalence checking before accepting a proposal. If the initial bench passes but equivalence fails, the generated witness can start a new diagnosis. Up to six solver verdicts are collected per run. Unsupported cells, timeouts and missing replay evidence can prevent a repair.
- Supported combinational circuits use all binary inputs. The sequential proof uses eight steps, zero initial state, synchronous reset asserted only on the first step and comparison starting on the second. It cannot establish unbounded equivalence. Asynchronous reset and complex memories can be unsupported.
- Use VCD ticks for the CHECK time field. The rerun shows nearby checks, recently changed registers and static dependencies. Matching uses signal names, so repeated names, aliases, optimized signals or different time units may mislead. The viewer extracts simple case branches with nearby guards. It cannot reconstruct arbitrary SystemVerilog control flow. Try **Sequential controller**.
- **Learned bus repair** retrieves a logical-to-bitwise operator change from a pinned CV32E40P commit. Token context and commit support influence up to 14 structural and historical proposals. This uses the 44 existing edit records and the v3.6 model weights. Source-specific AXI trials exclude edit records from that repository. Local feedback remains opt-in for graph edits.
- The Atlas and injected operator suites keep the v3.6 search policy. They do not measure the new structural rules. No external AI requests, accounts for inference or local installation are required.

## Historical AXI development results

These four previously inspected regressions guided the structural rules. They measure development coverage. A separate unseen corpus is needed to assess generalization. Candidate search can run without the upstream source and diff, as asserted in `tests/temporal.cjs`. The separate upstream replay checks known revisions afterward.

| Case | Original mismatches | Candidate checks passed | Additional coverage |
| --- | ---: | ---: | --- |
| Frame length | 22/192 | 384/384 | New back-to-back and stalled sequences |
| Stream adapter | 38/128 | 256/256 | Input byte enable both on and off |
| Bad frame filter | 23/96 | 192/192 | Single-bit masks 01 and 10 tested separately |
| FIFO backpressure | 48/96 | 192/192 | Stalls extended to 19 cycles |

Each case uses original seeds 36 and 417 and added seeds 7103 and 9137. The additional benches use the same behavioral specification. Changes are local expressions. The adapter proof compares the upstream and proposed 8-bit bypass implementations on ready, valid, data, keep and last across all four enable combinations. Other sidebands and width conversion are outside the proof. The frame, filter and pause results cover simulation only. The mask rule compares all selected bits, so wider masks may behave differently from upstream. Review any proposed patch before integration.

Run `node --test tests/temporal.cjs` to reproduce the proof, witness, state, transfer and historical tests using the repository's WASM dependencies.

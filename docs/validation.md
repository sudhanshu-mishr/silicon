# Validation lab · v3.8

Open `#validate` in the browser. The lab runs Icarus and Yosys in local workers. No cloud inference, login to an AI provider or local tool installation is required. Uploaded designs stay in the browser. The bench loads packaged data from the site.

## Historical regression protocol

The frozen v3.7 solver receives the parent module, any required header, four short checks, existing weights and the existing repair history. Personal memory is disabled. Neither the upstream solution nor the expanded bench is passed to the solver. This is an evaluation convention. All sources are downloadable, so future releases should reserve new cases before tuning.

A reproduced case requires a failing parent and a passing upstream revision with matching expected checks. The expanded count includes the short inputs. A proposed patch must independently pass the expanded suite with the same expected checks. Passing these finite tests would still leave untested behavior.

| Module | Initial failures | Expanded failures | Source order | Signal distance | v3.7 rank | Trials |
| --- | --- | --- | --- | --- | --- | --- |
| [SERV immediate](https://github.com/olofk/serv/commit/b10a87149963090e365e349d8ffa7a7af3fa2d56) | 2/4 | 2/8 | 6 | 2 | 1 | 34 |
| [SERV write gating](https://github.com/olofk/serv/commit/0c601f0872e24b263b1a84df3b8d39ac0134d6c7) | 1/4 | 31/128 | 19 | 2 | 6 | 36 |
| [UART transmit](https://github.com/alexforencich/verilog-uart/commit/db0017a22c57731d69a4a2844bc1e4f3f36abd10) | 3/4 | 240/256 | 22 | 24 | 13 | 26 |
| UART receive, same revision | 3/4 | 240/256 | 31 | 6 | 4 | 29 |

No repair passed. The first two cases come from a repository absent by name from the recorded training data. The two UART cases share a single bit-order change, and this project appears in the earlier structure corpus. Never count these as four independent unseen projects. This small, manually selected module benchmark cannot establish industrial reliability.

Rank is one-based within distinct lines of the affected file, using the first nonempty parent line removed or replaced by the upstream diff that appears in the ranking. A changed line can include incidental edits. Source order and ascending graph distance use the graph for the first failing output. The engine uses its returned shortlist. Missing ranks are unranked. Times include solver search and simulation and depend on the device. There is no commercial tool comparison.

**Export evidence** saves sources, benches, revision IDs, licenses and measured results. To regenerate with full local Git histories run `python training/validation.py /path/to/serv /path/to/verilog-uart` from the repository root. Run `node --test tests/validation.cjs` after `npm ci` for development.

## RISC-V pipeline

The four-stage timing model shares instruction semantics with the sequential reference. Use **Run CPU + extra tests** for a separate Verilog implementation of execution. The assembler is shared. Fault injection affects the timing model only. The CPU starts with zeroed registers and RAM. Use word-aligned addresses 0–1020, terminate with ebreak within 512 retirements and stay within the 128-word ROM. This is a teaching subset of RV32I.

Imported traces are JSON arrays of unsigned numbers such as `[{"pc":0,"rd":1,"value":12,"next":4},{"pc":4,"rd":0,"value":0,"next":8}]` for `addi x1,x0,12` followed by `ebreak`. Use zero for absent register writes, include address on loads and stores and store data in the store field on writes. Export includes complete examples.

Coverage counts ten model scenarios. A greedy selector chooses directed programs covering the most missing scenarios from a fixed pool. The default program hits six, with two additions reaching ten. This measures selected hazards and control behavior only. RTL code coverage and complete ISA compliance remain unmeasured.

## Clock crossings

Yosys flattens the selected top. The checker follows register D inputs through combinational cells to other register outputs and compares clock nets and edges. Each register pair appears once. Width is the larger endpoint register width. A two-stage candidate requires a scalar first stage feeding only one same-edge second register D input. Confirm clock constraints, reset behavior, bus protocols, fanout, synchronizer placement and MTBF separately. Primary inputs, asynchronous control pins, memory internals and black boxes are outside this screen. An empty result cannot certify CDC safety.

# Failure Atlas v3.4

## What the numbers mean

Open **Failure Atlas** or `#atlas`. The first project shows how a change in a Hamming encoder affects top-level pins. Select an edit, drag the cursor and use **Next mismatch**. **Replay both revisions** compiles and runs the reference and the edited HDL with the browser build of Icarus. **Case ZIP** includes both sources, expected traces, a simulation bench, upstream revision, license and reproduction instructions. **Source dataset** includes the full decoded corpus.

| Population | Unit | Evidence |
|---|---|---|
| 118 open projects | One upstream repository per owner | Pinned sources and distinct original traces |
| 1,211 injected mutations | One source change producing a distinct trace within a project | Complete 384-cycle paired traces |
| 261,761 differing cycles | One observed word mismatch per mutation and cycle | Input bytes, reset, output words and XOR |
| 764 nested edits | An edited module below the top in 84 projects | Source line, module name, elaborated instance path and multiplicity |
| 100,000 synthetic cases | 25,000 pipeline parameter sets with four injection locations each | 4,000,000 simulated eight-bit output words including clean controls |
| Historical evidence | Four parent/fix pairs and 44 mined token edits | Only the four replayable pairs have behavioral checks |

The historical pairs reproduce four previously selected verilog-axis regressions from the [v3.3 benchmark](benchmarks.md). The 44 edit candidates come from the existing training/history.py mining pass. They may overlap the four pairs. A fix-labelled commit alone is insufficient to confirm a defect.

## Project traces

Sources come from the [Tiny Tapeout project index](https://github.com/TinyTapeout/tinytapeout-index/tree/29e08c1495a4a639cf6f51b110dab39d3519cfa5), shuttles tt04 through tt09. web/failure-data.json lists the upstream repositories, revisions, partitions and source hashes. Original source text, notices in source files, and a common Apache 2.0 license are retained in the packed release. The license applies to upstream designs. Their authors retain their rights. Injected revisions are experimental derivatives created by Silicon AI. They do not represent mistakes made by those authors or defects observed on fabricated chips.

The generator reads the HDL file list from info.yaml and looks for single-line assignments. It inverts an expression, toggles its low bit, shifts it left or forces zero. It prefers child module edits and keeps up to 12 distinct, observable edits per design. The hierarchy comes from Icarus elaboration. When a module is instantiated several times, editing its definition affects every instance. We show one path and the count. The path locates the injected change. It does not infer a unique causal path from simulation or identify multiple simultaneous causes.

The probe holds enable high and applies reset for five clocks. A 32-bit xorshift stream seeded with 0x51c034ab supplies ui_in and uio_in. Cycle numbering starts at zero. Reset is asserted at cycles 95, 191, 287 and 383. Each six-digit hexadecimal sample packs output-enable, enabled bidirectional output bits, and dedicated output bits. Disabled bidirectional bits are masked. A fingerprint records differences by bit and by cycle. Unknown or incomplete traces, inactive references and identical reference traces are excluded. Mutation traces must differ on at least two cycles. Source selection favors compact, simulatable projects with observable pin changes under a short common stimulus. It does not cover all submitted designs or their intended applications.

Native Icarus generated each trace and recompiled it with explicit expected values. The WebAssembly build checked all captured words again. These are two builds of the same simulator. Replay establishes reproducibility within this stimulus, without an independent functional specification for the projects. The synthetic control suite has a separate JavaScript arithmetic oracle.

## Model evaluation

| Partition | Projects | Edits |
|---|---:|---:|
| Training | 84 | 867 |
| Validation | 12 | 130 |
| Test | 22 | 214 |

The split sorts SHA-256 repository identifiers and assigns each consecutive group of ten to seven training, one validation and two test slots. Each project belongs to exactly one partition. No repository owner or identical reference trace is repeated. Related design families may still share logic. Exact versions and scores are public, so the test set is unsuitable as a permanently blind benchmark.

The browser computes 16 features from original and altered output words. Only these observations enter the classifier. The source, path, mutation instruction, project and label are unavailable as predictors. A mutation has one vote regardless of its mismatch count. We compare a most-frequent-class baseline, five nearest neighbors and two deterministic randomized forests. Selection uses validation macro F1. Test scores are displayed for comparison. The selected depth-four forest correctly identified the injected operation on 108 of 214 held-out edits (50.5%). The majority rule achieved 65 of 214 (30.4%). The depth-nine forest had the highest observed test accuracy (115 of 214), but lower validation macro F1. These results do not measure autonomous localization or repair.

## Reproduction

The website uses static assets and local workers. No keys, installation or external AI endpoints are involved. For developer checks with Node 22+ after npm ci, run from the repository root.

```sh
node --test tests/failure.cjs
node training/replay-atlas.cjs
```

The second command verifies the compressed SHA-256 digest, source fingerprints, every expected word for all 1,329 revisions and the aggregate counts. It then retrains and scores the four models. To regenerate the synthetic suite with native Icarus on PATH, run `node training/synthetic-proof.cjs`. It uses seed 3401 and records per-batch digests of generated Verilog and uncompressed example tuples in web/synthetic-proof.json. Group IDs rather than individual mutations determine the synthetic partition. All synthetic cases share a template and are excluded from the project leaderboard.

For a new corpus build, use disposable, isolated build infrastructure and trusted, reviewed source checkouts. The extraction filters and timeouts are not a security sandbox. Use normal Python with PyYAML, Git and native Icarus 11. Each input folder must be a Git repository containing the pinned commit and an untracked file named ready with the project's title, macro, repo, commit and shuttle fields from the manifest. Use fresh intermediate directories. The release set can be rebuilt from just the listed upstream repositories. Inspect skipped projects and changed counts before publishing.

```sh
python training/failure_build.py checkouts native-results
node training/check-failures.cjs native-results wasm-results
node training/pack-failures.cjs wasm-results
node training/replay-atlas.cjs
```

The packer writes gzip data split into Base64 text assets to support static distribution. If a new corpus changes the number of shards, update the asset lists in studio.py and silicon.py and re-run the package tests. Keep the project corpus, synthetic controls and historical evidence separate in any derived report.

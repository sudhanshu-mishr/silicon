# ML Studio v1.1 · Evaluation guide

Open the studio at `/#ml`. All processing happens in the current browser. The site serves static assets, including the simulator. Refreshing discards session state. Save your report and source files first. The JSON export contains graph metadata, names, metrics, board settings and the last tile check. Review it before sharing.

## Reproduce the example

1. Choose Load demo. The [training script](build_demo.py) generates 1,100 synthetic rows from a seeded random generator. It trains an 8 → 16 → 3 classifier on the first 1,000 with NumPy. Only the held-out 100 are used for scoring. Python, NumPy, ONNX, flatbuffers and tflite are needed only to regenerate the demo.
2. Select a graph node to inspect its dimensions, MACs, live memory and dependencies. Save ONNX and Save demo CSV let you reproduce the upload workflow. Opening a model clears previous labels. Use Load labeled CSV to provide an independent dataset, one zero-based class followed by input features per row, without headers. Use the training preprocessing.
3. Inspect 176 MACs and 352 arithmetic FLOPs per sample. FP32 and INT8 get 97 of 100 right with 704 and 184 bytes of weights respectively. INT4 gets 94 with 96 bytes. At 95% minimum accuracy INT4 is excluded. These results describe a small synthetic example. They do not establish accuracy on sensor data.
4. In Optimize, switch between Balanced and Energy per inference. Change the deadline or target rates. Look at the reasons for rejection. Select Use in PCB to change the active controller and attach a session-only model budget. The board panel rechecks the current controller and can download model.h for supported classifiers. Integrate silicon_predict with your feature extraction code and test on your target. The PCB simulator continues to run its alarm logic independently.
5. Open Array lab, select a layer and step through partial sums. Verify RTL compiles the generated tile and bench with Icarus WASM. Open in My RTL to edit, run, inspect waveforms and save each file. Restore previous workspace brings back the pre-import sources.
6. LLM memory is an independent calculator. For full attention each cached token stores one key and one value for every layer, KV head and head element per sequence. At 32 layers, 8 KV heads, head width 128, 4096 tokens, batch 1 and 16-bit cache this is 512 MiB. Extra memory is a percentage of both weights and cache. Sliding windows, offloading and runtime-specific allocations need separate accounting.

## Accelerator design search

The browser enumerates three square arrays, two signed precisions and three hypothetical clock targets for one selected matrix operation. Resource limits apply to that array. The separate Optimize page estimates controller choices for PCB Studio. Do not assume that a controller contains the generated accelerator.

For an M × K input and K × N weights on a D × D array, let G = ceil(M/D) × ceil(N/D) and S = ceil(K/16). Each output tile uses S launches, each with one reset and 2D − 2 fill/drain cycles. The projection uses the following assumptions.

- Cycles = G × (K + S × (2D − 1)).
- Traffic in bytes = G × (2DK × bits/8 + 4SD²). All lanes transfer, including padding. There is no inter-tile reuse. Slice accumulation is external.
- Tile storage = 2D × min(16,K) × bits/8 + 4D² bytes. Excludes controller, external storage and buffering needed to overlap transfers.
- Layer microseconds = max(cycles / target MHz, traffic / decimal MB/s). This optimistic bound excludes postprocessing, scheduling and external accumulation. It does not certify clock closure.
- Reject violations of the buffer, MAC count, clock, latency and weight-only accuracy limits. Minimize the selected objective, breaking ties by delay, buffer, MAC count, bytes, clock and then higher precision. A Pareto point has no eligible competitor at least as good on all five metrics and better on one.
- Verify eligible RTL runs one numerical tile per distinct size and precision. Results are shared across hypothetical clocks. Changing layers keeps checks separate. Model replacement clears them. Weight-only validation cannot predict activation quantization loss.

For the default projection layer, 95% minimum accuracy leaves nine choices. A 2×2 INT8 array at 200 MHz needs 88 cycles and transfers 384 bytes. At 800 MB/s its projected time is max(0.44, 0.48) = 0.48 µs. Increasing clock alone cannot reduce the transfer time.

## TensorFlow Lite import

The [TFLite schema](https://github.com/tensorflow/tflite-micro/blob/main/tensorflow/compiler/mlir/lite/schema/schema.fbs) reader accepts TFL3 version 3 with one subgraph, FP32 tensors, batch-one rank-two input, standard fully connected weights, optional bias and ReLU, and optional final unit-beta Softmax. Quantized TFLite files, convolutions, recurrent graphs and custom operators are unsupported. Dense weights are stored transposed relative to the ONNX demo. Save TFLite and Save demo CSV before reopening the model, then load the CSV separately. Run the training script with tflite 2.18.0 and flatbuffers installed to regenerate both formats.

## Evidence and limitations

- Import accepts a single embedded ONNX, supported TFLite or SafeTensors file up to 64 MiB. SafeTensors gives a weight inventory without topology. Use an ONNX export for graph analysis. External data, sparse initializers and executable checkpoints are excluded. Up to 3,000 nodes and 5,000 initializers. A symbolic leading dimension is provisionally one. This partial reader assumes valid source graphs. Use a framework checker before export.
- Matrix products count output elements times reduction length. NCHW Conv uses channels per group times kernel area as the reduction length. Other recognized operations contribute activation memory only. FLOPs count a multiply and add separately. Unsupported nodes disable ranking. Live memory retains graph outputs and frees intermediate tensors after their last use. Estimates assume FP32 activations with no in-place reuse.
- Matrix and higher rank tensors use symmetric per-tensor scales, rounded signed codes and one 4-byte scale per tensor. Vectors and scalars stay FP32. Weight RMSE is calculated on readable embedded FP32 tensors up to two million elements each. There is no inferred accuracy from RMSE. Top-1 validation supports a single batch-one dense path using MatMul or standard Gemm, optional ReLU, Identity and final Softmax. The argmax can omit final Softmax. Up to 2 MiB, 2,000 rows and ten million MACs per precision. JS uses reconstructed weights with floating-point arithmetic. The C header uses packed weights and float accumulation, with a 50k parameter limit. Device rounding may change close decisions.
- Compare nine candidates from three boards and three storage formats. Reject wiring errors, insufficient weight storage or activation RAM, missed deadlines and unmet positive accuracy floors. A zero floor permits unverified estimates. RAM includes extra reserve and takes the larger of graph peak and the dense C input plus two scratch buffers. Include code, stack, allocator and runtime needs when setting budgets. AVR may also copy constants to RAM.
- Latency in seconds is the maximum of MACs divided by effective MAC/s and bytes divided by sustained bytes/s. Traffic counts stored weights once plus FP32 activation reads and writes. This optimistic lower-bound model omits scheduling, unpacking and other operator time. Replace illustrative rates with measurements. Active board mW times seconds gives estimated mJ per inference. PCB Studio supplies controller, loads, indicative INR and part areas. Area refers to components, not die area. No chip PPA sign-off is performed.
- Among eligible candidates a Pareto point cannot improve any of the five metrics without sacrificing another. Normalize each metric from best (1) to worst (0), scoring ties across the whole set as 1. Balanced uses latency 30%, energy 25%, storage 20%, cost 15%, footprint 10%. A single goal assigns it 100%. Scores depend on the current candidates. Accuracy is a constraint. Compare raw values across different runs.
- The signed output-stationary RTL uses N = 2, 4 or 8. One tile with K up to 16 runs for K + 2N − 2 cycles after reset. The testbench streams deterministic activations and selected quantized weights and checks all N² integer results against a direct dot-product reference. Padding contributes no useful work. This tests a datapath sample. Full-layer scheduling, requantization, DMA, synthesis and physical measurements are future work.

## Recheck and extend

Run `node --test tests/ml.cjs` with repository dependencies and a host C compiler. The suite compares all 300 demo predictions against compiled C and checks six RTL configurations. Before relying on the rankings collect target-specific latency percentiles, peak RAM, model size and energy per inference under the same preprocessing and duty cycle. Keep a separate final test set after selecting a candidate.

## Technical references

- [ONNX schema](https://github.com/onnx/onnx/blob/main/onnx/onnx.proto) and [Conv semantics](https://onnx.ai/onnx/operators/onnx__Conv.html)
- [SafeTensors layout](https://github.com/huggingface/safetensors)
- [ONNX Runtime quantization](https://onnxruntime.ai/docs/performance/model-optimizations/quantization.html)
- [NVIDIA roofline analysis](https://docs.nvidia.com/nsight-compute/ProfilingGuide/index.html)
- [Transformers KV cache strategies](https://huggingface.co/docs/transformers/en/kv_cache)

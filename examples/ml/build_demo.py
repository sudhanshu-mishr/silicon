"""Recreate the seeded synthetic sensor classifier used by ML Studio."""
from pathlib import Path
from build_lite import build
import base64
import json
import numpy as np
import onnx
from onnx import TensorProto as T, helper as h, numpy_helper as nh

rng = np.random.default_rng(19)
x = rng.normal(size=(1100, 8))
y = (x @ rng.normal(size=(8, 3)) + 0.25 * rng.normal(size=(1100, 3))).argmax(1)
w = rng.normal(size=(8, 16)) * 0.3
v = rng.normal(size=(16, 3)) * 0.3
for step in range(500):
    z = np.maximum(x[:1000] @ w, 0)
    p = np.exp(z @ v)
    g = (p / p.sum(1, keepdims=True) - np.eye(3)[y[:1000]]) / 1000
    w -= 0.15 * x[:1000].T @ ((g @ v.T) * (z > 0))
    v -= 0.15 * z.T @ g

graph = h.make_graph([
    h.make_node("MatMul", ["features","W1"], ["projection"],name="Projection"),
    h.make_node("Relu", ["projection"], ["hidden"],name="Activation"),
    h.make_node("MatMul", ["hidden","W2"], ["scores"],name="Class scores"),
], "Synthetic sensor classifier", [h.make_tensor_value_info("features", T.FLOAT, [1,8])],
   [h.make_tensor_value_info("scores", T.FLOAT, [1,3])],
   [nh.from_array(w.astype("float32"),"W1"),nh.from_array(v.astype("float32"),"W2")])
model=h.make_model(graph,opset_imports=[h.make_opsetid("",17)])
onnx.checker.check_model(model)
data={"lite":base64.b64encode(build(w,v)).decode(),"onnx":base64.b64encode(model.SerializeToString()).decode(),
      "rows":[[int(label),*row.tolist()] for label,row in zip(y[1000:], x[1000:])]}
out=Path(__file__).resolve().parents[2]/"web/ml-demo.js"
out.write_text("const MLDemo="+json.dumps(data,separators=(",",":"))+";\nif(typeof module!=='undefined')module.exports=MLDemo;\n")

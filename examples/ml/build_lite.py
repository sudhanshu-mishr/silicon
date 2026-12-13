"""Serialize the demo weights as a TFLite v3 dense graph."""
import flatbuffers
import numpy as np
import tflite as t


def build(w, v):
    b = flatbuffers.Builder(2048)

    def table(kind, **fields):
        getattr(t, kind + "Start")(b)
        for key, val in fields.items():
            getattr(t, kind + "Add" + key)(b, val)
        return getattr(t, kind + "End")(b)

    def refs(items):
        b.StartVector(4, len(items), 4)
        for item in reversed(items):
            b.PrependUOffsetTRelative(item)
        return b.EndVector()

    def ints(*seq):
        return b.CreateNumpyVector(np.array(seq, dtype=np.int32))

    buffers = [table("Buffer")]
    for a in (w, v):
        data = b.CreateByteVector(a.T.astype("<f4").tobytes())
        buffers.append(table("Buffer", Data=data))
    tensors = [
        table("Tensor", Shape=ints(*shape), Buffer=buf)
        for shape, buf in [((1, 8), 0), ((16, 8), 1), ((1, 16), 0),
                           ((3, 16), 2), ((1, 3), 0)]
    ]
    ops = []
    for j in (0, 2):
        opts = table("FullyConnectedOptions", FusedActivationFunction=int(j == 0))
        ops.append(table("Operator", Inputs=ints(j, j + 1, -1), Outputs=ints(j + 2),
                         BuiltinOptionsType=t.BuiltinOptions.FullyConnectedOptions,
                         BuiltinOptions=opts))
    graph = table("SubGraph", Tensors=refs(tensors), Inputs=ints(0), Outputs=ints(4),
                  Operators=refs(ops))
    code = table("OperatorCode", BuiltinCode=9, DeprecatedBuiltinCode=9)
    model = table("Model", Version=3, OperatorCodes=refs([code]),
                  Subgraphs=refs([graph]), Buffers=refs(buffers))
    b.Finish(model, file_identifier=b"TFL3")
    return b.Output()

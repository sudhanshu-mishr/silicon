// Bounded read-only decoder for ModelProto metadata and float32 initializers.
// No model code, external data requests or protobuf code generation.
const ModelReader = (() => {
  const decode = new TextDecoder("utf-8", { fatal: true });
  const fail = (s) => {
    throw Error(s);
  };
  function count(shape) {
    if (!shape || shape.some((d) => !Number.isSafeInteger(d) || d < 1))
      return null;
    const n = shape.reduce((a, b) => a * b, 1);
    return Number.isSafeInteger(n) ? n : null;
  }
  function read(bytes) {
    let i = 0;
    function integer() {
      let n = 0;
      for (let k = 0; k < 10 && i < bytes.length; k++) {
        const v = bytes[i++];
        n += (v & 127) * 2 ** (7 * k);
        if (!(v & 128)) return Number.isSafeInteger(n) ? n : -1;
      }
      fail("Malformed protobuf integer.");
    }
    function take(n) {
      if (n < 0 || i + n > bytes.length) fail("Truncated ONNX data.");
      const r = bytes.subarray(i, i + n);
      i += n;
      return r;
    }
    return { integer, take, more: () => i < bytes.length };
  }
  function fields(bytes) {
    if (!(bytes instanceof Uint8Array)) fail("Missing ONNX field.");
    const p = read(bytes),
      out = new Map();
    let n = 0;
    while (p.more()) {
      if (++n > 50000) fail("Too many fields for this preview.");
      const key = p.integer(),
        tag = Math.floor(key / 8),
        type = key % 8;
      if (!tag) fail("Invalid ONNX field.");
      const data =
        type === 0
          ? p.integer()
          : type === 2
            ? p.take(p.integer())
            : type === 1
              ? p.take(8)
              : type === 5
                ? p.take(4)
                : fail("Unsupported ONNX wire type.");
      if (!out.has(tag)) out.set(tag, []);
      out.get(tag).push(data);
    }
    return out;
  }
  const get = (f, k) => f.get(k)?.[0];
  const str = (f, k) => {
    const v = get(f, k);
    if (!v) return "";
    if (v.length > 2048) fail("Field name too long.");
    return decode.decode(v);
  };
  function ints(f, k) {
    const a = [];
    for (const v of f.get(k) || []) {
      if (typeof v === "number") a.push(v);
      else {
        const p = read(v);
        while (p.more()) {
          a.push(p.integer());
          if (a.length > 1024) fail("Array attribute too long.");
        }
      }
    }
    return a;
  }
  function values(raw, n) {
    if (!raw || raw.length !== 4 * n || n > 2000000) return;
    const v = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const a = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      a[i] = v.getFloat32(i * 4, true);
      if (!Number.isFinite(a[i])) return;
    }
    return a;
  }
  function safe(bytes) {
    if (bytes.length < 10) fail("Missing SafeTensors header.");
    const size = Number(
      new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0, true),
    );
    if (size > 4000000 || size + 8 > bytes.length)
      fail("Invalid SafeTensors header size.");
    const header = JSON.parse(decode.decode(bytes.subarray(8, 8 + size)));
    const tensors = new Map();
    let pos = 0;
    const entries = Object.entries(header).filter(
      ([n]) => n !== "__metadata__",
    );
    if (entries.length > 5000) fail("Too many tensors.");
    entries.sort((a, b) => a[1].data_offsets[0] - b[1].data_offsets[0]);
    for (const [name, t] of entries) {
      const [start, end] = t.data_offsets,
        n = count(t.shape);
      const width =
        /^(?:BF|F|I|U)(8|16|32|64)$/.exec(t.dtype)?.[1] ||
        (t.dtype === "BOOL" ? 8 : 0);
      if (
        name.length > 512 ||
        !n ||
        !width ||
        start !== pos ||
        end - start !== (n * width) / 8 ||
        end + 8 + size > bytes.length
      )
        fail("Invalid tensor bounds or unsupported dtype.");
      const raw = bytes.subarray(8 + size + start, 8 + size + end);
      tensors.set(name, {
        name,
        shape: t.shape,
        dtype: t.dtype,
        data: t.dtype === "F32" ? values(raw, n) : undefined,
      });
      pos = end;
    }
    if (!tensors.size || pos + 8 + size !== bytes.length)
      fail("Incomplete tensor index.");
    return {
      format: "SafeTensors",
      nodes: [],
      tensors,
      shapes: new Map(),
      inputs: [],
      outputs: [],
    };
  }
  function onnx(bytes) {
    const model = fields(bytes),
      graph = fields(get(model, 7)),
      shapes = new Map(),
      tensors = new Map();
    if (graph.has(15)) fail("Sparse initializers are unsupported.");
    for (const data of graph.get(5) || []) {
      const t = fields(data),
        name = str(t, 8),
        shape = ints(t, 1),
        n = count(shape);
      if (!name || !n || tensors.has(name) || t.has(13) || get(t, 14) === 1)
        fail(
          "Invalid, duplicate or external weight. Export a single ONNX file.",
        );
      const type = get(t, 2);
      let raw = get(t, 9);
      if (!raw && t.has(4) && n <= 2000000) {
        const chunks = t.get(4);
        if (chunks.length === 1) raw = chunks[0];
        else if (chunks.reduce((sum, v) => sum + v.length, 0) === 4 * n) {
          raw = new Uint8Array(4 * n);
          let offset = 0;
          for (const chunk of chunks) {
            raw.set(chunk, offset);
            offset += chunk.length;
          }
        }
      }
      tensors.set(name, {
        name,
        shape,
        dtype:
          {
            1: "F32",
            2: "U8",
            3: "I8",
            6: "I32",
            7: "I64",
            10: "F16",
            11: "F64",
            16: "BF16",
          }[type] || "Other",
        data: type === 1 ? values(raw, n) : undefined,
      });
      shapes.set(name, shape);
    }
    let dynamic = false;
    function info(data) {
      const v = fields(data),
        name = str(v, 1),
        type = get(v, 2);
      const tensor = type && get(fields(type), 1),
        s = tensor && get(fields(tensor), 2);
      if (s && !tensors.has(name)) {
        const dims = (fields(s).get(1) || []).map((d, i) => {
          const n = get(fields(d), 1);
          if (n > 0) return n;
          if (!i && n === undefined) {
            dynamic = true;
            return 1;
          }
          return null;
        });
        shapes.set(name, dims);
      }
      return name;
    }
    const inputs = (graph.get(11) || [])
      .map(info)
      .filter((n) => !tensors.has(n));
    const outputs = (graph.get(12) || []).map(info);
    for (const v of graph.get(13) || []) info(v);
    const nodes = (graph.get(1) || []).map((d, i) => {
      const f = fields(d),
        a = Object.create(null);
      for (const attr of f.get(5) || []) {
        const t = fields(attr),
          key = str(t, 1);
        if (t.has(3)) a[key] = get(t, 3);
        else if (t.has(8)) a[key] = ints(t, 8);
        else if (t.has(2)) {
          const r = get(t, 2);
          a[key] = new DataView(r.buffer, r.byteOffset, r.length).getFloat32(
            0,
            true,
          );
        } else if (key === "auto_pad") a[key] = str(t, 4);
      }
      const names = (k) =>
        (f.get(k) || []).map((x) => {
          if (x.length > 2048) fail("Tensor name too long.");
          return decode.decode(x);
        });
      const domain = str(f, 7),
        op = (domain && domain !== "ai.onnx" ? domain + "." : "") + str(f, 4);
      return {
        name: str(f, 3) || op + " " + (i + 1),
        op,
        ins: names(1),
        outs: names(2),
        a,
      };
    });
    if (
      !nodes.length ||
      nodes.length > 3000 ||
      tensors.size > 5000 ||
      !outputs.length
    )
      fail(
        "Expected a non-empty ONNX graph with up to 3,000 nodes and 5,000 tensors.",
      );
    return { format: "ONNX", nodes, tensors, shapes, inputs, outputs, dynamic };
  }
  function parse(name, bytes) {
    if (bytes.length > 64 * 1024 ** 2) fail("Limit 64 MiB per model.");
    const m = /\.onnx$/i.test(name)
      ? onnx(bytes)
      : /\.safetensors$/i.test(name)
        ? safe(bytes)
        : fail("Use a single .onnx or .safetensors file.");
    return { ...m, name, bytes: bytes.length };
  }
  return { parse, count };
})();
if (typeof module !== "undefined") module.exports = ModelReader;

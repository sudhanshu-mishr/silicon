importScripts("model-reader.js", "ml-core.js");
onmessage = ({ data: { name, bytes, validation } }) => {
  try {
    const m = MLCore.analyze(ModelReader.parse(name, bytes));
    const samples = validation != null ? MLCore.csv(m, validation) : [];
    const results = [32, 8, 4].map((bits) => MLCore.evaluate(m, bits, samples));
    postMessage({ m, results, samples });
  } catch (e) {
    postMessage({ error: e.message });
  }
};

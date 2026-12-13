importScripts("model-reader.js", "ml-core.js", "dense.js", "advisor.js");
self.onmessage = ({ data }) => {
  try {
    self.postMessage(Advisor.scan(data.layers, data.samples));
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};

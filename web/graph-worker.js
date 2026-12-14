importScripts("circuits.js", "graph.js");
onmessage = ({ data: { rows, family, checkpoint } }) => {
  try {
    const result = GraphLab.train(rows, family, checkpoint, (progress) =>
      postMessage({ progress }),
    );
    postMessage({ result });
  } catch (e) {
    postMessage({ error: e.message });
  }
};

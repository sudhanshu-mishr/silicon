// Score one trace with all three checkpoints, without trusting its label or cached features.
const fs = require("node:fs");
const R = require("../web/research");
function score(bundle, trace) {
  if (bundle.format !== "silicon-stage-v1")
    throw Error("Expected silicon-stage-v1");
  for (const key of ["expected", "actual", "constants"]) {
    const words = trace[key];
    if (
      !Array.isArray(words) ||
      words.length !== (key === "constants" ? 4 : 32) ||
      !words.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)
    )
      throw Error("Invalid byte array for " + key);
  }
  const x = R.features(trace.expected, trace.actual, trace.constants);
  if (!x[16]) throw Error("No mismatch to localize");
  return bundle.versions.map(({ name, model }) => {
    const { stage, p } = R.predict(model, x);
    if (p.length !== 4 || !p.every(Number.isFinite) || stage < 0)
      throw Error("Invalid model output");
    return { name, stage, probabilities: p };
  });
}
module.exports = score;
if (require.main === module) {
  const read = (path) => JSON.parse(fs.readFileSync(path, "utf8"));
  console.log(
    JSON.stringify(
      score(read(process.argv[2]), read(process.argv[3])),
      null,
      2,
    ),
  );
}

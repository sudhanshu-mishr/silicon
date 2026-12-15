// Candidate recovery at a known location, with every edit from the target commit held out.
const { rows } = require("../web/history.json"),
  I = require("../web/inspect");
let offered = 0,
  recovered = 0,
  first = 0;
for (const [, sha, , a, b, left, right] of rows) {
  // Separate tokens so adjacent operators cannot fuse into another operator.
  const start = left.join(" ") + " ";
  const line = start + a + (a ? " " : "") + right.join(" ");
  const proposals = I.proposals(
    line,
    rows.filter((r) => r[1] !== sha),
  ).filter((p) => p.index === start.length && p.from === a);
  if (proposals.length) offered++;
  if (proposals.some((p) => p.to === b)) recovered++;
  if (proposals[0]?.to === b) first++;
}
console.log({ examples: rows.length, offered, recovered, first });

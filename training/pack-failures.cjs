// Deterministic project selection and repository-disjoint partitions.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  zlib = require("node:zlib");
const root = process.argv[2],
  dest = path.resolve(__dirname, "../web");
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");
const seen = new Set(),
  owners = new Set(),
  projects = [];
const all = fs
  .readdirSync(root)
  .filter((f) => f.endsWith(".json"))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(root, f))));
const license = all.find((d) => d.license.length === 11357).license;
for (const p of all.sort((a, b) => b.mutants.length - a.mutants.length)) {
  const owner = p.repo.split("/")[3].toLowerCase();
  if (
    p.license !== license ||
    Object.keys(p.notices).length ||
    /SPDX-License-Identifier: (?!Apache)|MIT License|BSD License|Creative Commons|Permission is hereby granted/i.test(
      JSON.stringify(p.files),
    )
  )
    continue;
  if (
    seen.has(p.reference) ||
    owners.has(owner) ||
    new Set(p.reference.match(/.{6}/g)).size < 2
  )
    continue;
  seen.add(p.reference);
  owners.add(owner);
  delete p.license;
  delete p.notices;
  projects.push(p);
}
console.log(projects.length, "eligible");
if (projects.length < 101) throw Error("Need more eligible projects");
projects.sort((a, b) => sha(a.repo).localeCompare(sha(b.repo)));
projects.forEach(
  (p, i) =>
    (p.split = i % 10 < 7 ? "train" : i % 10 === 7 ? "validation" : "test"),
);
const probe = fs.readFileSync(path.join(__dirname, "probe.sv"), "utf8");
const data = { version: "3.4", license, probe, projects };
const bytes = zlib.gzipSync(JSON.stringify(data), { level: 9 });
const encoded = bytes.toString("base64"),
  chunks = encoded.match(/.{1,96000}/g);
chunks.forEach((s, i) =>
  fs.writeFileSync(path.join(dest, "failure-" + i + ".txt"), s + "\n"),
);
const manifest = {
  version: data.version,
  sha256: sha(bytes),
  chunks: chunks.length,
  index: "29e08c1495a4a639cf6f51b110dab39d3519cfa5",
  projects: projects.map(
    ({ title, repo, commit, macro, shuttle, sourceHash, split, mutants }) => ({
      title,
      repo,
      commit,
      macro,
      shuttle,
      sourceHash,
      split,
      faults: mutants.length,
      examples: mutants.reduce((n, m) => n + m.count, 0),
    }),
  ),
};
fs.writeFileSync(
  path.join(dest, "failure-data.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
console.log(
  bytes.length,
  manifest.chunks,
  manifest.projects.reduce((n, p) => n + p.examples, 0),
);

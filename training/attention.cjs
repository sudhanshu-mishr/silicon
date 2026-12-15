const A = require("../web/attention"),
  fs = require("node:fs"),
  crypto = require("node:crypto"),
  z = require("node:zlib");
const data = {};
for (const family of A.families) {
  const d = require("../web/traces-" + family + ".json"),
    bytes = z.gunzipSync(Buffer.from(d.gzip, "base64"));
  if (crypto.createHash("sha256").update(bytes).digest("hex") !== d.sha256)
    throw Error(family);
  data[family] = bytes;
}
const result = A.train(data, 6, console.log);
console.log(result.byFamily, result.test);
fs.writeFileSync("web/attention.json", JSON.stringify(result) + "\n");

// 6 designs x 4 sites x 4,200 stimulus sequences. Each record is four 32-bit mismatch masks.
const C = require("../web/circuits"),
  fs = require("node:fs"),
  cp = require("node:child_process"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  z = require("node:zlib");
const encoder = fs.readFileSync("training/priority_encoder.v", "utf8");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "corpus-"));
try {
  for (const family of Object.keys(C.designs)) {
    const batch = 100,
      bytes = Buffer.alloc(4200 * 4 * 16);
    for (let start = 0; start < 4200; start += batch) {
      const files = C.files(family, encoder, start, batch, true);
      for (const [k, v] of Object.entries(files))
        fs.writeFileSync(path.join(dir, k), v);
      cp.execFileSync(
        "iverilog",
        ["-g2012", "-s", "tb", ...Object.keys(files)],
        { cwd: dir },
      );
      const log = cp.execFileSync("vvp", ["a.out"], {
        cwd: dir,
        encoding: "utf8",
        maxBuffer: 3000000,
      });
      let count = 0;
      for (const line of log.split("\n")) {
        if (!line.startsWith("OBS ")) continue;
        const [, j, k, a, b] = line.split(" ");
        if (
          +j !== start + (count >> 7) ||
          +k !== ((count >> 5) & 3) ||
          ![a, b].every((s) => /^[0-9a-f]{32}$/i.test(s))
        )
          throw Error(line);
        const offset = (+j * 4 + +k) * 16;
        for (let n = 0; n < 4; n++)
          if (
            a.slice(24 - 8 * n, 32 - 8 * n) !== b.slice(24 - 8 * n, 32 - 8 * n)
          )
            bytes[offset + 4 * n + ((count >> 3) & 3)] |= 1 << (count % 8);
        if (count % 32 === 31 && !bytes.readUInt32LE(offset + 4 * k))
          throw Error("Invisible injection " + family + " " + j + " " + k);
        count++;
      }
      if (count !== batch * 128 || !log.includes("PASS"))
        throw Error("Short simulation");
    }
    const obj = {
      family,
      seeds: 4200,
      sha256: crypto.createHash("sha256").update(bytes).digest("hex"),
      gzip: z.gzipSync(bytes, { level: 9 }).toString("base64"),
    };
    fs.writeFileSync(
      "web/traces-" + family + ".json",
      JSON.stringify(obj) + "\n",
    );
    console.log(family, obj.gzip.length);
  }
} finally {
  fs.rmSync(dir, { recursive: true });
}

// Compile each of 25k parameterizations together with its four injected variants.
const R = require("../web/research"),
  fs = require("node:fs"),
  os = require("node:os"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  exec = require("node:util").promisify(require("node:child_process").execFile);
const seed = 3401,
  total = 100000,
  stream = R.stream(total, seed),
  proof = [],
  root = fs.mkdtempSync(path.join(os.tmpdir(), "silicon34-"));
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const hex = (a) =>
  a
    .slice()
    .reverse()
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
function next() {
  const rows = [];
  for (let i = 0; i < 400; i++) {
    const { value, done } = stream.next();
    if (done) break;
    rows.push(value);
  }
  if (!rows.length) return null;
  let source = "";
  for (let j = 0; j < rows.length; j += 4) {
    const r = rows[j],
      values = [r.expected, ...rows.slice(j, j + 4).map((v) => v.actual)];
    const instances = values.map((a, i) => {
      const name = "d" + j + "_" + i;
      source += R.rtl(rows[j + Math.max(0, i - 1)], i === 0).replace(
        "module pipeline",
        "module " + name,
      );
      return (
        "wire [7:0] y" +
        i +
        "; " +
        name +
        " u" +
        i +
        "(x,y" +
        i +
        "); localparam [255:0] v" +
        i +
        "=256'h" +
        hex(a) +
        ";"
      );
    });
    source +=
      "module check" +
      j +
      "; integer i; reg [7:0] x; localparam [255:0] xs=256'h" +
      hex(r.inputs) +
      "; " +
      instances.join("\n") +
      " initial begin for(i=0;i<32;i=i+1)begin x=xs[i*8+:8]; #1; " +
      values
        .map(
          (_, i) =>
            "if(y" +
            i +
            "!==v" +
            i +
            '[i*8+:8]) $fatal(1,"unexpected result");',
        )
        .join(" ") +
      ' end $display("VERIFIED ' +
      r.group +
      '");end endmodule\n';
  }
  return {
    source,
    start: rows[0].id,
    count: rows.length,
    hash: sha(
      JSON.stringify(
        rows.map((r) => [
          r.id,
          r.constants,
          r.kind,
          r.stage,
          r.inputs,
          r.expected,
          r.actual,
        ]),
      ),
    ),
  };
}
async function worker(id) {
  const cwd = path.join(root, String(id));
  fs.mkdirSync(cwd);
  for (let job; (job = next());) {
    fs.writeFileSync(path.join(cwd, "test.sv"), job.source);
    await exec("iverilog", ["-g2012", "-o", "sim", "test.sv"], { cwd });
    const { stdout } = await exec("vvp", ["sim"], { cwd });
    const groups = new Set(
      [...stdout.matchAll(/^VERIFIED (\d+)$/gm)].map((x) => +x[1]),
    );
    for (let i = job.start; i < job.start + job.count; i += 4)
      if (!groups.has(i / 4)) throw Error("Unverified group " + i);
    proof.push({
      start: job.start,
      rows: job.count,
      sha256: job.hash,
      rtl: sha(job.source),
    });
    if (proof.length % 25 === 0) console.log(proof.length * 400);
  }
}
Promise.all(Array.from({ length: 4 }, (_, i) => worker(i)))
  .then(() => {
    const manifest = {
      seed,
      total,
      groups: total / 4,
      outputs: (total / 4) * 32 * 5,
      batches: proof.sort((a, b) => a.start - b.start),
    };
    fs.writeFileSync(
      path.resolve(__dirname, "../web/synthetic-proof.json"),
      JSON.stringify(manifest) + "\n",
    );
    fs.rmSync(root, { recursive: true, force: true });
  })
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });

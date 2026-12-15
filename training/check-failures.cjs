const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  F = require("../web/failure");
const [src, dest] = process.argv.slice(2);
fs.mkdirSync(dest, { recursive: true });
const probe = fs.readFileSync(path.join(__dirname, "probe.sv"), "utf8");
async function main() {
  const iv = await (await import("iverilog-wasm")).Icarus.load();
  try {
    for (const file of fs
      .readdirSync(src)
      .filter((n) => n.endsWith(".json"))
      .sort()) {
      const target = path.join(dest, file);
      if (fs.existsSync(target)) continue;
      const p = JSON.parse(fs.readFileSync(path.join(src, file)));
      try {
        await F.replay(iv, p, probe);
        const verified = [];
        for (const m of p.mutants) {
          try {
            F.fingerprint(p, m);
            await F.replay(iv, p, probe, m);
            verified.push(m);
          } catch (e) {
            console.warn(file, m.line, e.message.slice(-120));
          }
        }
        if (verified.length) {
          p.mutants = verified;
          p.sourceHash = crypto
            .createHash("sha256")
            .update(JSON.stringify(p.files))
            .digest("hex");
          fs.writeFileSync(target, JSON.stringify(p));
        }
      } catch (e) {
        console.warn(file, e.message.slice(-120));
      }
    }
  } finally {
    iv.terminate();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

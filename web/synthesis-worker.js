importScripts("rtl-core.js", "synthesis-core.js");
// The static site stores compressed runtime assets to fit per-file limits.
const request = self.fetch.bind(self);
self.fetch = async (url, options) => {
  if (!(url instanceof URL) || !url.pathname.match(/\.(wasm|tar)$/))
    return request(url, options);
  const r = await request(url.href + ".bin", options);
  if (!r.ok) throw Error("Yosys asset unavailable (" + r.status + ").");
  const body = r.body.pipeThrough(new DecompressionStream("gzip"));
  return new Response(body, {
    headers: {
      "Content-Type": url.pathname.endsWith(".wasm")
        ? "application/wasm"
        : "application/octet-stream",
    },
  });
};
self.onmessage = async ({ data }) => {
  try {
    const { runYosys } = await import("./yosys/bundle.js");
    for (const job of data) {
      RTL.validate(job.files);
      self.postMessage({ start: job.label });
      const source = JSON.stringify(job.files);
      const hash = await crypto.subtle.digest(
        "SHA-256",
        new TextEncoder().encode(source),
      );
      const sourceHash = Array.from(new Uint8Array(hash), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
      const report = await SynthCore.run(runYosys, job);
      self.postMessage({
        report: { ...report, sourceHash, label: job.label, config: job.config },
      });
    }
    self.postMessage({ done: true });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

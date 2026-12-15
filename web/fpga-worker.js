importScripts("rtl-core.js", "synthesis-core.js", "fpga-rtl.js", "fpga.js");
const nativeFetch = self.fetch.bind(self);
let db;
self.fetch = async (url, options) => {
  if (!(url instanceof URL) || !url.pathname.match(/\.(wasm|tar)$/))
    return nativeFetch(url, options);
  const part = url.pathname.match(/nextpnr-ice40-resources\.(\d+)\.tar$/);
  let body;
  if (part) {
    // YoWASP concatenates five archives. Deliver one target-only tar in slot zero.
    if (part[1] !== "0") return new Response(new Uint8Array());
    const chunks = await Promise.all(
      [0, 1].map(async (i) => {
        const res = await nativeFetch(
          new URL("./pnr/" + db + "." + i + ".bin", self.location.href),
        );
        if (!res.ok) throw Error("FPGA device database not available");
        return res.blob();
      }),
    );
    body = new Blob(chunks).stream();
  } else {
    const res = await nativeFetch(url.href + ".bin", options);
    if (!res.ok) throw Error("FPGA runtime unavailable");
    body = res.body;
  }
  return new Response(body.pipeThrough(new DecompressionStream("gzip")), {
    headers: {
      "Content-Type": url.pathname.endsWith(".wasm")
        ? "application/wasm"
        : "application/octet-stream",
    },
  });
};
self.onmessage = async ({ data }) => {
  try {
    if (data.analysis) {
      const { job, target, mhz } = data.analysis;
      RTL.validate(job.files);
      const d = SynthCore.deviceJob(job, target, mhz);
      const { runYosys } = await import("./yosys/bundle.js");
      const { netlist, use, gaps } = await FPGA.map(runYosys, d);
      if (gaps.length) throw Error("Over capacity: " + gaps.join(", "));
      db = FPGA.boards[target].db;
      self.postMessage({ progress: "Routing " + target + "…" });
      const tools = await import("./pnr/bundle.js");
      const { timing } = await FPGA.route(
        tools,
        { ...d, pcf: "", analysisOnly: true },
        netlist,
      );
      self.postMessage({ timing, use });
      return;
    }
    const { jobs, netlist } = data;
    if (netlist) {
      const d = jobs[0];
      db = FPGA.boards[d.target].db;
      const tools = await import("./pnr/bundle.js");
      const routed = await FPGA.route(tools, d, netlist);
      self.postMessage({ routed });
    } else {
      const { runYosys } = await import("./yosys/bundle.js");
      for (const [i, d] of jobs.entries()) {
        self.postMessage({ progress: i });
        const result = await FPGA.map(runYosys, d);
        self.postMessage({ mapped: result, index: i });
      }
    }
    self.postMessage({ done: true });
  } catch (e) {
    self.postMessage({ error: e.message || String(e) });
  }
};

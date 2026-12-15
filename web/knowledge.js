// Only compact, reviewed observations are retained. Derive model weights again after deletion.
const Knowledge = (() => {
  const B = typeof module === "undefined" ? Evidence : require("./evidence");
  const key = "silicon.experience.1";
  const E =
    typeof module === "undefined" ? Experience : require("./experience");
  const P = typeof module === "undefined" ? Probe : require("./probe");
  function validBoard(b) {
    return (
      b &&
      /^[\w.-]{1,32}$/.test(b.profile) &&
      typeof b.profile === "string" &&
      Number.isInteger(b.id) &&
      b.id >= 0 &&
      b.id <= 4294967295 &&
      Number.isInteger(b.total) &&
      b.total > 0 &&
      Number.isInteger(b.matched) &&
      b.matched >= 0 &&
      b.matched <= b.total &&
      (b.energy === null || (Number.isFinite(b.energy) && b.energy > 0))
    );
  }
  function capture(result, report, profile, energy) {
    if (
      report?.mode !== "Physical board" ||
      report.total < P.vectors(result).length
    )
      throw Error("A completed physical replay is required.");
    const entry = {
      profile,
      id: P.identity(result),
      total: report.total,
      matched: report.matched,
      energy: energy === "" ? null : Number(energy),
    };
    if (!validBoard(entry))
      throw Error(
        "Use a short board profile and positive energy in nJ per operation.",
      );
    return entry;
  }
  function load(store) {
    try {
      const m = JSON.parse(store.getItem(key));
      if (
        m?.enabled === true &&
        Array.isArray(m.cases) &&
        Array.isArray(m.boards)
      )
        return {
          enabled: true,
          recipes: Array.isArray(m.recipes)
            ? m.recipes.filter(B.valid).slice(-16)
            : [],
          cases: m.cases.filter(E.valid).slice(-64),
          boards: m.boards.filter(validBoard).slice(-64),
        };
    } catch {}
    return { enabled: false, cases: [], boards: [], recipes: [] };
  }
  function change(store, action, v) {
    const m = load(store);
    if (action === "forget") {
      store.removeItem(key);
      return load(store);
    }
    if (action === "allow") m.enabled = true;
    if (!m.enabled) throw Error("Enable local memory before saving.");
    if (action === "case" || action === "regression") {
      if (!B.valid(v.recipe)) throw Error("Invalid witness.");
      const recipe = v.recipe;
      m.recipes = [
        ...m.recipes.filter(
          (x) => JSON.stringify(x) !== JSON.stringify(recipe),
        ),
        recipe,
      ].slice(-16);
      if (action === "case") {
        action = "repair";
        v = v.record;
      }
    }
    if (action === "repair") {
      if (!E.valid(v)) throw Error("Missing repair verification.");
      m.cases = [
        ...m.cases.filter((c) => JSON.stringify(c) !== JSON.stringify(v)),
        v,
      ].slice(-64);
    }
    if (action === "board") {
      if (!validBoard(v)) throw Error("Invalid board data.");
      m.boards = [
        ...m.boards.filter((b) => b.profile !== v.profile || b.id !== v.id),
        v,
      ].slice(-64);
    }
    store.setItem(key, JSON.stringify(m));
    return m;
  }
  function current() {
    try {
      return load(localStorage);
    } catch {
      return load(null);
    }
  }
  return { change, load, current, capture, validBoard };
})();
if (typeof module !== "undefined") module.exports = Knowledge;

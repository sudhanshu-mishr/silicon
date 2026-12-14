const { test } = require("node:test"),
  assert = require("node:assert/strict");
global.Board = require("../web/board-core");
global.Architect = require("../web/architect");
const Projects = require("../web/projects");
const board = Board.generate(Board.profiles.flow.prompt);
const ask = (s) =>
  Projects.plan(
    s,
    board,
    { files: { "test.sv": "module test; endmodule" } },
    { name: "demo", layers: [{}] },
  );
test("assistant uses the current project and previews concrete routes", () => {
  assert.match(ask("check board").message, /500 L/);
  assert.match(ask("Debug RTL").message, /1 source/);
  assert.equal(ask("analyze model").extra, "classifier");
  assert.equal(ask("compare FPGA").kind, "soc");
  assert.equal(ask("board to RTL").kind, "boardRTL");
  assert.equal(ask("Build an 8-sample moving average, 12-bit").kind, "brief");
  assert.throws(() => ask("build a spaceship"));
});
test("board template planning is side effect free", () => {
  const x = ask("Build a water filter alarm at 650 L with Pico");
  assert.equal(x.board.threshold, 650);
  assert.equal(x.board.chip, "Pico");
  assert.equal(board.threshold, 500);
  assert.throws(() => ask("temperature alarm at 500 C"));
});

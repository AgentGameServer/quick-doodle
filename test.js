// Run with `node test.js`. Plays a whole game with the real rules, without a server.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const { default: game } = await import("data:text/javascript," + encodeURIComponent(readFileSync(new URL("server.js", import.meta.url), "utf8")));
let seed = 5;
const ctx = { now: 0, reject(reason) { throw new Error(reason); }, random: () => (seed = seed * 16807 % 2147483647) / 2147483647, setTimer() {}, clearTimer() {} };
const players = ["a", "b", "c"].map((id) => ({ id, name: id }));
const state = game.setup(ctx);
for (const p of players) game.onJoin(state, p, ctx);
const move = (id, msg) => game.onMessage(state, players.find((p) => p.id === id), msg, ctx);
const tallies = () => Object.fromEntries(Object.entries(state.people).map(([id, p]) => [id, [p.right, p.drawn]]));

move("a", { type: "start" });
for (let turn = 0; turn < 6; turn++) {
  const artist = state.drawer, others = ["a", "b", "c"].filter((id) => id !== artist);
  move(artist, { type: "choose", n: 0 });
  // First everyone guesses, then nobody does, then only one person does.
  if (turn === 0) for (const id of others) move(id, { type: "guess", text: state.word });
  if (turn === 2) move(others[0], { type: "guess", text: state.word });
  if (state.phase === "drawing") game.onTimer(state, "phase", ctx);
  assert.equal(state.phase, "reveal");
  game.onTimer(state, "phase", ctx);
}
assert.equal(state.phase, "over");
assert.deepEqual(tallies(), { a: [1, 1], b: [1, 0], c: [1, 1] }, "A drawing counts once, however many people guess it");

move("a", { type: "start" });
assert.deepEqual(tallies(), { a: [0, 0], b: [0, 0], c: [0, 0] }, "A new game starts from nothing");
console.log("ok");

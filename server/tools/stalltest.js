#!/usr/bin/env node
//  T-760: check the stall watch (src/core/stall.js) turn by turn, without an emulator. Run: node server/tools/stalltest.js (T-832: and its log lines)
const assert = require("assert");
const stall = require("../src/core/stall");
stall.setLogger(() => {});   // case 6 reads the lines

function frame({ map = "3-19", name = "ROUTE1", seen = 40, battle = false } = {}) {
    const grid = [Array.from({ length: 50 }, (_, i) => (i < seen ? 1 : null))];
    return { current_trainer_data: { position: { map_id: map, map_name: name } }, minimap_data: { grid }, is_in_battle: battle };
}
function run(state, from, to, f, onTurn) {
    const asked = [];
    for (let step = from; step <= to; step++) {
        if (onTurn) onTurn(step, state);
        if (stall.observe(state, f(step), step)) asked.push(step);
    }
    return asked;
}

//  1. Twelve quiet turns on one map ask once; the gap keeps it from asking again for 25.
let s = {};
let asked = run(s, 0, 60, () => frame());
assert.deepStrictEqual(asked, [12, 37], `asked at ${asked}`);

//  2. A newly seen tile restarts the count.
s = {};
asked = run(s, 0, 30, (step) => frame({ seen: step === 10 ? 41 : step > 10 ? 41 : 40 }));
assert.deepStrictEqual(asked, [22], `new tile: asked at ${asked}`);

//  3. A new map restarts it; a battle restarts it.
s = {};
asked = run(s, 0, 30, (step) => frame({ map: step < 8 ? "3-0" : "3-19" }));
assert.deepStrictEqual(asked, [20], `new map: asked at ${asked}`);
s = {};
asked = run(s, 0, 30, (step) => frame({ battle: step >= 5 && step <= 9 }));
assert.deepStrictEqual(asked, [21], `battle (last battle turn 9): asked at ${asked}`);

//  4. Asking the pathfinder is not a stall.
s = {};
asked = run(s, 0, 30, () => frame(), (step, st) => { if (step === 6) stall.pathAsked(st, step); });
assert.deepStrictEqual(asked, [18], `path asked: asked at ${asked}`);

//  5. The prompt names the map, the turns and the tool.
s = {};
run(s, 0, 12, () => frame());
const text = stall.formatForPrompt({ mapName: "ROUTE1", turns: 12 });
assert.ok(/ROUTE1 for 12 turns/.test(text) && /path_to_location/.test(text) && /<going_nowhere>/.test(text));
assert.strictEqual(stall.formatForPrompt(null), "");
assert.strictEqual(stall.exploredCount({ grid: [[1, null, 2], [null]] }), 2);

//  6. T-832: each ask is one log line, and a battle that breaks a count already halfway there is another.
const lines = [];
stall.setLogger((l) => lines.push(l));
s = {};
asked = run(s, 0, 30, (step) => frame({ battle: step >= 8 && step <= 9 }));
assert.deepStrictEqual(asked, [21], `battle at 8: asked at ${asked}`);
assert.deepStrictEqual(lines, [
    "INFO: [stall] a battle restarted the count on ROUTE1 after 8 quiet turns (T-760)",
    "INFO: [stall] asked: going_nowhere on ROUTE1, 12 quiet turns, 12 with nothing new seen (T-760)",
], lines.join("\n"));
lines.length = 0;
s = {};
run(s, 0, 11, (step) => frame({ battle: step === 3 }));   // under half the count: not worth a line
assert.deepStrictEqual(lines, []);
stall.setLogger((l) => console.log(l));

console.log("stalltest: the stall watch asks when it should, and only then");

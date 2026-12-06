#!/usr/bin/env node
//  T-735: check type_name's key plan against the naming screen's own rules, without an emulator.
//  The simulator below is pokefirered src/naming_screen.c's HandleDpadMovement, HandleKeyboardEvent and
//  AddTextCharacter, transcribed: run every name from every cursor position and see that the text comes out right
//  and OK is pressed (or, for a full name, that the cursor was sent to OK). Run: node server/tools/namingtest.js
const assert = require("assert");
const { planNameKeys, keyPressRefusal, UPPER_ROWS } = require("../src/ai/namingScreen");

const COLS = 8, ROWS = 4, BUTTONS = 3;
const KEY_TO_BUTTON = [0, 1, 1, 2];
const BUTTON_TO_KEY = [0, 0, 3];

function simulate(start, keys, maxChars) {
  let { x, y, text } = start;
  let buttonId = start.buttonId ?? 0;    // tButtonId: the key row saved when moving onto the buttons
  let done = false, full = false;
  for (const k of keys) {
    if (done || full) return { error: `key '${k}' sent after the screen stopped taking input`, text };
    if (k === "b") { text = text.slice(0, -1); continue; }
    if (k === "a") {
      if (x === COLS) {
        if (y === 2) { done = true; continue; }
        if (y === 1) { text = text.slice(0, -1); continue; }
        return { error: "pressed PAGE", text };
      }
      const ch = UPPER_ROWS[y][x];
      if (ch === undefined) return { error: `A on an empty cell (${x},${y})`, text };
      text += ch;
      if (text.length === maxChars) { full = true; x = COLS; y = 2; }
      continue;
    }
    const dx = k === "left" ? -1 : k === "right" ? 1 : 0;
    const dy = k === "up" ? -1 : k === "down" ? 1 : 0;
    const prevX = x;
    x += dx; y += dy;
    if (x < 0) x = COLS;
    if (x > COLS) x = 0;
    if (dx !== 0) {
      if (x === COLS) { buttonId = y; y = KEY_TO_BUTTON[y]; }
      else if (prevX === COLS) { y = y === 1 ? buttonId : BUTTON_TO_KEY[y]; }
    }
    if (x === COLS) { if (y < 0) y = BUTTONS - 1; if (y >= BUTTONS) y = 0; }
    else { if (y < 0) y = ROWS - 1; if (y >= ROWS) y = 0; }
  }
  return { text, done, full };
}

const names = ["GPT", "WREN", "ASH", "KAI", "ZEPHYR", "QUILL", "MO, JO", "A.B", "ZZYZX", "ABCDEFG", "Lumen", "TUVWXYZ"];
const starts = [];
for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) starts.push({ x, y, area: "keys" });
for (let y = 0; y < BUTTONS; y++) starts.push({ x: COLS, y, area: "buttons" });

let checked = 0;
for (const maxChars of [7, 10]) {
  for (const name of names) {
    for (const s of starts) {
      for (const pre of ["", "AB", "XYZQ"]) {
        const ns = { phase: "active", currentPage: "UPPER", maxChars, text: pre, cursor: s, keyboard: { colCount: COLS } };
        const plan = planNameKeys(ns, name);
        const want = name.toUpperCase();
        if (want.length > maxChars) { assert.ok(!plan.ok, `${name} should not fit ${maxChars}`); continue; }
        assert.ok(plan.ok, `${name}: ${plan.error}`);
        //  BACK (button row 1) remembers the key row it was entered from; try each, the plan must not depend on it.
        for (let buttonId = 0; buttonId < ROWS; buttonId++) {
          const r = simulate({ x: s.x, y: s.y, text: pre, buttonId }, plan.keys, maxChars);
          assert.ok(!r.error, `${name} from (${s.x},${s.y}) with '${pre}': ${r.error}`);
          assert.strictEqual(r.text, want, `${name} from (${s.x},${s.y}) with '${pre}' typed '${r.text}'`);
          if (want.length === maxChars) assert.ok(r.full && !plan.confirmed, `${name}: a full name should stop at OK`);
          else assert.ok(r.done && plan.confirmed, `${name}: OK was not pressed`);
          checked++;
        }
      }
    }
  }
}
assert.ok(!planNameKeys({ phase: "active", currentPage: "LOWER", maxChars: 7, cursor: { x: 0, y: 0 } }, "GPT").ok);
assert.ok(!planNameKeys({ phase: "active", currentPage: "UPPER", maxChars: 7, cursor: { x: 0, y: 0 } }, "R2-D2").ok);
assert.ok(!planNameKeys(null, "GPT").ok);
//  T-773: key_press on the grid is refused, except confirming, jumping to OK and deleting; off the grid, never.
const onKeys = { phase: "active", cursor: { x: 3, y: 2, area: "keys" } };
const onOk = { phase: "active", cursor: { x: 8, y: 2, area: "buttons" } };
for (const keys of [["right", "a"], ["a"], ["down"], ["select"], ["b", "b", "left", "a"]]) assert.ok(keyPressRefusal(onKeys, keys), `refused ${keys}`);
assert.ok(/type_name/.test(keyPressRefusal(onKeys, ["a"])));
for (const keys of [["b", "b", "b"], ["start"], ["start", "b"]]) assert.strictEqual(keyPressRefusal(onKeys, keys), null, `allowed ${keys}`);
assert.strictEqual(keyPressRefusal(onOk, ["a"]), null);
assert.ok(keyPressRefusal(onOk, ["left", "a"]));
assert.strictEqual(keyPressRefusal(null, ["up", "a"]), null);
console.log(`namingtest: ${checked} plans typed exactly, OK pressed or left for a full name`);

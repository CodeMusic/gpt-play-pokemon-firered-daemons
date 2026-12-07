#!/usr/bin/env node
//  T-802: the wait for a mind that is away, and an answer cut short. No model is called. Run: node server/tools/mindwaittest.js
const assert = require("assert");
const w = require("../src/core/mindWait");
const { makeResponsesCreate } = require("../src/ai/chatBridge");
console.log = ((log) => (s) => (/^\[mind\]/.test(s) ? null : log(s)))(console.log);

(async () => {
  let up = false, asked = 0;
  const ai = { responses: { create: async () => { asked++; if (!up) throw Object.assign(new Error("away"), { status: 502 }); return {}; } } };
  assert.strictEqual(await w.ready(ai, "m", "openrouter"), true); assert.strictEqual(asked, 0);   // paid: never asked
  assert.strictEqual(await w.ready(ai, "m", "seer"), false);                                       // away at the start
  assert.strictEqual(await w.ready(ai, "m", "mind:seer"), false);
  up = true;
  assert.strictEqual(await w.ready(ai, "m", "seer"), true); assert.strictEqual(asked, 3);
  assert.strictEqual(await w.ready(ai, "m", "seer"), true); assert.strictEqual(asked, 3);         // well: not asked again
  w.doubt();
  assert.strictEqual(await w.ready(ai, "m", "seer"), true); assert.strictEqual(asked, 4);         // after an error, once

  const answering = (chunks) => makeResponsesCreate({ chat: { completions: { create: async () => (async function* () { yield* chunks; })() } } });
  const read = async (chunks) => { let last; for await (const e of await answering(chunks)({ model: "m", input: [], stream: true })) last = e; return last; };
  const piece = { choices: [{ delta: { content: "half an" } }] };
  await assert.rejects(read([piece]), /cut short/);
  await assert.rejects(read([]), /cut short/);
  assert.strictEqual((await read([piece, { choices: [{ delta: {}, finish_reason: "stop" }] }, { choices: [], usage: {} }])).type, "response.completed");
  assert.strictEqual((await read([piece, { choices: [{ finish_reason: "length" }] }])).type, "response.completed");
  console.log("mindwaittest: waits for a local mind, never asks a paid one, and refuses half an answer");
})().catch((e) => { console.error(e); process.exit(1); });

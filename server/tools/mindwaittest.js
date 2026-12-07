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
  await assert.rejects(read([{ choices: [{ delta: {}, finish_reason: "stop" }] }]), /cut short/);   // LiteLLM's invented end

  //  Whole answers (seer): asked for unstreamed, given as the same events; a refusal fails the create() itself.
  process.env.DAEMONS_CHAT_STREAM = "0";
  let sent;
  const whole = (message, fail) => makeResponsesCreate({ chat: { completions: { create: async (b) => { sent = b; if (fail) throw fail; return { choices: [{ message, finish_reason: "tool_calls" }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } }; } } } });
  const events = [];
  for await (const e of await whole({ content: "<think>hm</think>Right.", tool_calls: [{ id: "c1", type: "function", function: { name: "key_press", arguments: "{\"keys\":[\"a\"]}" } }] })({ model: "m", input: [], stream: true })) events.push(e);
  assert.ok(!sent.stream);
  const done = events.at(-1).response;
  assert.strictEqual(events[0].type, "response.created");
  assert.strictEqual(done.output_text, "Right.");
  assert.deepStrictEqual(done.output.map((o) => o.type), ["reasoning", "message", "function_call"]);
  assert.strictEqual(done.output[2].arguments, "{\"keys\":[\"a\"]}");
  await assert.rejects(whole(null, Object.assign(new Error("away"), { status: 502 }))({ model: "m", input: [], stream: true }), /away/);
  w.doubt();
  assert.strictEqual(await w.ready(ai, "or-x", "seer"), true); assert.strictEqual(asked, 4);       // OpenRouter by another door
  console.log("mindwaittest: waits for a local mind, never asks a paid one, and refuses half an answer");
})().catch((e) => { console.error(e); process.exit(1); });

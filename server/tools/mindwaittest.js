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
  assert.strictEqual((await read([{ choices: [{ delta: {}, finish_reason: "stop" }] }])).type, "response.completed");   // empty but finished: a turn, or a paid mind is asked for ever

  //  Whole answers (seer): asked for unstreamed, given as the same events; a refusal fails the create() itself.
  process.env.DAEMONS_CHAT_STREAM = "0";
  let sent, reply, status = 200;
  const server = require("http").createServer((q, res) => { let b = ""; q.on("data", (d) => (b += d)); q.on("end", () => {
    sent = { ...JSON.parse(b), key: q.headers.authorization };
    res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(reply)); }); });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const whole = makeResponsesCreate({ baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: "sk-secret", timeout: 5000 });
  const call = { id: "c1", type: "function", function: { name: "key_press", arguments: "{\"keys\":[\"a\"]}" } };
  const ask = async (message, finish_reason = "tool_calls") => {
    reply = { choices: [{ message, finish_reason }], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } };
    const events = []; for await (const e of await whole({ model: "m", input: [], stream: true })) events.push(e);
    assert.strictEqual(events[0].type, "response.created");
    return events.at(-1).response;
  };
  let done = await ask({ content: "<think>hm</think>Right.", tool_calls: [call] });
  assert.ok(!sent.stream); assert.strictEqual(sent.key, "Bearer sk-secret");
  assert.strictEqual(done.output_text, "Right.");
  assert.deepStrictEqual(done.output.map((o) => o.type), ["reasoning", "message", "function_call"]);
  assert.strictEqual(done.output.at(-1).arguments, call.function.arguments);
  for (const content of ["<think>\n\n</think>\n\n", "<think>never closed", null, ""]) {
    assert.strictEqual((await ask({ content, tool_calls: [call] })).output.at(-1).type, "function_call", `the call survives ${content}`);
  }
  assert.strictEqual((await ask({ content: "" }, "stop")).output.length, 0);   // an empty answer is the agent's, and is told so
  status = 502; reply = { error: { message: "away" } };
  const err = await whole({ model: "m", input: [], stream: true }).catch((e) => e);
  assert.strictEqual(err.status, 502); assert.ok(!require("util").inspect(err, { depth: 9 }).includes("sk-secret"));
  status = 200; reply = {};
  await assert.rejects(whole({ model: "m", input: [], stream: true }), /nothing in it/);
  server.close();
  w.doubt();
  assert.strictEqual(await w.ready(ai, "or-x", "seer"), true); assert.strictEqual(asked, 4);       // OpenRouter by another door
  console.log("mindwaittest: waits for a local mind, never asks a paid one, and refuses half an answer");
})().catch((e) => { console.error(e); process.exit(1); });

// BRAIN: none -- is the mind there? asked before a turn is begun, never read by the agent
//  DAEMONS (T-802): AN OUTAGE OF THE MIND COSTS THE RUN NOTHING.
//
//  A turn that fails at the model call has already been half lived: the feelings have stepped (boredom rises), a hint
//  given once is spent, the player's message is taken. With the Tiiny unplugged for hours that is a bored agent with
//  no hints. So at the start, and after any error, a local mind is asked for one word BEFORE the next turn begins, and
//  asked again every half minute until it answers. A paid mind is not asked: each asking would cost.
const EVERY_MS = 30000;
let doubted = true;

function doubt() { doubted = true; }

function isLocal(mind) { return /^(seer|tiiny|mind:(seer|tiiny|other))$/.test(String(mind || "")); }

//  True when the turn may begin. False means: wait `EVERY_MS` and come round again (so a pause, or a mind changed from
//  the dashboard, is noticed while waiting).
async function ready(openai, model, mind = process.env.DAEMONS_MIND_RESOLVED) {
  if (!doubted || !isLocal(mind) || /^or-/.test(model)) return true;   // an or- name is OpenRouter's, whoever passes it on
  try {
    await openai.responses.create({ model, input: [{ role: "user", content: [{ type: "input_text", text: "Say ok." }] }],
      max_output_tokens: 5, stream: false }, { timeout: 120000, maxRetries: 0 });
    doubted = false;
    return true;
  } catch (e) {
    console.log(`[mind] ${mind} is not answering (${e.status || e.code || e.name || "error"}); asking again in ${EVERY_MS / 1000}s, no turn begun`);
    return false;
  }
}

module.exports = { doubt, ready, isLocal, EVERY_MS };

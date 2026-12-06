// BRAIN: motor cortex (a learned sequence) -- a chosen name, spelled out on the naming grid in one go
//  DAEMONS (T-735): THE NAMING SCREEN, TYPED BY THE HARNESS.
//
//  The T-50 run of 2026-12-02 spent 110 turns on the two naming screens -- the first attempt all seventy of its turns
//  -- moving a cursor one key a turn and losing its place on the grid (docs/playtest-t50-2026-12-02.md, item 3). A
//  fifth of the run's budget, spent on a keyboard. So the agent still CHOOSES the name (the brief's rules for the
//  rival and the nicknames stand: a name is decided before the grid is touched), and `type_name` turns the choice
//  into key presses here, from the cursor the bridge reads out of RAM (firered_bridge/ui/menus.py
//  get_naming_screen_state).
//
//  The movement rules are the game's own (pokefirered src/naming_screen.c HandleDpadMovement):
//    - the letter keys are a grid of KBROW_COUNT=4 rows by the page's column count (8 on the letter pages); UP and
//      DOWN wrap within the keys;
//    - one column past the last is the BUTTON column (PAGE, BACK, OK). Moving onto it maps key row 0->PAGE, 1 and
//      2->BACK, 3->OK; moving off it maps PAGE->row 0, OK->row 3, and BACK->"the row you came from", which this
//      cannot know -- so the plan never leaves the button column from BACK;
//    - LEFT from column 0 wraps onto the button column, so the plan never wraps horizontally;
//    - B deletes a character from anywhere; A on a key adds it, and the character that fills the name sends the
//      cursor to OK by itself (with input briefly off), so a full name stops there and the agent confirms.
//  Only the UPPER page is typed. The handler (tools.js) turns the page to UPPER with SELECT first and reads the cursor
//  again after each swap, so nothing here guesses at the swap's cursor rules. Names in this game are written in
//  capitals anyway, and a lower-case request is raised to capitals.

const KBROW_COUNT = 4;
const UPPER_ROWS = ["ABCDEF .", "GHIJKL ,", "MNOPQRS", "TUVWXYZ"];
const BUTTON_ROW_OK = 2;
const BUTTON_ROW_PAGE = 0;

function findKey(ch) {
  for (let y = 0; y < UPPER_ROWS.length; y++) {
    const x = UPPER_ROWS[y].indexOf(ch);
    if (x >= 0) return { x, y };
  }
  return null;
}

//  Vertical steps from row a to row b inside the keys, the short way round (the keys wrap).
function verticalSteps(a, b) {
  const down = (b - a + KBROW_COUNT) % KBROW_COUNT;
  const up = (a - b + KBROW_COUNT) % KBROW_COUNT;
  return down <= up ? Array(down).fill("down") : Array(up).fill("up");
}

function horizontalSteps(a, b) {
  return b >= a ? Array(b - a).fill("right") : Array(a - b).fill("left");
}

/**
 * Plan the key presses that type `name` on the naming screen `ns` (the bridge's namingScreen state).
 * @returns {{ ok: true, keys: string[], name: string, confirmed: boolean, note: string } | { ok: false, error: string }}
 */
function planNameKeys(ns, rawName) {
  if (!ns || typeof ns !== "object") return { ok: false, error: "The naming screen is not open." };
  if (ns.phase && ns.phase !== "active") return { ok: false, error: "The naming screen is still opening. Send a single 'a' or wait a turn, then type_name again." };
  if (ns.currentPage && ns.currentPage !== "UPPER") {
    return { ok: false, error: `The keyboard is on its ${ns.currentPage} page. Press 'select' until it shows UPPER, then type_name again.` };
  }
  const colCount = Number(ns?.keyboard?.colCount) || 8;
  const maxChars = Number(ns.maxChars) > 0 ? Number(ns.maxChars) : 7;
  const name = String(rawName || "").toUpperCase().replace(/\s+/g, " ").trim();
  if (!name) return { ok: false, error: "type_name needs the name you chose." };
  if (name.length > maxChars) return { ok: false, error: `"${name}" is ${name.length} letters and this name holds ${maxChars}. Choose a shorter one.` };
  const bad = [...name].filter((ch) => !findKey(ch));
  if (bad.length) return { ok: false, error: `type_name types the letters A-Z, space, '.' and ','; not ${[...new Set(bad)].map((c) => `'${c}'`).join(", ")}.` };

  const keys = [];
  //  Clear what is already there (B deletes one character from anywhere on the screen).
  const existing = String(ns.text || "").replace(/\s+$/, "");
  for (let i = 0; i < existing.length; i++) keys.push("b");

  let x = Number(ns?.cursor?.x) || 0;
  let y = Number(ns?.cursor?.y) || 0;
  if (ns?.cursor?.area === "buttons" || x >= colCount) {
    //  On the button column: go up to PAGE (rows wrap there too: OK->BACK->PAGE), then LEFT lands on key row 0.
    const ups = (y - BUTTON_ROW_PAGE + 3) % 3;
    for (let i = 0; i < ups; i++) keys.push("up");
    keys.push("left");
    x = colCount - 1;
    y = 0;
  }

  for (const ch of name) {
    const k = findKey(ch);
    keys.push(...verticalSteps(y, k.y), ...horizontalSteps(x, k.x), "a");
    x = k.x;
    y = k.y;
  }

  if (name.length === maxChars) {
    //  The last letter filled the name: the game moves the cursor to OK itself, with input off for a moment, so any
    //  key sent now could be lost or move it off again. Stop; the agent confirms.
    return { ok: true, keys, name, confirmed: false,
             note: `Typed ${name}, which fills the name; the cursor moves to OK by itself. Press 'a' to confirm it.` };
  }
  //  To OK: key row 3, then RIGHT onto the button column, which maps row 3 to OK. Then A.
  keys.push(...verticalSteps(y, 3), ...horizontalSteps(x, colCount), "a");
  return { ok: true, keys, name, confirmed: true, note: `Typed ${name} and pressed OK.` };
}

//  T-773: ON THE GRID, LETTERS GO THROUGH type_name. The 6 December run was shown the grid and the rule, chose
//  key_press anyway, and spent twenty-five turns spelling III, HPW, TCI and GGG before settling for GN. So key_press is
//  refused there, except what type_name leaves to the agent: 'a' on OK to confirm, 'start' (which jumps to OK), and
//  'b' (which deletes). Returns null when the keys may go, else the message to give the agent.
function keyPressRefusal(ns, keys) {
  if (!ns || typeof ns !== "object" || !Array.isArray(keys) || keys.length === 0) return null;
  const k = keys.map((x) => String(x).toLowerCase());
  if (k.every((x) => x === "b" || x === "start")) return null;
  if (k.length === 1 && k[0] === "a" && ns?.cursor?.area === "buttons") return null;
  return "Error: the naming screen is open. Do not spell a name with key_press -- decide the name and send it with "
    + "type_name (for example {\"type\": \"type_name\", \"name\": \"GPT\"}); the harness clears what is there, types it and "
    + "moves to OK. key_press here takes only 'a' on OK to confirm, 'start' to jump to OK, or 'b' to delete.";
}

module.exports = { planNameKeys, keyPressRefusal, UPPER_ROWS, BUTTON_ROW_OK };

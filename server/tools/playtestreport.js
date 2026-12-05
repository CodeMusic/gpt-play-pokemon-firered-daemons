#!/usr/bin/env node
//  T-738: what a playtest run said about the game, from its data folder -- the playtest entries by kind, and the
//  asides that carry a reaction (src/core/asideReactions.js), the ones naming the words marked W.
//  Run: node server/tools/playtestreport.js [DATA_DIR]   (default: the server's data folder, as DAEMONS_DATA_DIR sets it)
const fs = require("fs");
const path = require("path");
const reactionsOf = require("../src/core/asideReactions");
const { tally } = require("../src/core/playtest");

const dir = path.resolve(process.argv[2] || process.env.DAEMONS_DATA_DIR || path.join(__dirname, "..", "data"));
function load(name) {
    try { return JSON.parse(fs.readFileSync(path.join(dir, name), "utf8")); } catch { return []; }
}
const playtest = load("playtest.json");
const asides = load("asides.json");

const t = tally(playtest);
console.log(`${dir}`);
console.log(`playtest: ${playtest.length} entries -- ${t.CONFUSED} CONFUSED, ${t.DISLIKED} DISLIKED, ${t.LIKED} LIKED`);
for (const e of playtest) console.log(`  ${String(e.step).padStart(5)} ${e.kind.padEnd(8)} ${e.about} | ${e.note}`);
const r = reactionsOf.reactions(asides);
const c = reactionsOf.count(asides);
console.log(`asides: ${c.asides} kept, ${c.reactions} distinct reactions, ${c.writing} of them about the words`);
for (const x of r) console.log(`  ${String(x.step ?? "").padStart(5)} ${x.writing ? "W" : " "} ${x.text.slice(0, 160)}`);

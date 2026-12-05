// BRAIN: none -- a reading of the asides for the builders, never read back to the agent
//  DAEMONS (T-738): THE ASIDES THAT CARRY A REACTION, COUNTED.
//
//  The 2 December run's playtest tool spoke five times in 350 turns, every time about where to walk, while its
//  three hundred asides held the reactions it never filed: "that screen looks like cold storage, not the bag"
//  (docs/playtest-t50-2026-12-02.md, item 5). So a playtest's record is the entries AND the asides that react to
//  something, and this finds the second kind: an aside saying how a thing in the game landed (it looked like,
//  read like, felt, was liked, confused, surprised), as against one narrating the next key press.
//
//  It is a heuristic and is meant to be read, not trusted: `reactions()` returns the asides themselves so a person
//  can look. Repeats are counted once -- the agent restates the same aside turn after turn ("I'm frustrated
//  because ..." thirty times in the 4 December run), and thirty of one reaction is one reaction.
//  `aboutWriting` marks the ones that name the words: a line, a sign, a name, a word on screen.

const REACTION = new RegExp([
    "looks? like", "looked like", "reads? like", "sounds? like", "seems? like", "feels?", "felt",
    "i (?:really )?(?:like|love|liked|loved|hate|hated|enjoy|enjoyed)", "annoy", "confus", "frustrat", "surpris",
    "weird", "strange", "odd\\b", "funny", "charming", "creepy", "beautiful", "lovely", "satisfying", "boring",
    "i (?:thought|expected|assumed|guessed)", "didn'?t (?:understand|expect|know what)", "not sure what .* means?",
    "what does .* mean", "makes? (?:no )?sense", "misleading", "unclear",
].join("|"), "i");

const WRITING = new RegExp([
    "\\bsign\\b", "\\bsigns\\b", "\\bline\\b", "\\bword\\b", "\\bwords\\b", "\\bname\\b", "\\bnamed\\b", "\\btext\\b",
    "\\bsaid\\b", "\\bsays\\b", "\\bsay\\b", "dialog", "message", "\\bmeans?\\b", "\\bmeant\\b", "\\bcalled\\b",
    "\\bwrote\\b", "\\bwritten\\b", "\\bread\\b", "\\bpage\\b", "\"[^\"]{3,}\"", "“[^”]{3,}”",
].join("|"), "i");

function textOf(a) {
    return String(a && typeof a === "object" ? a.text : a || "");
}

function isReaction(text) {
    return REACTION.test(String(text || ""));
}

function aboutWriting(text) {
    return WRITING.test(String(text || ""));
}

//  The same aside restated: compare the opening words, lower-cased, digits and punctuation dropped -- the agent's
//  repeats differ in a coordinate or a trailing clause, not in how they begin.
function sameKey(text) {
    return String(text || "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
}

/** The asides that carry a reaction, each distinct one once (the first time it was said), oldest first. */
function reactions(asides) {
    const seen = new Set();
    const out = [];
    for (const a of (Array.isArray(asides) ? asides : [])) {
        const text = textOf(a).trim();
        if (!text || !isReaction(text)) continue;
        const key = sameKey(text);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ step: a && typeof a === "object" ? a.step ?? null : null, text, writing: aboutWriting(text) });
    }
    return out;
}

/** { asides, reactions, writing }: how many asides, how many distinct reactions, how many of those name the words. */
function count(asides) {
    const r = reactions(asides);
    return { asides: Array.isArray(asides) ? asides.length : 0, reactions: r.length, writing: r.filter((x) => x.writing).length };
}

module.exports = { isReaction, aboutWriting, reactions, count };

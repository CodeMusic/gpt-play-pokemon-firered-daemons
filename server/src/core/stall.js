// BRAIN: none -- a watch on the map, for one prompt line: going nowhere, by the tiles
//  DAEMONS (T-760): A STALL ON ONE MAP POINTS THE AGENT AT path_to_location.
//
//  The 4 December run spent its last fifty-five turns on Route 1 pressing keys toward a ledge row, column after
//  column, and called path_to_location once on that map (docs/playtest-t50-2026-12-04.md, item 2). The pathfinder
//  already answers an unexplored target with the nearest tile it can reach; nothing told the agent to ask it.
//
//  `consultNudge` notices being stuck by the FEELINGS. This notices it by the MAP, which is a fact rather than a
//  mood: the same map, no tile of it newly seen, no path asked for, for STALL_TURNS turns. A battle is not a stall
//  (the map cannot grow during one), so it restarts the count; so does a new map, a newly seen tile, or a
//  path_to_location call. Asked once, then not again for NUDGE_GAP turns, answered or not.

const STALL_TURNS = 12;
const NUDGE_GAP = 25;

function exploredCount(minimap) {
    const grid = minimap && Array.isArray(minimap.grid) ? minimap.grid : null;
    if (!grid) return null;
    let n = 0;
    for (const row of grid) if (Array.isArray(row)) for (const id of row) if (id != null) n++;
    return n;
}

/**
 * Call once a turn with the fresh game data. Sets `state.stallNudge` to { mapName, turns } on the turn to ask, else null.
 */
function observe(state, gameDataJson, step) {
    state.stallNudge = null;
    const pos = gameDataJson?.current_trainer_data?.position || {};
    const mapId = pos.map_id != null ? String(pos.map_id) : null;
    const explored = exploredCount(gameDataJson?.minimap_data);
    const inBattle = Boolean(gameDataJson?.is_in_battle || gameDataJson?.battle_data?.in_battle);
    const now = Number(step) || 0;
    const s = state.stall || (state.stall = { mapId: null, explored: null, since: now, lastPath: -Infinity, lastNudge: -Infinity });

    if (inBattle || mapId == null || explored == null || mapId !== s.mapId || explored > (s.explored ?? -1)) {
        s.mapId = mapId;
        s.explored = explored;
        s.since = now;
        return null;
    }
    const quiet = now - Math.max(s.since, Number.isFinite(s.lastPath) ? s.lastPath : -Infinity);
    if (quiet < STALL_TURNS || now - s.lastNudge < NUDGE_GAP) return null;
    s.lastNudge = now;
    state.stallNudge = { mapName: String(pos.map_name || mapId), turns: now - s.since };
    return state.stallNudge;
}

/** tools.js calls this when path_to_location is used, so asking the pathfinder is never taken for a stall. */
function pathAsked(state, step) {
    if (!state.stall) state.stall = { mapId: null, explored: null, since: Number(step) || 0, lastPath: -Infinity, lastNudge: -Infinity };
    state.stall.lastPath = Number(step) || 0;
}

function formatForPrompt(nudge) {
    if (!nudge) return "";
    return `
<going_nowhere>
You have been on ${nudge.mapName} for ${nudge.turns} turns and have not seen a single new tile of it. Pressing keys a
few at a time is how a route gets lost: a column tried, forgotten, tried again.

Call \`path_to_location\` with the tile you are actually trying to reach -- the exit, or the far edge you need, even
if it is still ❓. If it can route there, it walks you there. If it cannot, it tells you why and names the nearest tile
it CAN reach toward it: go there with \`path_to_location\`, look at what opens up, and ask again.

A ⛛ ledge is one-way: you can hop down it, never climb it, and the way up is always round its end. The pathfinder
already knows that; let it find the gap.
</going_nowhere>`;
}

module.exports = { observe, pathAsked, formatForPrompt, exploredCount, STALL_TURNS, NUDGE_GAP };

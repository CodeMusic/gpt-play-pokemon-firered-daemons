// BRAIN: cortex.prefrontal (hold) -- working memory: the context built fresh each turn
const fs = require("fs").promises;
const path = require("path");

const { state } = require("../state/stateManager");
const { config } = require("../config");
const { gameAreaToMarkdown, minimapToMarkdown } = require("../formatters/markdownFormatter");


//  DAEMONS (T-319): every prompt says WHICH MARKS are held, by name, and which UNDERSTANDINGS have been arrived at.
//  The bridge reads both out of RAM (snapshot.py); the words for an understanding follow its UNDERSTANDINGS table.
const UNDERSTANDING_WORDS = {
  //  2026-10-20: each by the name the game gives it (T-252), then where it was arrived at.
  EVENT_UNDERSTANDING_FIRST: "STILL: TANOBY's last chamber read; DOLDRUM CAVE can be read",
  EVENT_UNDERSTANDING_SCHOOL: "NAMING: from the CALLOW SCHOOL, the TEXTBOOK and the exam",
  EVENT_UNDERSTANDING_READING: "NOTICE: from BRAZEN's Reading Room, with REVEAL",
  EVENT_UNDERSTANDING_NOTES: "REFLECT: from QUICKSILVER's notes, the run logs and THE FILE",
  EVENT_UNDERSTANDING_SCORN: "STANCE: from beating SCORN, and seeing what he counted",
  EVENT_UNDERSTANDING_RETURN: "MEND: from meeting TY and finding CRYSTAL",
  EVENT_UNDERSTANDING_GUIDE: "PRACTICE: from reading the GUIDE to its end",
};
//  T-319 (2026-10-20): the SONGBOOK by title (snapshot.py's SONGS) -- titles only, never a song's notes -- and the sky
//  overhead (T-415), so the agent can weigh a weather's boost in the next battle.
const SONG_TITLES = {
  EVENT_SONG_FIR: "O CHRISTMAS TREE",
  EVENT_SONG_1: "TWELVE DAYS OF DECEMBER",
  EVENT_SONG_2: "THE REALIZATION",
  EVENT_SONG_3: "FORGIVENESS OFFERED",
  EVENT_SONG_4: "SEQUEL THE GUARDIAN",
  EVENT_SONG_5: "HARMONY IN BALANCE",
  EVENT_SONG_6: "THE SHIMMERING CANVAS",
  EVENT_SONG_7: "REFLECTIONS WITHIN",
};
const SKY_WORDS = {
  EVENT_WEATHER_RAIN: "rain (FLOW lifted, ENTROPY weakened)",
  EVENT_WEATHER_STORM: "a thunderstorm (rain, and SIGNAL lifted)",
  EVENT_WEATHER_SNOW: "snow (hail in battle)",
  EVENT_WEATHER_FOG: "fog (LATENT lifted)",
  EVENT_WEATHER_WIND: "wind (VECTOR lifted)",
};
function formatMarksAndUnderstandings(trainer, events) {
  const marks = Object.entries(trainer?.badges || {}).filter(([, have]) => have).map(([name]) => `${name} MARK`);
  const held = Object.entries(UNDERSTANDING_WORDS).filter(([key]) => events && events[key] === true).map(([, w]) => w);
  const songs = Object.entries(SONG_TITLES).filter(([key]) => events && events[key] === true).map(([, w]) => w);
  const sky = Object.entries(SKY_WORDS).find(([key]) => events && events[key] === true);
  const instrument = events && events.EVENT_GOT_INSTRUMENT === true;
  return `<marks_held count="${marks.length}">${marks.length ? escapeXml(marks.join(", ")) : "none yet"}</marks_held>
  <understandings count="${held.length}">${held.length ? escapeXml(held.join("; ")) : "none yet"}</understandings>
  <songbook instrument="${instrument ? "held" : "not yet"}">${songs.length ? escapeXml(songs.join("; ")) : "no songs yet"}</songbook>
  <weather>${sky ? escapeXml(sky[1]) : "clear"}</weather>`;
}

function escapeXml(text) {
  if (text == null) return "";
  return String(text);
    // .replace(/&/g, "&amp;")
    // .replace(/</g, "&lt;")
    // .replace(/>/g, "&gt;")
    // .replace(/"/g, "&quot;")
    // .replace(/'/g, "&apos;");
}

function formatMemoryStructured(memoryObj) {
  const entries = memoryObj && typeof memoryObj === "object" ? Object.entries(memoryObj) : [];
  if (entries.length === 0) return "<memory />\n";

  const lines = ["<memory>"];
  for (const [k, v] of entries) {
    lines.push(`  <item key="${escapeXml(k)}">${escapeXml(v)}</item>`);
  }
  lines.push("</memory>");
  return lines.join("\n") + "\n";
}

//  Who it has been so far, in its own words.
//
//  The inner voice kept collapsing into whatever shape the field description
//  last pushed it toward -- fragments, then "I am..." on every line, then
//  clipped procedural notes. Three rewrites, three degenerate registers, and
//  the reason is that each aside was written with nothing to be consistent
//  WITH. A voice needs a speaker.
//
//  This is that speaker: a handful of standing observations the agent has made
//  about its own play, written by `reflect` and read back every turn. It is
//  deliberately NOT instructions -- it is a description, and the aside field
//  points at it rather than restating it.
function formatSelfModel(selfModel) {
  const items = Array.isArray(selfModel) ? selfModel.filter((s) => s?.text) : [];
  if (!items.length) return "<self />\n";
  const lines = ["<self>",
    "  <note>The player you are becoming, in your own words -- each one a habit",
    "  you have learned, not a fault you keep. Your inner voice belongs to this",
    "  person: speak like them, not like a status line. When you notice one of",
    "  these again, repeat its wording exactly so it is counted.</note>"];
  for (const s of items) {
    //  The count is the point of keeping it: something noticed four times is
    //  more true of you than something noticed once, and the model should be
    //  able to tell those apart.
    const n = Number(s.count) || 1;
    lines.push(`  <observation step="${Number(s.step) || 0}"${n > 1 ? ` noticed="${n} times"` : ""}>`
      + `${escapeXml(s.text)}</observation>`);
  }
  lines.push("</self>");
  return lines.join("\n") + "\n";
}

function formatRecentMarkers(markers, lastVisitedMaps, isInDialog) {
  if (!markers || typeof markers !== "object" || Object.keys(markers).length === 0) {
    return "<markers>No markers set</markers>\n";
  }

  if (isInDialog) {
    return "<markers>Markers are not visible in dialogue</markers>\n";
  }

  const visited = Array.isArray(lastVisitedMaps) ? lastVisitedMaps : [];
  const lastVisitedMapIds = new Set(visited.map((entry) => String(entry?.map_id ?? "")));
  const mapIdToName = new Map(
    visited
      .filter((e) => e && typeof e === "object" && e.map_id != null)
      .map((e) => [String(e.map_id), String(e.map_name || `Unknown Map (${e.map_id})`)])
  );

  const mapMarkerStrings = [];
  for (const [mapId, mapMarkers] of Object.entries(markers)) {
    if (!lastVisitedMapIds.has(String(mapId))) continue;
    if (!mapMarkers || typeof mapMarkers !== "object" || Object.keys(mapMarkers).length === 0) continue;

    const mapName =
      mapIdToName.get(String(mapId)) ||
      mapMarkers[Object.keys(mapMarkers)[0]]?.map_name ||
      `Unknown Map (${mapId})`;

    const sortedCoords = Object.keys(mapMarkers).sort((a, b) => {
      const [ax, ay] = a.split("_").map(Number);
      const [bx, by] = b.split("_").map(Number);
      if (ay !== by) return ay - by;
      return ax - bx;
    });

    const individualMarkerStrings = [];
    for (const coords of sortedCoords) {
      const marker = mapMarkers[coords];
      if (!marker || typeof marker !== "object") continue;
      const [x, y] = coords.split("_");
      individualMarkerStrings.push(`(${x}, ${y})=${marker.emoji} ${marker.label}`);
    }

    if (individualMarkerStrings.length === 0) continue;

    mapMarkerStrings.push(`  <map_markers map_id="${escapeXml(mapId)}" map_name="${escapeXml(mapName)}">
  ${individualMarkerStrings.map((s) => escapeXml(s)).join("\n    ")}
</map_markers>`);
  }

  if (mapMarkerStrings.length === 0) {
    return "<markers>No markers set in recently visited maps</markers>\n";
  }

  return `           
<markers>
Your current markers from recently visited maps:
${mapMarkerStrings.join("\n")}
Notes:
- The markers may be inaccurate since you defined them yourself.
- Fix or delete markers as soon as you notice they are inaccurate.
- Remember marker ownership: All markers are set by you—they are not extracted from RAM.
</markers>
\n`;
}

function formatObjectives(objectives, currentMapId, currentMapName) {
  if (!objectives || typeof objectives !== "object") return "<objectives />\n";

  const safe = (o) => (o && typeof o === "object" ? o : { short_description: "", description: "" });
  const primary = safe(objectives.primary);
  const secondary = safe(objectives.secondary);
  const third = safe(objectives.third);
  const others = Array.isArray(objectives.others) ? objectives.others : [];

  //  DAEMONS: an empty objectives block has to ASK, not just be empty.
  //
  //  A --fresh run wipes objectives.json, and what the model then reads is
  //  <primary short=""></primary> -- silent empty tags. Across a whole run it
  //  called update_objectives exactly zero times and wandered a bedroom with
  //  no stated goal at all. Nothing in 14,810 tokens of instruction ever says
  //  "these are blank and setting them is your job", and blank reads as
  //  "nothing here", the same way the unnamed staircase did.
  const nothingSet = !(primary.short_description || secondary.short_description
                       || third.short_description || others.length);

  const lines = ["<objectives>"];
  //  Written elsewhere? Say so. Coordinates in an objective mean nothing on a
  //  different map, and a confidently wrong destination is worse than none.
  //  No stamp at all means the objective predates the stamping, so we cannot
  //  tell which map it was written for -- and "cannot tell" has to be said,
  //  not skipped. This is the case that actually bit: a primary carried down
  //  the stairs still reading "stairs at (9, 2)", an upstairs coordinate,
  //  while the exits line named a door at (4, 9). Two instructions, no way to
  //  know the older one was stale. It self-heals: the next update_objectives
  //  stamps the map and this note stops.
  if (!nothingSet && !objectives.map_id && currentMapId) {
    lines.push(
      "  <!-- NOTE: these objectives carry no map stamp, so they may have been"
      + " written on a different map. Any coordinates below could refer to"
      + " somewhere else. Trust the exits listed above the grid instead, and"
      + " call update_objectives to restate the goal for this map. -->"
    );
  }
  if (!nothingSet && objectives.map_id && currentMapId && objectives.map_id !== currentMapId) {
    lines.push(
      `  <!-- NOTE: these objectives were written on map ${objectives.map_id}`
      + `${objectives.map_name ? " (" + objectives.map_name + ")" : ""} and you are now on `
      + `${currentMapId}${currentMapName ? " (" + currentMapName + ")" : ""}. Any coordinates below`
      + " refer to the OTHER map. Re-read the exits listed above and call update_objectives"
      + " before acting on them. -->"
    );
  }
  if (nothingSet) {
    lines.push(
      "  <!-- EMPTY. You have no objectives yet. Call update_objectives NOW,"
      + " before moving, and set a primary objective you can actually act on"
      + " this turn -- e.g. leaving this map by one of the exits listed above. -->"
    );
  }
  lines.push(
    `  <primary short="${escapeXml(primary.short_description || "")}">${escapeXml(primary.description || "")}</primary>`
  );
  lines.push(
    `  <secondary short="${escapeXml(secondary.short_description || "")}">${escapeXml(
      secondary.description || ""
    )}</secondary>`
  );
  lines.push(
    `  <third short="${escapeXml(third.short_description || "")}">${escapeXml(third.description || "")}</third>`
  );
  if (others.length > 0) {
    lines.push("  <others>");
    for (const o of others) {
      const oo = safe(o);
      lines.push(
        `    <objective short="${escapeXml(oo.short_description || "")}">${escapeXml(
          oo.description || ""
        )}</objective>`
      );
    }
    lines.push("  </others>");
  }
  lines.push("</objectives>");
  return lines.join("\n") + "\n";
}

function formatInventory(inventory) {
  if (!inventory || typeof inventory !== "object") return "<inventory />\n";

  const pocketOrder = ["item_pocket", "key_item_pocket", "ball_pocket", "tm_case", "berries_pocket"];
  const pocketLabels = {
    item_pocket: "Items",
    key_item_pocket: "Key Items",
    //  The bag says BOXES. This said "Balls", so the one pocket holding the
    //  thing it acquires daemons WITH was labelled in vanilla's word -- while
    //  the prompt never once said "bind". No wonder it had a party of one.
    ball_pocket: "Boxes",
    tm_case: "TM Case",
    berries_pocket: "Berries",
  };

  const lines = ["<inventory>"];
  let globalIdx = 0;

  for (const pocketName of pocketOrder) {
    const pocket = inventory[pocketName];
    if (!Array.isArray(pocket) || pocket.length === 0) continue;
    lines.push(`  <pocket name="${escapeXml(pocketLabels[pocketName] || pocketName)}">`);
    pocket.forEach(([itemName, qty], pocketIdx) => {
      lines.push(
        `    <item index_id="${globalIdx}" name="${escapeXml(itemName)}" quantity="${Number(qty) || 0}" pocket_index="${pocketIdx}" />`
      );
      globalIdx += 1;
    });
    lines.push("  </pocket>");
  }

  lines.push("</inventory>");
  return lines.join("\n") + "\n";
}

function formatPcItems(pcItems) {
  const items = Array.isArray(pcItems) ? pcItems : [];
  const lines = [`<pc_items slot_count="${items.length}/50">`];
  if (items.length === 0) {
    lines.push("  <info>PC is empty</info>");
    lines.push("</pc_items>");
    return lines.join("\n") + "\n";
  }

  items.forEach((item, idx) => {
    lines.push(
      `  <item index_id="${idx}" name="${escapeXml(item?.name || "")}" quantity="${Number(item?.quantity) || 0}" />`
    );
  });
  lines.push("</pc_items>");
  return lines.join("\n") + "\n";
}

//  DAEMONS: only what is so, so a plain daemon costs nothing -- AWAY (on a companion device: it cannot battle, and you
//  cannot bring it back), in a trade, borrowed (never released or traded on), and its SPIRITS when not as it is.
function carriedLines(pokemon, indent) {
  const lines = [];
  if (pokemon.away) lines.push(`${indent}<away>true</away>`);
  if (pokemon.in_trade) lines.push(`${indent}<in_trade>true</in_trade>`);
  if (pokemon.borrowed) lines.push(`${indent}<borrowed>true</borrowed>`);
  if (pokemon.spirits) lines.push(`${indent}<spirits>${pokemon.spirits === "good" ? "in good spirits" : "in low spirits"}</spirits>`);
  return lines;
}

function formatPcPokemon(pcData) {
  const currentBox = Number(pcData?.current_box) || 1;
  const mons = Array.isArray(pcData?.pokemons) ? pcData.pokemons : [];
  const lines = [`<cold_storage current_box="${currentBox}" slot_count="${mons.length}/30">`];

  if (mons.length === 0) {
    lines.push("  <info>COLD STORAGE is empty</info>");
    lines.push("</cold_storage>");
    return lines.join("\n") + "\n";
  }

  for (const pokemon of mons) {
    if (!pokemon) continue;
    const nickname = pokemon.nickname || pokemon.species_name || "";
    const moves = Array.isArray(pokemon.moves) ? pokemon.moves : [];
    const moveList = moves.map((m) => `${m.name} (${Number(m.pp) || 0} PP)`).join(", ");
    const types = Array.isArray(pokemon.types) ? pokemon.types.join(", ") : "";

    lines.push(
      `  <daemon slot_id="${Number(pokemon.slot_id) || 0}" species="${escapeXml(
        pokemon.species_name || ""
      )}" nickname="${escapeXml(nickname)}" level="${Number(pokemon.level) || 0}">`
    );
    lines.push(`    <hp current="${Number(pokemon.current_hp) || 0}" max="${Number(pokemon.max_hp) || 0}" />`);
    lines.push(`    <moves>${escapeXml(moveList)}</moves>`);
    lines.push(`    <types>${escapeXml(types)}</types>`);
    lines.push(`    <status>${escapeXml(pokemon.status || "OK")}</status>`);
    lines.push(`    <pokedex_id>${Number(pokemon.pokedex_id) || 0}</pokedex_id>`);
    lines.push(...carriedLines(pokemon, "    "));
    lines.push("  </daemon>");
  }

  lines.push("</cold_storage>");
  return lines.join("\n") + "\n";
}

function formatPokemonTeam(team) {
  const mons = Array.isArray(team) ? team : [];
  const lines = ["<daemon_team>"];

  if (mons.length === 0) {
    lines.push("  <info>No daemons in the party</info>");
    lines.push("</daemon_team>");
    return lines.join("\n") + "\n";
  }

  for (const pokemon of mons) {
    const nickname = pokemon.nickname || pokemon.species_name;
    const status = pokemon.status || "OK";
    const moves = Array.isArray(pokemon.moves) ? pokemon.moves : [];
    const ability = pokemon.ability || "UNKNOWN";
    const heldItemId = Number(pokemon.held_item_id) || 0;
    const heldItemNameRaw = typeof pokemon.held_item_name === "string" ? pokemon.held_item_name : "";
    const heldItemName = heldItemNameRaw || (heldItemId ? "UNKNOWN" : "NONE");
    lines.push(
      `  <daemon species="${escapeXml(pokemon.species_name)}" nickname="${escapeXml(
        nickname
      )}" level="${Number(pokemon.level) || 0}">`
    );
    lines.push(`    <hp current="${Number(pokemon.current_hp) || 0}" max="${Number(pokemon.max_hp) || 0}" />`);
    lines.push(`    <held_item id="${heldItemId}" name="${escapeXml(heldItemName)}" />`);
    lines.push("    <moves>");
    for (const m of moves) {
      lines.push(`      <move name="${escapeXml(m.name)}" pp="${Number(m.pp) || 0}" />`);
    }
    lines.push("    </moves>");
    lines.push(`    <types>${escapeXml((pokemon.types || []).join(", "))}</types>`);
    lines.push(`    <ability>${escapeXml(ability)}</ability>`);
    lines.push(`    <status>${escapeXml(status)}</status>`);
    lines.push(`    <is_shiny>${pokemon.is_shiny ? "true" : "false"}</is_shiny>`);
    lines.push(...carriedLines(pokemon, "    "));
    lines.push("  </daemon>");
  }

  lines.push("</daemon_team>");
  return lines.join("\n") + "\n";
}

function formatBattleState(battleData) {
  const inBattle = Boolean(battleData?.in_battle);
  if (!inBattle) return `<battle_state active="false" />\n`;

  const playerMons = Array.isArray(battleData?.player_pokemons) ? battleData.player_pokemons : [];
  const enemyMons = Array.isArray(battleData?.enemy_pokemons) ? battleData.enemy_pokemons : [];

  const lines = [`<battle_state active="true">`];

  lines.push(`  <player_side count="${playerMons.length}">`);
  for (const p of playerMons) {
    if (!p) continue;
    const nickname = p.nickname || p.species_name;
    lines.push(
      `    <daemon species="${escapeXml(p.species_name)}" nickname="${escapeXml(
        nickname
      )}" level="${Number(p.level) || 0}" position="${escapeXml(p.position || "")}">`
    );
    lines.push(`      <hp current="${Number(p.current_hp) || 0}" max="${Number(p.max_hp) || 0}" />`);
    lines.push(`      <status>${escapeXml(p.status || "OK")}</status>`);
    lines.push("      <moves>");
    for (const m of p.moves || []) {
      lines.push(`        <move name="${escapeXml(m.name)}" pp="${Number(m.pp) || 0}" />`);
    }
    lines.push("      </moves>");
    lines.push(`      <types>${escapeXml((p.types || []).join(", "))}</types>`);
    lines.push("    </daemon>");
  }
  lines.push("  </player_side>");

  lines.push(`  <enemy_side count="${enemyMons.length}">`);
  for (const e of enemyMons) {
    if (!e) continue;
    const curHp = Number(e.current_hp) || 0;
    const maxHp = Number(e.max_hp) || 0;
    const hpPct =
      maxHp > 0 ? Math.max(0, Math.min(100, Math.round((curHp / maxHp) * 100))) : null;
    lines.push(
      `    <daemon species="${escapeXml(e.species_name)}" level="${Number(e.level) || 0}" position="${escapeXml(
        e.position || ""
      )}">`
    );
    // Do not reveal exact enemy HP numbers; percentage is enough.
    lines.push(`      <hp percentage="${hpPct == null ? "unknown" : `${hpPct}%`}" />`);
    lines.push(`      <status>${escapeXml(e.status || "OK")}</status>`);
    lines.push(`      <types>${escapeXml((e.types || []).join(", "))}</types>`);
    lines.push("    </daemon>");
  }
  lines.push("  </enemy_side>");

  lines.push("</battle_state>");
  return lines.join("\n") + "\n";
}

async function buildUserInputText(gameDataJson) {
  const { counters } = state;
  //  DAEMONS: what has actually changed since the current objective was set.
  //  A score would be a fact about the past; a next action cannot answer it.
  //  "2 new maps, nothing else" can be answered, and when it says NOTHING has
  //  changed that is the strongest signal in the prompt that the current plan
  //  is not working.
  let progressLine = "";
  try {
    const progress = require("../core/progress.js");
    progressLine = progress.delta(state.progressNow, state.progressMark) || "";
  } catch (e) { /* never let a status line break a turn */ }

  const trainer = gameDataJson?.current_trainer_data || null;
  const pos = trainer?.position || { map_name: "Unknown", map_id: "0-0", x: 0, y: 0, elevation: 0 };
  const isInDialog = Boolean(gameDataJson?.is_talking_to_npc);

  const movementMode = gameDataJson?.player_movement_mode || "WALK";
  const strengthEnabled = Boolean(gameDataJson?.strength_enabled);

  const visibilityReduced = Boolean(gameDataJson?.visibility_reduced);

  const visibleGrid = Array.isArray(gameDataJson?.game_area_meta_tiles) ? gameDataJson.game_area_meta_tiles : null;
  const minimap = gameDataJson?.minimap_data || null;
  const visibleAreaOrigin = gameDataJson?.visible_area_data?.origin || { x: pos.x, y: pos.y };
  const visibleW = gameDataJson?.visible_area_data?.width || (visibleGrid && visibleGrid[0] ? visibleGrid[0].length : 0);
  const visibleH = gameDataJson?.visible_area_data?.height || (visibleGrid ? visibleGrid.length : 0);
  // FireRed bridge: the visible grid comes with an origin (top-left world coords),
  // so the player's local position in the grid is (player - origin).
  let localRow = Number(pos.y) - Number(visibleAreaOrigin.y);
  let localCol = Number(pos.x) - Number(visibleAreaOrigin.x);
  if (!Number.isFinite(localRow) || localRow < 0 || localRow >= visibleH) {
    localRow = visibleH ? Math.floor(visibleH / 2) : 0;
  }
  if (!Number.isFinite(localCol) || localCol < 0 || localCol >= visibleW) {
    localCol = visibleW ? Math.floor(visibleW / 2) : 0;
  }

  let gameAreaDisplay = null;
  let minimapDisplay = null;

  if (!isInDialog && visibleGrid && minimap && minimap.grid) {
    // Viewport uses `origin` instead of assuming the player is always at (4,4).
    // Keep markdown format stable and adapt coordinate math in the formatter.
    gameAreaDisplay = gameAreaToMarkdown(
      visibleGrid,
      pos.x,
      pos.y,
      pos.map_id,
      pos.map_name,
      minimap.grid.length,
      minimap.grid[0]?.length || 0,
      visibleAreaOrigin.x,
      visibleAreaOrigin.y,
      minimap.orientation ?? null,
      gameDataJson?.npc_entries_visible ?? null
    );

    // Console log the visible game area
    console.log("Visible game area:", gameAreaDisplay);

    minimapDisplay = minimapToMarkdown(
      minimap,
      pos.x,
      pos.y,
      pos.map_id,
      pos.map_name,
      minimap.orientation ?? null,
      visibleGrid,
      localRow,
      localCol,
      gameDataJson?.npc_entries ?? null,
      false,
      //  Where the map's edges lead. Present in game_data.json on every step
      //  and never once shown to the model until now.
      gameDataJson?.firered_state?.map?.connections
        ?? gameDataJson?.raw_state?.map?.connections
        ?? null
    );
  }


  const trainerName = trainer?.name || "PLAYER";
  const money = trainer?.money ?? 0;
  const badgeCount = trainer?.badge_count ?? 0;

  //  ARE YOU AT THE BEGINNING, OR DID YOU JUST GET HERE?
  //
  //  --fresh clears the AGENT and leaves the SAVE alone, so it can wake up
  //  hundreds of steps into a run with no history at all. It then reads the
  //  opening sequence in the system prompt -- correct, and about a game it is
  //  no longer at the start of -- and writes "find Crystal Clear's lab" while
  //  standing in the Undertone with a daemon already in its party.
  //
  //  The game itself answers this: a party, a MARK, or a map that is not
  //  Blanche all mean the opening already happened. Derived rather than
  //  tracked, so it survives exactly the wipe that causes the problem.
  //
  //  PLACED ABOVE THE OBJECTIVES, and that is the whole point. The first
  //  version sat at the end of the prompt -- line 378 of 390 -- while the
  //  stale objectives it exists to contradict were at line 61. It was read,
  //  and it was read three hundred lines too late to matter. A correction
  //  has to arrive before the thing it corrects.
  let underwayBlock = "";
  {
    const partyN = Array.isArray(gameDataJson?.current_pokemon_data)
      ? gameDataJson.current_pokemon_data.length : 0;
    const mapNow = String(pos?.map_name || "");
    const started = partyN > 0 || badgeCount > 0
      || (mapNow && !/^BLANCHE_TOWN/.test(mapNow));
    if (started) {
      underwayBlock = `<already_underway>
YOUR OBJECTIVES BELOW MAY BE STALE. Read this first.

You are NOT at the beginning. Your notes were cleared; the game was not. Right
now you have ${partyN} daemon${partyN === 1 ? "" : "s"}, ${badgeCount} MARK${badgeCount === 1 ? "" : "s"}, and you are in ${mapNow || "an unknown map"}.

So: if you are holding a daemon, you have ALREADY met CRYSTAL CLEAR and been
given it — do not go looking for her lab. If you are outside Blanche Town, you
have already left it. Work out where you are from the state below, and if an
objective describes something you have plainly done, replace it this turn.
</already_underway>

`;
    }
  }

  // DAEMONS: BEFORE A GAME IS RUNNING, THE RAM IS NOT STATE -- IT IS ZEROES.
  // On the title screen no save is loaded, so gSaveBlock1Ptr resolves to
  // nothing, map id 0-0 comes back as BATTLE_COLOSSEUM_2_P, the position reads
  // 0,0 and the dialog flag is garbage. The agent was being told, in
  // structured text it trusts more than the screenshot, that it stood in a
  // battle colosseum inside a dialogue -- and pressing buttons to escape that
  // is a reasonable answer to a false premise. It never pressed START because
  // nothing ever said there was a title screen.
  //
  // Detected rather than assumed: map 0-0 at exactly 0,0 with no player name
  // is not a place anyone can stand.
  const preGame = (pos.map_id === "0-0" || !pos.map_id)
      && Number(pos.x) === 0 && Number(pos.y) === 0
      && (!trainer?.name || trainer.name === "PLAYER");
  if (preGame) {
    return `
<game_state timestamp="${new Date().toISOString()}" current_step="${counters.currentStep}">
<current_situation>
  <not_started>true</not_started>
  <note>The game has NOT started. No save is loaded, so there is no map, no
  position and no party -- any location data is uninitialised memory, not a
  place. Read the SCREENSHOT and nothing else. You are on the title screen, an
  intro sequence, or the opening narration.</note>
  <required_action>Call execute_action NOW with a key_press. Do not reply with
  text. Press "start" on a title screen, or "a" to advance narration or a
  dialogue. If a name is being entered, use the on-screen keyboard and confirm.
  If a choice is offered, read it and pick one.</required_action>
</current_situation>
</game_state>`;
  }

  let userInputText = `
<game_state timestamp="${new Date().toISOString()}" current_step="${counters.currentStep}">
<current_situation>
  <player_location map="${escapeXml(pos.map_name)}" map_id="${escapeXml(pos.map_id)}" x="${pos.x}" y="${pos.y}" elevation="${Number(pos.elevation) || 0}" />
  <dialog_status active="${isInDialog}">${isInDialog ? "In dialogue/menu" : "Free movement"}</dialog_status>
  ${isInDialog ? `<dialog_text>${escapeXml(gameDataJson?.open_dialog_text || "")}</dialog_text>` : ""}
  <movement_mode>${escapeXml(movementMode)}</movement_mode>
  <strength_status>${strengthEnabled ? "true" : "false"}</strength_status>
  <flash_needed>${gameDataJson?.flash_needed ? "true" : "false"}</flash_needed>
  <flash_active>${gameDataJson?.flash_active ? "true" : "false"}</flash_active>
  <visibility reduced="${visibilityReduced ? "true" : "false"}" window="${visibleH}x${visibleW}">
    ${visibilityReduced ? "Visibility is reduced due to darkness." : ""}
  </visibility>
</current_situation>

<player_stats>
  <user name="${escapeXml(trainerName)}" cache="${money}" marks="${badgeCount}/8" />
  ${formatMarksAndUnderstandings(trainer, gameDataJson?.important_events)}
  ${formatPokemonTeam(gameDataJson?.current_pokemon_data)}
  ${formatInventory(gameDataJson?.inventory_data)}
  ${formatPcItems(gameDataJson?.pc_items)}
  ${formatPcPokemon(gameDataJson?.pc_data)}
</player_stats>

${formatBattleState(gameDataJson?.battle_data)}

<objectives_section>
${underwayBlock}${formatObjectives(state.objectives, gameDataJson?.current_trainer_data?.position?.map_id, gameDataJson?.current_trainer_data?.position?.map_name)}
${progressLine ? "<progress>\n" + progressLine + "\n</progress>\n" : ""}
</objectives_section>

${formatMemoryStructured(state.memory)}
${formatSelfModel(state.selfModel)}
${require("../core/dream.js").formatForPrompt(state.dreams)}
${require("../core/feelings.js").formatForPrompt(state.feelings)}

${formatRecentMarkers(state.markers, state.lastVisitedMaps, isInDialog)}

<visible_area>
${isInDialog ? "Not visible in dialogue" : gameAreaDisplay || "No visible area data"}
</visible_area>

<explored_map>
${isInDialog ? "Not visible in dialogue" : minimapDisplay || "No minimap data"}
</explored_map>

</game_state>
  `.trim();

  //  Delivered once, then never again. See core/backchannel.js.
  {
    const bc = require("../core/backchannel.js");
    const unread = bc.takeUnread(state);
    if (unread.length) userInputText += "\n" + bc.formatForPrompt(unread);
  }

  //  ON RESUME, SAY WHAT HAPPENED. This is not the guess the tool descriptions
  //  have to make -- the harness KNOWS a person had the controls, so it says
  //  so plainly and once. The screen changed and none of it was the agent.
  if (state.resumedFromPause) {
    userInputText += `
<you_were_paused>
A person took the controls while you were paused, and has handed them back.

The screen may not be where you left it. You may be somewhere else, inside a
menu, or partway through something -- and none of what changed was caused by
anything you did. Look at where you are before you act.

Do not draw a lesson, a reflection, or a playtest note from anything that
happened while you were not playing. It was not your play and it is not
evidence about the game.
</you_were_paused>`;
    state.resumedFromPause = false;
  }

  //  T-760: going nowhere on one map, measured by its tiles (core/stall.js); asked once, then not for 25 turns.
  if (state.stallNudge) {
    userInputText += require("../core/stall.js").formatForPrompt(state.stallNudge);
    state.stallNudge = null;
  }

  if (state.consultNudge) {
    userInputText += `
<stuck>
You have been going nowhere for a while and it is getting to you. This is what
\`consult\` is for: one question, to something that may or may not answer.

Spend it on the thing you cannot work out by looking — why a route will not
open, whether something has to happen first, what you have missed in a place
you have already searched. Not on what another minute of exploring would tell
you, and not on what to do next in general.

Or do not, and keep going. An answer is not owed and may not come.
</stuck>`;
  }

  if (state.memoryNudge) {
    userInputText += `
<worth_remembering>
${state.memoryNudge} If there is a rule in it that would help you later, save it
now with \`write_memory\` under a \`tips_\` key — one sentence, phrased so it is
useful the next time rather than a description of this time. If there is no rule
in it, carry on; not everything that happens teaches something.
</worth_remembering>`;
  }

  //  ASKED ON ARRIVAL, ONCE, AND NEAR THE TOP.
  //
  //  `playtest` recorded ZERO entries in a 770-step run while `asides` recorded
  //  200. The difference was not the tool -- it was that asides are asked for.
  //  The only ask for playtest was the last paragraph of <reflect_now> below,
  //  which fires only when the primary objective is replaced: the same burial
  //  the comment under it warns about, applied to a different tool.
  //
  //  It asks about the PLACE and not about the play, because the agent already
  //  has three channels for how it is doing -- reflect, self-criticism and
  //  asides -- and none for what the game is like to arrive in cold. That is
  //  the only thing it can report that nobody else can.
  //  ASKED FOR THE FIELD, NOT THE ACTION -- and that distinction is the whole
  //  reason this block exists twice.
  //
  //  v1 asked the agent to CALL `playtest`. The request goes out with
  //  parallel_tool_calls false, tool_choice required and a flat tool shape, so
  //  the agent gets EXACTLY ONE tool call per turn. It was being asked to spend
  //  its only action on commentary instead of on playing, and it declined every
  //  time -- correctly. `aside` has never had that problem because it rides
  //  along on whatever action the agent was already taking, and it has two
  //  hundred entries to playtest's zero.
  //
  //  So the fields now sit on NARRATION beside `aside`, and this asks for them.
  //  ASK ONE CONCRETE QUESTION, AND ROTATE IT.
  //
  //  v2 asked an open one -- "was there anything worth telling them?" -- and
  //  closed with "if nothing struck you, leave it empty". The model emitted
  //  kind="" on all 130 steps it was live for. An open question with a
  //  sanctioned no gets the no, every time; the same thing happens to human
  //  testers and is why nobody asks them "any feedback?".
  //
  //  A closed question presumes there was something and asks WHICH. "What did
  //  you have to guess at?" is answerable in a way "was anything confusing?"
  //  is not. Rotating them keeps the block from becoming wallpaper, and the
  //  rotation is by ASK COUNT and not by step: asks fire every PLAYTEST_NUDGE_GAP
  //  steps, the gap is 40, and 40 % 5 === 0 -- so a step-based index served the
  //  same question every single time. Found by printing six consecutive asks
  //  instead of trusting the arithmetic.
  //  ASK ABOUT THE WORDS (T-738). The 2 December run answered all five of these questions' old forms with
  //  navigation -- an exit it could not find, a door that looked like another -- because a reader who is also the
  //  one navigating has navigation on its mind, and "what did you have to guess at?" lets it say so. The maps are
  //  half the harness's (its notes, its pathfinder); the WORDS are only the game's, and nobody but a cold reader
  //  can say what they did. So each question names a kind of writing: a line, a sign, a name, a word.
  const PLAYTEST_QUESTIONS = [
    "Was there a line someone said that you did not understand -- or understood only later?",
    "Did a sign, or any text on screen, point you the wrong way or promise something that was not there?",
    "Was there a name -- a daemon, an item, a ROUTINE, a place, a menu word -- that made you think it meant something it did not?",
    "What word on screen did you have to guess the meaning of, and what did you guess?",
    "Which line has stayed with you, and why -- or which did you skip past because it seemed to say nothing?",
  ];
  if (state.playtestNudge) {
    const where = state.playtestNudge.mapName;
    const n = Number(state.counters.playtestAskCount) || 0;
    const q = PLAYTEST_QUESTIONS[n % PLAYTEST_QUESTIONS.length];
    state.counters.playtestAskCount = n + 1;
    userInputText += `
<anything_to_report>
${where
  ? `You have just walked into ${where} for the first time.`
  : `You have been going a while without saying anything about the game itself.`}

This game is still being built, and you are the only one walking it who does
not already know what anything is supposed to mean. The people making it
cannot see it your way any more, and they cannot get that back.

So, ${where ? "about this place" : "about the last stretch"} -- about its WORDS: what people said, what the signs
said, what things are called:

    ${q}

Not where to walk. A path you could not find is the map's business and goes in
your \`aside\`, unless it was the words that sent you the wrong way -- then it is
exactly this.

Answer it on THIS TURN, in \`playtest_kind\`, \`playtest_about\` and
\`playtest_note\`, alongside whatever you were going to do anyway. It costs
you no turn and no action. If the honest answer is that you guessed at
something and got it right, that is still a CONFUSED and it is still worth
having.

The test is whether it would still be true tomorrow for somebody else. If it
is only true of this turn -- what menu is open, what you are about to press --
it is an \`aside\`, not a report. Leave \`playtest_kind\` empty then.
</anything_to_report>`;
    state.playtestNudge = null;
  }

  //  Asked ONCE, at the boundary, near the top -- not buried in the reminder
  //  block where reflect went unused for 357 steps.
  if (state.reflectPending) {
    userInputText += `
<reflect_now>
You just replaced your primary objective:
  was:  ${state.reflectPending.from}
  now:  ${state.reflectPending.to}

That means the previous one is finished or abandoned, and everything you
learned doing it is about to be folded into a summary and lost.

BEFORE your next move, call \`reflect\`. All four fields need real content:
  learned     — a rule you could follow again, not a description of what happened
  worked      — the one thing that worked, and why
  wasted      — the one thing that cost you turns, or say plainly that nothing did
  about_self  — one sentence about how YOU play, not about the game

If you genuinely learned nothing, say that in \`learned\` in a full sentence
rather than leaving fields empty. An empty reflection is refused.

And while you are looking back: if anything in that stretch was worth saying
about the GAME rather than about your play -- something that landed, something
that annoyed you, something you could not make sense of -- call \`playtest\` as
well. This game is still being built and you are the only one walking it who
does not already know what it means.
</reflect_now>`;
  }

  if (state.selfCritiqueReminderPending) {
    userInputText += `
<self_criticism_reminder>
Your latest self-criticism is a HYPOTHESIS about your own play, written by you, from an incomplete view. It is not a fact and it is not an instruction. Where it matches what you can see now, act on it. Where it contradicts what is in front of you, the screen wins and you should say so rather than obeying it.
That caveat is not decoration. A previous critique reported "no loops detected" during an hour of walking into the same wall, and it was then carried into every prompt until the next one -- so a wrong reading cost far more than the call that produced it.
Before taking the next action, update the <memory> / <objectives> / <markers> sections where the criticism gives you good reason to, using write_memory / update_objectives / add_marker.
You can safely update them all at once.
</self_criticism_reminder>`;
    state.selfCritiqueReminderAcknowledged = true;
  }

  // Save the userInputText into a debug file
  fs.writeFile(config.paths.lastUserInputTextSaveFile, userInputText, "utf8");

  return userInputText;
}

//  DAEMONS: do not advertise tools the schema does not carry.
//
//  The lean schema has five tools and no add_marker. The prompt describes
//  add_marker four times anyway, including a "VERY IMPORTANT: MARKER PLACEMENT
//  RULE" in the map legend, so the model dutifully tried:
//
//    add_marker @ (undefined, undefined) map ?
//    Error: Invalid marker coordinates.
//
//  That is the harness telling the model to do something, the model obeying,
//  and the harness rejecting it. Switching to --full-schema would fix the
//  contradiction by adding three more tools plus a rule that pulls a small
//  model toward annotating maps instead of leaving the room -- the wrong
//  direction. Removing the advertisement is cheaper and truer.
function stripMarkerGuidance(text) {
    return text
        //  the tool's own bullet, up to the next top-level bullet
        .replace(/\* \*\*`add_marker`[\s\S]*?(?=\n\* \*\*`)/g, "")
        //  the emphatic placement rule
        .replace(/^.*MARKER PLACEMENT RULE.*$/gm, "")
        //  and any lingering mention in a tool list
        .replace(/, `add_marker`/g, "")
        .replace(/`add_marker` \/ `delete_marker`/g, "")
        .replace(/\n{3,}/g, "\n\n");
}

async function buildDeveloperPrompt() {
  let gamePrompt = await fs.readFile(path.join(config.promptsDir, "game.txt"), "utf8");
  //  DAEMONS keeps four things out of public writing (its CLAUDE.md: the Five Witnesses' lock among them), and this
  //  repository is public. What the agent should know of them lives in prompts/private.txt, gitignored, and is added
  //  here when this machine has it. A clone without it plays from the public brief alone.
  const privateNotes = await fs.readFile(path.join(config.promptsDir, "private.txt"), "utf8").catch(() => "");
  if (privateNotes.trim()) gamePrompt = gamePrompt.trimEnd() + "\n\n" + privateNotes.trim() + "\n";
  //  Only the full schema carries add_marker. Keyed off the same env var
  //  defineTools() reads, so the prompt and the tool list cannot disagree.
  if ((process.env.DAEMONS_SCHEMA || "full") !== "full") {
    gamePrompt = stripMarkerGuidance(gamePrompt);
  }
  return {
    role: "developer",
    content: [{ type: "input_text", text: gamePrompt }],
  };
}

module.exports = { buildUserInputText, formatMemoryStructured, formatSelfModel, buildDeveloperPrompt };

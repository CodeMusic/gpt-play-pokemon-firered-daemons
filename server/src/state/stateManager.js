// BRAIN: none -- the agent's state store and its persistence
const fs = require("fs").promises;
const fsSync = require("fs");
const path = require("path");
const { config } = require("../config");
const { writeFileWhole } = require("../utils/fileUtils");

/**
 * Central in-memory state for the agent.
 */
const state = {
  history: [],
  memory: {},
  objectives: { primary: {}, secondary: {}, third: {}, others: [] },
  markers: {},
  //  lastPlaytestStep rate-limits gameLoop's first-arrival playtest ask. It
  //  starts at -Infinity rather than 0 so the FIRST new map asks -- a 0 would
  //  make the nudge wait forty steps into a fresh run, which is most of the
  //  opening town.
  counters: { currentStep: 0, lastCriticismStep: 0, lastSummaryStep: 0, lastPlaytestStep: -Infinity, lastPlaytestAskStep: -Infinity, playtestAskCount: 0 },
  summaries: [],
  //  Bounded here for the same reason the dashboard bounds its copy: nobody
  //  scrolls back through the inner voice, you read the last few and move on.
  asides: [],
  //  Who it has turned out to be. Written by `reflect`, read back into every
  //  prompt so the inner voice has a speaker to be consistent with.
  selfModel: [],
  //  What the fold left behind. Written when a summary succeeds, from the
  //  history that is about to be thrown away.
  dreams: [],
  //  The fast layer: four signed humor axes, derived every turn and decaying
  //  toward nothing. See core/feelings.js.
  feelings: null,
  feelingEvents: [],
  //  Questions out, answers and notes in. See core/backchannel.js.
  backchannel: [],
  //  What it made of the game as a place. For us, never returned to it.
  playtest: [],
  allSummaries: [],
  badgeHistory: {},
  previousBadgesState: {},
  mapVisitHistory: {},
  progressSteps: [],
  lastVisitedMaps: [],
  skipNextUserMessage: false,
  selfCritiqueReminderPending: false,
  selfCritiqueReminderAcknowledged: false,
  gameDataJsonRef: null,
  lastTotalTokens: 0,
  isThinking: false,
  //  PAUSED IS NOT PERSISTED, deliberately. A run that was paused when the
  //  server died should come back playing rather than silently doing nothing
  //  until someone remembers the button -- a stuck-looking run is exactly the
  //  failure this project keeps paying for.
  paused: false,
  //  Set on resume, read once by promptBuilder, then cleared.
  resumedFromPause: false,
};

let broadcast = null;

function attachBroadcast(fn) {
  broadcast = fn;
}

function setIsThinking(value) {
  state.isThinking = value;
  if (broadcast) {
    broadcast({ type: "isThinking_update", payload: value });
  }
}

function historyEndsWithSelfCritiqueMessage(currentHistory) {
  if (!Array.isArray(currentHistory) || currentHistory.length === 0) return false;

  for (let i = currentHistory.length - 1; i >= 0; i--) {
    const entry = currentHistory[i];
    if (!entry) continue;

    if (entry.role === "assistant" && Array.isArray(entry.content)) {
      return entry.content.some(
        (item) =>
          item &&
          item.type === "output_text" &&
          typeof item.text === "string" &&
          item.text.includes("<self_criticism>")
      );
    }

    if (entry.role === "user" || entry.role === "system") {
      break;
    }
  }

  return false;
}

async function loadPersistentState() {
  try {
    const historyData = await fs.readFile(config.paths.historySaveFile, "utf-8");
    state.history = JSON.parse(historyData);
    console.log("History loaded. Size:", state.history.length);
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("History file not found, starting with empty history.");
      state.history = [
        {
          role: "user",
          content: [
            {
              type: "input_text",
              text: "[NEW GAME STARTED. Please set the text speed as soon as you finish the intro and have access to the start menu. Keep the battle animations and battle style with default settings.]",
            },
          ],
        },
      ];
    } else {
      console.error("Error loading history:", error);
    }
  }

  state.selfCritiqueReminderPending = historyEndsWithSelfCritiqueMessage(state.history);
  if (state.selfCritiqueReminderPending) {
    console.log("Detected pending self-critique reminder from saved history.");
  }

  try {
    const memoryData = await fs.readFile(config.paths.memorySaveFile, "utf-8");
    state.memory = JSON.parse(memoryData);
    console.log("Memory size:", Object.keys(state.memory).length);
    console.log("Memory loaded.");
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Memory file not found, starting with empty memory.");
      state.memory = {};
    } else {
      console.error("Error loading memory:", error);
    }
  }

  try {
    const objectivesData = await fs.readFile(config.paths.objectivesSaveFile, "utf-8");
    state.objectives = JSON.parse(objectivesData);
    console.log("Objectives loaded.");
    if (typeof state.objectives.primary !== "object")
      state.objectives.primary = { short_description: "", description: "" };
    if (typeof state.objectives.secondary !== "object")
      state.objectives.secondary = { short_description: "", description: "" };
    if (typeof state.objectives.third !== "object")
      state.objectives.third = { short_description: "", description: "" };
    if (!Array.isArray(state.objectives.others)) state.objectives.others = [];
    state.objectives.others = state.objectives.others.filter((item) => typeof item === "object");
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Objectives file not found, starting with empty objectives.");
    } else {
      console.error("Error loading objectives:", error);
    }
    state.objectives = {
      primary: { short_description: "", description: "" },
      secondary: { short_description: "", description: "" },
      third: { short_description: "", description: "" },
      others: [],
    };
  }

  try {
    const markersData = await fs.readFile(config.paths.markersSaveFile, "utf-8");
    state.markers = JSON.parse(markersData);
    console.log("Markers loaded.");
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Markers file not found, starting with empty markers.");
      state.markers = {};
    } else {
      console.error("Error loading markers:", error);
      state.markers = {};
    }
  }

  try {
    const countersData = await fs.readFile(config.paths.countersSaveFile, "utf-8");
    state.counters = JSON.parse(countersData);
    console.log("Counters loaded.");
    if (typeof state.counters.currentStep !== "number") state.counters.currentStep = 0;
    if (typeof state.counters.lastCriticismStep !== "number") state.counters.lastCriticismStep = 0;
    if (typeof state.counters.lastSummaryStep !== "number") state.counters.lastSummaryStep = 0;
    //  JSON has no -Infinity, so a saved run reloads it as null and the guard
    //  in gameLoop falls back. Anything non-numeric means "never".
    if (typeof state.counters.lastPlaytestStep !== "number") state.counters.lastPlaytestStep = -Infinity;
    if (typeof state.counters.lastPlaytestAskStep !== "number") state.counters.lastPlaytestAskStep = -Infinity;
    if (typeof state.counters.playtestAskCount !== "number") state.counters.playtestAskCount = 0;
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Counters file not found, starting with default counters.");
    } else {
      console.error("Error loading counters:", error);
    }
    state.counters = { currentStep: 0, lastCriticismStep: 0, lastSummaryStep: 0 };
  }

  try {
    const badgesData = await fs.readFile(config.paths.badgesSaveFile, "utf-8");
    const rawBadges = JSON.parse(badgesData);
    const normalized = {};
    if (rawBadges && typeof rawBadges === "object" && !Array.isArray(rawBadges)) {
      for (const [badgeId, value] of Object.entries(rawBadges)) {
        if (value && typeof value === "object" && !Array.isArray(value)) {
          const obtained = typeof value.obtained === "boolean" ? value.obtained : true; // back-compat
          const step = typeof value.step === "number" ? value.step : null;
          const timestamp = typeof value.timestamp === "string" ? value.timestamp : null;
          normalized[String(badgeId)] = { obtained, step, timestamp };
        } else if (typeof value === "boolean") {
          normalized[String(badgeId)] = { obtained: value, step: null, timestamp: null };
        } else {
          normalized[String(badgeId)] = { obtained: false, step: null, timestamp: null };
        }
      }
    }
    state.badgeHistory = normalized;
    console.log("Badge history loaded.");
    state.previousBadgesState = {};
    for (const [badgeId, info] of Object.entries(state.badgeHistory)) {
      state.previousBadgesState[badgeId] = Boolean(info?.obtained);
    }
    console.log("Initialized previousBadgesState based on loaded badge history state.");
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Badges log file not found, starting with empty history.");
    } else {
      console.error("Error loading badge history:", error);
    }
    state.badgeHistory = {};
    state.previousBadgesState = {};
  }

  try {
    const mapVisitsData = await fs.readFile(config.paths.mapVisitsSaveFile, "utf-8");
    state.mapVisitHistory = JSON.parse(mapVisitsData);
    console.log("Map visit history loaded.");
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Map visit log file not found, starting with empty history.");
    } else {
      console.error("Error loading map visit history:", error);
    }
    state.mapVisitHistory = {};
  }

  try {
    const ptData = await fs.readFile(config.paths.playtestSaveFile, "utf-8");
    const parsedPt = JSON.parse(ptData);
    if (Array.isArray(parsedPt)) state.playtest = parsedPt;
    console.log("Loaded playtest notes:", state.playtest.length);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Error loading playtest notes:", error);
    state.playtest = [];
  }

  try {
    const bcData = await fs.readFile(config.paths.backchannelSaveFile, "utf-8");
    const parsedBc = JSON.parse(bcData);
    if (Array.isArray(parsedBc)) state.backchannel = parsedBc;
    console.log("Loaded backchannel:", state.backchannel.length);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Error loading backchannel:", error);
    state.backchannel = [];
  }

  try {
    const feelData = await fs.readFile(config.paths.feelingsSaveFile, "utf-8");
    const parsedFeel = JSON.parse(feelData);
    if (parsedFeel && typeof parsedFeel === "object") state.feelings = parsedFeel;
    console.log("Loaded feelings:", JSON.stringify(state.feelings));
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Error loading feelings:", error);
    state.feelings = null;
  }

  try {
    const dreamData = await fs.readFile(config.paths.dreamsSaveFile, "utf-8");
    const parsedDreams = JSON.parse(dreamData);
    if (Array.isArray(parsedDreams)) state.dreams = parsedDreams;
    console.log("Loaded dreams:", state.dreams.length);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Error loading dreams:", error);
    state.dreams = [];
  }

  try {
    const selfData = await fs.readFile(config.paths.selfModelSaveFile, "utf-8");
    const parsedSelf = JSON.parse(selfData);
    if (Array.isArray(parsedSelf)) {
      //  COLLAPSE ON LOAD, so a run that predates the counting does not have
      //  to be thrown away to benefit from it. The duplicate rows already on
      //  disk were written before reflect knew to count, and asking for a
      //  --fresh to fix a display problem would spend a whole run on it.
      //
      //  Same normalised match as the writer -- case, punctuation, spacing --
      //  so what merges here and what merges there cannot drift apart.
      const key = (t) => String(t || "").toLowerCase().replace(/[^a-z0-9 ]/g, "")
        .replace(/\s+/g, " ").trim();
      const merged = [];
      for (const e of parsedSelf) {
        if (!e || !e.text) continue;
        const seen = merged.find((m) => key(m.text) === key(e.text));
        if (seen) {
          seen.count = (seen.count || 1) + (e.count || 1);
          seen.step = Math.max(Number(seen.step) || 0, Number(e.step) || 0);
        } else {
          merged.push({ text: e.text, step: Number(e.step) || 0, count: e.count || 1 });
        }
      }
      if (merged.length !== parsedSelf.length) {
        console.log(`Self-model: collapsed ${parsedSelf.length} entries to ${merged.length} by counting repeats.`);
      }
      state.selfModel = merged;
    }
    console.log("Loaded self-model:", state.selfModel.length);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Error loading self-model:", error);
    state.selfModel = [];
  }

  try {
    const asidesData = await fs.readFile(config.paths.asidesSaveFile, "utf-8");
    const parsed = JSON.parse(asidesData);
    if (Array.isArray(parsed)) state.asides = parsed;
    console.log("Loaded asides:", state.asides.length);
  } catch (error) {
    if (error.code !== "ENOENT") console.error("Error loading asides:", error);
    state.asides = [];
  }

  try {
    const summariesData = await fs.readFile(config.paths.summariesSaveFile, "utf-8");
    state.summaries = JSON.parse(summariesData);
    if (!Array.isArray(state.summaries)) {
      console.warn("Summaries file contained non-array data. Resetting.");
      state.summaries = [];
    }
    console.log("Summaries loaded. Count:", state.summaries.length);
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Summaries file not found, starting with empty summaries list.");
    } else {
      console.error("Error loading summaries:", error);
    }
    state.summaries = [];
  }

  try {
    const allSummariesData = await fs.readFile(config.paths.allSummariesSaveFile, "utf-8");
    state.allSummaries = JSON.parse(allSummariesData);
    if (!Array.isArray(state.allSummaries)) {
      console.warn("All summaries file contained non-array data. Resetting.");
      state.allSummaries = [];
    }
    console.log("All summaries loaded. Count:", state.allSummaries.length);
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("All summaries file not found, starting with empty all summaries list.");
    } else {
      console.error("Error loading all summaries:", error);
    }
    state.allSummaries = [];
  }

  {
    let loadedSteps = [];
    let shouldSeedFromTemplate = false;

    try {
      const progressStepsData = await fs.readFile(config.paths.progressStepsFile, "utf-8");
      const parsed = JSON.parse(progressStepsData);
      if (!Array.isArray(parsed)) {
        console.warn("Progress steps file contained non-array data. Re-initializing from template.");
        shouldSeedFromTemplate = true;
      } else if (parsed.length === 0) {
        console.warn("Progress steps file is empty. Re-initializing from template.");
        shouldSeedFromTemplate = true;
      } else {
        loadedSteps = parsed;
        console.log("Progress steps loaded. Count:", loadedSteps.length);
      }
    } catch (error) {
      if (error.code === "ENOENT") {
        console.log("Progress steps file not found, initializing from template.");
        shouldSeedFromTemplate = true;
      } else {
        console.error("Error loading progress steps:", error);
        shouldSeedFromTemplate = true;
      }
    }

    if (shouldSeedFromTemplate) {
      try {
        const templatePath = path.join(config.paths.baseDir, "progress_steps.json");
        const templateData = await fs.readFile(templatePath, "utf-8");
        const templateSteps = JSON.parse(templateData);
        if (Array.isArray(templateSteps) && templateSteps.length > 0) {
          const initializedSteps = templateSteps.map((step) => ({
            ...step,
            done: false,
            done_on: null,
          }));
          await fs.mkdir(path.resolve(config.paths.baseDir, config.dataDir), { recursive: true });
          await writeFileWhole(config.paths.progressStepsFile, JSON.stringify(initializedSteps, null, 2));
          loadedSteps = initializedSteps;
          console.log(`Progress steps file created for this AI from template: ${config.paths.progressStepsFile}`);
        } else {
          console.warn("Template progress_steps.json contained no steps. Starting with empty progress steps list.");
          loadedSteps = [];
        }
      } catch (templateError) {
        console.error("Error reading template progress_steps.json:", templateError);
        loadedSteps = [];
      }
    }

    //  THE TEMPLATE OWNS THE DEFINITION; THE RUN OWNS THE PROGRESS.
    //
    //  A map_visit trigger was corrected in BOTH files, and the live one came
    //  back wrong: the running server holds progressSteps in memory and writes
    //  it back on every save, so it overwrote the fix with the copy it had
    //  loaded -- and the next restart loaded that. DEADSTACK kept waiting on
    //  CERULEAN_CITY, a map name this build no longer has, through two
    //  "fixes". Editing a file a live process owns does not stick.
    //
    //  So on load each step's trigger, type and label come from the template by
    //  id, and only done / done_on survive from the run. A rename is now fixed
    //  by fixing the template and restarting, and cannot be clobbered.
    try {
      const templateSteps = JSON.parse(await fs.readFile(
        path.join(config.paths.baseDir, "progress_steps.json"), "utf-8"));
      const byId = new Map((Array.isArray(templateSteps) ? templateSteps : [])
        .filter((t) => t && t.id).map((t) => [t.id, t]));
      let redefined = 0;
      for (const step of loadedSteps) {
        const t = step && byId.get(step.id);
        if (!t) continue;
        for (const key of ["trigger", "type", "label"]) {
          if (t[key] !== undefined && step[key] !== t[key]) { step[key] = t[key]; redefined++; }
        }
      }
      //  And a step whose map was ALREADY visited is done, from the run's own
      //  history rather than by assertion -- done_on is the visit, not now.
      //  mapVisitHistory is loaded above this block.
      let backfilled = 0;
      const visits = Object.values(state.mapVisitHistory || {});
      for (const step of loadedSteps) {
        if (!step || step.done || step.type !== "map_visit") continue;
        const hit = visits.find((v) => v && v.map_name === step.trigger);
        if (hit) { step.done = true; step.done_on = hit.timestamp || null; backfilled++; }
      }
      if (redefined || backfilled) {
        console.log(`Progress steps reconciled with template: ${redefined} field(s) redefined, ${backfilled} step(s) back-filled from map visits.`);
      }
    } catch (reconcileError) {
      console.warn("Progress steps not reconciled with template:", reconcileError.message);
    }

    state.progressSteps = loadedSteps;
    console.log("Progress steps loaded. Count:", state.progressSteps.length);
  }

  try {
    const lastVisitedMapsData = await fs.readFile(config.paths.lastVisitedMapsFile, "utf-8");
    state.lastVisitedMaps = JSON.parse(lastVisitedMapsData);
    if (!Array.isArray(state.lastVisitedMaps)) {
      console.warn("Last visited maps file contained non-array data. Resetting.");
      state.lastVisitedMaps = [];
    }
    console.log("Last visited maps loaded. Count:", state.lastVisitedMaps.length);
  } catch (error) {
    if (error.code === "ENOENT") {
      console.log("Last visited maps file not found, starting with empty list.");
    } else {
      console.error("Error loading last visited maps:", error);
    }
    state.lastVisitedMaps = [];
  }

  // Ensure directories exist
  try {
    const dataDirPath = path.resolve(config.paths.baseDir, config.dataDir);
    if (!fsSync.existsSync(dataDirPath)) {
      fsSync.mkdirSync(dataDirPath, { recursive: true });
    }

    // Ensure the all_summaries file exists so data sync doesn't spam failures on a fresh run.
    if (!fsSync.existsSync(config.paths.allSummariesSaveFile)) {
      await writeFileWhole(config.paths.allSummariesSaveFile, JSON.stringify(state.allSummaries, null, 2));
    }
  } catch (e) {
    console.warn("Failed to ensure dataDir exists:", e);
  }
}

async function savePersistentState() {
  try {
    await writeFileWhole(config.paths.historySaveFile, JSON.stringify(state.history, null, 2));
    await writeFileWhole(config.paths.memorySaveFile, JSON.stringify(state.memory, null, 2));
    await writeFileWhole(config.paths.objectivesSaveFile, JSON.stringify(state.objectives, null, 2));
    await writeFileWhole(config.paths.markersSaveFile, JSON.stringify(state.markers, null, 2));
    await writeFileWhole(config.paths.countersSaveFile, JSON.stringify(state.counters, null, 2));
    await writeFileWhole(config.paths.badgesSaveFile, JSON.stringify(state.badgeHistory, null, 2));
    await writeFileWhole(config.paths.mapVisitsSaveFile, JSON.stringify(state.mapVisitHistory, null, 2));
    await writeFileWhole(config.paths.summariesSaveFile, JSON.stringify(state.summaries, null, 2));
    await writeFileWhole(config.paths.asidesSaveFile, JSON.stringify(state.asides, null, 2));
    await writeFileWhole(config.paths.selfModelSaveFile, JSON.stringify(state.selfModel, null, 2));
    await writeFileWhole(config.paths.dreamsSaveFile, JSON.stringify(state.dreams, null, 2));
    await writeFileWhole(config.paths.feelingsSaveFile, JSON.stringify(state.feelings, null, 2));
    await writeFileWhole(config.paths.backchannelSaveFile, JSON.stringify(state.backchannel, null, 2));
    await writeFileWhole(config.paths.playtestSaveFile, JSON.stringify(state.playtest, null, 2));
    await writeFileWhole(config.paths.allSummariesSaveFile, JSON.stringify(state.allSummaries, null, 2));
    await writeFileWhole(config.paths.progressStepsFile, JSON.stringify(state.progressSteps, null, 2));
    await writeFileWhole(config.paths.lastVisitedMapsFile, JSON.stringify(state.lastVisitedMaps, null, 2));
  } catch (error) {
    console.error("Error saving persistent state:", error);
  }
}

module.exports = {
  state,
  attachBroadcast,
  setIsThinking,
  loadPersistentState,
  savePersistentState,
};

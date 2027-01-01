#!/usr/bin/env bash
# DAEMONS T-799 (2026-12-07): a playtest on a Mac with a screen, in a folder a restart does not clear. The 6 December
# run lived in /private/tmp; the Mac restarted and the whole run went with it. (With no screen: headless_run.sh.)
#
#   RUN=~/.cache/daemons/t50/2026-12-07 tools/mac_run.sh start | status | stop
#
# RUN must already hold content.gba, a COPY of the ROM and never the user's own, and pokefirered.sym beside the .rom.sha1
# gbasym.py writes (DAEMONS: python3 tools/gbasym.py --write --out $RUN/pokefirered.sym, from the build that made the ROM).
# The rest is made: data/, logs/, shots/, saves/, backup_saves/. `start` on a run already begun resumes it from the
# bridge's newest savestate that is whole and was made on this ROM (T-819); a new ROM wants a new folder. CAP counts the run's turns, not this start's, and stops everything when reached.
# MGBA is mGBA 0.11's binary (0.10 has no --script); VENV has requirements.txt; DAEMONS_MIND=seer is the Tiiny through
# roverbyteseer's LiteLLM, which costs nothing; tiiny is the same Tiiny asked directly. No other mind starts here (T-818).
set -uo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd -P)
: "${RUN:?a run folder}"
[[ -d "$RUN" ]] || { echo "no run folder at $RUN"; exit 1; }
RUN=$(cd "$RUN" && pwd -P)
case "$RUN/" in /private/tmp/*|/tmp/*|/private/var/folders/*) echo "$RUN is cleared by a restart: choose another folder"; exit 1;; esac
MGBA=${MGBA:-$HOME/.cache/daemons/t50/mGBA-0.11.app/Contents/MacOS/mGBA}
VENV=${VENV:-$HOME/.cache/daemons/t50/venv}
CAP=${CAP:-700} PORT=${PORT:-8010} WS_PORT=${WS_PORT:-9885}
listening() { lsof -tiTCP:"$1" -sTCP:LISTEN -nP 2>/dev/null; }
# A pid file outlives a restart and the number is handed out again, so a pid counts only if its command is ours.
ours() { local p; p=$(cat "$RUN/$1.pid" 2>/dev/null) && [[ -n "$p" ]] && ps -o command= -p "$p" 2>/dev/null | grep -qF -- "$2" && echo "$p"; }
# So each command carries RUN as a word it does not read.
agent() { ours agent "node index.js $RUN"; }; bridge() { ours bridge "bridge:$RUN"; }; emulator() { ours mgba "$RUN/content.gba"; }; watcher() { ours watch "mac_run.sh watch $RUN"; }
turn() { grep -ao 'PROGRESS step=[0-9]*' "$RUN/logs/agent.log" 2>/dev/null | tail -1 | grep -o '[0-9]*$' || echo 0; }
stop_all() {
  local p n; for n in agent bridge emulator; do p=$($n) && kill "$p"; done
  for _ in 1 2 3 4 5 6 7 8 9 10; do [[ -z "$(agent)$(bridge)$(emulator)" ]] && return; sleep 1; done
  for n in agent bridge emulator; do p=$($n) && kill -9 "$p"; done; return 0
}
case "${1:-status}" in
  status) echo "turn $(turn); agent $(agent) bridge $(bridge) mgba $(emulator)"; tail -2 "$RUN/logs/watch.log" 2>/dev/null; exit 0;;
  stop) w=$(watcher) && kill "$w"; stop_all; echo "stopped at turn $(turn)"; exit 0;;
  watch) while :; do sleep 20   # never `while sleep`: a killed sleep ended the loop and fell into start (T-818)
      for n in agent bridge emulator; do [[ -n "$($n)" ]] || { echo "$(date) the $n exited at turn $(turn)" >> "$RUN/logs/watch.log"; stop_all; exit; }; done
      if [[ $(turn) -ge $CAP ]]; then echo "$(date) cap $CAP reached" >> "$RUN/logs/watch.log"; stop_all; exit; fi
    done;;
  start) ;;
  *) echo "start, status or stop"; exit 1;;
esac
MIND=${DAEMONS_MIND:-seer}
case "$MIND" in seer|tiiny) ;; *) echo "DAEMONS_MIND=$MIND: only seer or tiiny here, so a playtest is never paid for by accident"; exit 1;; esac
[[ "$CAP" =~ ^[1-9][0-9]*$ ]] || { echo "CAP=$CAP is not a number of turns"; exit 1; }
[[ $(turn) -lt $CAP ]] || { echo "already at turn $(turn) of $CAP: set a higher CAP to go on"; exit 1; }
for p in 8888 "$PORT" "$WS_PORT"; do [[ -z "$(listening "$p")" ]] || { echo "port $p is taken by pid $(listening "$p")"; exit 1; }; done
for f in "$RUN/content.gba" "$RUN/pokefirered.sym" "$RUN/pokefirered.sym.rom.sha1" "$MGBA" "$VENV/bin/python" "$HERE/server/node_modules"; do [[ -e "$f" ]] || { echo "missing: $f"; [[ "$f" == */node_modules ]] && echo "  (cd $HERE/server && npm ci)"; exit 1; }; done
[[ "$(shasum "$RUN/content.gba" | cut -d' ' -f1)" == "$(cut -d' ' -f1 "$RUN/pokefirered.sym.rom.sha1")" ]] || { echo "pokefirered.sym was made for another ROM (T-770): rerun gbasym.py"; exit 1; }
w=$(watcher) && kill "$w"   # an old watcher would adopt this start's agent and stop it at the old CAP
mkdir -p "$RUN"/{logs,data,shots,saves,backup_saves}
STATE=(); LATEST=$("$VENV/bin/python" "$HERE/firered_bridge/savestate.py" "$RUN/backup_saves" "$RUN/content.gba") || { echo "not started: nothing in $RUN/backup_saves can be resumed from"; exit 1; }   # T-819
[[ -n "$LATEST" ]] && STATE=(-t "$LATEST") && echo "resuming from $(basename "$LATEST"); the agent's notes are at turn $(turn), up to a minute ahead of it"
nohup "$MGBA" -C savegamePath="$RUN/saves" -C savestatePath="$RUN/saves" ${STATE[@]+"${STATE[@]}"} \
  --script "$HERE/mgba/scripts/DaemonsBridgeSocketServer.lua" "$RUN/content.gba" > "$RUN/logs/mgba.log" 2>&1 &
echo $! > "$RUN/mgba.pid"
for _ in $(seq 1 60); do [[ -n "$(listening 8888)" ]] && break; sleep 1; done
[[ -n "$(listening 8888)" ]] || { echo "mGBA opened no lua socket on 8888"; tail -5 "$RUN/logs/mgba.log"; stop_all; exit 1; }
cd "$HERE" || exit 1
FIRERED_SYM_PATH="$RUN/pokefirered.sym" FIRERED_BRIDGE_STRICT_SYMBOLS=1 FIRERED_SCREENSHOT_DIR="$RUN/shots" FIRERED_SAVESTATE_BACKUP_DIR="$RUN/backup_saves" FIRERED_SAVESTATE_BACKUP_INTERVAL_S=60 FIRERED_SAVESTATE_BACKUP_KEEP=240 \
  nohup "$VENV/bin/python" -c "import sys, firered_mgba_bridge as b, uvicorn; uvicorn.run(b.app, host='127.0.0.1', port=int(sys.argv[1]))" "$PORT" "bridge:$RUN" >> "$RUN/logs/bridge.log" 2>&1 &
echo $! > "$RUN/bridge.pid"
for _ in $(seq 1 40); do curl -fsS --max-time 3 "http://127.0.0.1:$PORT/requestData" >/dev/null 2>&1 && break; sleep 1; done
curl -fsS --max-time 5 "http://127.0.0.1:$PORT/requestData" > "$RUN/logs/first-state.json" 2>/dev/null || { echo "the bridge does not answer"; tail -10 "$RUN/logs/bridge.log"; stop_all; exit 1; }
[[ -n "${LITELLM_KEY:-}" || ! -f ~/.litellm.env ]] || export LITELLM_KEY="$(sed -n 's/^LITELLM_MASTER_KEY=//p' ~/.litellm.env | tr -d "\"'")"
cd "$HERE/server" || exit 1
# Set empty, not unset: mind.js reads empty as its own default, and server/.env cannot fill in what is already set.
DAEMONS_MIND=$MIND DAEMONS_MODEL= DAEMONS_MODEL_PATHFINDING= DAEMONS_SEER_HOST= DAEMONS_SEER_URL= DAEMONS_TIINY_URL= DAEMONS_CHAT_EXTRA= OPENROUTER_API_KEY= \
  DAEMONS_DATA_DIR="$RUN/data" DAEMONS_PATHFINDER=local DAEMONS_DUMP_INPUT="$RUN/logs/last-input.json" \
  PYTHON_BASE_URL="http://127.0.0.1:$PORT" WS_PORT=$WS_PORT DAEMONS_STORE=0 DAEMONS_MAX_OUTPUT_TOKENS=${DAEMONS_MAX_OUTPUT_TOKENS:-4096} \
  nohup node index.js "$RUN" >> "$RUN/logs/agent.log" 2>&1 &
echo $! > "$RUN/agent.pid"
sleep 3; [[ -n "$(agent)" ]] || { echo "the agent did not start"; tail -15 "$RUN/logs/agent.log"; stop_all; exit 1; }
RUN=$RUN CAP=$CAP nohup "$HERE/tools/mac_run.sh" watch "$RUN" > /dev/null 2>&1 &
echo $! > "$RUN/watch.pid"
echo "started at turn $(turn); cap $CAP"

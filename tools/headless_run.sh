#!/usr/bin/env bash
# DAEMONS T-50 (2026-12-02): the harness with no screen and no tailnet -- how the first authorised run was played in a
# cloud container. mGBA 0.10 has no --script and 0.11's Qt port crashes with no display, so the SDL frontend is built
# from source with ../mgba/sdl-script-env.patch (MGBA_SCRIPT=path loads a Lua script at launch) and run under Xvfb;
# SDL's dummy video driver gives emu:screenshot no framebuffer, so Xvfb it is. Node's fetch ignores HTTPS_PROXY unless
# NODE_USE_ENV_PROXY=1. Muse Glimmer's providers take 131,072 tokens; the history limit now follows the mind's window
# (T-736, server/src/ai/mind.js), so OPENAI_TOKEN_LIMIT is passed only when set here.
#
#   MGBA=/path/to/patched/sdl/mgba ROM=/scratch/content.gba RUN=/scratch/run tools/headless_run.sh [agent]
#
# Without `agent`: emulator and bridge only (nothing is billed). RUN holds logs/, data/ (the harness's gpt_data),
# shots/ and backup_saves/; a relaunch resumes from the newest whole savestate made on this ROM. CAP stops the agent.
set -uo pipefail
HERE=$(cd "$(dirname "$0")/.." && pwd -P)
: "${MGBA:?the patched SDL mgba binary}"; : "${ROM:?a scratch copy of the ROM, never the users own, copied}"; : "${RUN:?a run directory}"
SYM=${SYM:-$HERE/../ai/pokefirered.sym}          # DAEMONS: python3 tools/gbasym.py --write
LUA=$HERE/mgba/scripts/DaemonsBridgeSocketServer.lua
CAP=${CAP:-500}
#  T-770: THE SYMBOLS MUST BE THE ROM'S. The bridge finds code by name, and code moves with every build: a .sym two
#  days old put CB2_NamingScreen 0xF0 bytes wrong, the bridge never saw the naming screen, and nothing said so.
#  gbasym.py writes the ROM's SHA-1 beside the .sym; a mismatch, or no record at all, is refused. SYM_UNCHECKED=1
#  plays anyway (a .sym shipped without its record), at the run's risk.
[[ -f "$SYM" ]] || { echo "no symbols at $SYM -- in DAEMONS: python3 tools/gbasym.py --write"; exit 1; }
if [[ "${SYM_UNCHECKED:-}" != 1 ]]; then
  want=$(awk '{print $1; exit}' "$SYM.rom.sha1" 2>/dev/null); have=$(shasum "$ROM" | awk '{print $1}')
  [[ -n "$want" ]] || { echo "no $SYM.rom.sha1: cannot tell which ROM the symbols are for -- rerun gbasym.py --write, or SYM_UNCHECKED=1"; exit 1; }
  [[ "$want" == "$have" ]] || { echo "the symbols are for ROM ${want:0:12}, this ROM is ${have:0:12} -- rebuild, rerun gbasym.py --write, copy the ROM again"; exit 1; }
  echo "symbols: for this ROM (${have:0:12})"
fi
mkdir -p "$RUN/logs" "$RUN/data" "$RUN/shots" "$RUN/home" /tmp/xdg; chmod 700 /tmp/xdg
export LIBGL_ALWAYS_SOFTWARE=1 SDL_AUDIODRIVER=dummy XDG_RUNTIME_DIR=/tmp/xdg
STATE=(); LATEST=$(python3 "$HERE/firered_bridge/savestate.py" "$RUN/backup_saves" "$ROM") || { echo "not started: nothing in $RUN/backup_saves can be resumed from"; exit 1; }   # T-819
[[ -n "$LATEST" ]] && STATE=(-t "$LATEST") && echo "resuming from $(basename "$LATEST")"
HOME=$RUN/home MGBA_SCRIPT="$LUA" xvfb-run -a -s "-screen 0 640x480x24" "$MGBA" -C audioSync=0 -C videoSync=0 "${STATE[@]}" "$ROM" > "$RUN/logs/mgba.log" 2>&1 &
echo $! > "$RUN/mgba.pid"
for _ in $(seq 1 60); do (echo > /dev/tcp/127.0.0.1/8888) 2>/dev/null && break; sleep 1; done
(echo > /dev/tcp/127.0.0.1/8888) 2>/dev/null && echo "mgba: lua socket up on 8888" || { echo "mgba: no socket on 8888"; tail -20 "$RUN/logs/mgba.log"; exit 1; }
cd "$HERE" && exec env FIRERED_SYM_PATH="$SYM" FIRERED_BRIDGE_STRICT_SYMBOLS=1 FIRERED_SCREENSHOT_DIR="$RUN/shots" FIRERED_SAVESTATE_BACKUP_DIR="$RUN/backup_saves" \
  python3 firered_mgba_bridge.py > "$RUN/logs/bridge.log" 2>&1 &
echo $! > "$RUN/bridge.pid"   # T-770: exec above, so this is the bridge, not a subshell around it
for _ in $(seq 1 30); do curl -fsS --max-time 2 http://127.0.0.1:8000/requestData >/dev/null 2>&1 && break; sleep 1; done
curl -fsS --max-time 5 http://127.0.0.1:8000/requestData > "$RUN/logs/first-state.json" 2>/dev/null && echo "bridge: answers" || { echo "bridge: not answering"; tail -20 "$RUN/logs/bridge.log"; exit 1; }
[[ "${1:-}" == agent ]] || exit 0
cd "$HERE/server" && exec env DAEMONS_MIND=${DAEMONS_MIND:-openrouter} OPENROUTER_API_KEY=${OPENROUTER_API_KEY:-proxy-injected} DAEMONS_DATA_DIR="$RUN/data" DAEMONS_PATHFINDER=local \
  DAEMONS_DUMP_INPUT="$RUN/logs/last-input.json" PYTHON_BASE_URL=http://127.0.0.1:8000 WS_PORT=9885 DAEMONS_STORE=0 \
  OPENAI_TOKEN_LIMIT=${OPENAI_TOKEN_LIMIT:-} DAEMONS_MAX_OUTPUT_TOKENS=${DAEMONS_MAX_OUTPUT_TOKENS:-4096} DAEMONS_CHAT_EXTRA=${DAEMONS_CHAT_EXTRA:-$([[ "${DAEMONS_MIND:-openrouter}" == openrouter ]] && echo "{}")} \
  NODE_USE_ENV_PROXY=1 NODE_EXTRA_CA_CERTS=${NODE_EXTRA_CA_CERTS:-/root/.ccr/ca-bundle.crt} NO_PROXY=127.0.0.1,localhost \
  node index.js > "$RUN/logs/agent.log" 2>&1 &
echo $! > "$RUN/agent.pid"
( while sleep 20; do
    n=$(grep -o 'PROGRESS step=[0-9]*' "$RUN/logs/agent.log" 2>/dev/null | tail -1 | grep -o '[0-9]*$'); n=${n:-0}
    kill -0 "$(cat "$RUN/agent.pid")" 2>/dev/null || { echo "agent exited at step $n" >> "$RUN/logs/watch.log"; break; }
    if [[ $n -ge $CAP ]]; then echo "cap $CAP reached" >> "$RUN/logs/watch.log"; kill "$(cat "$RUN/agent.pid")"; sleep 5; kill "$(cat "$RUN/bridge.pid")" "$(cat "$RUN/mgba.pid")" 2>/dev/null; break; fi
  done ) &
echo "agent started; cap $CAP; to stop: kill the pids in $RUN/*.pid, then pkill -x Xvfb"

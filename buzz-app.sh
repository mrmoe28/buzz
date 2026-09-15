#!/usr/bin/env bash
# Buzz on-demand launcher.
#
# Opening the app: brings up the self-host stack (Postgres/Redis/MinIO + friends
# via docker compose), applies migrations/seed if needed, starts the buzz-relay
# release binary, then launches the packaged Buzz desktop app.
#
# Closing the app: stops the relay and tears the Docker stack down (named
# volumes are preserved, so your data/schema survive between sessions).
set -uo pipefail

REPO="/home/mrmoe28/desktop-files/repos/buzz"
cd "$REPO" || { echo "[Buzz] repo not found at $REPO"; exit 1; }

# Pinned toolchain (just / cargo / node / pnpm) — needed for migrations + seed.
. ./bin/activate-hermit >/dev/null 2>&1 || true
export PATH="$REPO/bin:$PATH"

# Load .env into this script's own environment so every subprocess we launch
# directly (buzz-relay release binary) sees real credentials, not the
# hardcoded buzz_dev/localhost fallbacks baked into config.rs defaults.
if [[ -r "$REPO/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$REPO/.env"
  set +a
fi

# Installed desktop app binary (resolved at package-install time).
APP_BIN="/usr/bin/buzz-desktop"

# WebKitGTK on NVIDIA: DISABLE_DMABUF_RENDERER now itself SIGSEGVs on current
# WebKitGTK (the app warns about it at startup). FORCE_SHM keeps DMABUF but uses
# shared-memory buffers, which is the supported NVIDIA workaround.
export WEBKIT_DMABUF_RENDERER_FORCE_SHM=1

RELAY_PID=""
ACP_PID=""
CHROME_PID=""
teardown() {
  echo
  echo "[Buzz] Shutting down stack..."
  [[ -n "$ACP_PID" ]] && kill "$ACP_PID" 2>/dev/null || true
  [[ -n "$CHROME_PID" ]] && kill "$CHROME_PID" 2>/dev/null || true
  [[ -n "$RELAY_PID" ]] && kill "$RELAY_PID" 2>/dev/null || true

  # The desktop app spawns its own buzz-acp child per agent (15+ of them), and
  # those are NOT $ACP_PID — killing only the one we started leaves the rest
  # alive holding relay connections. A later launch then comes up alongside a
  # previous session's orphans and the app sits on "Reconnecting" forever, which
  # a plain restart does not clear. Sweep every survivor here.
  #
  # The bracket in the pattern stops pgrep matching this script's own command
  # line: a bare `pkill -f "target/release/buzz-acp"` self-matches and kills the
  # shell running the teardown, leaving the sweep half-done.
  for stray in $(pgrep -f 'target/release/buzz-ac[p]' 2>/dev/null); do
    kill "$stray" 2>/dev/null || true
  done
  for stray in $(pgrep -f 'target/release/buzz-rela[y]' 2>/dev/null); do
    kill "$stray" 2>/dev/null || true
  done
  docker compose down 2>/dev/null || true   # keeps named volumes (data persists)
  echo "[Buzz] Stopped."
}
trap teardown EXIT INT TERM

echo "[Buzz] Bringing up self-host services + migrations..."
if ! just _ensure-migrations; then
  echo "[Buzz] Service/migration setup failed — see output above." >&2
  exit 1
fi

# Clear any stale relay still holding the relay/health/metrics ports (e.g. a
# leftover from a crashed session) so we always run our own fresh relay and
# never bind against a stale process. Kill by exact PID (pkill -f self-matches).
for port in 3000 8080 9102; do
  holder=$(ss -ltnp 2>/dev/null | grep -E ":${port} " | grep -oP 'pid=\K[0-9]+' | head -1)
  if [ -n "$holder" ]; then
    echo "[Buzz] Clearing stale process $holder on :$port"
    kill -9 "$holder" 2>/dev/null || true
  fi
done

echo "[Buzz] Starting relay (ws://localhost:3000)..."
nice -n 5 ./target/release/buzz-relay > "$REPO/relay-runtime.log" 2>&1 &
RELAY_PID=$!

echo -n "[Buzz] Waiting for relay"
for _ in $(seq 1 40); do
  if ! kill -0 "$RELAY_PID" 2>/dev/null; then
    echo " FAILED — relay exited early. See relay-runtime.log:" >&2
    tail -20 "$REPO/relay-runtime.log" >&2
    exit 1
  fi
  # Ready only when OUR relay pid owns :3000 (not some other process).
  if ss -ltnp 2>/dev/null | grep -E ":3000 " | grep -q "pid=${RELAY_PID}"; then
    echo " ready"; break
  fi
  echo -n "."; sleep 1
done

echo "[Buzz] Ensuring Chrome CDP bridge is available..."
if ! curl -fsS --max-time 2 http://127.0.0.1:9222/json/version >/dev/null 2>&1; then
  CHROME_BIN="$(command -v google-chrome || command -v google-chrome-stable || command -v chromium || true)"
  if [[ -n "$CHROME_BIN" ]]; then
    "$CHROME_BIN" \
      --user-data-dir="$HOME/.eko-chrome" \
      --remote-debugging-port=9222 \
      --no-first-run --no-default-browser-check \
      --disable-gpu --disable-dev-shm-usage \
      >/tmp/buzz-chrome-cdp.log 2>&1 &
    CHROME_PID=$!
    for _ in $(seq 1 20); do
      curl -fsS --max-time 1 http://127.0.0.1:9222/json/version >/dev/null 2>&1 && break
      sleep 1
    done
    if ! curl -fsS --max-time 2 http://127.0.0.1:9222/json/version >/dev/null 2>&1; then
      echo "[Buzz] Chrome CDP failed to start — see /tmp/buzz-chrome-cdp.log" >&2
      CHROME_PID=""
    fi
  else
    echo "[Buzz] Chrome/Chromium not found; browser automation unavailable." >&2
  fi
fi

echo "[Buzz] Starting Codex ACP agent..."
if [[ -r "$REPO/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "$REPO/.env"
  set +a
fi
if [[ -n "${BUZZ_PRIVATE_KEY:-}" && -n "${BUZZ_ACP_AGENT_COMMAND:-}" ]]; then
  "$REPO/target/release/buzz-acp" > "$REPO/buzz-acp-runtime.log" 2>&1 &
  ACP_PID=$!
  sleep 1
  if ! kill -0 "$ACP_PID" 2>/dev/null; then
    echo "[Buzz] Codex ACP failed to start — see buzz-acp-runtime.log:" >&2
    tail -30 "$REPO/buzz-acp-runtime.log" >&2
    ACP_PID=""
  fi
else
  echo "[Buzz] ACP skipped: BUZZ_PRIVATE_KEY or BUZZ_ACP_AGENT_COMMAND is missing."
fi

echo "[Buzz] Launching desktop app..."
if [[ ! -x "$APP_BIN" ]]; then
  echo "[Buzz] Packaged app binary not found at: $APP_BIN" >&2
  exit 1
fi
# BUZZ_PRIVATE_KEY must NOT reach the desktop app. `.env` is sourced above with
# `set -a` for the relay and the ACP agent (which genuinely need that key), but
# the app treats BUZZ_PRIVATE_KEY as a dev/CI identity override that takes
# precedence over the OS keyring (see app_state.rs `identity_from_env`). Leaving
# it exported makes every launch boot as the .env identity instead of the
# owner's, which drops the app into the "enter your private key" re-import
# screen on each restart.
#
# ANTHROPIC_API_KEY is stripped for a different reason: when Buzz is launched
# from a shell that has one exported (e.g. a Claude Code session), it flows all
# the way down to claude-agent-acp, which prefers it over the Max subscription
# OAuth credentials and puts every agent turn on pay-per-token API billing.
env -u BUZZ_PRIVATE_KEY -u ANTHROPIC_API_KEY "$APP_BIN"
# When the app window closes, control returns here and the EXIT trap tears down.

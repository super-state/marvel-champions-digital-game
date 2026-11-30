#!/bin/sh
# The 3D table's gate: the type check and the 3D table's own unit tests (`pnpm battle:check`) must have passed on
# exactly the code being pushed. Its browser tests run only when asked for (`BATTLE_E2E=1`), which `pnpm table:ship`
# does before a version goes to the test site: a push no longer waits for them (Adam, 2026-11-23: "run the tests
# when we ... cut a version"; they took 5 to 15 minutes a push on a busy PC, for a one-line fix). The pre-push hook uses it for every push that changes `packages/`
# (after the rules gate's own tests when the rules or cards changed).
#
#   sh .githooks/battle-gate.sh <commit> [<base>]
#
# The 3D table's browser tests are the specs in `packages/client/e2e/` with `battle` in their file name. Given the
# base the push is measured from, only the ones the change can affect run (`battle-specs.mjs`: a change to the pad
# runs the pad's test, a change to the table's own code runs them all); with no base, all of them. With none to run,
# only `pnpm battle:check` runs.
#
# One browser-test run at a time on this PC (Adam, 2026-11-23): each spec drives a whole WebGL table, and two
# sessions' runs at once starved each other until tests timed out and browsers crashed. A run waits its turn on a
# lock (`BATTLE_E2E_LOCK`, default `%LOCALAPPDATA%/mc-push-check/battle-e2e.lock`), shared by every checkout and
# worktree; a lock whose holder has gone, or that is over 30 minutes old, is taken over.
#
# A pass is remembered the way the e2e gate remembers one: by the content of `packages/` and `pnpm-lock.yaml` in the
# commit, in `<git common dir>/e2e-passed`, under a `battle-` prefix so it never counts as a pass of the whole suite.
set -e

sha="${1:-HEAD}"
base="${2:-}"
root="$(git rev-parse --show-toplevel)"
key="battle-$(git rev-parse "$sha:packages")-$(git rev-parse "$sha:pnpm-lock.yaml")"
stamps="$(git rev-parse --git-common-dir)/e2e-passed"

if [ -f "$stamps" ] && grep -q -x "$key" "$stamps"; then
  echo "3D table gate: already passed on this code."
  exit 0
fi

# The checks run on the working tree, so they only vouch for the commit when the two match.
if ! git diff --quiet "$sha" -- packages pnpm-lock.yaml; then
  echo "3D table gate: the working tree differs from $sha under packages/ or pnpm-lock.yaml." >&2
  echo "Commit or set aside those changes so the checks test what is being pushed, then push again." >&2
  exit 1
fi

fail() {
  echo "3D table gate: $1; nothing was pushed. Fix it, then push again." >&2
  exit 1
}

# The type check and unit tests are remembered on their own too (`battlecheck-`): the push of this same code ran them,
# so a ship right after skips the 1 to 5 minutes they take (2026-11-30).
checked="battlecheck-${key#battle-}"
if [ -f "$stamps" ] && grep -q -x "$checked" "$stamps"; then
  echo "3D table gate: the type check and 3D table tests already passed on this code."
else
  echo "3D table gate: type check and 3D table tests on $(git rev-parse --short "$sha") (about a minute)..."
  (cd "$root" && pnpm battle:check) || fail "the type check or the unit tests did not pass"
  echo "$checked" >> "$stamps"
fi

# File names only: Playwright reads each argument as a pattern matched against the spec's path.
every="$(ls "$root/packages/client/e2e" | grep -E 'battle.*\.spec\.ts$' || true)"
specs="$(cd "$root" && node .githooks/battle-specs.mjs "$base" "$sha")" || specs="$every"
if [ "$specs" = "$every" ]; then full=1; else full=""; fi
if [ "${BATTLE_E2E:-}" != "1" ]; then
  echo "3D table gate: browser tests skipped on a push; they run when a version is shipped (pnpm table:ship)."
  specs=""
  full=""
fi
if [ -z "$specs" ] && [ "${BATTLE_E2E:-}" = "1" ]; then
  echo "3D table gate: no browser test can be affected by this change."
fi
if [ -n "$specs" ]; then
  # Wait for our turn: `mkdir` either makes the lock or finds it taken, in one step.
  lock="${BATTLE_E2E_LOCK:-${LOCALAPPDATA:-$HOME}/mc-push-check/battle-e2e.lock}"
  mkdir -p "$(dirname "$lock")"
  me="$(cat /proc/$$/winpid 2>/dev/null || echo $$)"
  waited=0
  while ! mkdir "$lock" 2>/dev/null; do
    holder="$(cat "$lock/owner" 2>/dev/null || true)"
    pid="${holder%% *}"
    age=$(( $(date +%s) - $(stat -c %Y "$lock" 2>/dev/null || date +%s) ))
    alive=""
    if [ -n "$pid" ] && tasklist //FI "PID eq $pid" 2>/dev/null | grep -q " $pid "; then alive=1; fi
    if [ -z "$alive" ] && [ "$age" -gt 20 ] || [ "$age" -gt 1800 ]; then
      echo "3D table gate: taking over a stale browser-test lock (${holder:-no owner}, ${age}s old)."
      rm -rf "$lock"
      continue
    fi
    if [ $((waited % 60)) -eq 0 ]; then
      echo "3D table gate: waiting for another checkout's browser tests to finish (${holder#* })..."
    fi
    sleep 5
    waited=$((waited + 5))
  done
  echo "$me $root" > "$lock/owner"
  trap 'rm -rf "$lock"' EXIT INT TERM

  # Most specs run against a test build of the 3D table served by `vite preview` (`E2E_PREVIEW_DIR`,
  # playwright.config.ts), not the dev server: a page then loads a few bundled files instead of a thousand modules the
  # dev server transforms on request, which ran it out of memory past two browsers and made a ship's browser tests take
  # 12 to 31 minutes (2026-11-30). `NODE_ENV=development` keeps the dev-only hooks the specs use (`?scene=`, the play
  # hook) in that build, which takes about ten seconds. Two kinds of spec say so on their first line and run in a side
  # lane, beside the rest:
  #   `// release check: dev server`   needs a dev-server-only route: on the dev server, two at a time (three ran it out
  #                                    of memory on a busy PC);
  #   `// release check: one at a time` times its presses by the clock (the pad's repeat starts after 400 ms), which a
  #                                    page slowed by many browsers at once misreads: on the build, alone.
  # Everything else runs on the build four at a time (`BATTLE_E2E_WORKERS`). Measured 2026-11-30 on this PC with other
  # sessions busy: 78 specs took 4.6 to 7.7 minutes five or six at a time, but the controller spec's pad steps then
  # failed now and then; four plus the side lane is the most that passed every run. `BATTLE_E2E_DEV=1` runs every spec
  # on the dev server, as before.
  client="$root/packages/client"
  built=""
  devonly=""
  alone=""
  for s in $specs; do
    first="$(head -n 1 "$client/e2e/$s")"
    if [ "${BATTLE_E2E_DEV:-}" = "1" ] || [ "$first" != "${first#// release check: dev server}" ]; then
      devonly="$devonly $s"
    elif [ "$first" != "${first#// release check: one at a time}" ]; then
      alone="$alone $s"
    else
      built="$built $s"
    fi
  done
  preview="E2E_PREVIEW_DIR=$client/.e2e-dist"

  # Run some specs (`$1`, one argument per spec) on `$2` workers, with any extra environment in `$3`, under the name
  # `$4`: its report joins `$reports`, and its traces and pictures go under `test-results/release-$4` (each run its own
  # folder: Playwright empties its output folder as it starts, which deleted the other run's traces mid-test). The
  # verdict is read from the reports below, not the exit codes. Each run gets a port nobody is listening on, for the
  # reason the e2e gate gives: a server left running by another checkout would have the specs test that checkout's code.
  run_specs() {
    port="$(node -e 'const s=require("net").createServer();s.listen(0,()=>{console.log(s.address().port);s.close()})')"
    echo "3D table gate: browser tests ($(echo $1)), port $port, $2 at a time${3:+ ($3)}..."
    # shellcheck disable=SC2086 # one argument per spec, and the environment words
    (cd "$client" && env $3 E2E_PORT="$port" PLAYWRIGHT_JSON_OUTPUT_NAME="$tmp/$4.json" \
      pnpm exec playwright test $1 --workers="$2" --output="test-results/release-$4" --reporter=list,json) || true
  }
  tmp="$(mktemp -d -t battle-gate.XXXXXX)"
  runs=0
  for group in "$built" "$devonly" "$alone"; do if [ -n "$group" ]; then runs=$((runs + 1)); fi; done
  trap 'rm -rf "$tmp"; rm -rf "$lock"' EXIT INT TERM

  if [ -n "$built$alone" ]; then
    echo "3D table gate: building the 3D table for the browser tests..."
    rm -rf "$client/.e2e-dist"
    (cd "$client" && unset VITE_TABLE_VERSION && NODE_ENV=development MC_TABLE_E2E_BUILD=1 MC_CARD_ART=none \
      pnpm exec vite build --outDir .e2e-dist --logLevel error) || fail "the 3D table's test build failed"
  fi
  # The side lane's lines are printed once it finishes, so the two lanes' lines don't mix. It starts 20 seconds after
  # the main lane: each server writes the release history into public/ as it starts (vite-release-history.ts), and two
  # starting at once collided on the same file and one never came up (2026-11-30).
  side=""
  if [ -n "$devonly$alone" ]; then
    (
      if [ -n "$built" ]; then sleep 20; fi
      [ -n "$devonly" ] && run_specs "$devonly" "${BATTLE_E2E_DEV_WORKERS:-2}" "" dev
      [ -n "$alone" ] && run_specs "$alone" 1 "$preview" alone
      true
    ) > "$tmp/side.log" 2>&1 &
    side=$!
  fi
  [ -n "$built" ] && run_specs "$built" "${BATTLE_E2E_WORKERS:-4}" "$preview" built
  if [ -n "$side" ]; then
    wait "$side" || true
    cat "$tmp/side.log"
  fi

  # Every test that ran passed, and some did run.
  node -e '
    const fs = require("fs");
    const total = { expected: 0, unexpected: 0, flaky: 0, skipped: 0 };
    const [runs, ...files] = process.argv.slice(1);
    if (files.length !== Number(runs)) {
      console.log(`3D table gate: ${runs} browser-test runs, but ${files.length} left a report.`);
      process.exit(1);
    }
    for (const file of files) {
      let stats;
      try { stats = JSON.parse(fs.readFileSync(file, "utf8")).stats; } catch { stats = null; }
      if (!stats) { console.log(`3D table gate: a browser-test run left no report (${file}).`); process.exit(1); }
      // A run whose server never started writes a report with nothing in it.
      if (!(stats.expected + stats.unexpected + stats.flaky > 0)) {
        console.log(`3D table gate: a browser-test run ran no tests (${file}).`);
        process.exit(1);
      }
      for (const k of Object.keys(total)) total[k] += stats[k] ?? 0;
    }
    const ok = total.expected > 0 && total.unexpected === 0 && total.flaky === 0;
    console.log(`3D table gate: ${total.expected} passed, ${total.unexpected} failed, ${total.flaky} flaky, ${total.skipped} skipped.`);
    process.exit(ok ? 0 : 1);
  ' "$runs" $(ls "$tmp"/*.json 2>/dev/null) || fail "the 3D table's browser tests did not pass"
fi

# Remembered only when every browser test ran: a narrowed run vouches for this change, not for the code as a whole.
[ -n "$full" ] && echo "$key" >> "$stamps"
echo "3D table gate: passed."

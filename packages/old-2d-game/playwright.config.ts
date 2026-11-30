import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { defineConfig, devices } from "@playwright/test";

/**
 * The guided-mode e2e suite (`docs/guided-mode.md` §4 G11): a small, fast, deterministic regression net so the
 * tutorial flow can't silently break. It runs against this package's own **Vite dev server**, never a production
 * build — `scenes/boot.ts`'s `?screen=` dev jumps (used by the Hold on! and tips fixtures) are gated on
 * `import.meta.env.DEV`, so a `vite preview`/built bundle wouldn't have them.
 *
 * A fixed, distinct port (5193) plus `reuseExistingServer: false` in CI: other agents/sessions routinely run their
 * own dev servers on other ports (5183 and friends — see `docs/guided-mode.md` §6), so this must never attach to
 * someone else's server, locally or in CI.
 *
 * Locally every checkout (the main folder, each worktree) gets a port of its own, worked out from its path. With one
 * port for all of them, a dev server a finished session left running on 5193 was reused by every later run from any
 * checkout, so the specs tested that session's old code and not the change in hand (found 2026-11-24: the shelf's
 * Klaw box "dealt Rhino" for two sessions, on code that deals Klaw). `E2E_PORT` still names one outright.
 */
const OWN_PORT =
  5300 + (parseInt(createHash("sha1").update(process.cwd().toLowerCase()).digest("hex").slice(0, 6), 16) % 400);
const PORT = Number(process.env.E2E_PORT ?? (process.env.CI ? "5193" : OWN_PORT));
const PREVIEW_DIR = process.env.E2E_PREVIEW_DIR;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // Two workers in CI (measured 2026-10-04 on the 4 vCPU runner, four shards, motion off, two runs each: one worker
  // 6-18 min per shard; two workers 6-15 min and green both times; three workers timed out specs (a 60 s mojo-setup
  // page.evaluate, Shadowcat at 4 minutes) because three software-WebGL Phaser pages starve each other). The specs share
  // no state (a fresh context each, nothing written to disk), so this is a CPU limit, not a dependency. `E2E_WORKERS`
  // overrides it (the workflow's `workers` dispatch input). Locally, eight (the owner's call, 2026-10-05): the suite is
  // the pre-push gate, a laptop renders on its GPU, and Playwright's own default is only half the cores.
  workers: process.env.E2E_WORKERS ? Number(process.env.E2E_WORKERS) : process.env.CI ? 2 : 8,
  // Most specs finish in about a minute on a laptop and take two to three times that on the CI runner (software WebGL),
  // so this is a ceiling for a hung test, not a speed check; the long guided runs set their own with `test.setTimeout`.
  timeout: 120_000,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Auto-advance on for the suite (2026-10-14): with it off (the game's default) the docked villain phase waits on
    // START VILLAIN PHASE and holds each decision behind ANSWER, which every spec that plays through a villain phase
    // would have to press. `villain-phase-gate.spec.ts` plays the default, gated flow itself; a spec that sets
    // `mc-settings` on its own replaces this. Flip each encounter card and Hold encounter cards are off too: they stop
    // the phase on each encounter card even with motion off (#342), and only the specs about them turn them back on.
    storageState: {
      cookies: [],
      origins: [
        {
          origin: `http://localhost:${PORT}`,
          localStorage: [
            {
              name: "mc-settings",
              value: JSON.stringify({
                version: 1,
                villainAutoAdvance: "on",
                flipEncounterCards: false,
                holdEncounterCards: false,
              }),
            },
          ],
        },
      ],
    },
    // English for the whole suite: the app's language follows the browser's (`Settings.cardLanguage`), and specs find
    // menu text by its English label (#390). A spec about another language sets it itself.
    locale: "en-US",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    // Motion off for the whole suite (the owner's call, 2026-10-04): the client reads `prefers-reduced-motion` for its
    // default Reduce motion setting, so no slide, fade, pulse or walkthrough auto-advance runs, and a test never has
    // to catch a moment. A spec that is about animation or timing opts back in with
    // `test.use({ reducedMotion: "no-preference" })` and asserts through a durable record, not by watching.
    reducedMotion: "reduce",
    // macOS SwiftShader (the default software GL) renders black bands on some masked draws in headless Chromium;
    // Metal is the fix locally (`docs/guided-mode.md` MEMORY "Headless GPU for masks"). Linux CI runners have no
    // Metal, so this only applies on the machine that has it — the default ANGLE backend is fine there.
    launchOptions: {
      // `E2E_SOFTWARE_GL=1` models the CI runner on a laptop: software WebGL (SwiftShader) instead of Metal.
      args: process.env.E2E_SOFTWARE_GL
        ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"]
        : process.platform === "darwin"
          ? ["--use-angle=metal"]
          : process.platform === "win32"
            ? // Windows headless Chromium also defaults to SwiftShader, which pegs every core with eight workers and
              // times specs out however large the machine is (measured 2026-10-11). Direct3D puts WebGL on the GPU.
              ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist"]
            : [],
    },
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
    {
      name: "phone",
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
      // tutorial.spec.ts and never-locked-in.spec.ts drive the long-table board layout directly (the payment bar,
      // the desktop/tablet-landscape guide rail's own "Skip this step"/"Stop tutorial"); the phone board's tabbed
      // layout routes the same actions through Inspect and a bottom tab rail instead (`docs/guided-mode.md` §4 G11
      // phone QA findings), which is real, separately-shaped UI this suite doesn't drive yet. holdon.spec.ts and
      // tips.spec.ts only click focus-rect actions that exist on the phone board's default tab, so those two run
      // here unchanged.
      testMatch: [
        "mod-store-play.spec.ts",
        "past-games.spec.ts",
        "power-stone-holder-stats.spec.ts",
        "crushing-blow-mixed-hand.spec.ts",
        "miles-morales-alter-ego-shuffle.spec.ts",
        "holdon.spec.ts",
        "campaign-deck-edit-parity.spec.ts",
        "gmw-market-sold-out-tier.spec.ts",
        "release-history.spec.ts",
        "deck-builder-quick-filters.spec.ts",
        "victory-display.spec.ts",
        "deck-builder-search-help.spec.ts",
        "deck-builder-review.spec.ts",
        "ironheart-level-up.spec.ts",
        "tips.spec.ts",
        "overlay-input-block.spec.ts",
        "settings-blocks-presses.spec.ts",
        "settings-search.spec.ts",
        "overlay-controls.spec.ts",
        "energy-transfer-host.spec.ts",
        "uncanny-controller.spec.ts",
        "any-number-cost.spec.ts",
        "tap-redraw.spec.ts",
        "language-button.spec.ts",
        "discard-pile-view.spec.ts",
        "deck-left.spec.ts",
        "break-time.spec.ts",
        "angel-form.spec.ts",
        "off-turn-action.spec.ts",
        "which-ability.spec.ts",
        "slingshot-hand-action.spec.ts",
        "threat-popup.spec.ts",
        "routed-tucked.spec.ts",
        "assault-thwart-preview.spec.ts",
        "undo.spec.ts",
        "pause-undo-moment.spec.ts",
        "game-log-title-bar.spec.ts",
        "wave10-discard-sheet.spec.ts",
        "wave10-hunted-sheet.spec.ts",
        "make-the-call-sheet.spec.ts",
        "wave10-x-stepper-phone.spec.ts",
        "x-cost.spec.ts",
        "wonder-man-overpay.spec.ts",
        "payment-order.spec.ts",
        "scheme-other-side.spec.ts",
        "identity-sides-inspect.spec.ts",
        "qa-v0200-client.spec.ts",
        "card-size-scroll.spec.ts",
        "campaign-market-scroll.spec.ts",
        "title-short-landscape.spec.ts",
        "campaign-aftermath-scroll.spec.ts",
        "settings-close-after-card-size.spec.ts",
        "villain-phase-gate.spec.ts",
        "campaign-balanced.spec.ts",
        "briefing-deck-row-tap.spec.ts",
        "discard-stale-pick.spec.ts",
        "villain-review-handle.spec.ts",
        "player-stats.spec.ts",
        "global-stats.spec.ts",
        "roster-picker-drag.spec.ts",
        "shelf-flick-momentum.spec.ts",
        "shelf-fold-swipe.spec.ts",
        "roster-picker-row-text.spec.ts",
        "villain-decision-dock.spec.ts",
        "villain-threat-interrupt.spec.ts",
        "villain-damage-interrupt.spec.ts",
        "choice-peek.spec.ts",
        "seat-peek.spec.ts",
        "peek-banner-move.spec.ts",
        "payment-table-tile-tap.spec.ts",
        "org-support-one-way.spec.ts",
        "play-modes.spec.ts",
        "music-volume-pause.spec.ts",
        "villain-boost-breakdown.spec.ts",
        "treachery-scheme-boost.spec.ts",
        "release-notice.spec.ts",
        "settings-earned-items.spec.ts",
        "achievement-popup.spec.ts",
        "spectrum-energy-forms.spec.ts",
        "play-area-drag.spec.ts",
        "save-transfer-touch.spec.ts",
        "continue-platform-icon.spec.ts",
        "sync-ui.spec.ts",
        "sync-ui-touch.spec.ts",
        "sync-ui-flows.spec.ts",
        "games-list.spec.ts",
        "sync-setup-prompt.spec.ts",
        "controls-hint-slider.spec.ts",
        "chip-info-swipe.spec.ts",
        "deck-builder-tabs.spec.ts",
      ],
    },
  ],
  webServer: {
    // `E2E_PREVIEW_DIR` serves a test build of the 3D table (`vite preview`) instead of the dev server: the release
    // check (`.githooks/battle-gate.sh`) builds one with `NODE_ENV=development`, so the dev-only hooks the specs use
    // (`?scene=`, the play hook) are in it. A page then loads a few bundled files, not a thousand modules the dev
    // server transforms per request, which is what limited the run to two browsers at a time (2026-11-30).
    command: PREVIEW_DIR
      ? `pnpm exec vite preview --outDir "${PREVIEW_DIR}" --port ${PORT} --strictPort`
      : `pnpm exec vite --port ${PORT} --strictPort`,
    // The Sound Studio saves into a throwaway folder under test, never this PC's real one.
    env: {
      ...(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined)) as Record<string, string>),
      MC_SOUND_STUDIO_DIR: process.env.MC_SOUND_STUDIO_DIR ?? `${tmpdir()}/mc-sound-studio-e2e`,
    },
    // The test build has no page at `/` (the 3D table's alone), and a 404 doesn't count as up.
    url: PREVIEW_DIR ? `http://localhost:${PORT}/battle/` : `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    // A dev server's first page optimises its dependencies, which took over a minute on a busy PC (2026-11-30).
    timeout: 180_000,
    stdout: "pipe",
    stderr: "pipe",
  },
});

# The 3D table on its own (plan, 30 Nov 2026)

Adam asked for the 3D table to be cut loose from the old 2D game: nothing the table ships, builds or tests should
depend on it. This is the plan; it is carried out as one pull request per stage, each passing `pnpm battle:check`.
Deleting the old game is Adam's call and is not part of it: at the end he gets one yes/no with the exact list.

## What the table borrows (the map)

Measured on `e2b972de3`, following every import from the table's pages (`battle/index.html`, `decks.html`,
`studio.html`), its unit tests and its browser tests.

- **Direct imports out of `src/battle-table/`: 15**, 13 of them in `model.ts`: `view/` (ability-label, board-model,
  card-search-document, choice-source, choice-source-panel, names, payment-model, payment-sheet,
  trigger-window-context), `art/` (art-source, campaign-art, card-shape, `tabletop/rooftop.webp`), `tokens.ts` and
  `fonts/champions-icons.css`.
- **What they pull in at run time: 101 files, 1.2 MB of source**: 57 in `view/` (the plain functions that turn the
  engine's state into names, stats, prompts and payments), 12 `art/`, 14 `campaign/` (story text), 3 `content/`
  (the card pool), 4 `packs/`, 3 `i18n/`, 2 `platform/`, 1 `progression/`, 1 `guide/`, `tokens.ts`,
  `language-change.ts`. None of it imports Phaser, Capacitor or Tauri at run time.
- **What the type check pulls in on top: about 160 more files**, all through 14 type-only imports (a type borrowed
  from `settings.ts`, `engine/host.ts`, `engine/campaign-storage.ts`, `view/deck-search.ts`, `view/roster-shelves.ts`,
  three campaign view models, `progression/extras.ts`), plus `art/pictures.ts`'s `import type Phaser`. That is
  where the 4,373-file type check and the Phaser / Capacitor / Tauri packages come from.
- **Outside `src/`:** `vite-card-art.ts` uses three `art/` files (art-source, card-language, balanced-fallback); the
  table's fonts are `public/fonts/`; the browser tests' `pad-e2e-helpers.ts` borrows one type from an old-game helper;
  `apps/table-desktop` borrows the client's Tauri command-line tool to build.
- **Nothing in the old game imports the table** (one comment mentions it).

| What                                                       | Files | Verdict                                                                           |
| ---------------------------------------------------------- | ----: | --------------------------------------------------------------------------------- |
| The 101 run-time files and their 2 assets                  |   103 | Move into the table as they are (`src/battle-table/inherited/`, same layout)      |
| Their 14 type-only imports and `import type Phaser`        |    15 | Replace: the few types they need are written in the copies (smaller, table-only)  |
| Their own unit tests                                       |    61 | Come along where they test only the copied files; the rest stay with the old game |
| `vite-card-art.ts`'s three `art/` files                    |     3 | Point at the table's copies (balanced-fallback copied too)                        |
| `public/fonts/`                                            |     9 | Stays with the table                                                              |
| `public/releases/`, `public/packs/`, `public/assets/`, ... |  ~190 | Unused by the table: go with the old game (13 MB of every upload today)           |
| Everything else in `packages/client/src` (~2,600 files)    |       | Unused by the table                                                               |

## Where the table ends up

The table stays exactly where it is, `packages/client` (`@mc/client`), and the **old game moves out** to a package of
its own, `packages/old-2d-game` (`@mc/old-2d-game`), unchanged. Moving the side nobody works on keeps every path the
table's sessions, scripts, skills, the desktop shortcut and Adam's open dev server use (`/battle/`, port 5173,
`/card-art/`, `table-version.json`). Deleting the old game later is then deleting that one folder, its workflows and
the wrappers.

## Stages

1. **The table owns what it borrows.** Copy the 101 files (and the icon font, the rooftop picture, the card-art
   plugin's `balanced-fallback.ts` and `bundled-art.ts`) into `src/battle-table/inherited/`, keeping their layout;
   point the table's 15 imports and `vite-card-art.ts` at the copies. Done on 30 Nov, and what it turned up:
   - `art/pictures.ts` was the 2D game's Phaser picture loader; the table only picks a picture from a list, so its copy
     is that part alone, and the loader's worker, canvas helpers and `platform/` (where Capacitor and Tauri came in)
     are not copied. 101 became 97 files.
   - The 14 type-only links are restated, with only the fields the copies read, in `inherited/borrowed-types.ts`; two
     2D-shelf functions in `campaign/pack-campaigns.ts` the table never calls are left out of the copy.
   - The copies' picture globs point two folders further up (still `art/` at the repo root: the box art and team-up
     art are found as before).
   - 21 of the 61 tests of the copied files come along (170 tests). The other 40 build a game through the 2D game's
     session store and stay with it; the table's own tests (the fuzz games, the deck audits, the model tests) drive the
     same helpers through the real table model. Two of the copied art tests read the fetched picture bundle and skip
     their real-folder checks in a worktree that hasn't got it.
   - `standalone.test.ts` fails if anything in `src/battle-table/` imports outside it, or any package but `three`,
     `@mc/engine`, `@mc/content`, `@mc/cards` and `@mc/mod-sdk` (the copied pack code: custom content packs).
     `fflate` turned out not to be used by the table at all.
   - `src/battle-table/` alone type-checks: 2,174 files instead of the client's 4,373.
     The old game's files are not touched. Deletes nothing.
2. **The old game moves out, and only the table is built, checked and installed.** Done on 30 Nov (one pull
   request; stages 2 and 3 of the first plan turned out to be the same change):
   - 2,543 files moved, unchanged, to `packages/old-2d-game` (`@mc/old-2d-game`), as 25 commits of pure renames: the
     commit hook's formatter can't take more than about 60 long Windows paths at once. Its page and `src/`, its 207
     browser specs, `src-tauri/`, `android/`, `ios/`, Capacitor config, the websites (`site/`, `vite.site.config.ts`),
     Cloudflare game files and `public/releases`. It keeps its own copies of the configs both need (its
     `vite-card-art.ts` is the one from before stage 1) and its own `test-setup.ts` (the whole card pool).
   - `@mc/client` depends on `three`, `@mc/engine`, `@mc/content`, `@mc/cards` and `@mc/mod-sdk` alone. Its Vite config
     builds only `battle/index.html` (with `battle/decks.html` for the release check); the dev server's `/` goes to
     `/battle/`. Its type check and tests cover only `src/battle-table/`.
   - Root scripts (`dev`, `preview`, `desktop:dev`, `ios`, `android`, `cap`, `e2e`), `.claude/launch.json`,
     `.githooks/e2e-gate.sh`, `scripts/ci-test-plan.mjs`, the old game's build and screenshot scripts and the GitHub
     workflows name the old game now (the workflows have never run on super-state: untested). A push that changes only
     `packages/old-2d-game/` runs no check.
   - The Windows app's Tauri command-line tool is a root dev dependency (it was borrowed from the client's).
   - The old game's generated release pages are gitignored, so a pull leaves them in `packages/client/public/releases`:
     `pnpm table:ship` refuses while that folder exists (move it to `packages/old-2d-game/public/`).
   - The old game still type-checks; its own unit and browser suites were not run. Deletes nothing.

After each stage: `pnpm battle:check`, merged, the main folder pulled. At the end: `pnpm table:check` (87 browser
tests, all passed) and a look at the table in the browser.

## Measured

Before is the start of this work (`e2b972de3`); "main before" is `490e948db`, with "load only the boxes" (#330)
merged, which made the test site's build the table's page alone and cut its first download; after is both stages.

|                                                        | Before      | Main before | After       |
| ------------------------------------------------------ | ----------- | ----------- | ----------- |
| Files in the client's type check                       | 4,373       | 4,398       | 2,199       |
| The client's packages: its own / everything they bring | 27 / 222    | 27 / 222    | 9 / 67      |
| Ship build (type check + Vite)                         | 41 s        | 22 s        | 19 s        |
| Upload: files / MB                                     | 5,587 / 582 | 5,083 / 456 | 4,746 / 440 |
| Upload without the card scans: files / MB              | 1,140 / 275 | 636 / 148   | 299 / 133   |
| JavaScript the table's page loads at start             | 7.6 MB      | 3.0 MB      | 3.0 MB      |
| The table's unit tests: files / tests                  | 72 / 1,505  | 86 / 1,552  | 108 / 1,729 |

What is left in the upload: 4,447 card scans (308 MB), 133 MB of pictures and sounds (the copied campaign and team-up
catalogues bundle every campaign picture, comic page and team-up picture, of which the table shows box fronts, covers
and rulebook pages: a later trim), the table's 3 scripts and its fonts.

## Deleting the old game (Adam's yes/no)

Nothing the table builds, ships or tests uses any of this:

- the folder `packages/old-2d-game` (2,553 files: the 2D game, its 207 browser specs, its Windows/Mac/Linux desktop
  app (Tauri), its Android and iPhone apps (Capacitor), its websites and Cloudflare config);
- the packages only it installs: `phaser`, `phaser4-rex-plugins`, `@capacitor/core`, `@capacitor/android`,
  `@capacitor/ios`, `@capacitor/cli`, `@tauri-apps/api`, `@tauri-apps/plugin-http`, `@tauri-apps/plugin-opener`,
  `uqr`, `fflate`, `fake-indexeddb`, `sharp` and the three `@fontsource` font packages (the root keeps
  `@tauri-apps/cli` for the table's Windows app);
- the workflows `android-preview-cleanup`, `desktop-build`, `e2e`, `landing-deploy`, `netlify-deploy`,
  `release-on-merge`, `readme-downloads` and `tests` (the original project's releases; they have never run on
  super-state);
- the scripts that only serve it: `build-desktop.mjs`, `build-android.mjs`, `ship-it.mjs`, `shoot-screens.mjs`,
  `shoot-app.mjs`, `capture-design-screenshots.mjs`, `profile-first-load.mjs`, `profile-payment.mjs`,
  `download-stats-changed.mjs`, `lib/release-collector.mjs`, the three `install-for-steam` scripts,
  `.githooks/e2e-gate.sh`, and the root `package.json` scripts that call them;
- with it go the only tests of 40 of the table's copied helpers (they build games through the 2D session store); the
  table's own tests drive the same helpers through the real table model.

Stays: `apps/table-desktop` (the table's Windows app), `packages/mod-sdk` (the table's pack code uses it) and
`packages/sync-worker` (the table's ship, report and game scripts borrow its `wrangler`).

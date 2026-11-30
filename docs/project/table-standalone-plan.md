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
2. **The old game moves out.** `git mv` everything the table doesn't use into `packages/old-2d-game`: its page and
   `src/`, its browser tests, `src-tauri/`, `android/`, `ios/`, Capacitor config, the websites (`site/`,
   `vite.site.config.ts`), Cloudflare game files, `public/releases` and the rest. It gets its own `package.json` with
   Phaser, the rex plugins, Capacitor, Tauri, `uqr`, `@mc/mod-sdk` and `@mc/sync-worker`; `@mc/client` keeps only
   what the table uses. Root scripts, `.claude/launch.json`, `.githooks/e2e-gate.sh`, `scripts/ci-test-plan.mjs` and
   the workflows that meant the old game by `@mc/client` are repointed (the workflows have never run on super-state and
   can't be tested here). `apps/table-desktop` gets the Tauri command-line tool as its own. The old game must still
   type-check and build in its new place (its own test suites are not run). Deletes nothing.
3. **Only the table is built and checked.** The client's Vite config builds only the table's pages (the dev server
   and `pnpm table:ship` alike), its type check and tests cover only the table, and the measurements below are taken
   again.

After each stage: `pnpm battle:check`, merged, the main folder pulled and the table looked at. At the end:
`pnpm table:check` and a look in Surf.

## Measured

|                                                                     | Before (`e2b972de3`) | After |
| ------------------------------------------------------------------- | -------------------- | ----- |
| Files in the type check                                             | 4,373                |       |
| Packages the client installs (`pnpm list --depth Infinity`, unique) | 384                  |       |
| Ship build time                                                     |                      |       |
| Upload (files / MB), with and without the card scans                |                      |       |
| JavaScript the table's page loads                                   |                      |       |

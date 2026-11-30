# @mc/client: the 3D table

Marvel Champions on a 3D tabletop (three.js). The page is `battle/index.html` (served at `/battle/`); the code is
`src/battle-table/`. It shows the engine's state and sends the player's choices back; the rules live in `@mc/engine`,
`@mc/content` and `@mc/cards`.

- `pnpm battle` (from the repo root) starts the dev server and opens the table; `pnpm battle:check` is the type check
  and the unit tests; `pnpm table:check` adds every browser test (`e2e/*battle*.spec.ts`); `pnpm table:ship` puts a
  version on the test site.
- Nothing here imports the old 2D game (`packages/old-2d-game`): what the table took from it is its own copy in
  `src/battle-table/inherited/`, and `src/battle-table/standalone.test.ts` keeps it that way.

The repo's `CLAUDE.md` has the rest.

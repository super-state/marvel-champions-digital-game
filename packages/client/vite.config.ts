import { defineConfig } from "vite";
import { bundleMode, cardArtPlugin, cardLanguageOf, carriedLanguagesOf, servedLanguages } from "./vite-card-art.js";
import { battlePlayPlugin } from "./vite-battle-play.js";
import { battleReportPlugin } from "./vite-battle-report.js";
import { soundStudioPlugin } from "./vite-sound-studio.js";

/**
 * The 3D table's own package (docs/project/table-standalone-plan.md): the dev server and every build serve only the
 * table's pages, `battle/index.html` (and `battle/decks.html` / `battle/studio.html`, which the dev server serves as they
 * are). The old 2D game moved to `packages/old-2d-game` with its own Vite config.
 *
 * `cardArtPlugin` serves `/card-art/*` from this origin. Card art has to be same-origin or WebGL won't accept it as a
 * texture; see vite-card-art.ts.
 */

/**
 * A shipped 3D table build (`pnpm table:ship` sets `VITE_TABLE_VERSION`) carries `table-version.json`, so a friend's open
 * page can ask which version is live and take a new one between matches (`src/battle-table/test-site/update-check.ts`).
 */
function tableVersionPlugin() {
  return {
    name: "table-version",
    apply: "build" as const,
    generateBundle(this: { emitFile(file: { type: "asset"; fileName: string; source: string }): string }) {
      const version = process.env.VITE_TABLE_VERSION;
      if (version)
        this.emitFile({ type: "asset", fileName: "table-version.json", source: JSON.stringify({ version }) });
    },
  };
}

export default defineConfig(({ command }) => ({
  // `__CARD_LANG__`: the build language of the card scans (`MC_CARD_LANG`, `src/art/card-language.ts`).
  // `__CARD_LANGS__`: every language the bundle carries (`MC_CARD_LANGS`), or in dev every one the dev server serves.
  define: {
    __CARD_LANG__: JSON.stringify(cardLanguageOf()),
    // Only a pool copy writes the other languages; `all` and `none` builds offer the build language alone.
    __CARD_LANGS__: JSON.stringify(
      (command !== "build"
        ? servedLanguages()
        : bundleMode() === "pool"
          ? carriedLanguagesOf()
          : [cardLanguageOf()]
      ).join(","),
    ),
  },
  plugins: [tableVersionPlugin(), cardArtPlugin(), soundStudioPlugin(), battlePlayPlugin(), battleReportPlugin()],
  build: {
    target: "es2022",
    // The table's page alone. The release check's test build (`MC_TABLE_E2E_BUILD=1`, `.githooks/battle-gate.sh`) adds
    // the deck builder's own page (dev server only otherwise) for its spec.
    rolldownOptions: {
      input: process.env.MC_TABLE_E2E_BUILD
        ? { battle: "battle/index.html", decks: "battle/decks.html" }
        : { battle: "battle/index.html" },
    },
    chunkSizeWarningLimit: 2000,
  },
  server: { host: true },
}));

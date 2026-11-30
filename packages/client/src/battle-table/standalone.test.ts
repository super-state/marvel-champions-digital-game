import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The 3D table stands on its own (docs/project/table-standalone-plan.md): nothing in `src/battle-table/` imports the
 * old 2D game. What it borrowed from it lives in `inherited/`, as the table's own copy. A new import that reaches out of
 * this folder, or a package that isn't on the list below, fails here: copy what you need into `inherited/` instead.
 */
const HERE = dirname(fileURLToPath(import.meta.url));

/** The packages the table may import. Node's own modules (`node:*`) are allowed in tests and dev-only tools. */
const PACKAGES = new Set(["three", "@mc/engine", "@mc/content", "@mc/cards", "@mc/mod-sdk", "vitest"]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sources(path);
    return /\.(ts|css)$/.test(entry.name) ? [path] : [];
  });
}

const IMPORT =
  /\b(?:import|export)\b[^;]*?\bfrom\s+["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)|\bimport\s+["']([^"']+)["']|new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url|import\.meta\.glob(?:<[^>]*>)?\(\s*["']([^"']+)["']/g;

describe("the 3D table stands on its own", () => {
  it("imports nothing from the old 2D game, and only the packages it is meant to", () => {
    const escapes: string[] = [];
    for (const file of sources(HERE)) {
      const text = readFileSync(file, "utf8");
      for (const match of text.matchAll(IMPORT)) {
        const spec = match[1] ?? match[2] ?? match[3] ?? match[4] ?? match[5] ?? "";
        const where = relative(HERE, file).split(sep).join("/");
        if (spec.startsWith(".")) {
          const target = resolve(dirname(file), spec.replace(/\?.*$/, ""));
          // The repo's own picture folder (`art/`, globbed by the copied art catalogues) and docs a test writes are fine.
          const fromRepoRoot = relative(resolve(HERE, "../../../.."), target).split(sep).join("/");
          if (!target.startsWith(HERE + sep) && !/^(art|docs)\//.test(fromRepoRoot)) escapes.push(`${where} → ${spec}`);
        } else if (spec.startsWith("/")) {
          // A URL the page serves (`/fonts/...`), not a module.
        } else if (!spec.startsWith("node:")) {
          const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]!;
          if (!PACKAGES.has(name)) escapes.push(`${where} → ${spec}`);
        }
      }
    }
    expect(escapes).toEqual([]);
  });
});

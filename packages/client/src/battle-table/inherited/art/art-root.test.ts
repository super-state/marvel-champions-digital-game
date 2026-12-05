import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { artRootFor } from "./art-root.js";

/** A checkout folder, with or without Spider-Man's scan in its `assets/card-art/`. */
function checkout(root: string, scans: boolean): string {
  mkdirSync(path.join(root, "assets/card-art/bundles/cards"), { recursive: true });
  if (scans) writeFileSync(path.join(root, "assets/card-art/bundles/cards/01001a.png"), "");
  return root;
}

describe("card art in a worktree (Adam, 2026-12-01: a preview showed the wrong box art)", () => {
  const base = mkdtempSync(path.join(tmpdir(), "card-art-"));
  const main = checkout(path.join(base, "mc"), true);
  const bare = checkout(path.join(base, "mc-preview"), false);

  it("a worktree without scans draws the main checkout's", () => {
    expect(artRootFor(bare, path.join(main, ".git"))).toBe(path.join(main, "assets/card-art"));
  });
  it("a checkout with its own scans keeps them", () => {
    expect(artRootFor(main, ".git")).toBe(path.join(main, "assets/card-art"));
  });
  it("no scans anywhere: its own folder, as before", () => {
    const lone = checkout(path.join(base, "lone"), false);
    expect(artRootFor(lone, null)).toBe(path.join(lone, "assets/card-art"));
    expect(artRootFor(bare, path.join(lone, ".git"))).toBe(path.join(bare, "assets/card-art"));
  });
});

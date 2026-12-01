/** Where the dev server reads card scans from (`vite-card-art.ts`). Node only. */
import { existsSync } from "node:fs";
import path from "node:path";

/**
 * Where a checkout's scans are: its own `assets/card-art/` when it has them, otherwise the main checkout's (the folder
 * holding the shared `.git`). The scans are not in git, so a second worktree (a task's own preview) starts without
 * them, and every card and hero box there fell back to a placeholder print; Adam saw the wrong box art on a preview
 * on 2026-12-01. A worktree now draws the same scans as the main checkout. Null `commonGitDir` (no git): its own.
 */
export function artRootFor(checkoutRoot: string, commonGitDir: string | null): string {
  const own = path.join(checkoutRoot, "assets/card-art");
  if (hasScans(own) || !commonGitDir) return own;
  const main = path.join(path.dirname(path.resolve(checkoutRoot, commonGitDir)), "assets/card-art");
  return hasScans(main) ? main : own;
}

/** A folder holding card scans: Spider-Man's identity card stands in for the rest. */
const hasScans = (root: string): boolean => existsSync(path.join(root, "bundles/cards/01001a.png"));

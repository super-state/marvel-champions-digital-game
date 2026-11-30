/**
 * Vitest only. Every test file gets a card pool for `content/game-deps.ts`, which no longer loads one itself: the 3D
 * table's tests get the table's own (its model, with wave 1's builder loaded up front, as the page loads it for a Green
 * Goblin game), the 2D game's tests the whole pool, as before. Before the test file loads, so a deal at its top level
 * finds them too.
 */
import { expect } from "vitest";

if ((expect.getState().testPath ?? "").replaceAll("\\", "/").includes("/src/battle-table/")) {
  const { loadPackBuilder } = await import("./battle-table/model.js");
  await loadPackBuilder();
} else await import("./content/pool.js");

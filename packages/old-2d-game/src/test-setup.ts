/**
 * Vitest only. Every test file gets the whole card pool for `content/game-deps.ts`, which no longer loads one itself
 * (the 3D table, packages/client, installs its own). Before the test file loads, so a deal at its top level finds it.
 */
import "./content/pool.js";

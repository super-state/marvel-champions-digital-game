/**
 * Vitest only. Every test file gets a card pool for the table's `content/game-deps.ts` copy, which loads none itself:
 * the table's own (its model, with wave 1's builder loaded up front, as the page loads it for a Green Goblin game).
 * Before the test file loads, so a deal at its top level finds it too.
 */
import { loadPackBuilder } from "./battle-table/model.js";

await loadPackBuilder();

import { describe, expect, test } from "vitest";
import { arrangeScene, sceneNames, sceneVillain } from "./debug-scenes.js";
import { BattleModel, type BattleSnapshot } from "./model.js";

/**
 * Ultron's dev scenes dealt on twenty shuffles each, shared by `ultron-scenes.test.ts` and the slice files
 * `ultron-scenes-deal-1.test.ts` … `-<ULTRON_DEAL_SLICES>`: the twenty deals of every scene take about a minute on
 * one core, so the scenes are dealt round the slices, which vitest runs on several cores at once.
 */
export const ULTRON_DEAL_SLICES = 3;

/** Ultron's dev scenes (`/battle/?scene=ultron…`), in the order `sceneNames()` lists them. */
export const ultronScenes = (): string[] => sceneNames().filter((name) => sceneVillain(name) === "ultron");

export function deal(scene: string, seed = 7): BattleModel {
  const battle = new BattleModel();
  battle.reset({ villain: "ultron", seed, arrange: arrangeScene(scene)! });
  return battle;
}

export const drones = (view: BattleSnapshot) => view.enemyCards.filter((card) => card.drone);

/** Registers this slice's scenes: every ULTRON_DEAL_SLICES-th, from the slice's own place in the list. */
export function ultronDealSlice(slice: number): void {
  if (!Number.isInteger(slice) || slice < 1 || slice > ULTRON_DEAL_SLICES)
    throw Error(`ultron-scenes-deal: slice ${slice} is not one of 1 to ${ULTRON_DEAL_SLICES} (ULTRON_DEAL_SLICES)`);
  /** Ultron's dev scenes (`/battle/?scene=ultron…`) must deal on any shuffle: the cards under the Drones vary by seed. */
  describe("Ultron's dev scenes", () => {
    const mine = ultronScenes().filter((_, i) => i % ULTRON_DEAL_SLICES === slice - 1);
    // Twenty deals of a crowded scene take a while on a busy PC (ultronpiles: ten seconds alone, 68 with every core
    // busy on 2026-11-30): three minutes, not the default thirty seconds.
    test.each(mine)("%s deals on twenty different shuffles", { timeout: 180_000 }, (name) => {
      for (let seed = 1; seed <= 20; seed++) {
        const view = deal(name, seed).snapshot();
        expect(view.villain.name).toBe("Ultron");
        expect(view.turn).toBe("player");
        // Setup's own Drone is always there, on the villain's side and never among the player's cards.
        expect(drones(view).length).toBeGreaterThanOrEqual(1);
        expect(view.inPlay.some((card) => card.drone)).toBe(false);
      }
    });
  });
}

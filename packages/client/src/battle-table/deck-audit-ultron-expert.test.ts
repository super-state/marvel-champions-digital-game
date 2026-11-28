/**
 * Ultron in an expert game (stages II and III), on the 3D table. Adam plays Standard, so nobody watches these moments
 * happen: this file does (the new-content run on Ultron, 2026-11-28, found stage III in no test at all).
 *
 * 01136 Ultron (III): "Each Drone minion gets +1 ATK and +1 hit point. Ultron cannot take damage while a Drone minion
 * is in play. When Revealed: Search the encounter deck and discard pile for the Ultron's Imperative side scheme and
 * reveal it. Shuffle the encounter deck."
 */
import { expect, test } from "vitest";
import type * as engine from "@mc/engine";
import { scenarioOf } from "./deck-audit-driver.js";

/** Ultron (II) one hit from defeat: 22 hit points for one player, 21 damage on him. */
const nearlyDown = (state: engine.GameState): engine.GameState => {
  const id = state.villains[0]!.instanceId;
  return { ...state, instances: { ...state.instances, [id]: { ...state.instances[id]!, damage: 21 } } };
};

test("01136 Ultron (III): defeating Ultron (II) turns him to stage III, reveals Ultron's Imperative and its two Drones", () => {
  const p = scenarioOf({ hero: "spider-man", villain: "ultron", difficulty: "expert", seed: 7 }, nearlyDown);
  p.form();
  expect(p.snap.villainHp).toBe(1);
  // Stage II can be hurt with a Drone out: the pick offers him.
  p.mark();
  expect(p.run(() => p.battle.heroAction("basicAttack"))).toBe(true);
  const pick = p.snap.choice!;
  expect(pick.guard).toBeUndefined();
  p.run(() => p.battle.choose(pick.options.find((o) => o.cardId === p.snap.villain.id)!.id));

  const at = (f: (b: (typeof p.beats)[number]) => boolean) => p.beats.findIndex(f);
  const stage = at((b) => b.villainStage === 3);
  const imperative = at((b) => b.reveal?.name === "Ultron's Imperative");
  const arrivals = p.beats.flatMap((b, i) => (b.droneIn ? [i] : []));
  // In order: he turns to stage III, the side scheme is found and revealed, its two Drones come off the deck.
  expect(stage).toBeGreaterThanOrEqual(0);
  expect(imperative).toBeGreaterThan(stage);
  expect(arrivals).toHaveLength(2);
  expect(arrivals[0]).toBeGreaterThan(imperative);

  // Stage III stands: full health, every Drone +1 ATK and +1 hit point, and Ultron out of reach, which his plate says.
  expect(p.snap.villainHp).toBe(27);
  expect(p.snap.enemyCards.some((c) => c.name === "Ultron's Imperative")).toBe(true);
  const drones = p.snap.enemyCards.filter((c) => c.drone);
  expect(drones).toHaveLength(3);
  for (const drone of drones) {
    expect(drone.hp).toBe(2);
    expect(drone.markers).toEqual(
      expect.arrayContaining([
        { name: "ATK", count: 1 },
        { name: "HP", count: 1 },
      ]),
    );
  }
  expect(p.snap.villain.held).toBe("Ultron cannot take damage while a Drone minion is in play.");
});

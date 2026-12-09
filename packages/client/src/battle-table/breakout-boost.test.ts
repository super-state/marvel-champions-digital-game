import { expect, test } from "vitest";
import { encounterTop, scenarioOf } from "./deck-audit-driver.js";

test("Get Wrecked! shows Piledriver's facedown boost while Wrecker keeps the active counter", () => {
  const player = scenarioOf(
    { villain: "breakout", hero: "spider-man", modules: [], seed: 7 },
    encounterTop("07005", "07013", "07006"),
  );
  player.form();
  player.end();
  const piledriver = player.card("Piledriver", "enemyCards");
  const defending = player.drive({ stopWhen: (s) => s.choice?.defense?.attackerId === piledriver.id });
  expect(defending.choice?.defense?.attackerId).toBe(piledriver.id);
  expect(defending.villain.name).toBe("Wrecker");
  const boost = player.beats.find((beat) => beat.boostFor === piledriver.id)?.encounterDeal;
  expect(boost).toBeDefined();
  expect(defending.facedownBoosts).toContainEqual({ id: boost, enemy: piledriver.id });
  expect(defending.facedownEncounters).toContain(boost);
  player.drive();
  expect(player.snap.facedownBoosts).toHaveLength(0);
});

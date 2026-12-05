/**
 * The Wrecking Crew (Breakout) on the 3D table: what its test plays found (`ledgers/wrecking-crew.md`).
 */
import { expect, test } from "vitest";
import { arrangeScene } from "./debug-scenes.js";
import { BattleModel, foesOf } from "./model.js";

test("with Distracting Taunts out, the attack pick is asked and says why only Piledriver can be attacked", () => {
  const battle = new BattleModel();
  battle.reset({ villain: "breakout", modules: [], seed: 7, arrange: arrangeScene("breakouttaunts")! });
  const before = battle.snapshot();
  const piledriver = before.enemyCards.find((card) => card.name === "Piledriver")!;
  expect(battle.heroAction("basicAttack")).toBe(true);
  const asked = battle.snapshot().choice!;
  expect(asked.prompt).toBe("Choose an enemy to attack");
  expect(asked.options.map((option) => option.cardId)).toEqual([piledriver.id]);
  expect(asked.explanation).toBe("Distracting Taunts: Players cannot attack other villains.");
  expect(asked.guard?.forbidden).toBe(true);
  expect(asked.guard?.blocked).toHaveLength(3);
});

test("the four villains go by The Wrecking Crew together; any other villain by his own name", () => {
  expect(foesOf("breakout", "Bulldozer")).toBe("The Wrecking Crew");
  expect(foesOf("rhino", "Rhino")).toBe("Rhino");
});

test("a beaten villain leaves his place in the group empty, so the others never move", () => {
  const battle = new BattleModel();
  battle.reset({ villain: "breakout", modules: [], seed: 7, arrange: arrangeScene("breakoutlate")! });
  const group = battle.snapshot().villainGroup!;
  expect(group).toHaveLength(4);
  expect(battle.heroAction("basicAttack")).toBe(true);
  // Wrecker, the active one, is on 2: Spider-Man's 2 beats him.
  expect(battle.choose(group[0]!)).toBe(true);
  const after = battle.snapshot().villainGroup!;
  expect(after[0]).toBeNull();
  expect(after.slice(1)).toEqual(group.slice(1));
  expect(battle.snapshot().villain.id).not.toBe(group[0]);
});

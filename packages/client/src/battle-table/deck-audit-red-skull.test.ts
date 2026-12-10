import { expect, test } from "vitest";
import { cardOf } from "@mc/engine";
import { arrangeScene, sceneVillain } from "./debug-scenes.js";
import { handOf, Player, scenarioOf, stack, villainPhase } from "./deck-audit-driver.js";
import { BattleModel } from "./model.js";

function scene(name: string) {
  const battle = new BattleModel();
  battle.reset({ villain: sceneVillain(name), seed: 75, arrange: arrangeScene(name)! });
  const player = new Player(battle);
  player.drive();
  return player;
}

test("Avalanche! lights only sources that can pay its energy cost after choosing to spend", () => {
  const p = scenarioOf(
    { hero: "spider-man", villain: "absorbing-man", seed: 75 },
    handOf("01088", "01089", "01090"),
    stack("01186", "04091"),
  );
  p.end();
  p.drive({ stopWhen: (s) => !!s.choice?.options.some((o) => o.label === "Spend a [energy] resource") });
  p.choose({ label: "Spend a [energy] resource" });
  const choice = p.snap.choice!;
  expect(choice.spending).toBe(true);
  expect(choice.prompt).not.toMatch(/indirect damage/);
  const source = (name: string) => choice.options.find((o) => o.label === name)!.id;
  const energy = source("Energy");
  const genius = source("Genius");
  const meter = p.battle.spendMeter([])!;
  expect(meter.need).toEqual([{ type: "energy", paid: false }]);
  expect(meter.useful.has(energy)).toBe(true);
  expect(meter.useful.has(genius)).toBe(false);
  expect(p.battle.spendPays([genius])).toBe(false);
  expect(p.battle.spendPays([energy, genius])).toBe(false);
  expect(p.battle.chooseMany([energy])).toBe(true);
  expect(p.snap.discard.some((c) => c.name === "Energy")).toBe(true);
  expect(p.snap.hand.some((c) => c.name === "Genius")).toBe(true);
});

test("Crossbones' main scheme advances and equips the actual top Experimental Weapon", () => {
  const p = scene("crossbonesweapon");
  const pile = p.battle.game.scenarioDecks["Experimental Weapons"]!;
  const top = pile.deck[0]!;
  expect(p.snap.scenarioPiles?.[0]?.count).toBe(pile.deck.length);
  villainPhase(p);
  expect(p.battle.game.scenarioDecks["Experimental Weapons"]!.deck).not.toContain(top);
  const weapon = p.snap.enemyCards.find((card) => card.id === top)!;
  expect(weapon.attachedTo).toBe(p.snap.villain.id);
  expect(p.snap.scenarioPiles?.[0]?.count).toBe(pile.deck.length - 1);
  expect(p.beats.find((b) => b.reveal?.id === top)?.reveal?.fromDeck).toBe("Experimental Weapons deck");
});

test("Absorbing Man's terrain is face up and the fifth delay counter appears on None Shall Pass", () => {
  const p = scene("absorbingdelay");
  const main = p.battle.game.mainScheme.instanceId;
  expect(p.snap.enemyCards.filter((card) => card.type === "environment")).toHaveLength(1);
  expect(p.snap.enemyCards.find((c) => c.id === main)?.markers).toContainEqual({ name: "delay", count: 4 });
  villainPhase(p);
  expect(p.snap.enemyCards.find((c) => c.id === main)?.markers).toContainEqual({ name: "delay", count: 5 });
});

test("Captured by Hydra takes a facedown set-aside ally and keeps the captive's face and stats hidden", () => {
  const p = scene("taskmastercaptive");
  const before = new Set<string>(p.battle.game.encounterSetAside);
  villainPhase(p);
  const tucked = p.snap.under.find((c) => before.has(c.id));
  expect(tucked).toBeDefined();
  expect(p.snap.enemyCards.find((c) => c.id === tucked!.under)?.name).toBe("Captured by Hydra");
  expect(tucked).toMatchObject({ name: "Facedown card", type: "facedown", cost: null });
  expect(tucked?.hp).toBeUndefined();
  const beat = p.beats.find((b) => b.tucked?.ids.includes(tucked!.id));
  expect(beat?.text).toContain("set aside");
});

test("defeating Captured by Hydra frees its ally into the thwarting player's hand", () => {
  const p = scene("taskmasterrescue");
  const captive = p.snap.under.find(
    (c) => p.snap.enemyCards.find((host) => host.id === c.under)?.name === "Captured by Hydra",
  )!;
  expect(p.run(() => p.battle.heroAction("basicThwart"))).toBe(true);
  p.choose({ card: captive.under! });
  p.drive();
  expect(p.snap.under.some((c) => c.id === captive.id)).toBe(false);
  expect(p.snap.hand.find((c) => c.id === captive.id)).toMatchObject({ name: "Moon Knight", type: "ally" });
  expect(p.beats.find((b) => b.returned?.includes(captive.id))?.returnedFrom).toBe(captive.under);
  expect(p.snap.enemyCards.some((c) => c.id === captive.under)).toBe(false);
});

test("Zola spends three test counters and the minion he found enters play", () => {
  const p = scene("zolatests");
  const state = p.battle.game;
  const main = state.mainScheme.instanceId;
  expect(p.snap.enemyCards.find((c) => c.id === main)?.markers).toContainEqual({ name: "test", count: 2 });
  const before = new Set(p.snap.enemyCards.filter((c) => c.type === "minion").map((c) => c.id));
  villainPhase(p);
  const fresh = p.snap.enemyCards.filter((c) => c.type === "minion" && !before.has(c.id));
  expect(fresh.length).toBeGreaterThan(0);
  expect(p.snap.enemyCards.find((c) => c.id === main)?.markers.some((m) => m.name === "test")).toBe(false);
  expect(p.beats.some((b) => b.encounterMilled?.some((id) => fresh.some((c) => c.id === id)))).toBe(true);
});

test("Red Skull reveals the top side scheme at step one; the card on the table matches the public reveal", () => {
  const p = scene("redskullschemes");
  const state = p.battle.game;
  const top = state.scenarioDecks["side-scheme deck"]!.deck[0]!;
  const name = cardOf(state, top)!.name;
  villainPhase(p);
  expect(p.snap.enemyCards.find((c) => c.id === top)).toMatchObject({ name, type: "side_scheme" });
  expect(p.snap.scenarioPiles?.[0]?.count).toBe(state.scenarioDecks["side-scheme deck"]!.deck.length - 1);
  expect(p.beats.find((b) => b.reveal?.id === top)?.reveal?.fromDeck).toBe("side-scheme deck");
});

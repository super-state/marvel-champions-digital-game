import { expect, test } from "vitest";
import { Player } from "./deck-audit-driver.js";
import { arrangeScene, sceneOptions } from "./debug-scenes.js";
import { BattleModel } from "./model.js";

function scenario(name: string) {
  const battle = new BattleModel();
  battle.reset({ hero: sceneOptions(name).heroId!, seed: 7, arrange: arrangeScene(name)! });
  return new Player(battle);
}

test("Hawkeye chooses an Arrow from the top five and fires it from the Quiver, spending cards and exhausting the Bow", () => {
  const p = scenario("hawkeyequiver");
  const quiver = p.play("Hawkeye's Quiver", { pay: ["Energy"] });
  expect(p.card("Hawkeye's Quiver", "inPlay").attachedTo).toBe(p.snap.hero.id);
  p.use("Hawkeye's Quiver");
  const candidates = p.snap.choice!.searched!;
  expect(candidates.map(({ card }) => card.name)).toEqual(expect.arrayContaining(["Electric Arrow", "Sonic Arrow"]));
  const arrowId = candidates.find(({ card }) => card.name === "Electric Arrow")!.id;
  p.choose({ card: arrowId });
  const arrow = p.card("Electric Arrow", "inPlay");
  expect(arrow).toMatchObject({ id: arrowId, attachedTo: quiver.id, playable: true });
  expect(p.battle.fieldActions(arrowId)).toHaveLength(0);
  const hp = p.snap.villainHp;
  expect(p.battle.pick(arrow.id)).toBe(true);
  p.spend("Genius");
  expect(p.battle.pay()).toBe(true);
  p.drive();
  expect(p.snap.villainHp).toBe(hp - 3);
  expect(p.card("Hawkeye's Bow", "inPlay").exhausted).toBe(true);
  expect(p.card("Electric Arrow", "discard").id).toBe(arrow.id);
  const quickDraw = p.snap.heroActions.find((action) => action.kind === "04001a.quick-draw")!;
  expect(p.battle.heroAction(quickDraw.kind)).toBe(true);
  p.drive();
  expect(p.card("Hawkeye's Bow", "inPlay").exhausted).toBe(false);
  expect(p.snap.hero.exhausted).toBe(true);
});

test("Spider-Woman shows Superhuman Agility once per aspect, stacks her three stats and clears them next round", () => {
  const p = scenario("spiderwomanagility");
  const boosts = () => p.snap.hero.markers.filter((m) => ["THW", "ATK", "DEF"].includes(m.name));
  function acceptAgility(count: number) {
    const offer = p.snap.choice?.offers?.find((o) => o.question.includes("Superhuman Agility"));
    expect(offer).toBeDefined();
    p.run(() => p.battle.chooseMany([offer!.id]));
    p.drive();
    expect(boosts()).toEqual(["THW", "ATK", "DEF"].map((name) => ({ name, count })));
  }
  p.play("Skilled Investigator");
  acceptAgility(1);
  p.play("Interrogation Room", { pay: ["Strength"] });
  expect(p.snap.choice?.offers ?? []).toHaveLength(0);
  p.play("Venom Blast", { pay: ["Energy"] });
  acceptAgility(2);
  expect(p.battle.cardFacts(p.snap.hero.id)).toContain("THW 3 ATK 3 DEF 3");
  p.end();
  p.drive();
  expect(p.snap.round).toBe(2);
  expect(boosts()).toHaveLength(0);
  p.form();
  expect(p.snap.hero.name).toBe("Jessica Drew");
  expect(p.snap.heroActions.some((action) => action.kind === "04031b.jessica-drew-action")).toBe(true);
});

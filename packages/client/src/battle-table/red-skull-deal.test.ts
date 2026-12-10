import { cardOf } from "@mc/engine";
import { TRORS_SCENARIOS, TRORS_STARTER_DECKS } from "@mc/content";
import { expect, test, vi } from "vitest";
import { allowedModules, BattleModel, HEROES, isVillainId, recommendedModules, type BuiltDeck } from "./model.js";
import { replayGame } from "./record/replay.js";

for (const scenario of TRORS_SCENARIOS) {
  const villain = String(scenario.id);
  if (!isVillainId(villain)) throw Error(`${scenario.name} is missing from the table`);
  test.each(["standard", "expert"] as const)(`${scenario.name} deals its printed setup on %s`, (difficulty) => {
    const battle = new BattleModel();
    battle.reset({ villain, difficulty, hero: "hawkeye", seed: 19, mulligan: true });
    const game = battle.engineState;
    const [first, last] = scenario.villainStages[difficulty];
    expect(game.villains[0]).toMatchObject({
      cardId: scenario.villainCardId,
      stageIndex: first - 1,
      lastStageIndex: last - 1,
    });
    expect(battle.encounter.modules).toEqual(scenario.recommendedModularSetIds);
    for (const id of [...scenario.encounterSetIds, ...scenario.recommendedModularSetIds]) {
      expect(
        Object.values(game.instances).some(({ instanceId }) => {
          const card = cardOf(game, instanceId);
          return card && "encounterSetIds" in card && card.encounterSetIds?.includes(id);
        }),
        id,
      ).toBe(true);
    }
    expect(Object.keys(game.scenarioDecks).sort()).toEqual(
      (scenario.separateDecks ?? []).map((deck) => deck.name).sort(),
    );
    if (villain === "zola") {
      expect(game.pendingChoice?.prompt.kind).toBe("chooseCards");
      for (let i = 0; i < 8; i++) {
        const choice = battle.snapshot().choice!;
        if (choice.mulligan) break;
        expect(battle.chooseMany(choice.options.slice(0, choice.min).map((option) => option.id))).toBe(true);
      }
      expect(battle.snapshot().choice?.mulligan).toBe(true);
      expect(battle.snapshot().enemyCards.map((card) => card.name)).toContain("Ultimate Bio-Servant");
      expect(battle.engineState.villainArea.map((id) => cardOf(battle.engineState, id)?.name)).toContain(
        "Hydra Prison",
      );
    } else {
      expect(game.pendingChoice?.prompt.kind).toBe("mulligan");
    }
  });
}

test("Zola's debug scene waits for setup, keeps the opening hand and arranges the first turn", () => {
  const arrange = vi.fn((state: BattleModel["engineState"]) => state);
  const battle = new BattleModel();
  battle.reset({ villain: "zola", seed: 75, arrange });
  expect(arrange).not.toHaveBeenCalled();
  for (let i = 0; i < 8 && battle.engineState.step.phase === "setup"; i++) {
    const choice = battle.snapshot().choice!;
    expect(choice.mulligan).toBe(false);
    expect(battle.chooseMany(choice.options.slice(0, choice.min).map((option) => option.id))).toBe(true);
  }
  expect(battle.engineState.step.phase).toBe("player");
  expect(arrange).toHaveBeenCalledTimes(1);
});

test("Free Play cannot add a second copy of Taskmaster's compulsory Hydra Patrol", () => {
  expect(allowedModules("taskmaster").map(({ id }) => id)).not.toContain("hydra_patrol");
  expect(allowedModules("taskmaster").map(({ id }) => id)).toContain("hydra_assault");
  expect(recommendedModules("taskmaster")).toEqual(["weap_master"]);
});

for (const starter of TRORS_STARTER_DECKS) {
  const hero = HEROES.find(({ starterDeckId }) => starterDeckId === starter.id)?.id;
  if (!hero) throw Error(`${starter.name} is missing from the table`);
  const deck: BuiltDeck = {
    id: `built-${hero}`,
    name: starter.name,
    identityCardId: starter.identityCardId,
    aspects: starter.aspects,
    cards: starter.cards.flatMap(({ cardId, quantity }) => Array<string>(quantity).fill(cardId)),
  };
  test.each(["rhino", "risky-business", "breakout", "red-skull"] as const)(
    `${hero} deals and replays its starter and built deck against %s`,
    (villain) => {
      const battle = new BattleModel();
      for (const choice of [undefined, deck]) {
        battle.reset({ villain, hero, seed: 41, mulligan: true, ...(choice ? { deck: choice } : {}) });
        const game = battle.engineState;
        const player = game.players[0]!;
        expect(player.identity.cardId).toBe(starter.identityCardId);
        expect([...player.deck, ...player.hand].map((id) => cardOf(game, id)?.id).sort()).toEqual(
          [...deck.cards].sort(),
        );
        expect(battle.replay?.deal.deck).toEqual(choice ?? null);
        expect(replayGame(battle.replay!).model.engineState.players[0]?.hand).toEqual(player.hand);
      }
    },
  );
}

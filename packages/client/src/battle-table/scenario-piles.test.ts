import { cardOf } from "@mc/engine";
import { expect, test } from "vitest";
import { BattleModel, loadPackBuilder } from "./model.js";

test("Red Skull's pile exposes public discard faces in order and keeps the remaining deck facedown", async () => {
  await loadPackBuilder();
  const model = new BattleModel();
  const name = "side-scheme deck";
  model.reset({
    villain: "red-skull",
    seed: 75,
    arrange(state) {
      const pile = state.scenarioDecks[name]!;
      return {
        ...state,
        scenarioDecks: {
          ...state.scenarioDecks,
          [name]: { ...pile, discard: pile.deck.slice(0, 2), deck: pile.deck.slice(2) },
        },
      };
    },
  });
  const engine = model.game.scenarioDecks[name]!;
  const visible = model.snapshot().scenarioPiles!;
  expect(visible).toHaveLength(1);
  expect(visible[0]).toEqual({
    name,
    count: engine.deck.length,
    discardPile: "own",
    discard: engine.discard.map((id) =>
      expect.objectContaining({ id, name: cardOf(model.game, id)!.name, art: expect.any(String) }),
    ),
  });
  expect(visible[0]!.discard.every((card) => card.art.length > 0)).toBe(true);
});

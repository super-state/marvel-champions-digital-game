/**
 * The Wrecking Crew (Breakout) on the 3D table: what its test plays found (`ledgers/wrecking-crew.md`).
 */
import { expect, test } from "vitest";
import { Player } from "./deck-audit-driver.js";
import { arrangeScene } from "./debug-scenes.js";
import { BattleModel, foesOf, offTableMill } from "./model.js";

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

test("signature schemes name their owner and Held Hostage explains the thwart restriction", () => {
  const battle = new BattleModel();
  battle.reset({ villain: "breakout", seed: 7, modules: [], arrange: arrangeScene("breakouthostage")! });
  const schemes = () => battle.snapshot().enemyCards.filter((card) => card.schemeOwner);
  expect(Object.fromEntries(schemes().map((card) => [card.name, card.schemeOwner]))).toEqual({
    "Day of Reckoning": "Wrecker",
    Thunderstruck: "Thunderball",
    "Pile It On!": "Piledriver",
    "Clear the Road": "Bulldozer",
  });
  expect(battle.endTurn()).toBe(true);
  for (let i = 0; i < 25; i++) {
    const { choice } = battle.snapshot();
    if (!choice) break;
    const options = choice.options.slice(0, choice.min).map((o) => o.id);
    expect(battle.chooseMany(options)).toBe(true);
  }
  const hostage = battle.snapshot().enemyCards.find((card) => card.name === "Held Hostage");
  const scheme = schemes().find((card) => card.schemeOwner === "Wrecker")!;
  expect(hostage?.attachedTo).toBe(scheme.id);
  expect(scheme.threatLock).toBe("Threat cannot be removed by thwarting this scheme");
});

test("each villain's public pile stays separate from the active deck and names only face-up discards", () => {
  const battle = new BattleModel();
  battle.reset({
    villain: "breakout",
    modules: [],
    seed: 11,
    arrange: (state) => {
      const deckId = state.villains[2]!.encounterDeckId;
      const pile = state.encounterDecks[deckId]!;
      return {
        ...state,
        encounterDecks: {
          ...state.encounterDecks,
          [deckId]: { deck: pile.deck.slice(2), discard: pile.deck.slice(0, 2) },
        },
      };
    },
  });
  const shown = battle.snapshot();
  expect(shown.encounterPiles?.map((p) => [p.name, p.count, p.discard.length])).toEqual([
    ["Wrecker", 15, 0],
    ["Thunderball", 15, 0],
    ["Piledriver", 13, 2],
    ["Bulldozer", 15, 0],
  ]);
  expect(shown.encounterPiles![2]!.discard.every((c) => c.art && c.name)).toBe(true);
  expect(shown.encounterDiscard).toEqual([]);
  battle.reset({ villain: "rhino", seed: 11 });
  expect(battle.snapshot().encounterPiles).toBeUndefined();
});

test("a mill uses the encounter stack only while its owner has the active counter", () => {
  const battle = new BattleModel();
  battle.reset({
    villain: "breakout",
    modules: [],
    seed: 11,
    arrange: (state) => {
      const wrecker = state.villains[0]!.encounterDeckId;
      const piledriver = state.villains[2]!.encounterDeckId;
      expect(offTableMill(state, wrecker, piledriver, piledriver)).toEqual({
        source: "Piledriver",
        destination: "Piledriver",
        fromVisibleDeck: false,
      });
      expect(offTableMill(state, piledriver, piledriver, piledriver)).toBeUndefined();
      expect(offTableMill(state, wrecker, wrecker, piledriver)).toEqual({
        source: "Wrecker",
        destination: "Piledriver",
        fromVisibleDeck: true,
      });
      return state;
    },
  });
});

test("Thunderball's excess damage and Tactical Prowess carry the amount between the correct cards", () => {
  const battle = new BattleModel();
  battle.reset({ villain: "breakout", modules: [], seed: 11, arrange: arrangeScene("breakoutthunderball")! });
  const player = new Player(battle);
  const cat = player.card("Black Cat", "inPlay").id;
  const gamma = player.card("Thunderstruck", "enemyCards").id;
  const day = player.card("Day of Reckoning", "enemyCards").id;
  player.end();
  player.drive({ defend: () => cat });
  const transfers = player.beats.flatMap((beat) => beat.threatTransfer ?? []);
  expect(transfers).toEqual([
    { kind: "damage", from: cat, to: gamma, amount: 4 },
    { kind: "threat", from: gamma, to: day, amount: 3 },
  ]);
  expect(player.card("Thunderstruck", "enemyCards").threat).toBe(0);
  expect(player.card("Day of Reckoning", "enemyCards").threat).toBe(3);
});

/**
 * Each printed encounter card is dealt from its own villain's deck, revealed and played out in both forms.
 * The four silent baseline entries are the signature schemes checking their 10-threat threshold below 10.
 * The table deliberately leaves these checks quiet (PR 349). The threat itself must still be shown.
 */
import { expect, test } from "vitest";
import { WAVE1_CARDS } from "@mc/content";
import { cardOf } from "@mc/engine";
import { codeOf, scenarioOf, villainPhase, type Setup } from "./deck-audit-driver.js";

const villains = ["Wrecker", "Thunderball", "Piledriver", "Bulldozer"] as const;
const cards = villains.flatMap((villain) =>
  WAVE1_CARDS.filter(
    (card) =>
      "encounterSetIds" in card &&
      (card.encounterSetIds as readonly string[]).includes(villain.toLowerCase()) &&
      ["attachment", "minion", "treachery"].includes(card.type),
  ).map((card) => ({ villain, code: card.id, name: card.name, type: card.type })),
);

// Breakout moves the counter after step one. Make the card owner's scheme the unique highest so the normal
// activation, boost and encounter deal all use that villain's own deck, including when Wrecker starts active.
const prepareReveal =
  (villain: string, code: string): Setup =>
  (state) => {
    const owner = state.villains.find((v) => cardOf(state, v.instanceId)?.name === villain)!;
    const instances = { ...state.instances };
    for (const other of state.villains) {
      const scheme = other.signatureSideSchemeId!;
      instances[scheme] = { ...instances[scheme]!, threat: other === owner ? 2 : 0 };
    }
    const piles = state.encounterDecks[owner.encounterDeckId]!;
    const target = piles.deck.find((id) => codeOf(state, id) === code)!;
    // The Guard has zero boost icons and no boost ability. When testing the Guard itself, use Held Hostage.
    const boostName = cardOf(state, target)?.name === "Corrupt Prison Guard" ? "Held Hostage" : "Corrupt Prison Guard";
    const boost = piles.deck.find((id) => cardOf(state, id)?.name === boostName)!;
    const deck = [boost, target, ...piles.deck.filter((id) => id !== boost && id !== target)];
    return {
      ...state,
      instances,
      encounterDecks: { ...state.encounterDecks, [owner.encounterDeckId]: { ...piles, deck } },
    };
  };

test("the four encounter decks contain 46 distinct printed encounter cards", () => {
  expect(new Set(cards.map((card) => card.code)).size).toBe(46);
});

const games = cards.flatMap((card) => (["hero", "alter-ego"] as const).map((form) => ({ ...card, form })));
test.each(games)("$villain $code $name in $form form", ({ villain, code, name, type, form }) => {
  const player = scenarioOf(
    { hero: "spider-man", villain: "breakout", modules: [], seed: 75 },
    prepareReveal(villain, code),
  );
  const before = player.battle.game;
  const owner = before.villains.find((v) => cardOf(before, v.instanceId)?.name === villain)!;
  const target = before.encounterDecks[owner.encounterDeckId]!.deck[1]!;
  expect(codeOf(before, target)).toBe(code);
  if (form === "hero") player.form();
  villainPhase(player);
  if (before.activeVillainId !== owner.instanceId) {
    const handoff = player.beats.findIndex(
      (beat) => beat.activeCounter?.from === before.activeVillainId && beat.activeCounter.to === owner.instanceId,
    );
    const activation = player.beats.findIndex(
      (beat) => beat.attackAim?.source === owner.instanceId || beat.scheming === owner.instanceId,
    );
    expect(handoff).toBeGreaterThanOrEqual(0);
    expect(activation).toBeGreaterThan(handoff);
    expect(player.beats[handoff]?.activeCounter?.pile).toEqual({ count: 15, discard: [] });
  }
  const dealt = player.beats.findIndex((beat) => beat.encounterDeal === target && !beat.boostFor);
  const revealed = player.beats.findIndex(
    (beat) => beat.reveal?.id === target && !beat.reveal.boost && beat.reveal.name === name,
  );
  expect(dealt).toBeGreaterThanOrEqual(0);
  expect(revealed).toBeGreaterThan(dealt);
  expect(player.snap.choice).toBeNull();
  expect(player.snap.payment).toBeNull();

  if (type === "treachery") {
    const discard = player.snap.encounterPiles?.find((pile) => pile.villainId === owner.instanceId)?.discard;
    expect(discard?.some((card) => card.id === target)).toBe(true);
  } else {
    const inPlay = player.snap.enemyCards.find((card) => card.id === target);
    expect(inPlay?.name).toBe(name);
    if (type === "attachment") {
      const host = name === "Held Hostage" ? owner.signatureSideSchemeId : owner.instanceId;
      expect(inPlay?.attachedTo).toBe(host);
    }
  }
});

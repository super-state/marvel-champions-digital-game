import { describe, expect, it } from "vitest";
import { WAVE2_DEPS, wave2Scenario } from "@mc/cards";
import { createGame, validateDeck } from "@mc/engine";
import {
  BUILDER_ASPECTS,
  BUILDER_HEROES,
  BUILDER_POOL,
  addCopy,
  binderPage,
  canRemove,
  cardCount,
  chooseAspect,
  copiesLeft,
  corePlayerOf,
  NO_FILTER,
  chanceOfAtLeastOne,
  handSizesOf,
  openingOdds,
  resourcesOf,
  shuffledDeck,
  traitsOf,
  aspectCardCount,
  copiesLeavingFor,
  deckChart,
  poolPage,
  deckSplit,
  heroBand,
  legalityOf,
  ownCardsDraft,
  quantityOf,
  removeCopy,
  sameDeck,
  starterDraft,
  trayGroups,
  type Draft,
} from "./deck-model.js";

const SPIDER_MAN = "01001a";

/** Adds every card the binder tab offers, one copy at a time, until the deck reaches `size` or nothing more goes in. */
function fillFrom(draft: Draft, tab: "aspect" | "basic", size: number): Draft {
  let next = draft;
  for (let pass = 0; pass < 3; pass++) {
    for (const entry of binderPage(next, tab)) {
      if (cardCount(next) >= size) return next;
      next = addCopy(next, entry.cardId);
    }
  }
  return next;
}

describe("the heroes and aspects on offer", () => {
  it("lists the heroes from Core and The Rise of Red Skull with their starter aspects", () => {
    expect(BUILDER_HEROES.map((h) => [h.name, h.starterAspect])).toEqual([
      ["Spider-Man", "justice"],
      ["Captain Marvel", "leadership"],
      ["She-Hulk", "aggression"],
      ["Iron Man", "aggression"],
      ["Black Panther", "protection"],
      ["Hawkeye", "leadership"],
      ["Spider-Woman", "aggression"],
    ]);
  });

  it("are the four aspects the Core Set has cards for ('Pool has none)", () => {
    expect([...BUILDER_ASPECTS].sort()).toEqual(["aggression", "justice", "leadership", "protection"]);
  });
});

describe("starting a deck", () => {
  it("every starter deck is legal by the engine", () => {
    for (const hero of BUILDER_HEROES) {
      const draft = starterDraft(hero.identityCardId);
      expect(legalityOf(draft), hero.name).toMatchObject({ legal: true });
      expect(draft.aspects).toEqual(hero.starterAspects);
    }
  });

  it("a new deck starts with 15 hero cards and shows the engine’s first problem", () => {
    for (const hero of BUILDER_HEROES) {
      const draft = ownCardsDraft(hero.identityCardId);
      expect(cardCount(draft), hero.name).toBe(15);
      expect(draft.aspects).toEqual([]);
      const legality = legalityOf(draft);
      expect(legality.legal).toBe(false);
      expect(legality.problems.map((problem) => problem.code)).toContain("deck_size");
      const verdict = validateDeck(draft, BUILDER_POOL);
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) expect(legality.line).toBe(verdict.problems[0]!.message);
    }
  });
});

describe("the binder", () => {
  it("never offers the hero's own cards: they are the deck's locked band, none added or taken out", () => {
    const draft = ownCardsDraft(SPIDER_MAN);
    const band = heroBand(draft);
    expect(band.count).toBe(15);
    const pages = [...binderPage(draft, "aspect", "justice"), ...binderPage(draft, "basic")];
    expect(pages.some((c) => band.lines.some((l) => l.cardId === c.cardId))).toBe(false);
    const first = band.lines[0]!.cardId;
    expect(removeCopy(draft, first)).toBe(draft);
    expect(addCopy(draft, first)).toBe(draft);
    expect(canRemove(draft, first)).toBe(false);
  });

  it("offers no aspect card until an aspect is chosen, and basic cards always", () => {
    const draft = ownCardsDraft(SPIDER_MAN);
    expect(binderPage(draft, "aspect")).toEqual([]);
    const justice = binderPage(draft, "aspect", "justice");
    expect(justice.length).toBeGreaterThan(0);
    expect(justice.every((c) => !c.canAdd)).toBe(true);
    expect(binderPage(draft, "basic").every((c) => c.canAdd)).toBe(true);
  });

  it("asks the engine for the copy limit: three by title, one of a unique card", () => {
    let draft = chooseAspect(ownCardsDraft(SPIDER_MAN), "aggression").draft;
    const basics = binderPage(draft, "basic");
    const plain = basics.find((c) => !c.card.unique && c.card.deckLimit === 3)!;
    for (let i = 0; i < 3; i++) draft = addCopy(draft, plain.cardId);
    expect(quantityOf(draft, plain.cardId)).toBe(3);
    expect(copiesLeft(draft, plain.cardId)).toBe(0);
    expect(addCopy(draft, plain.cardId)).toBe(draft);

    const unique = basics.find((c) => c.card.unique)!;
    draft = addCopy(draft, unique.cardId);
    expect(copiesLeft(draft, unique.cardId)).toBe(0);
    expect(binderPage(draft, "basic").find((c) => c.cardId === unique.cardId)).toMatchObject({
      canAdd: false,
      canRemove: true,
      inDeck: 1,
    });
  });

  it("reads a card's own deck limit from the engine: Energy one copy, The Power of Aggression two", () => {
    let draft = chooseAspect(ownCardsDraft(SPIDER_MAN), "aggression").draft;
    draft = addCopy(draft, "01088");
    expect(quantityOf(draft, "01088")).toBe(1);
    expect(copiesLeft(draft, "01088")).toBe(0);
    draft = addCopy(addCopy(draft, "01055"), "01055");
    expect(quantityOf(draft, "01055")).toBe(2);
    expect(copiesLeft(draft, "01055")).toBe(0);
    expect(addCopy(draft, "01055")).toBe(draft);
  });

  it("takes out a line whose card is not in the pool, so a deck saved from a bigger pool can be put right", () => {
    const draft = {
      ...ownCardsDraft(SPIDER_MAN),
      cards: [...ownCardsDraft(SPIDER_MAN).cards, { cardId: "99999" as never, quantity: 1 }],
    };
    expect(legalityOf(draft).problems.some((p) => p.code === "unknown_card")).toBe(true);
    expect(canRemove(draft, "99999")).toBe(true);
    expect(quantityOf(removeCopy(draft, "99999"), "99999")).toBe(0);
  });

  it("takes copies out one at a time", () => {
    let draft = ownCardsDraft(SPIDER_MAN);
    const basic = binderPage(draft, "basic").find((c) => !c.card.unique)!;
    draft = addCopy(addCopy(draft, basic.cardId), basic.cardId);
    expect(canRemove(draft, basic.cardId)).toBe(true);
    draft = removeCopy(draft, basic.cardId);
    expect(quantityOf(draft, basic.cardId)).toBe(1);
    draft = removeCopy(draft, basic.cardId);
    expect(quantityOf(draft, basic.cardId)).toBe(0);
    expect(draft.cards.some((l) => l.cardId === basic.cardId)).toBe(false);
  });
});

describe("the pool", () => {
  it("is the chosen aspect's cards and Basic's together, by kind then cost, never the hero's own", () => {
    const draft = starterDraft(SPIDER_MAN);
    const pool = poolPage(draft);
    expect(pool).toHaveLength(aspectCardCount("justice") + aspectCardCount("basic"));
    expect(new Set(pool.map((c) => c.card.aspect))).toEqual(new Set(["justice", "basic"]));
    const kinds = pool.map((c) => ["ally", "event", "support", "upgrade", "resource"].indexOf(c.card.type));
    expect(kinds).toEqual([...kinds].sort((a, b) => a - b));
    const own = new Set(heroBand(draft).lines.map((l) => l.cardId));
    expect(pool.some((c) => own.has(c.cardId))).toBe(false);
  });

  it("is Basic alone until an aspect is chosen", () => {
    const pool = poolPage(ownCardsDraft(SPIDER_MAN));
    expect(pool).toHaveLength(aspectCardCount("basic"));
    expect(pool.every((c) => c.card.aspect === "basic")).toBe(true);
  });

  it("narrows by kind, cost and aspect-or-Basic, together", () => {
    const draft = starterDraft(SPIDER_MAN);
    const allies = poolPage(draft, { ...NO_FILTER, kind: "ally" });
    expect(allies.length).toBeGreaterThan(0);
    expect(allies.every((c) => c.card.type === "ally")).toBe(true);
    const twos = poolPage(draft, { ...NO_FILTER, cost: "2" });
    expect(twos.every((c) => "cost" in c.card && c.card.cost === 2)).toBe(true);
    // A cost filter leaves out resources, which have none.
    expect(poolPage(draft, { ...NO_FILTER, kind: "resource", cost: "0" })).toEqual([]);
    const basicEvents = poolPage(draft, { kind: "event", cost: null, source: "basic" });
    expect(basicEvents.every((c) => c.card.aspect === "basic" && c.card.type === "event")).toBe(true);
    expect(poolPage(draft, { ...NO_FILTER, source: "aspect" }).every((c) => c.card.aspect === "justice")).toBe(true);
  });

  it("says before an aspect change how many cards it would take out", () => {
    const draft = starterDraft(SPIDER_MAN);
    expect(copiesLeavingFor(draft, "aggression")).toBe(14);
    expect(copiesLeavingFor(draft, "justice")).toBe(0);
    expect(aspectCardCount("justice")).toBeGreaterThan(8);
  });
});

describe("the sample hand", () => {
  it("draws at the hero's hand size, from the deck as it stands, the same way for the same seed", () => {
    const draft = starterDraft(SPIDER_MAN);
    expect(handSizesOf(SPIDER_MAN)).toEqual({
      heroName: "Spider-Man",
      hero: 5,
      alterEgoName: "Peter Parker",
      alterEgo: 6,
    });
    const deck = shuffledDeck(draft, 7);
    expect(deck).toHaveLength(40);
    expect(shuffledDeck(draft, 7)).toEqual(deck);
    expect(shuffledDeck(draft, 8)).not.toEqual(deck);
    expect([...deck].sort()).toEqual(draft.cards.flatMap((l) => Array(l.quantity).fill(l.cardId)).sort());
  });

  it("gives the odds of an ally and of a hero card in the opening hand", () => {
    // Spider-Man's starter: 5 allies (Black Cat and four others) and 15 of his own cards in 40.
    const odds = openingOdds(starterDraft(SPIDER_MAN), 5);
    expect(Math.round(odds.ally * 100)).toBe(51);
    expect(Math.round(odds.own * 100)).toBe(92);
    expect(chanceOfAtLeastOne(40, 0, 5)).toBe(0);
    expect(chanceOfAtLeastOne(10, 10, 1)).toBe(1);
  });
});

describe("the list view", () => {
  it("names a card's traits as printed and the resources it pays", () => {
    const pool = poolPage(starterDraft(SPIDER_MAN));
    const fury = pool.find((c) => c.card.name === "Nick Fury")!;
    expect(traitsOf(fury.card)).toBe("S.H.I.E.L.D., Spy");
    expect(resourcesOf(fury.card)).toEqual(["mental"]);
    const mansion = pool.find((c) => c.card.name === "Avengers Mansion")!;
    expect(traitsOf(mansion.card)).toBe("Avenger, Location");
  });
});

describe("choosing an aspect", () => {
  it("takes out the old aspect's cards and says how many went", () => {
    const starter = starterDraft(SPIDER_MAN);
    const justiceCopies = starter.cards
      .filter((l) => BUILDER_POOL.find((c) => c.id === l.cardId && "aspect" in c && c.aspect === "justice"))
      .reduce((n, l) => n + l.quantity, 0);
    expect(justiceCopies).toBeGreaterThan(0);
    const { draft, removed } = chooseAspect(starter, "aggression");
    expect(removed).toBe(justiceCopies);
    expect(draft.aspects).toEqual(["aggression"]);
    expect(cardCount(draft)).toBe(cardCount(starter) - justiceCopies);
  });

  it("refuses Basic, which is not an aspect", () => {
    const starter = starterDraft(SPIDER_MAN);
    expect(chooseAspect(starter, "basic")).toEqual({ draft: starter, removed: 0 });
  });

  it("an undersized basic-only deck still reports its size with an aspect selected", () => {
    let draft = chooseAspect(ownCardsDraft(SPIDER_MAN), "protection").draft;
    draft = fillFrom(draft, "basic", 39);
    expect(legalityOf(draft).problems.map((p) => p.code)).toEqual(["deck_size"]);
  });

  it("keeps the deck as it is when the same aspect is chosen again", () => {
    const starter = starterDraft(SPIDER_MAN);
    expect(chooseAspect(starter, "justice")).toEqual({ draft: starter, removed: 0 });
  });
});

describe("legality", () => {
  it("lets a 51st card in and lets the engine say the deck is too big", () => {
    let draft = chooseAspect(ownCardsDraft(SPIDER_MAN), "aggression").draft;
    draft = fillFrom(fillFrom(draft, "aspect", 51), "basic", 51);
    expect(cardCount(draft)).toBe(51);
    const legality = legalityOf(draft);
    expect(legality.legal).toBe(false);
    expect(legality.line).toMatch(/51 cards; a deck must have between 40 and 50/);
  });

  it("says a legal deck is legal, with its size", () => {
    expect(legalityOf(starterDraft(SPIDER_MAN)).line).toBe("Legal deck: 40 cards.");
  });
});

describe("the tray and the chart", () => {
  it("groups the player's own picks by kind with a count each; the hero's 15 are the band, apart", () => {
    const draft = starterDraft(SPIDER_MAN);
    const groups = trayGroups(draft);
    expect(groups.map((g) => g.kind)).toEqual(["ally", "event", "support", "upgrade", "resource"]);
    const band = heroBand(draft);
    expect(band.count).toBe(15);
    expect(groups.reduce((n, g) => n + g.count, 0)).toBe(cardCount(draft) - 15);
    expect(deckSplit(draft)).toEqual({ total: 40, hero: 15, yours: 25 });
    const picked = new Set(groups.flatMap((g) => g.lines.map((l) => l.cardId)));
    expect(band.lines.some((l) => picked.has(l.cardId))).toBe(false);
  });

  it("names what comes with the hero but is not in the deck: Spider-Man's obligation and nemesis", () => {
    const band = heroBand(starterDraft(SPIDER_MAN));
    expect(band.hero).toBe("Spider-Man");
    expect(band.obligation).toBe("Eviction Notice");
    expect(band.nemesis).toBe("Vulture");
  });

  it("charts costs (resources left out) and printed resource icons", () => {
    const draft = starterDraft(SPIDER_MAN);
    const chart = deckChart(draft);
    const resources = trayGroups(draft).find((g) => g.kind === "resource")!.count;
    expect(chart.costs.reduce((a, b) => a + b, 0)).toBe(cardCount(draft) - resources);
    // The hero's own cards are shaded apart: Spider-Man's 15 all have a cost.
    expect(chart.heroCosts.reduce((a, b) => a + b, 0)).toBe(15);
    expect(chart.heroCosts.every((n, i) => n <= chart.costs[i]!)).toBe(true);
    const icons = chart.resources;
    expect(icons.physical + icons.mental + icons.energy + icons.wild).toBeGreaterThan(cardCount(draft) - 1);
  });
});

describe("handing a built deck to a game", () => {
  it("is nothing while the engine says the deck is not legal", () => {
    expect(corePlayerOf(ownCardsDraft(SPIDER_MAN))).toBeNull();
  });

  it("deals Spider-Man with Aggression, built through the builder, against Rhino", () => {
    let draft = chooseAspect(ownCardsDraft(SPIDER_MAN), "aggression").draft;
    draft = fillFrom(fillFrom(draft, "aspect", 40), "basic", 40);
    expect(legalityOf(draft)).toMatchObject({ legal: true, line: "Legal deck: 40 cards." });
    const seat = corePlayerOf(draft, { id: "deck-1", name: "Spidey smash" });
    expect(seat).toMatchObject({ identityCardId: SPIDER_MAN, aspects: ["aggression"], deckName: "Spidey smash" });
    const created = createGame(wave2Scenario("rhino", { seed: 7, players: [seat!] }), WAVE2_DEPS);
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.state.pendingChoice?.prompt.kind).toBe("mulligan");
  });

  it("deals every starter deck through the same conversion", () => {
    for (const hero of BUILDER_HEROES) {
      const seat = corePlayerOf(starterDraft(hero.identityCardId))!;
      const created = createGame(wave2Scenario("rhino", { seed: 3, players: [seat] }), WAVE2_DEPS);
      expect(created.ok, hero.name).toBe(true);
    }
  });
});

describe("sameDeck", () => {
  it("ignores line order and notices a changed copy", () => {
    const starter = starterDraft(SPIDER_MAN);
    expect(sameDeck(starter, { ...starter, cards: [...starter.cards].reverse() })).toBe(true);
    const basic = binderPage(starter, "basic").find((c) => c.canRemove)!;
    expect(sameDeck(starter, removeCopy(starter, basic.cardId))).toBe(false);
  });
});

it("offers both of Spider-Woman’s chosen aspects and applies her printed equal-count rule", () => {
  const starter = starterDraft("04031a");
  expect(starter.aspects).toEqual(["aggression", "justice"]);
  expect(new Set(binderPage(starter, "aspect").map(({ card }) => card.aspect))).toEqual(new Set(starter.aspects));
  const aggression = binderPage(starter, "aspect", "aggression").find((entry) => entry.canRemove)!;
  expect(legalityOf(removeCopy(starter, aggression.cardId)).legal).toBe(false);
  const next = chooseAspect(chooseAspect(starter, "justice").draft, "protection").draft;
  expect(next.aspects).toEqual(["aggression", "protection"]);
  expect(binderPage(next, "aspect").some(({ card }) => card.aspect === "protection")).toBe(true);
});

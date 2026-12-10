/**
 * The deck builder's model (room plan step 0.9.0, `docs/project/room-plan.md` "Deck building"): the released player cards, a
 * hero, their aspects, copies in and out, and what the engine says about the result. Pure and DOM-free, so the screen
 * (`decks-page.ts`) only draws what this returns.
 *
 * The builder never decides a rule itself. Whether a card may go in is `cardOfferedToDeck` (the aspect, the identity
 * set) and `copiesUpToLimit` (three by title, a card's own "Max X per deck", one of a unique card); whether the deck is
 * legal is `validateDeck`, and its first problem is the line the screen shows, word for word. There is no 50-card stop
 * here: a 51st card goes in and the engine says the deck is too big.
 *
 * A draft is the engine's own `DeckContents` (identity, chosen aspects, card lines with quantities, the hero's own
 * cards included), so it goes to `validateDeck` untouched and is what the saved-deck store keeps.
 */
import { CATALOG_REPRINTS, CORE_CARDS, CORE_STARTER_DECKS, TRORS_CARDS, TRORS_STARTER_DECKS } from "@mc/content";
import type {
  AnyCard,
  CardId,
  CoreAspect,
  DeckCardEntry,
  DeckContents,
  HeroIdentityCard,
  PlayerCard,
} from "@mc/content";
import {
  CHOOSABLE_ASPECTS,
  DECK_MAX_CARDS,
  DECK_MIN_CARDS,
  cardOfferedToDeck,
  copiesUpToLimit,
  printedResources,
  requiredIdentitySet,
  uniqueLabel,
  validateDeck,
  type DeckProblem,
} from "@mc/engine";
import type { CorePlayer } from "@mc/cards";

export { DECK_MAX_CARDS, DECK_MIN_CARDS };

/** The sets with player cards released on the table. */
export const BUILDER_POOL: readonly AnyCard[] = [...CORE_CARDS, ...TRORS_CARDS];
const starters = [...CORE_STARTER_DECKS, ...TRORS_STARTER_DECKS];

const byId = new Map<string, AnyCard>(BUILDER_POOL.map((card) => [card.id as string, card]));

export const cardById = (cardId: string): AnyCard | undefined => byId.get(cardId);

/** RRG 1.8 "Player Deck" (p. 33) card types, in the order the tray lists them. */
export const DECK_KINDS = ["ally", "event", "support", "upgrade", "resource"] as const;
export type DeckKind = (typeof DECK_KINDS)[number];
export const KIND_NAMES: Readonly<Record<DeckKind, string>> = {
  ally: "Allies",
  event: "Events",
  support: "Supports",
  upgrade: "Upgrades",
  resource: "Resources",
};

export const ASPECT_NAMES: Readonly<Record<CoreAspect, string>> = {
  aggression: "Aggression",
  justice: "Justice",
  leadership: "Leadership",
  protection: "Protection",
  pool: "'Pool",
  basic: "Basic",
};

const isDeckCard = (card: AnyCard | undefined): card is PlayerCard =>
  card !== undefined && (DECK_KINDS as readonly string[]).includes(card.type);

/**
 * The aspects a deck here can choose: the engine's choosable aspects that the pool has cards of. 'Pool is choosable by
 * the rules but has no Core Set cards, so it is not offered.
 */
export const BUILDER_ASPECTS: readonly CoreAspect[] = CHOOSABLE_ASPECTS.filter((aspect) =>
  BUILDER_POOL.some((card) => isDeckCard(card) && card.aspect === aspect),
);

export interface HeroChoice {
  readonly identityCardId: string;
  /** The hero face's name ("Spider-Man"). */
  readonly name: string;
  readonly alterEgo: string;
  readonly starterDeckId: string;
  readonly starterAspect: CoreAspect;
  readonly starterAspects: readonly CoreAspect[];
  readonly identity: HeroIdentityCard;
}

/** The pool's heroes, each with their starter deck, ordered by collector number. */
export const BUILDER_HEROES: readonly HeroChoice[] = BUILDER_POOL.filter(
  (card): card is HeroIdentityCard => card.type === "hero_identity",
)
  .flatMap((identity) => {
    // Captain Marvel also has the Learn to Play tutorial deck (Aggression); her starter is the Leadership one.
    const starter = starters.find(
      (deck) => deck.identityCardId === identity.id && !(deck.id as string).endsWith("-tutorial"),
    );
    if (!starter || !starter.aspects.length) return [];
    return [
      {
        identityCardId: identity.id as string,
        name: identity.hero.faceName,
        alterEgo: identity.alterEgo.faceName,
        starterDeckId: starter.id as string,
        starterAspect: starter.aspects[0]!,
        starterAspects: starter.aspects,
        identity,
      },
    ];
  })
  .sort((a, b) => a.identityCardId.localeCompare(b.identityCardId));

export function heroOf(identityCardId: string): HeroChoice {
  const hero = BUILDER_HEROES.find((h) => h.identityCardId === identityCardId);
  if (!hero) throw new Error(`no hero ${identityCardId} in the builder's pool`);
  return hero;
}

export type Draft = DeckContents;

/** The hero's starter deck, exactly as printed. */
export function starterDraft(identityCardId: string): Draft {
  const hero = heroOf(identityCardId);
  const starter = starters.find((deck) => deck.id === hero.starterDeckId)!;
  return { identityCardId: starter.identityCardId, aspects: [...starter.aspects], cards: sortLines(starter.cards) };
}

/** Just the hero's own cards, at their set quantities (`requiredIdentitySet`), with no aspect chosen yet. */
export function ownCardsDraft(identityCardId: string): Draft {
  const hero = heroOf(identityCardId);
  return {
    identityCardId: hero.identity.id,
    aspects: [],
    cards: sortLines(requiredIdentitySet(hero.identity, BUILDER_POOL)),
  };
}

const sortLines = (lines: readonly DeckCardEntry[]): readonly DeckCardEntry[] =>
  [...lines].sort((a, b) => (a.cardId as string).localeCompare(b.cardId as string));

export const quantityOf = (draft: Draft, cardId: string): number =>
  draft.cards.find((line) => line.cardId === cardId)?.quantity ?? 0;

/** Whether a card is one of the hero's own (identity set): shown in the binder, fixed in the deck. */
export function isOwnCard(draft: Draft, card: AnyCard): boolean {
  return isDeckCard(card) && card.aspect === `hero:${draft.identityCardId}`;
}

/** How many more copies of `cardId` the engine lets this deck take: 0 when it may not go in at all. */
export function copiesLeft(draft: Draft, cardId: string): number {
  const card = byId.get(cardId);
  const hero = heroOf(draft.identityCardId);
  if (!card || isOwnCard(draft, card)) return 0;
  if (!cardOfferedToDeck(card, hero.identity, draft.aspects).offered) return 0;
  return copiesUpToLimit(draft.cards, cardId, hero.identity, BUILDER_POOL);
}

/** One more copy, when the engine allows it; otherwise the same draft back. */
export function addCopy(draft: Draft, cardId: string): Draft {
  if (copiesLeft(draft, cardId) <= 0) return draft;
  const held = quantityOf(draft, cardId);
  const cards =
    held === 0
      ? sortLines([...draft.cards, { cardId: cardId as CardId, quantity: 1 }])
      : draft.cards.map((line) => (line.cardId === cardId ? { ...line, quantity: line.quantity + 1 } : line));
  return { ...draft, cards };
}

/** One copy out; the hero's own cards stay (the identity set is fixed, RRG 1.8 Appendix I p. 50). */
export function removeCopy(draft: Draft, cardId: string): Draft {
  // A line whose card is not in the pool (a deck saved from a bigger pool) can be taken out, so the deck can be fixed.
  const card = byId.get(cardId);
  if ((card && isOwnCard(draft, card)) || quantityOf(draft, cardId) === 0) return draft;
  const cards = draft.cards
    .map((line) => (line.cardId === cardId ? { ...line, quantity: line.quantity - 1 } : line))
    .filter((line) => line.quantity > 0);
  return { ...draft, cards };
}

export function canRemove(draft: Draft, cardId: string): boolean {
  const card = byId.get(cardId);
  return !(card && isOwnCard(draft, card)) && quantityOf(draft, cardId) > 0;
}

/** Whether the builder can open a deck for this identity: one of the pool's heroes. */
export const isBuilderHero = (identityCardId: string): boolean =>
  BUILDER_HEROES.some((hero) => hero.identityCardId === identityCardId);

/**
 * Choose the deck’s aspect, or toggle a choice for an identity with multiple aspects. Unavailable cards come out, and
 * `removed` says how many copies went, so the screen can say so.
 */
export function chooseAspect(draft: Draft, aspect: CoreAspect): { readonly draft: Draft; readonly removed: number } {
  // Only an aspect the builder offers: Basic is not an aspect, and 'Pool has no cards here.
  if (!BUILDER_ASPECTS.includes(aspect)) return { draft, removed: 0 };

  const hero = heroOf(draft.identityCardId);
  const count = hero.identity.deckbuilding?.aspectCount ?? 1;
  if (count === 1 && draft.aspects[0] === aspect) return { draft, removed: 0 };
  let aspects: readonly CoreAspect[] = [aspect];
  if (count > 1) {
    if (draft.aspects.includes(aspect)) aspects = draft.aspects.filter((selected) => selected !== aspect);
    else if (draft.aspects.length < count) aspects = [...draft.aspects, aspect];
    else return { draft, removed: 0 };
  }
  let removed = 0;
  const cards = draft.cards.filter((line) => {
    const card = byId.get(line.cardId);
    const keep = card !== undefined && cardOfferedToDeck(card, hero.identity, aspects).offered;
    if (!keep) removed += line.quantity;
    return keep;
  });
  return { draft: { ...draft, aspects, cards }, removed };
}

/**
 * The binder's pages: the aspect and Basic. The hero's own cards are not a page: they are not a choice, so they show in
 * the deck's locked band instead (`heroBand`; deck builder design, 2026-11-30).
 */
export type BinderTab = "aspect" | "basic";
export const BINDER_TABS: readonly BinderTab[] = ["aspect", "basic"];

export interface BinderCard {
  readonly cardId: string;
  readonly card: PlayerCard;
  readonly name: string;
  /** Copies of this card in the deck now. */
  readonly inDeck: number;
  readonly canAdd: boolean;
  readonly canRemove: boolean;
}

/**
 * The cards on one tab of the binder. The aspect tab shows `aspect` (the deck's chosen aspect, or the one being looked
 * at before choosing); with neither it is empty. Each card says whether the engine lets one more copy in.
 */
export function binderPage(draft: Draft, tab: BinderTab, aspect?: CoreAspect): readonly BinderCard[] {
  const shown = (card: PlayerCard): boolean => {
    if (tab === "basic") return card.aspect === "basic";
    return aspect ? card.aspect === aspect : draft.aspects.some((chosen) => card.aspect === chosen);
  };
  // Keep each printing already in the deck editable. For a new title the binder needs just one copy of its face.
  const printings = new Map<string, PlayerCard[]>();
  for (const card of poolCards.filter(shown)) {
    const original = CATALOG_REPRINTS[card.id] ?? card.id;
    const prints = printings.get(original) ?? [];
    prints.push(card);
    printings.set(original, prints);
  }
  const cards = [...printings.values()].flatMap((prints) => {
    const inDeck = prints.filter((card) => quantityOf(draft, card.id) > 0);
    return inDeck.length ? inDeck : [prints[0]!];
  });
  return cards
    .sort((a, b) => kindOrder(a) - kindOrder(b) || costOf(a) - costOf(b) || a.name.localeCompare(b.name))
    .map((card) => {
      const cardId = card.id as string;
      return {
        cardId,
        card,
        name: uniqueLabel(card),
        inDeck: quantityOf(draft, cardId),
        canAdd: copiesLeft(draft, cardId) > 0,
        canRemove: canRemove(draft, cardId),
      };
    });
}

/** The cost buckets a pool filter can pick: a card's printed cost, 5 and up together. */
export type CostBucket = (typeof COST_BUCKETS)[number];

/** What the pool shows: one kind, one cost, the aspect's cards or Basic's, or everything (null). */
export interface PoolFilter {
  readonly kind: DeckKind | null;
  readonly cost: CostBucket | null;
  readonly source: "aspect" | "basic" | null;
}

export const NO_FILTER: PoolFilter = { kind: null, cost: null, source: null };

export const costBucketOf = (card: AnyCard): CostBucket | null => {
  const cost = costOf(card);
  return cost < 0 ? null : COST_BUCKETS[Math.min(cost, COST_BUCKETS.length - 1)]!;
};

/**
 * The pool (deck builder design, 2026-11-30): everything this deck may take, the chosen aspect's cards and Basic's
 * together, in one list by kind then cost, narrowed by `filter`. Before an aspect is chosen it is Basic alone. The
 * hero's own cards are never here (`heroBand`).
 */
export function poolPage(draft: Draft, filter: PoolFilter = NO_FILTER): readonly BinderCard[] {
  const all = [
    ...(draft.aspects.length > 0 && filter.source !== "basic" ? binderPage(draft, "aspect") : []),
    ...(filter.source !== "aspect" ? binderPage(draft, "basic") : []),
  ];
  return all
    .filter((entry) => filter.kind === null || entry.card.type === filter.kind)
    .filter((entry) => filter.cost === null || costBucketOf(entry.card) === filter.cost)
    .sort(
      (a, b) =>
        kindOrder(a.card) - kindOrder(b.card) || costOf(a.card) - costOf(b.card) || a.name.localeCompare(b.name),
    );
}

const poolCards = BUILDER_POOL.filter(isDeckCard).filter((card) => !card.specificTo && !card.separateDeck);

/** How many different cards an aspect brings to the pool, for the aspect choice ("8 Justice cards"). */
export const aspectCardCount = (aspect: CoreAspect): number =>
  new Set(poolCards.filter((card) => card.aspect === aspect).map((card) => CATALOG_REPRINTS[card.id] ?? card.id)).size;

/** How many copies choosing `aspect` would take out of this deck (the old aspect's cards), before choosing it. */
export const copiesLeavingFor = (draft: Draft, aspect: CoreAspect): number => chooseAspect(draft, aspect).removed;

const kindOrder = (card: AnyCard): number => (DECK_KINDS as readonly string[]).indexOf(card.type);

/** The printed cost, or -1 for a card with none (resources). X costs are not in the Core Set. */
export const costOf = (card: AnyCard): number => ("cost" in card && typeof card.cost === "number" ? card.cost : -1);

export interface Legality {
  readonly legal: boolean;
  /** The line along the bottom of the screen: the engine's own words for the first thing to fix, or that it is legal. */
  readonly line: string;
  /** How many more problems the engine found after the first. */
  readonly more: number;
  readonly problems: readonly DeckProblem[];
}

/** What the engine says about the deck, as the one line the screen shows. */
export function legalityOf(draft: Draft): Legality {
  const verdict = validateDeck(draft, BUILDER_POOL);
  if (verdict.ok) {
    return { legal: true, line: `Legal deck: ${cardCount(draft)} cards.`, more: 0, problems: [] };
  }
  const [first, ...rest] = verdict.problems;
  return { legal: false, line: first!.message, more: rest.length, problems: verdict.problems };
}

/** Cards in the deck (every card in the Core Set counts toward deck size: none is permanent). */
export const cardCount = (draft: Draft): number => draft.cards.reduce((n, line) => n + line.quantity, 0);

export interface TrayLine {
  readonly cardId: string;
  readonly name: string;
  readonly quantity: number;
  readonly cost: number;
}

export interface TrayGroup {
  readonly kind: DeckKind;
  readonly name: string;
  readonly count: number;
  readonly lines: readonly TrayLine[];
}

/**
 * The cards the player chose, grouped by kind with a count each, for the tray. The hero's own cards are not here: they
 * are the locked band above (`heroBand`). Empty kinds are left out.
 */
export function trayGroups(draft: Draft): readonly TrayGroup[] {
  return DECK_KINDS.flatMap((kind) => {
    const lines = draft.cards
      .map((line) => ({ line, card: byId.get(line.cardId) }))
      .filter(
        (entry): entry is { line: DeckCardEntry; card: PlayerCard } =>
          entry.card?.type === kind && !isOwnCard(draft, entry.card),
      )
      .map(({ line, card }) => ({
        cardId: line.cardId as string,
        name: uniqueLabel(card),
        quantity: line.quantity,
        cost: costOf(card),
      }))
      .sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
    if (lines.length === 0) return [];
    return [{ kind, name: KIND_NAMES[kind], count: lines.reduce((n, l) => n + l.quantity, 0), lines }];
  });
}

export interface HeroBand {
  /** The hero face's name ("Spider-Man"). */
  readonly hero: string;
  /** The hero's own cards, by kind then cost, as many copies as the deck holds. */
  readonly lines: readonly (TrayLine & { readonly kind: DeckKind })[];
  readonly count: number;
  /** What comes with the hero but is not in the deck (RRG 1.8 Appendix I p. 50): the obligation and the nemesis. */
  readonly obligation: string | null;
  readonly nemesis: string | null;
}

/** The hero's own cards, fixed in every deck of theirs, and what comes with them outside the deck. */
export function heroBand(draft: Draft): HeroBand {
  const hero = heroOf(draft.identityCardId);
  const lines = draft.cards
    .map((line) => ({ line, card: byId.get(line.cardId) }))
    .filter(
      (entry): entry is { line: DeckCardEntry; card: PlayerCard } =>
        entry.card !== undefined && isOwnCard(draft, entry.card),
    )
    .map(({ line, card }) => ({
      cardId: line.cardId as string,
      name: uniqueLabel(card),
      quantity: line.quantity,
      cost: costOf(card),
      kind: card.type as DeckKind,
    }))
    .sort(
      (a, b) =>
        DECK_KINDS.indexOf(a.kind) - DECK_KINDS.indexOf(b.kind) || a.cost - b.cost || a.name.localeCompare(b.name),
    );
  const identity = hero.identity;
  const obligation = byId.get(identity.obligationCardId as string)?.name ?? null;
  const nemesisSet = identity.nemesisEncounterSetId as string;
  const nemesis =
    BUILDER_POOL.find(
      (card) =>
        card.type === "minion" &&
        "encounterSetIds" in card &&
        (card.encounterSetIds as readonly string[]).includes(nemesisSet),
    )?.name ?? null;
  return { hero: hero.name, lines, count: lines.reduce((n, l) => n + l.quantity, 0), obligation, nemesis };
}

export interface DeckSplit {
  readonly total: number;
  /** The hero's own cards. */
  readonly hero: number;
  /** The cards the player chose. */
  readonly yours: number;
}

/** The deck's size split into the hero's fixed cards and the player's own picks ("15 hero + 25 yours"). */
export function deckSplit(draft: Draft): DeckSplit {
  let hero = 0;
  let total = 0;
  for (const line of draft.cards) {
    total += line.quantity;
    const card = byId.get(line.cardId);
    if (card && isOwnCard(draft, card)) hero += line.quantity;
  }
  return { total, hero, yours: total - hero };
}

/** Cost buckets for the chart: 0, 1, 2, 3, 4 and 5+ (resources, which have no cost, are not in it). */
export const COST_BUCKETS = ["0", "1", "2", "3", "4", "5+"] as const;

export interface DeckChart {
  /** Copies at each cost, in `COST_BUCKETS` order. */
  readonly costs: readonly number[];
  /** Of those, the hero's own cards, so the chart can shade them apart. */
  readonly heroCosts: readonly number[];
  /** Printed resource icons across the deck (`printedResources`), copies counted. */
  readonly resources: {
    readonly physical: number;
    readonly mental: number;
    readonly energy: number;
    readonly wild: number;
  };
}

export function deckChart(draft: Draft): DeckChart {
  const costs = COST_BUCKETS.map(() => 0);
  const heroCosts = COST_BUCKETS.map(() => 0);
  const resources = { physical: 0, mental: 0, energy: 0, wild: 0 };
  for (const line of draft.cards) {
    const card = byId.get(line.cardId);
    if (!card) continue;
    const cost = costOf(card);
    if (cost >= 0) {
      const bucket = Math.min(cost, COST_BUCKETS.length - 1);
      costs[bucket]! += line.quantity;
      if (isOwnCard(draft, card)) heroCosts[bucket]! += line.quantity;
    }
    const printed = printedResources(card);
    resources.physical += printed.physical * line.quantity;
    resources.mental += printed.mental * line.quantity;
    resources.energy += printed.energy * line.quantity;
    resources.wild += printed.wild * line.quantity;
  }
  return { costs, heroCosts, resources };
}

/**
 * The seat `coreScenario` takes for this deck: the identity, the cards one entry per copy, and the chosen aspects.
 * Null when the engine says the deck is not legal, because `coreScenario`'s games require legal decks.
 */
export function corePlayerOf(draft: Draft, saved?: { readonly id: string; readonly name: string }): CorePlayer | null {
  if (!validateDeck(draft, BUILDER_POOL).ok) return null;
  return {
    identityCardId: draft.identityCardId,
    deck: draft.cards.flatMap((line) => Array.from({ length: line.quantity }, () => line.cardId as string)),
    aspects: draft.aspects,
    ...(saved ? { deckId: saved.id, deckName: saved.name } : {}),
  };
}

/** Whether two drafts hold the same deck (the screen asks before leaving unsaved changes). */
export function sameDeck(a: Draft, b: Draft): boolean {
  if (a.identityCardId !== b.identityCardId || a.aspects.join() !== b.aspects.join()) return false;
  const lines = (d: Draft): string =>
    sortLines(d.cards)
      .map((l) => `${l.cardId}x${l.quantity}`)
      .join();
  return lines(a) === lines(b);
}

// ── The sample hand ─────────────────────────────────────────────────────────────────────────────────────────────────

/** The hero's two hand sizes, as printed on each face (Spider-Man 5, Peter Parker 6). */
export interface HandSizes {
  readonly heroName: string;
  readonly hero: number;
  readonly alterEgoName: string;
  readonly alterEgo: number;
}

export function handSizesOf(identityCardId: string): HandSizes {
  const { identity } = heroOf(identityCardId);
  return {
    heroName: identity.hero.faceName,
    hero: identity.hero.handSize,
    alterEgoName: identity.alterEgo.faceName,
    alterEgo: identity.alterEgo.handSize,
  };
}

/** A small seeded shuffle (mulberry32), so a test hand can be drawn again exactly. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The deck shuffled by `seed`, one card id per copy: a test hand is its first few. Only for the builder's look. */
export function shuffledDeck(draft: Draft, seed: number): readonly string[] {
  const cards = draft.cards.flatMap((line) => Array.from({ length: line.quantity }, () => line.cardId as string));
  const random = seeded(seed);
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [cards[i], cards[j]] = [cards[j]!, cards[i]!];
  }
  return cards;
}

/** n choose k, as a float (decks stay under a hundred cards). */
function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

/** The chance a hand of `drawn` from `deckSize` cards holds at least one of `hits` cards (hypergeometric). */
export function chanceOfAtLeastOne(deckSize: number, hits: number, drawn: number): number {
  if (deckSize <= 0 || drawn <= 0 || hits <= 0) return 0;
  const n = Math.min(drawn, deckSize);
  return 1 - choose(deckSize - hits, n) / choose(deckSize, n);
}

export interface OpeningOdds {
  /** At least one ally in the opening hand. */
  readonly ally: number;
  /** At least one of the hero's own cards. */
  readonly own: number;
}

/** The two numbers the sample hand gives, for a hand of `drawn` cards. */
export function openingOdds(draft: Draft, drawn: number): OpeningOdds {
  let allies = 0;
  let own = 0;
  let size = 0;
  for (const line of draft.cards) {
    const card = byId.get(line.cardId);
    size += line.quantity;
    if (card?.type === "ally") allies += line.quantity;
    if (card && isOwnCard(draft, card)) own += line.quantity;
  }
  return { ally: chanceOfAtLeastOne(size, allies, drawn), own: chanceOfAtLeastOne(size, own, drawn) };
}

/** What the list view shows of a card beyond its name: the resources it pays with and its traits. */
export function resourcesOf(card: AnyCard): readonly ("physical" | "mental" | "energy" | "wild")[] {
  const printed = printedResources(card);
  return (["physical", "mental", "energy", "wild"] as const).flatMap((kind) =>
    Array.from({ length: printed[kind] }, () => kind),
  );
}

/** A card's traits as printed ("Hero for Hire", "S.H.I.E.L.D."): the data keeps them in capitals. */
export function traitsOf(card: AnyCard): string {
  if (!("traits" in card) || !Array.isArray(card.traits)) return "";
  const word = (w: string, i: number): string =>
    w.includes(".")
      ? w
      : i > 0 && ["FOR", "OF", "THE"].includes(w)
        ? w.toLowerCase()
        : w.charAt(0) + w.slice(1).toLowerCase();
  return (card.traits as readonly string[]).map((trait) => trait.split(" ").map(word).join(" ")).join(", ");
}

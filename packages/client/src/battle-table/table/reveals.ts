/**
 * Cards turned up and moved between places: reveals from a deck, milling, stashes, returning, encounter cards.
 */
import type * as THREE from "three";
import {
  ENTER_DROP,
  ENTER_GAP_MS,
  type Piece,
  PLACE_CONTACT,
  PLACE_MS,
  type TableCard,
  type TableCards,
} from "./parts.js";
import type { BattleTable } from "../table.js";

/**
 * Turn `cards` up off the top of the deck (or the encounter deck: Masterplan's discards), one after another, into a
 * row in the middle of the table.
 */
export function revealFromDeck(
  this: BattleTable,
  cards: readonly TableCard[],
  from: "deck" | "encounterDeck" = "deck",
): void {
  if (!this._state || !cards.length) return;
  this._deckReveal = [...cards];
  this._deckPicks.clear();
  this.setCards(this._state);
  const start = performance.now();
  const slot = from === "deck" ? this._deckSlot : this._encounterSlot;
  const lift = from === "deck" ? this._deckBack.position.z * this._deckSlot.scale.x + 0.03 : 0.15;
  cards.forEach((card, index) => {
    const piece = this._pieces.get(card.id);
    if (!piece) return;
    this._offDeck(piece, card, from === "deck" ? "player" : "encounter");
    piece.root.position.copy(slot.position);
    piece.root.position.y += lift;
    piece.root.scale.copy(slot.scale);
    this._startFlight(card.id, "draw", start + index * 180);
  });
}

/**
 * A card about to turn up off the top of a deck shows that deck's back, lying square on it. Cards off the encounter
 * deck showed the player's blue back (only cards dealt from it were made with the orange one), and a side scheme lay
 * across the deck, its back sideways, until it landed (Adam, 2026-11-29: "they go sideways and they aren't orange,
 * they are player cards"). A card with its own printed back keeps it.
 */
export function offDeck(this: BattleTable, piece: Piece, card: TableCard, deck: "encounter" | "player"): void {
  if (!this._ownsBack(piece)) {
    piece.back.material = deck === "encounter" ? this._encounterBack.material : this._deckBack.material;
    // Turned with the card (below), the deck's back reads the right way up, as on the deck itself.
    if (card.landscape) piece.back.rotation.z = -Math.PI / 2;
  }
  // A landscape card turns a quarter to sit square on the deck. It lands on the pile still upright, the way that pile
  // holds side schemes, or turns to lie wide as it comes up into the row.
  piece.root.rotation.set(-Math.PI / 2, Math.PI, card.landscape ? -Math.PI / 2 : 0);
}

/**
 * Cards discarded off the top of a deck one after another ("until a minion is discarded", "the top 10 cards"): each
 * turns up off that deck as it flies straight onto its own discard pile, `gap` ms after the one before, the last on top.
 * A long run is never laid out across the table (Adam, 2026-11-28: forty cards in a row, tiny, off both edges).
 */
export function millToPile(
  this: BattleTable,
  cards: readonly TableCard[],
  gap: number,
  deck: "encounter" | "player" = "encounter",
): void {
  const s = this._state;
  if (!s || !cards.length) return;
  const ids = new Set(cards.map((card) => card.id));
  this._deckReveal = this._deckReveal.filter((card) => !ids.has(card.id));
  const pile = deck === "encounter" ? "encounterDiscard" : "discard";
  this.setCards({
    ...s,
    [pile]: [...s[pile].filter((card) => !ids.has(card.id)), ...cards],
    enemyCards: s.enemyCards.filter((card) => !ids.has(card.id)),
    hand: s.hand.filter((card) => !ids.has(card.id)),
  });
  const slot = deck === "encounter" ? this._encounterSlot : this._deckSlot;
  const lift = deck === "encounter" ? 0.15 : this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
  const start = performance.now();
  cards.forEach((card, index) => {
    const piece = this._pieces.get(card.id);
    if (!piece) return;
    this._offDeck(piece, card, deck);
    piece.root.position.copy(slot.position);
    piece.root.position.y += lift;
    piece.root.scale.copy(slot.scale);
    this._startFlight(card.id, "draw", start + index * gap);
  });
  this._requestFrame();
}

/**
 * Revealed cards the effect doesn't keep go to the discard pile (the encounter discard pile, for cards off the
 * encounter deck), the last one on top (the pile's last entry).
 */
export function discardFromReveal(
  this: BattleTable,
  ids: readonly string[],
  pile: "discard" | "encounterDiscard" = "discard",
): void {
  const s = this._state;
  const going = this._deckReveal.filter((card) => ids.includes(card.id));
  if (!s || !going.length) return;
  this._deckReveal = this._deckReveal.filter((card) => !ids.includes(card.id));
  for (const id of ids) this._deckPicks.delete(id);
  const left = s[pile].filter((card) => !ids.includes(card.id));
  this.setCards({ ...s, [pile]: [...left, ...going] });
  for (const card of going) this._startFlight(card.id, "discard");
}

/**
 * Cards put back in the hand from where they lie (a revealed card Black Cat keeps, a card returned from the discard
 * pile) fly there from that spot, not out of the deck like a draw.
 */
export function returnToHand(
  this: BattleTable,
  hand: readonly TableCard[],
  ids: readonly string[],
  from?: string,
): void {
  const s = this._state;
  if (!s) return;
  const lying = new Set(ids.filter((id) => this._pieces.has(id)));
  const fromUnder = new Set(ids.filter((id) => this._underIds.has(id)));
  this._deckReveal = this._deckReveal.filter((card) => !ids.includes(card.id));
  for (const id of ids) this._deckPicks.delete(id);
  this.setCards({
    ...s,
    hand,
    discard: s.discard.filter((card) => !ids.includes(card.id)),
    under: (s.under ?? []).filter((card) => !ids.includes(card.id)),
    selected: [],
  });
  // Cards that lay facedown under a card (Highway Robbery's) slide out from under it and turn up on the way.
  const host = from ? this._pieces.get(from) : undefined;
  const start = performance.now();
  ids.forEach((id, index) => {
    // A card lying facedown under another slides out from there and turns up as it flies, like a draw.
    if (fromUnder.has(id)) return this._startFlight(id, "draw", start + index * 160);
    if (lying.has(id)) return this._startFlight(id, "return");
    const root = this._pieces.get(id)?.root;
    if (!root || !host) return;
    root.position.copy(host.root.position);
    root.position.y -= 0.01;
    root.scale.setScalar(host.root.scale.x * 0.92);
    root.rotation.set(host.root.rotation.x, Math.PI, 0);
    this._startFlight(id, "draw", start + index * 160);
  });
  if (host) this._addUnder(from!, -ids.length);
}

/**
 * A new game: every card from the last one leaves the table, including any still standing aside (an Advance that lost
 * the game while the villain schemed), standing revealed off a deck, or on its way somewhere. Card ids repeat from
 * game to game, so nothing is kept to be reused: the next `setCards` deals the table afresh.
 */
export function newGame(this: BattleTable): void {
  this._deckReveal = [];
  this._deckPicks.clear();
  this._stashing.clear();
  this._encounters.clear();
  this._parked.clear();
  this._tucked.clear();
  this._underIds.clear();
  this._revealing = this._aside = this._actor = this._power = this._powerHost = null;
  this._powerWaiting = this._revealHeld = false;
  this._actionShadow.removeFromParent();
  this._hovered = this._zoom = this._press = this._discardDeal = this._dropSlot = null;
  this._handOrder = [];
  this._windup = this._strike = this._interrupt = this._wave = this._flicker = this._deflection = null;
  for (const id of [...this._pieces.keys()]) this._dropPiece(id);
  for (const vapour of this._vapours.splice(0)) this._releaseVapour(vapour);
  this._liftedTokens.clear();
  this._sizzling.clear();
  this._merging.clear();
  this._hostRest.clear();
  this._drops.clear();
  for (const slot of this._slotEntrances.keys()) slot.visible = true;
  this._slotEntrances.clear();
  this._state = null;
  this._requestFrame();
}

/**
 * The campaign shelf's way onto the table (`room/`): a game just dealt comes in piece by piece, with the
 * table's own cards and its own landing, instead of all at once. Everything stays out of sight until `at` (a
 * `performance.now()` time); then the villain, the other enemy cards (the main scheme), the encounter deck, the hero
 * and the player's deck come down onto the mat one after another, and the opening hand is dealt from the deck.
 * Reduced motion leaves the table as it is. Returns when the last card of the hand will have landed.
 */
export function enter(this: BattleTable, at: number, gap = ENTER_GAP_MS): number {
  const state = this._state;
  if (!state || this._reduced.matches) return at;
  const drop = (id: string, when: number) => {
    const piece = this._pieces.get(id);
    if (!piece) return;
    this._apply(piece, 1);
    piece.root.position.y += ENTER_DROP;
    piece.root.position.z -= ENTER_DROP * 0.25;
    this._startFlight(id, "place", when);
    Object.assign(this._flights.get(id)!, { hidden: true, entrance: true });
    piece.root.visible = false;
  };
  let when = at;
  drop(state.villain.id, when);
  for (const card of state.enemyCards)
    if (card.id !== state.villain.id && !card.attachedTo) drop(card.id, (when += gap));
  this._slotEntrances.set(this._encounterSlot, (when += gap));
  this._encounterSlot.visible = false;
  drop(state.hero.id, (when += gap));
  for (const card of state.inPlay) if (!card.attachedTo) drop(card.id, (when += gap));
  this._slotEntrances.set(this._deckSlot, (when += gap));
  this._deckSlot.visible = false;
  // The opening hand, dealt from the deck once it is down, the way a draw is dealt.
  const deal = when + PLACE_MS * PLACE_CONTACT + 120;
  state.hand.forEach((card, index) => {
    const root = this._pieces.get(card.id)?.root;
    if (!root) return;
    root.position.copy(this._deckSlot.position);
    root.position.y += this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
    root.scale.copy(this._deckSlot.scale);
    root.rotation.set(-Math.PI / 2, Math.PI, 0);
    this._startFlight(card.id, "draw", deal + index * 150);
    Object.assign(this._flights.get(card.id)!, { hidden: true, entrance: true });
    root.visible = false;
  });
  this._requestFrame();
  return deal + Math.max(0, state.hand.length - 1) * 150 + 560;
}

/** Set-aside cards shown in the middle a moment (Shadow of the Past's nemesis set) before they go somewhere. */
export function showInRow(this: BattleTable, cards: readonly TableCard[]): void {
  if (!this._state || !cards.length) return;
  this._deckReveal = [...cards];
  this._deckPicks.clear();
  this.setCards(this._state);
  const start = performance.now();
  cards.forEach((card, index) => {
    const root = this._pieces.get(card.id)?.root;
    if (!root) return;
    root.scale.multiplyScalar(0.2);
    this._startFlight(card.id, "place", start + index * 120);
  });
}

export function stash(
  this: BattleTable,
  cards: readonly TableCard[],
  to: "deck" | "encounterDeck" | { under: string },
  next: TableCards,
): void {
  const ids = new Set(cards.map((card) => card.id));
  for (const card of cards) this._stashing.set(card.id, { card, to });
  this._deckReveal = this._deckReveal.filter((card) => !ids.has(card.id));
  for (const id of ids) this._deckPicks.delete(id);
  this.setCards(next);
  const start = performance.now();
  const step = Math.min(60, 700 / Math.max(1, cards.length));
  cards.forEach((card, index) => {
    const piece = this._pieces.get(card.id);
    if (!piece) return;
    // A card with its own printed back (a villain, a double-sided card) keeps it: that material is its own.
    if (!this._ownsBack(piece)) {
      piece.back.material = to === "encounterDeck" ? this._encounterBack.material : this._deckBack.material;
    }
    this._startFlight(card.id, "stash", start + index * step);
  });
}

/** The stashed cards are in place: they go, a deck shows its new count, and a card shows what lies under it. */
export function settleStash(this: BattleTable, counts: { deckCount?: number; encounterCount?: number } = {}): void {
  const s = this._state;
  if (!s) return;
  // A card that went under another stays there, its back peeking out, until an effect takes it back.
  const under = [...(s.under ?? [])];
  for (const { card, to } of this._stashing.values())
    if (typeof to === "object" && !under.some((other) => other.id === card.id))
      under.push({ ...card, under: to.under });
  this._stashing.clear();
  this.setCards({ ...s, ...counts, under });
}

/** The count of facedown cards lying under `host`, up or down by `delta`. */
export function addUnder(this: BattleTable, host: string, delta: number): void {
  const piece = this._pieces.get(host);
  if (!piece) return;
  const markers = (piece.card.markers ?? []).filter((m) => m.name !== "tucked");
  const count = Math.max(0, (piece.card.markers?.find((m) => m.name === "tucked")?.count ?? 0) + delta);
  if (count) markers.push({ name: "tucked", count });
  this._updateMarkers(piece, markers);
}

export function revealEncounter(
  this: BattleTable,
  card: { id: string; name: string; art: string; landscape: boolean },
): void {
  if (!this._state) return;
  if (!this._encounters.has(card.id)) this.dealEncounter(card.id);
  // The picks already on offer as it comes up (the player's attack targets, when Rhino's second stage brings in
  // Breakin' & Takin' mid-attack) are not its question: it steps aside only for picks that come after it.
  if (this._revealing !== card.id) this._revealStartTargets = (this._state?.targets ?? []).join(",");
  this._revealing = card.id;
  this._encounters.set(card.id, { ...this._encounters.get(card.id)!, ...card, type: "revealed" });
  this.setCards(this._state);
  const piece = this._pieces.get(card.id)!;
  if (card.landscape) {
    piece.face.geometry = this._landscapeFace;
    piece.rim.geometry = this._landscapeFace;
    const stock = piece.root.children[0] as THREE.Mesh;
    stock.geometry = this._landscapeStock;
    piece.back.rotation.z = Math.PI / 2;
  }
  piece.root.rotation.y = Math.PI;
  this._startFlight(card.id, "draw");
  this.markActor(card.id);
}

/** A card on the villain's side turns over to a new face: the main scheme advancing to its next stage. */
export function turnEnemyCard(this: BattleTable, card: TableCard): void {
  const state = this._state;
  if (!state) return;
  const shown = state.enemyCards.find((c) => c.id === card.id);
  if (!shown) return;
  const turned = { ...card, reverseArt: shown.art };
  this.setCards({ ...state, enemyCards: state.enemyCards.map((c) => (c.id === card.id ? turned : c)) });
}

/**
 * A minion put into play without being revealed (Klaw's main scheme discards until it finds one): it comes off the
 * encounter discard pile, where the search left it, to its place on the table. `from`: where the player picked it on
 * screen (a search's panel), so it flies from the card they chose onto the table instead.
 */
export function bringInEnemy(
  this: BattleTable,
  card: TableCard,
  from?: { left: number; top: number; width: number; height: number },
): void {
  const state = this._state;
  if (!state || state.enemyCards.some((c) => c.id === card.id)) return;
  // Found off the encounter deck and still held up in the middle (revealFromDeck): it goes from there.
  const held = this._deckReveal.some((c) => c.id === card.id);
  this._deckReveal = this._deckReveal.filter((c) => c.id !== card.id);
  this._deckPicks.delete(card.id);
  this.setCards({
    ...state,
    enemyCards: [...state.enemyCards, card],
    encounterDiscard: state.encounterDiscard.filter((c) => c.id !== card.id),
  });
  const root = this._pieces.get(card.id)?.root;
  if (!root) return;
  if (held) {
    // Where it stands.
  } else if (from) {
    // Held up facing the player, exactly over the card picked in the panel, as raised as a revealed card.
    const view = this._viewport.getBoundingClientRect();
    const x = from.left + from.width / 2 - view.left;
    const y = from.top + from.height / 2 - view.top;
    const center = this._point(x, y, 1.75);
    root.position.copy(center);
    root.scale.setScalar(this._point(x + from.width, y, 1.75).x - center.x);
    root.rotation.set(this._camera.rotation.x, 0, 0);
  } else {
    root.position.copy(this._encounterDiscardSlot.position);
    root.position.y += 0.15;
    root.scale.copy(this._encounterDiscardSlot.scale);
    root.rotation.copy(this._encounterDiscardSlot.rotation);
  }
  this._startFlight(card.id, "place");
  this._requestFrame();
}

/**
 * The top card of the player's deck put into play facedown as a Drone minion (Ultron Drones): it slides off the deck
 * showing its back, crosses the table to the villain's row and turns up there as a Drone. From the discard pile
 * (other scenarios), the card is already faceup there and simply flies across.
 */
export function bringInDrone(this: BattleTable, card: TableCard, from: "deck" | "discard", deckCount: number): void {
  const state = this._state;
  if (!state || state.enemyCards.some((c) => c.id === card.id)) return;
  this.setCards({
    ...state,
    enemyCards: [...state.enemyCards, card],
    discard: state.discard.filter((c) => c.id !== card.id),
    deckCount,
  });
  const root = this._pieces.get(card.id)?.root;
  if (!root) return;
  if (from === "deck") {
    root.position.copy(this._deckSlot.position);
    root.position.y += this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
    root.scale.copy(this._deckSlot.scale);
    root.rotation.set(-Math.PI / 2, Math.PI, 0);
    this._startFlight(card.id, "drone");
  } else this._startFlight(card.id, "place");
  this._requestFrame();
}

/**
 * The revealed card `id` steps aside while its effect plays out: it goes from the middle of the table to stand beside
 * the villain, still face up, so the attack or question it causes is seen and the card is still there to see after.
 */
export function parkEncounter(this: BattleTable, id: string): void {
  if (!this._state || !this._encounters.has(id)) return;
  if (this._revealing === id) this._revealing = null;
  this._parked.add(id);
  this.markActor(null);
  this.setCards(this._state);
  this._startFlight(id, "place");
  this._requestFrame();
}

/** False when `id` was not on the table to retire (already gone). */
export function retireEncounter(this: BattleTable, id: string, discarded?: TableCard): boolean {
  const piece = this._pieces.get(id);
  this._parked.delete(id);
  if (!piece || !this._encounters.delete(id)) return false;
  if (this._revealing === id) this._revealing = null;
  this.markActor(null);
  if (!this._state) return true;
  // An obligation was given to the player while it asked its question, so the last cards the table was shown may
  // still list it in their play area: it leaves that too, or it would stay drawn there until the next redraw.
  const state = this._withoutInPlay(this._state, id);
  if (!discarded) {
    // Nowhere to fly to: it goes from the table now rather than being left where it stood.
    this.setCards(state);
    return true;
  }
  this.setCards({
    ...state,
    encounterDiscard: [...state.encounterDiscard.filter((c) => c.id !== id), discarded],
  });
  this._startFlight(id, "place");
  this._requestFrame();
  return true;
}

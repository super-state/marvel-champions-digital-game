/**
 * Moves played on cards in place: payments, played events, interrupts, enemy activations, damage deflected, encounter
 * cards dealt.
 */
import type * as THREE from "three";
import { CARD_BACKS } from "../inherited/art/art-source.js";
import { DRAW_OUT_LEAD_MS, DRAWN_OUT_MS, isTuckedUpgrade, type Piece, type TableCard } from "./parts.js";
import type { BattleTable } from "../table.js";

export function animateDiscards(this: BattleTable, cards: readonly string[], done: () => void): void {
  const visible = cards.filter((id) => this._pieces.has(id));
  const spent = new Set(this._state?.selected.filter((id) => this._pieces.get(id)?.aura));
  if ((!visible.length && !spent.size) || this._contextLost || this._disposed) {
    done();
    return;
  }
  if (this._state) {
    this._state = { ...this._state, paymentSources: null, spendMarks: undefined };
    this._lightCards(this._state);
  }
  const started = performance.now();
  this._discardDeal = { ids: visible, spent, started, landed: 0, done };
  visible.forEach((id, index) => {
    const piece = this._pieces.get(id)!;
    piece.rim.visible = false;
    this._startFlight(id, "discard", started + index * 155);
  });
  this._layout();
  this._requestFrame();
}

export function stageEvent(this: BattleTable, card: TableCard): void {
  const s = this._state;
  if (!s || s.staged?.id === card.id) return;
  this._pinnedEvent = null;
  this.setCards({
    ...s,
    staged: card,
    hand: s.hand.filter((c) => c.id !== card.id),
    discard: s.discard.filter((c) => c.id !== card.id),
    selected: [],
    paymentSources: null,
  });
}

export function discardEvent(this: BattleTable, card: TableCard): void {
  const s = this._state;
  if (!s) return;
  if (this._pinnedEvent?.id === card.id) this._pinnedEvent = null;
  this.setCards({
    ...s,
    staged: null,
    hand: s.hand.filter((c) => c.id !== card.id),
    discard: [...s.discard.filter((c) => c.id !== card.id), card],
  });
}

export function setModifier(this: BattleTable, card: TableCard, name: string, count: number): void {
  const s = this._state;
  if (!s) return;
  // A newly played ally must land before its continuous bonuses can land on it.
  if (s.staged?.id === card.id && card.type === "ally")
    this.setCards({
      ...s,
      staged: null,
      inPlay: [...s.inPlay.filter((c) => c.id !== card.id), { ...card, markers: [] }],
    });
  const piece = this._pieces.get(card.id);
  if (!piece) return;
  const markers = (piece.card.markers ?? []).filter((m) => m.name !== name);
  if (count) markers.push({ name, count });
  this._updateMarkers(piece, markers);
  // The change comes with a form change still to play (Heroic Intuition's +1 THW as Peter becomes Spider-Man): hidden
  // until the card has turned over and landed, so it never sits on the old side (Adam, 2026-11-23). The flip shows
  // it again when it ends.
  const flipping = this._flights.get(card.id)?.kind === "flip";
  if (flipping || (card.reverseArt && card.art !== piece.card.art)) piece.markers.visible = false;
}

export function updateMarkers(this: BattleTable, piece: Piece, markers: NonNullable<TableCard["markers"]>): void {
  const s = this._state;
  if (!s) return;
  const updated = { ...piece.card, markers };
  const replace = (c: TableCard) => (c.id === updated.id ? updated : c);
  piece.card = updated;
  this._state = {
    ...s,
    hero: replace(s.hero),
    villain: replace(s.villain),
    inPlay: s.inPlay.map(replace),
    enemyCards: s.enemyCards.map(replace),
    staged: s.staged && replace(s.staged),
  };
  this._setMarkers(
    piece,
    markers,
    (!!updated.attachedTo && s.enemyCards.some((card) => card.id === updated.id)) ||
      (isTuckedUpgrade(updated) && s.inPlay.some((card) => card.id === updated.id)),
  );
  this._requestFrame();
}

/** Places the smoke, which rides on the card's root, where it lay before it rose `lift` off the table. */
export function puffOnTable(this: BattleTable, root: THREE.Object3D, lift: number): void {
  const at = this._puffAt.set(0, 0, 0.035);
  if (lift && root.parent) {
    root.updateMatrixWorld();
    root.localToWorld(at);
    // The rise in the world, as the card's parent turns and scales it.
    const up = root.parent.localToWorld(this._puffRise.copy(root.position));
    const down = root.parent.localToWorld(this._puffDrop.copy(root.position).setY(root.position.y - lift));
    at.add(down.sub(up));
    root.worldToLocal(at);
  }
  this._interruptPuff.position.copy(at);
}

export function pulseInterrupt(this: BattleTable, id: string): void {
  const piece = this._pieces.get(id);
  if (!piece) return;
  if (this._interrupt) this._interrupt.piece.root.position.y -= this._interrupt.lift;
  // A card under an enemy (Armored Rhino Suit taking Rhino's damage) can't rise or smoke: it came up through the
  // villain. It slides out to the side clear of him, shines there and stays out while what it does lands (the damage
  // goes onto it), then slides back under (Adam, 2026-11-23: "we don't want things to pop up through them").
  const underEnemy = this._tucked.has(id) && !!this._state?.enemyCards.some((card) => card.id === id);
  if (underEnemy) {
    this._drawnOut.set(id, performance.now() + DRAWN_OUT_MS);
    this._interruptSheen.geometry = piece.face.geometry;
    this._interruptSheen.position.z = 0.028;
    piece.root.add(this._interruptSheen);
    this._interruptPuff.removeFromParent();
    this._interrupt = { piece, start: performance.now() + DRAW_OUT_LEAD_MS, lift: 0, aside: true };
    this._requestFrame();
    return;
  }
  this._interruptSheen.geometry = piece.face.geometry;
  this._interruptSheen.position.z = 0.028;
  piece.root.add(this._interruptSheen);
  // Smoke rises off a card lying on the table. A card held up in the air (a revealed encounter card being read or
  // standing aside, a card being played or still in hand) only shines and grows a little (Adam, 2026-11-22).
  if (!this._reduced.matches && !this._heldUp(id)) {
    this._interruptPuff.position.z = 0.035;
    this._interruptPuff.material.uniforms.progress!.value = 0;
    piece.root.add(this._interruptPuff);
  } else {
    this._interruptPuff.removeFromParent();
  }
  this._interrupt = { piece, start: performance.now(), lift: 0 };
  this._requestFrame();
}

/**
 * An enemy activating to scheme: it lifts off the mat, the light sweeps across it and it flashes, then settles, the
 * same moment whatever threat it places (Adam, 2026-11-24: a minion scheming for 0 looked as if it had been missed).
 * No smoke: nothing fires off it, it is just its turn.
 */
export function activateEnemy(this: BattleTable, id: string): void {
  const piece = this._pieces.get(id);
  if (!piece || this._tucked.has(id)) return;
  this.pulseInterrupt(id);
  if (this._interrupt?.piece !== piece) return;
  this._interruptPuff.removeFromParent();
  this._interrupt.activation = { flashed: false, rises: 0.35 };
}

/**
 * A card just played that starts an ability as it lands (Black Cat's Forced Response): a light sweeps across it as it
 * stretches a touch and settles, with a small glint. Not the smoke and rise of an ability on a card already in play.
 */
export function shinePlayed(this: BattleTable, id: string): void {
  const piece = this._pieces.get(id);
  if (!piece) return;
  this.pulseInterrupt(id);
  if (this._interrupt?.piece !== piece) return;
  this._interruptPuff.removeFromParent();
  this._interrupt.shine = { flashed: false, stretch: 1 };
}

/**
 * The staged card `id` goes down in its place on the table now, before the move ends, so an ability it starts on
 * entering play fires once it is down. False when it isn't a card that stands on the hero's side.
 */
export function landStaged(this: BattleTable, id: string): boolean {
  const s = this._state;
  const card = s?.staged;
  if (!s || card?.id !== id || s.stagedOverEnemies || !["ally", "support", "upgrade"].includes(card.type)) return false;
  this.setCards({ ...s, staged: null, inPlay: [...s.inPlay.filter((c) => c.id !== id), card] });
  return true;
}

export function deflectDamage(this: BattleTable, id: string, amount: number): void {
  const piece = this._pieces.get(id);
  if (!piece) return;
  this._deflection?.token.removeFromParent();
  const token = this._kit.build("damage", amount);
  piece.root.add(token, this._sheen);
  this._sheen.position.z = 0.025;
  this._deflection = { token, start: performance.now() };
  this._requestFrame();
}

/** A played event waits for its target to be picked, on the mat clear of every card, nothing under it. */
/**
 * The event that just cancelled a revealed card (Enhanced Spider-Sense) waits exactly where it stands, beside where
 * that card was, until it goes to the discard pile: sent back to the spot it was paid for in, it flew left across
 * the table and then right again to the pile (Adam, 2026-11-24).
 */
export function holdEventHere(this: BattleTable, id: string): void {
  const piece = this._pieces.get(id);
  if (!piece) return;
  piece.root.updateMatrixWorld();
  this._pinnedEvent = {
    id,
    pose: {
      position: piece.root.position.clone(),
      pitch: piece.root.rotation.x,
      roll: piece.root.rotation.z,
      scale: piece.root.scale.x,
    },
  };
  this.holdEvent(id);
}

export function holdEvent(this: BattleTable, id: string): void {
  if (!this._pieces.has(id)) return;
  this._power = id;
  this._powerHost = null;
  this._powerWaiting = true;
  this._actionShadow.removeFromParent();
  this._layout();
  this._requestFrame();
}

/** A played event goes over to the card it acts on (a scheme it shields) instead of onto the hero. */
export function channelEventTo(this: BattleTable, id: string, host: string): void {
  if (!this._pieces.has(id) || !this._pieces.has(host) || host === this._state?.hero.id) return this.channelEvent(id);
  this._power = id;
  this._powerHost = host;
  this._powerWaiting = false;
  this._actionShadow.removeFromParent();
  this._layout();
  this._startFlight(id, "place");
  this._requestFrame();
}

export function channelEvent(this: BattleTable, id: string): void {
  if (!this._pieces.has(id)) return;
  this._power = id;
  this._powerHost = null;
  this._powerWaiting = false;
  const hero = this._state && this._pieces.get(this._state.hero.id);
  if (hero) {
    // Project the shadow onto the receiving face, with a small offset beyond the action card's edge.
    this._actionShadow.position.set(-0.04, -0.06, 0.023);
    this._actionShadow.scale.setScalar(1);
    this._actionShadow.rotation.z = 0.035;
    hero.root.add(this._actionShadow);
  }
  this._layout();
  this._startFlight(id, "place");
  this._requestFrame();
}

export function dealEncounter(this: BattleTable, id: string, boostFor: string | null = null): void {
  if (!this._state || this._encounters.has(id)) return;
  this._encounters.set(id, {
    id,
    boostFor,
    name: boostFor ? "Boost card" : "Encounter card",
    art: CARD_BACKS.encounter.url,
    type: "facedown",
    landscape: false,
    exhausted: false,
    reverseArt: null,
    threat: null,
  });
  this.setCards(this._state);
  const root = this._pieces.get(id)!.root;
  root.position.copy(this._encounterSlot.position);
  root.position.y += 0.15;
  root.scale.copy(this._encounterSlot.scale);
  root.rotation.copy(this._encounterSlot.rotation);
  this._startFlight(id, boostFor ? "tuck" : "place");
}

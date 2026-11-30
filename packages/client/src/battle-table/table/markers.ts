/**
 * Cards leaving (evaporating, defeated), turning, and their status, marker and threat counters.
 */
import * as THREE from "three";
import { placeTokens } from "../tokens3d.js";
import {
  chipSpot,
  chipValue,
  dissolving,
  easeOutCubic,
  EVAPORATE_MS,
  FRONT_LAYER,
  HEIGHT,
  type Piece,
  type TableCard,
  type Vapour,
  VAPOUR_COLOR,
  VAPOUR_MOTES,
} from "./parts.js";
import type { BattleTable } from "../table.js";

/**
 * A card removed from the game has no pile to go to: it evaporates where it stands, rising a little as its picture
 * breaks up into pale motes that float away (Eviction Notice, when Peter Parker exhausts for it). It leaves the
 * table's lists at once; the piece stays only until it has gone. Returns how long that takes, 0 when it went at once.
 */
export function evaporate(this: BattleTable, id: string): number {
  const piece = this._pieces.get(id);
  this._parked.delete(id);
  this._encounters.delete(id);
  if (this._revealing === id) this._revealing = null;
  if (this._actor === id) this.markActor(null);
  if (this._interrupt?.piece === piece) this._interrupt = null;
  if (this._flicker?.piece === piece) this._flicker = null;
  // Out of the pieces first, so laying the table out again neither moves it nor drops it.
  this._pieces.delete(id);
  this._flights.delete(id);
  if (this._state) this.setCards(this._withoutInPlay(this._state, id));
  if (!piece) return 0;
  if (this._reduced.matches || this._contextLost || this._disposed) {
    this._releaseVapour({ piece, start: 0, rise: 0, scale: 1, dissolve: { value: 1 }, owned: [], motes: 0 });
    return 0;
  }
  const dissolve = { value: 0 };
  const owned: THREE.Material[] = [];
  piece.rim.visible = piece.tokens.visible = piece.markers.visible = false;
  if (piece.aura) piece.aura.visible = false;
  // The card's body is a material every card shares, and it would show dark through the holes: it goes at once,
  // leaving the picture on both sides to break up.
  (piece.root.children[0] as THREE.Mesh).visible = false;
  dissolving(piece.face.material, dissolve);
  if (piece.back.material === this._deckBack.material || piece.back.material === this._encounterBack.material) {
    const back = piece.back.material.clone();
    owned.push(back);
    piece.back.material = back;
  }
  dissolving(piece.back.material, dissolve);
  this._vapours.push({
    piece,
    start: performance.now(),
    rise: piece.root.position.y,
    scale: piece.root.scale.x,
    dissolve,
    owned,
    motes: 0,
  });
  this._requestFrame();
  return EVAPORATE_MS;
}

/** Each evaporating card one frame on: false once none is left. */
export function evaporateStep(this: BattleTable, now: number): boolean {
  for (let i = this._vapours.length - 1; i >= 0; i--) {
    const vapour = this._vapours[i]!;
    const { piece } = vapour;
    const progress = THREE.MathUtils.clamp((now - vapour.start) / EVAPORATE_MS, 0, 1);
    if (progress === 1) {
      this._vapours.splice(i, 1);
      this._releaseVapour(vapour);
      continue;
    }
    vapour.dissolve.value = THREE.MathUtils.smoothstep(progress, 0.06, 0.94);
    piece.root.position.y = vapour.rise + easeOutCubic(progress) * 0.42 * vapour.scale;
    piece.root.scale.setScalar(vapour.scale * (1 + 0.05 * progress));
    // Motes come off the card as its picture goes, most in the middle of it.
    const due = Math.round(VAPOUR_MOTES * THREE.MathUtils.smoothstep(progress, 0.04, 0.85));
    if (due > vapour.motes) piece.root.updateMatrixWorld();
    const [width, height] = piece.card.landscape ? [HEIGHT, 1] : [1, HEIGHT];
    for (; vapour.motes < due; vapour.motes++) {
      const at = new THREE.Vector3((Math.random() - 0.5) * width, (Math.random() - 0.5) * height, 0.03).applyMatrix4(
        piece.root.matrixWorld,
      );
      this._mote(at, vapour.scale);
    }
  }
  return this._vapours.length > 0;
}

/** One pale mote of vapour drifting up off an evaporating card. */
export function mote(this: BattleTable, at: THREE.Vector3, scale: number): void {
  const sprite = new THREE.Sprite(this._sparkMaterial(Math.random() < 0.3 ? 0xffffff : VAPOUR_COLOR));
  sprite.renderOrder = 10;
  sprite.layers.set(FRONT_LAYER);
  sprite.position.copy(at);
  const size = (0.06 + Math.random() * 0.09) * Math.max(0.6, scale);
  sprite.scale.setScalar(size);
  this._scene.add(sprite);
  this._sparks.push({
    sprite,
    velocity: new THREE.Vector3((Math.random() - 0.5) * 0.35, 0.7 + Math.random() * 0.8, (Math.random() - 0.5) * 0.35),
    born: performance.now(),
    life: 650 + Math.random() * 500,
    size,
    drifts: true,
  });
}

/** The evaporated card leaves the scene for good. */
export function releaseVapour(this: BattleTable, { piece, owned }: Vapour): void {
  this._scene.remove(piece.root);
  for (const token of piece.tokens.children) this._drops.delete(token as THREE.Group);
  if (this._ownsBack(piece)) piece.back.material.dispose();
  for (const material of owned) material.dispose();
  piece.aura?.material.dispose();
  piece.face.material.dispose();
}

export function discardDefeatedCard(
  this: BattleTable,
  id: string,
  discarded: TableCard | undefined,
  pile: "discard" | "encounterDiscard",
): void {
  const state = this._state;
  if (!state || !this._pieces.has(id)) return;
  // Only the defeated card leaves here: anything attached to it keeps its place until its own beat discards it.
  const stillInPlay = (card: TableCard) => card.id !== id;
  // A defeated Drone turned up to show the card it was, which left the Drone picture on its back: in the player's
  // discard pile it is one of the deck's cards again, with the deck's back (it is shuffled back in facedown).
  const piece = this._pieces.get(id)!;
  if (pile === "discard" && discarded && !discarded.reverseArt && this._ownsBack(piece)) {
    piece.back.material.dispose();
    piece.back.material = this._deckBack.material;
  }
  if (discarded) this._startFlight(id, "discard");
  this.setCards({
    ...state,
    enemyCards: state.enemyCards.filter(stillInPlay),
    inPlay: state.inPlay.filter(stillInPlay),
    [pile]: discarded ? [...state[pile].filter((card) => card.id !== id), discarded] : state[pile],
  });
}

export function landEncounter(this: BattleTable, card: TableCard): void {
  if (!this._state) return;
  this._parked.delete(card.id);
  this._encounters.delete(card.id);
  this._revealing = null;
  this.setCards({ ...this._state, enemyCards: [...this._state.enemyCards.filter((c) => c.id !== card.id), card] });
  this._startFlight(card.id, card.attachedTo ? "equip" : "place");
}

export function markActor(this: BattleTable, id: string | null): void {
  const previous = this._actor && this._pieces.get(this._actor);
  if (previous) {
    previous.rim.visible =
      this._state?.targets.includes(previous.card.id) || this._state?.selected.includes(previous.card.id) || false;
    previous.rim.scale.set(1.042, 1.03, 1);
  }
  const changed = this._actor !== id;
  this._actor = id;
  // The revealed card steps aside only while it is the one asking (see revealAside in #layout).
  if (changed && this._revealing) this._layout();
  this._requestFrame();
}

export function turnCards(this: BattleTable, turns: readonly { id: string; exhausted: boolean }[]): void {
  const state = this._state;
  if (!state) return;
  // Set every landing pose in a single layout before the group takes off.
  const exhaustedByCard = new Map(turns.map(({ id, exhausted }) => [id, exhausted]));
  const turn = (card: TableCard) => {
    const exhausted = exhaustedByCard.get(card.id);
    return exhausted === undefined ? card : { ...card, exhausted };
  };
  this.setCards({
    ...state,
    hero: turn(state.hero),
    villain: turn(state.villain),
    enemyCards: state.enemyCards.map(turn),
    inPlay: state.inPlay.map(turn),
    staged: state.staged && turn(state.staged),
  });
}

export function changeStatus(this: BattleTable, id: string, name: string, delta: number): void {
  const piece = this._pieces.get(id);
  if (!piece) return;
  const old = piece.card.markers ?? [];
  const count = Math.max(0, (old.find((m) => m.name === name)?.count ?? 0) + delta);
  // A status card discarded (tough used up, a stun or confusion shed) lifts off the card and fades away, and so does
  // a counter token when its last counter comes off (the last infamy on Criminal Enterprise).
  if ((name === "tough" || !count) && delta < 0) {
    const token = piece.markers.children.find((child) => child.name === name) as THREE.Group | undefined;
    if (token) {
      this._drops.delete(token);
      piece.root.attach(token);
      this._liftedTokens.set(token, performance.now());
    }
  }
  const markers = old.filter((m) => m.name !== name);
  if (count) markers.push({ name, count });
  this._updateMarkers(piece, markers);
}

export function setMarkers(
  this: BattleTable,
  piece: Piece,
  markers: NonNullable<TableCard["markers"]>,
  tucked: boolean,
): void {
  const group = piece.markers;
  const key = JSON.stringify([tucked, markers]);
  if (group.name === key) return;
  group.name = key;
  const prior = new Map(
    group.children.map((token) => [
      token.name,
      { count: token.userData.count, drop: this._drops.get(token as THREE.Group) },
    ]),
  );
  for (const token of group.children) this._drops.delete(token as THREE.Group);
  group.clear();
  const places = placeTokens(markers, piece.card.landscape, piece.card.type);
  markers.forEach(({ name, count }, i) => {
    const token = this._kit.build(name, count);
    const old = prior.get(name);
    // A new token, or one whose number changed, drops onto the card; an unchanged one stays put.
    const drop = old?.count === count ? old.drop : performance.now() + i * 55;
    if (drop !== undefined) this._drops.set(token, drop);
    if (tucked) {
      // On an upgrade or attachment tab: a short column along the exposed edge.
      token.scale.setScalar(0.62);
      token.position.set(-0.41, -0.42 + i * 0.27, 0.04);
    } else {
      const place = places[i]!;
      token.position.set(place.x, place.y, 0.03);
      token.rotation.z = place.rotation;
      token.scale.setScalar(place.scale);
    }
    group.add(token);
  });
  this._shadeTokens(piece, this._dimFor(piece.card.id));
}

export function setThreat(this: BattleTable, id: string, total: number): void {
  const piece = this._pieces.get(id);
  const group = piece?.tokens;
  if (!piece || !group) return;
  // Remember the new count on the card too. A later redraw in the same move (a deal, a reveal, a discard) rebuilds
  // every card's chips from its card; with the old count there it would take the new chips straight back off.
  if (piece.card.threat !== total && this._state) {
    const updated = { ...piece.card, threat: total };
    const replace = (c: TableCard) => (c.id === id ? updated : c);
    piece.card = updated;
    const s = this._state;
    this._state = {
      ...s,
      hero: replace(s.hero),
      villain: replace(s.villain),
      inPlay: s.inPlay.map(replace),
      enemyCards: s.enemyCards.map(replace),
      staged: s.staged && replace(s.staged),
    };
  }
  // Threat lies as fives and ones, like the printed game's tokens: 7 threat is a big 5 chip and two single chips.
  const fives = Math.floor(total / 5);
  const ones = total % 5;
  const chips = group.children as THREE.Group[];
  const haveFives = chips.filter((chip) => chipValue(chip) === 5);
  const haveOnes = chips.filter((chip) => chipValue(chip) === 1);
  const now = performance.now();
  // Threat taken off sizzles out where it lay rather than lifting away (Adam, 2026-11-22).
  const sizzle = (token: THREE.Group) => {
    this._drops.delete(token);
    group.parent?.add(token);
    this._sizzling.set(token, {
      start: now + this._sizzling.size * 70,
      x: token.position.x,
      y: token.position.y,
      sparked: false,
    });
  };
  let delay = 0;
  if (haveFives.length < fives) {
    // Reaching a five: the single chips slide together into it, and the five drops where they met.
    const at = chipSpot(5, haveFives.length);
    for (const token of haveOnes) {
      this._drops.delete(token);
      group.parent?.add(token);
      this._merging.set(token, { start: now, x: token.position.x, y: token.position.y, toX: at.x, toY: at.y });
    }
    haveOnes.length = 0;
    delay = this._reduced.matches ? 0 : 220;
  }
  while (haveFives.length > fives) sizzle(haveFives.pop()!);
  while (haveOnes.length > ones) sizzle(haveOnes.pop()!);
  const lay = (value: 1 | 5, i: number, wait: number) => {
    const token = this._kit.threatChip(value);
    const spot = chipSpot(value, i);
    token.position.set(spot.x, spot.y, spot.z);
    token.rotation.z = value === 5 ? ((i * 0.37) % 0.24) - 0.12 : ((i * 0.61) % 0.5) - 0.25;
    group.add(token);
    this._drops.set(token, now + wait);
    return token;
  };
  for (let i = haveFives.length; i < fives; i++) haveFives.push(lay(5, i, delay + (i - haveFives.length) * 60));
  for (let i = haveOnes.length; i < ones; i++) haveOnes.push(lay(1, i, delay + Math.min(i, 4) * 45));
  this._shadeTokens(piece, this._dimFor(id));
  this._requestFrame();
}

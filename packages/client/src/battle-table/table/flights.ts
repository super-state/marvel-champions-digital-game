/**
 * Cards in flight: the discard fan, equip and tuck paths, routes, landings, the hand's tilt.
 */
import * as THREE from "three";
import { tuckPath } from "../tuck-path.js";
import { type CardRect, type FlightPose, type FlightRoute, routeFlight } from "../flight-route.js";
import {
  easeOutCubic,
  type Flight,
  HEIGHT,
  isTuckedUpgrade,
  type Piece,
  PLACE_CONTACT,
  type Pose,
  TAB,
  type TableCard,
  TUCK_LANDING,
} from "./parts.js";
import type { BattleTable } from "../table.js";

export function fanDiscard(this: BattleTable, cards: readonly TableCard[]): void {
  const w = this._width,
    h = this._height;
  const columns = Math.min(cards.length, Math.max(3, Math.floor((w * 0.88) / 125)));
  const rows = Math.ceil(cards.length / columns);
  const width = Math.min(
    190,
    h * 0.285,
    (w * 0.86) / (1 + (columns - 1) * 0.88),
    Math.max(1, (h * 0.84) / rows - 24) / 1.72,
  );
  const rowStep = width * 1.72 + 22;
  cards.forEach((card, index) => {
    const row = Math.floor(index / columns);
    const rowSize = Math.min(columns, cards.length - row * columns);
    const offset = (index % columns) - (rowSize - 1) / 2;
    const outward = rowSize > 1 ? (2 * offset) / (rowSize - 1) : 0;
    const raised = this._hovered === card.id;
    const x = w * 0.5 + offset * width * 0.88;
    const y = h * 0.46 + (row - (rows - 1) / 2) * rowStep + outward ** 2 * width * 0.13;
    if (raised) this._hoverFootprint = { x, y, width };
    this._pose(
      card.id,
      x,
      y - (raised ? width * 0.07 : 0),
      width * (raised ? 1.045 : 1),
      2.6 + (index % columns) * 0.075 + (raised ? 0.6 : 0),
      this._camera.rotation.x,
      raised ? 0 : -outward * 0.11,
    );
  });
}

export function equipPose(this: BattleTable, piece: Piece, from: Pose, progress: number): void {
  const { root, target } = piece;
  const enemyHost =
    piece.card.attachedTo && this._state!.enemyCards.some((c) => c.id === piece.card.id)
      ? this._pieces.get(piece.card.attachedTo)
      : undefined;
  if (enemyHost) {
    // An attachment going under the villain (Armored Rhino Suit): one arc from where it was revealed to the table
    // just past the villain's left edge, then a flat slide in under him, like a boost card. Swept round the side
    // and dropped there, it crossed in front of him and seemed to slip through him (Adam, 2026-11-23).
    const { fly, hop, slide } = tuckPath(progress);
    const landing = this._clearLanding(piece, piece.card.attachedTo!, TUCK_LANDING);
    if (slide > 0) root.position.lerpVectors(landing, target.position, slide);
    else {
      root.position.lerpVectors(from.position, landing, fly);
      const distance = Math.hypot(landing.x - from.position.x, landing.z - from.position.z);
      root.position.y += hop * Math.max(0.7, distance * 0.18);
    }
    root.rotation.set(
      THREE.MathUtils.lerp(from.pitch, target.pitch, fly),
      0,
      THREE.MathUtils.lerp(from.roll, target.roll, fly),
    );
    root.scale.setScalar(THREE.MathUtils.lerp(from.scale, target.scale, fly));
    return;
  }
  const sweep = THREE.MathUtils.smoothstep(progress, 0, 0.43);
  const lower = THREE.MathUtils.smoothstep(progress, 0.38, 0.68);
  const slide = THREE.MathUtils.smoothstep(progress, 0.68, 1);
  const tabs =
    piece.card.attachedTo && this._state!.enemyCards.some((c) => c.id === piece.card.id)
      ? this._state!.enemyCards.filter((card) => card.attachedTo === piece.card.attachedTo).length
      : this._state!.inPlay.filter(isTuckedUpgrade).length;
  // Clear even the outermost existing tab before descending to the stack's height.
  const clearance = Math.max(from.scale, target.scale) * (1.12 + tabs * TAB);
  const outsideX = target.position.x - clearance;
  root.position.set(
    THREE.MathUtils.lerp(from.position.x, outsideX, sweep) + clearance * slide,
    THREE.MathUtils.lerp(from.position.y, target.position.y, lower) + Math.sin(sweep * Math.PI) * target.scale * 0.16,
    THREE.MathUtils.lerp(from.position.z, target.position.z, lower) - Math.sin(sweep * Math.PI) * target.scale * 0.22,
  );
  root.rotation.set(
    THREE.MathUtils.lerp(from.pitch, target.pitch, sweep),
    0,
    THREE.MathUtils.lerp(from.roll, target.roll, sweep) + Math.sin(sweep * Math.PI) * 0.08,
  );
  root.scale.setScalar(THREE.MathUtils.lerp(from.scale, target.scale, sweep));
}

/** The usual path of a flight of `kind` from `from` to `target` (as the flight loop moves it), moment by moment. */
export function flightPath(
  this: BattleTable,
  kind: Flight["kind"],
  from: Pose,
  target: Pose,
): (progress: number) => FlightPose {
  return (progress) => {
    const t = kind === "place" ? Math.min(1, progress / PLACE_CONTACT) ** 2 : easeOutCubic(progress);
    const position = new THREE.Vector3().lerpVectors(from.position, target.position, t);
    if (kind === "place") {
      const settle = Math.max(0, (progress - PLACE_CONTACT) / (1 - PLACE_CONTACT));
      position.y += Math.sin(Math.PI * settle) * (1 - settle) * 0.24;
    } else position.y += Math.sin(Math.PI * progress) * (kind === "discard" ? 0.95 : 0.46);
    return {
      position,
      pitch: THREE.MathUtils.lerp(from.pitch, target.pitch, t),
      roll: THREE.MathUtils.lerp(from.roll, target.roll, t),
      scale: THREE.MathUtils.lerp(from.scale, target.scale, t),
    };
  };
}

/** The way for `piece`, setting off from `from`, round the cards held up in the air (`flight-route.ts`). */
export function routeFor(this: BattleTable, id: string, piece: Piece, from: Pose, kind: Flight["kind"]): FlightRoute {
  const held: CardRect[] = [];
  const ids = new Set([...this._parked, this._revealing, ...this._deckReveal.map((card) => card.id)]);
  for (const other of ids) {
    const holder = other && other !== id ? this._pieces.get(other) : undefined;
    if (!holder?.root.visible) continue;
    held.push({ ...holder.target, ...this._halfSize(holder) });
  }
  const { halfWidth, halfHeight } = this._halfSize(piece);
  return routeFlight(this._flightPath(kind, from, piece.target), piece.target, halfWidth, halfHeight, held);
}

/**
 * Where a card going under `hostId` lands on the mat before sliding in: just past one of the host's edges, the left
 * first, then in front, the right and behind, whichever has no other card lying there. Landing just left of a minion
 * put it on the villain beside it, and it slid through him on its way in (Adam, 2026-11-23: "make sure that things
 * that are sliding like this don't go through the thing that they're passing over").
 *
 * `straight`: the side it goes in by, clear or not. A boost card only waits a moment before it is turned up, so it
 * flies from the encounter deck straight to the villain's right edge and slides under, overlapping a minion standing
 * there if need be, rather than going round to another side (Adam, 2026-11-26). It lies low, so it slides under that
 * minion as it does under the villain.
 */
export function clearLanding(
  this: BattleTable,
  piece: Piece,
  hostId: string,
  out: THREE.Vector3,
  straight = false,
): THREE.Vector3 {
  const { target } = piece;
  const host = this._pieces.get(hostId)?.target;
  out.copy(target.position);
  if (!host) return out;
  const footprint = (pose: Pose) => {
    const sideways = Math.abs(Math.sin(pose.roll)) > 0.7;
    return { across: pose.scale * (sideways ? HEIGHT : 1), deep: pose.scale * (sideways ? 1 : HEIGHT) };
  };
  const own = footprint(target);
  const room = footprint(host);
  const margin = target.scale * 0.08;
  const others: { x: number; z: number; across: number; deep: number }[] = [];
  for (const [id, other] of this._pieces) {
    if (other === piece || id === hostId || this._tucked.get(id)?.host === hostId) continue;
    // Only cards lying on the mat: not the hand or a card held up in the air.
    if (!other.root.visible || other.target.position.y > 0.6) continue;
    others.push({ x: other.target.position.x, z: other.target.position.z, ...footprint(other.target) });
  }
  const overlap = (x: number, z: number) =>
    others.reduce(
      (total, o) =>
        total +
        Math.max(
          0,
          Math.min(x + own.across / 2, o.x + o.across / 2) - Math.max(x - own.across / 2, o.x - o.across / 2),
        ) *
          Math.max(0, Math.min(z + own.deep / 2, o.z + o.deep / 2) - Math.max(z - own.deep / 2, o.z - o.deep / 2)),
      0,
    );
  const sideX = (room.across + own.across) / 2 + margin;
  const sideZ = (room.deep + own.deep) / 2 + margin;
  const spots: [number, number][] = [
    [Math.min(target.position.x, host.position.x - sideX), target.position.z],
    [target.position.x, Math.max(target.position.z, host.position.z + sideZ)],
    [Math.max(target.position.x, host.position.x + sideX), target.position.z],
    [target.position.x, Math.min(target.position.z, host.position.z - sideZ)],
  ];
  // A card going under the right-hand edge (a boost card) tries the right side first.
  if (target.position.x > host.position.x) [spots[0], spots[2]] = [spots[2]!, spots[0]!];
  if (straight) {
    out.x = spots[0]![0];
    out.z = spots[0]![1];
    return out;
  }
  let best = spots[0]!;
  let least = Infinity;
  for (const spot of spots) {
    const amount = overlap(spot[0], spot[1]);
    if (amount < least - 1e-6) {
      least = amount;
      best = spot;
    }
    if (amount === 0) break;
  }
  out.x = best[0];
  out.z = best[1];
  return out;
}

/** Slide a card along its line of sight to its target's depth: unchanged on screen, but already in its layer. */
export function holdDepth(this: BattleTable, piece: Piece): void {
  const eye = this._camera.position;
  const forward = this._camera.getWorldDirection(this._forward);
  const goal = this._goal.copy(piece.target.position).sub(eye).dot(forward);
  const ray = this._scratch.copy(piece.root.position).sub(eye);
  const depth = ray.dot(forward);
  if (depth <= 0.001 || Math.abs(goal - depth) < 1e-5) return;
  const ratio = goal / depth;
  piece.root.position.copy(eye).addScaledVector(ray, ratio);
  piece.root.scale.multiplyScalar(ratio);
}

/** Lean the hovered hand card towards the pointer, like a card held up to the light. True while easing. */
export function tiltHand(this: BattleTable, dt: number): boolean {
  let easing = false;
  const footprint = this._hoverFootprint;
  for (const card of this._state?.hand ?? []) {
    const piece = this._pieces.get(card.id);
    if (!piece || this._flights.has(card.id) || (this._press?.dragging && this._press.id === card.id)) continue;
    let goal = 0;
    // A picked card sits a card's thickness from its picked neighbours, so leaning it would cut through them.
    const picked = this._state?.selected.includes(card.id);
    if (card.id === this._hovered && !picked && footprint && this._pointer && !this._reduced.matches)
      goal = THREE.MathUtils.clamp((this._pointer.x - footprint.x) / footprint.width, -0.5, 0.5) * 0.32;
    // The lean eases in under the pointer but drops at once when the card is let go, so a card settling back
    // into the fan never swings through its neighbour.
    if (card.id !== this._hovered) {
      piece.root.rotation.y = 0;
      continue;
    }
    const y = this._reduced.matches ? goal : THREE.MathUtils.damp(piece.root.rotation.y, goal, 14, dt);
    piece.root.rotation.y = Math.abs(y - goal) < 0.0008 ? goal : y;
    if (piece.root.rotation.y !== goal) easing = true;
  }
  return easing;
}

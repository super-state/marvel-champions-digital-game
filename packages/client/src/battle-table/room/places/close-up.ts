/**
 * A box taken off a shelf and brought up close, the same on every shelf in the room (the hero shelf, `decks.ts`; the
 * scenario shelf, `scenario-shelf.ts`), so they all feel alike: it pulls straight towards you off the shelf, growing,
 * glides to its place and stops (`pullForward`; Adam, 2026-11-28, replacing the swoop over the top and the spin). Up
 * close a hero's box turns slowly from side to side. Let go, it goes straight back.
 */
import * as THREE from "three";
import { camera } from "../camera.js";

/** How fast a box up close turns side to side (radians a second), and how far it turns either way. */
export const SWAY = 0.35;
export const SWAY_ANGLE = 0.42;

export interface Measure {
  readonly across: number;
  readonly tall: number;
  readonly deep: number;
}

const UP = new THREE.Vector3(0, 1, 0);

/** Up close, `seconds` after landing: turning slowly from side to side. */
export function sway(mesh: THREE.Object3D, seconds: number) {
  mesh.quaternion.setFromAxisAngle(UP, Math.sin(seconds * SWAY) * SWAY_ANGLE);
}

const looking = new THREE.Vector3();
const screenLeft = new THREE.Vector3();

/**
 * Where a box up close stands: big in front of the camera, a little above the middle and left of it (its card goes
 * to its right). Its front fills a little over half the screen's height (or half its width, for a wide box), measured
 * to the front, which stands half the box's depth nearer than its middle.
 */
export function closeSpot(size: Measure, out: THREE.Vector3, left = 0.42): THREE.Vector3 {
  const tan = Math.tan(((camera.fov / 2) * Math.PI) / 180);
  const front = Math.max(size.tall / (1.1 * tan), size.across / (1.0 * tan * camera.aspect));
  const distance = front + size.deep / 2;
  camera.getWorldDirection(looking);
  out.copy(camera.position).addScaledVector(looking, distance);
  out.y += front * tan * 0.06;
  screenLeft.setFromMatrixColumn(camera.matrixWorld, 0).negate();
  return out.addScaledVector(screenLeft, distance * tan * camera.aspect * left);
}

/**
 * How long a box takes to come off its shelf up close, on every shelf (Adam, 2026-11-28: "pull forwards off the shelf
 * towards us, stop"; the hero shelf "in the same way").
 */
export const PULL = 0.5;
export const easeOutQuart = (x: number) => 1 - (1 - x) ** 4;
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
/** `t`'s progress through the share from `from` to `to`, 0 to 1. */
export const span = (t: number, from: number, to: number) => Math.min(1, Math.max(0, (t - from) / (to - from)));

const toFrom = new THREE.Vector3();
const toLand = new THREE.Vector3();
/**
 * Where a box `t` (0 to 1) of the way off its shelf stands, from `from` to `to` (all in the shelf's own coordinates,
 * `eye` the camera's there): towards you first, along the line from your eye, so it grows where it stood on the
 * screen, then across to its place a beat behind, so it reads as pulled off the shelf (straight out of a cabinet it
 * slid off the screen's edge as it neared you). Returns how far it has come nearer, for its size.
 */
export function pullForward(
  out: THREE.Vector3,
  from: THREE.Vector3,
  to: THREE.Vector3,
  eye: THREE.Vector3,
  t: number,
): { near: number; across: number } {
  const near = easeOutQuart(span(t, 0, 0.6));
  const across = easeInOut(span(t, 0.2, 1));
  toFrom.copy(from).sub(eye);
  toLand.copy(to).sub(eye);
  const distance = toFrom.length() + (toLand.length() - toFrom.length()) * near;
  toFrom.normalize().lerp(toLand.normalize(), across).normalize();
  out.copy(eye).addScaledVector(toFrom, distance);
  return { near, across };
}

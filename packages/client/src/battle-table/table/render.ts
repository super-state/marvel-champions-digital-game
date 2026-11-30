/**
 * Rendering a frame: which cards draw in front, warming up shaders, and finishing discards.
 */
import * as THREE from "three";
import { FRONT_LAYER, resourceAura } from "./parts.js";
import type { BattleTable } from "../table.js";

/**
 * The cards the player must see whole: a revealed card held up to be read (and the card cancelling it, standing over
 * its edge), cards turned up off a deck, and the hand card under the pointer. In 3D a card resting or flying nearer
 * the camera can cut through them (Enhanced Spider-Sense paid for beside the hero went into Shadow of the Past; the
 * rightmost hand card cut through its hovered neighbour; Adam, 2026-11-21), so they are drawn over everything else.
 */
export function frontCards(this: BattleTable): Set<THREE.Object3D> {
  const roots = new Set<THREE.Object3D>();
  const state = this._state;
  if (!state) {
    this._frontIds.clear();
    this._frontPick.clear();
    return roots;
  }
  const ids = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (id && this._pieces.has(id)) ids.add(id);
  };
  add(this._revealing);
  for (const card of this._deckReveal) add(card.id);
  if (this._power && this._powerHost && !this._powerAside && this._powerHost === this._revealing) add(this._power);
  // A picked hand card keeps its own layer among the picked (see the hand layout), hovered or not.
  const held = this._press?.dragging ? this._press.id : this._hovered;
  if (held && state.hand.some((card) => card.id === held) && !state.selected.includes(held)) add(held);
  this._frontPick = new Set(ids);
  // A card let go stays in front until it is back in its place, so it never cuts through a neighbour on the way.
  // Not one going under another card (Armored Rhino Suit): drawn over everything, it covered the villain all the way
  // in, then vanished under him (Adam, 2026-11-23: "clips through him").
  for (const id of this._frontIds) {
    const piece = this._pieces.get(id);
    if (this._tucked.has(id)) continue;
    // Nor one going round a card held up in the air (Vulture, in under Shadow of the Past): drawn over everything,
    // it was painted over that card all the way in and then dropped behind it.
    const route = this._flights.get(id)?.route;
    if (route && route.kind !== "straight") continue;
    if (!ids.has(id) && piece && piece.root.position.distanceTo(piece.target.position) > piece.target.scale * 0.01)
      ids.add(id);
  }
  this._frontIds = ids;
  for (const id of ids) roots.add(this._pieces.get(id)!.root);
  return roots;
}

/**
 * Draws, in the table's first frame, the shaders the table only uses later: the sparks and vapour, a hand card's
 * aura, the sheen on a card played, the sheen and puff of an interrupt. Each is drawn once at no size at all, so
 * nothing shows; compiled the first time one showed, each froze the table for 130 to 270 ms on this PC, mid-move.
 * Only compiling them is not enough: the browser (ANGLE, on Windows) does the real work at the first draw, which
 * still froze the first card played for 130 ms (2026-11-30, `?perf`). Made by the same code the table uses, so each
 * is the very shader it will ask for. Returns what to take off the table again once the frame is drawn.
 */
export function warmUp(this: BattleTable): THREE.Object3D {
  const spark = new THREE.Sprite(this._sparkMaterial(0xffffff));
  const aura = resourceAura(this._auraPlane);
  this._warmMaterials.push(spark.material, aura.material);
  this._warm.push(spark, aura, this._sheen.clone(), this._interruptSheen.clone(), this._interruptPuff.clone());
  const group = new THREE.Group();
  group.scale.setScalar(0);
  for (const object of this._warm) object.frustumCulled = false;
  group.add(...this._warm);
  this._scene.add(group);
  return group;
}

/**
 * three.js throws a shader program away when the last material using it is disposed, and compiles it again for the
 * next one. Sparks and vapour motes are made and disposed in every burst, so each burst compiled the same sprite
 * shader again: 130 to 270 ms with the picture frozen, about ten times in an Ultron villain phase (measured
 * 2026-11-30, `?perf`). Holding one more use of every program keeps it compiled; there are only a few dozen.
 */
export function keepPrograms(this: BattleTable): void {
  const programs = this._renderer.info.programs;
  if (!programs || programs.length === this._keptPrograms.size) return;
  for (const program of programs) {
    if (this._keptPrograms.has(program)) continue;
    this._keptPrograms.add(program);
    program.usedTimes++;
  }
}

export function renderNow(this: BattleTable): void {
  for (const object of this._onFront) object.layers.disable(FRONT_LAYER);
  this._onFront.clear();
  const front = this._frontCards();
  const camera = this._camera;
  if (!front.size) {
    camera.layers.enableAll();
    this._renderer.render(this._scene, camera);
    return;
  }
  const hidden: THREE.Object3D[] = [];
  for (const root of front)
    root.traverse((object) => {
      object.layers.enable(FRONT_LAYER);
      this._onFront.add(object);
      const material = (object as THREE.Mesh).material as THREE.Material | undefined;
      if (object.visible && material && !Array.isArray(material) && material.transparent) {
        object.visible = false;
        hidden.push(object);
      }
    });
  camera.layers.set(0);
  this._renderer.render(this._scene, camera);
  for (const object of hidden) object.visible = true;
  const renderer = this._renderer;
  renderer.autoClear = false;
  renderer.shadowMap.autoUpdate = false;
  renderer.clearDepth();
  camera.layers.set(FRONT_LAYER);
  // A colour background always clears the picture first, whatever autoClear says: leave it out of the front pass.
  const background = this._scene.background;
  this._scene.background = null;
  renderer.render(this._scene, camera);
  this._scene.background = background;
  renderer.shadowMap.autoUpdate = true;
  renderer.autoClear = true;
  camera.layers.enableAll();
}

export function finishDiscards(this: BattleTable): void {
  const deal = this._discardDeal;
  if (!deal) return;
  this._discardDeal = null;
  for (const id of deal.ids) this._flights.delete(id);
  const state = this._state;
  if (state) {
    // Effect and attack animations can run before the next engine snapshot reaches the table.
    // Their layouts must already see the paid cards in the pile.
    const landed = deal.ids.map((id) => this._pieces.get(id)!.card);
    this.setCards({
      ...state,
      hand: state.hand.filter((card) => !card.resourceAbility && !deal.ids.includes(card.id)),
      discard: [...state.discard, ...landed],
      selected: [],
    });
  }
  deal.done();
}

/**
 * Pictures and where things are on screen: textures, anchors, outlines, hover, card poses on the table.
 */
import * as THREE from "three";
import { loadWithRetry } from "../picture-retry.js";
import type { ScreenBox } from "../dock-spot.js";
import { corners, HEIGHT } from "./parts.js";
import type { BattleTable } from "../table.js";

/**
 * Starts loading these pictures, a few at a time once the table has drawn, so a card that turns over later shows its
 * face at once rather than black while its picture downloads (the test site, 2026-11-24). Each lands in the same
 * texture a card asks for (`#texture`), so nothing loads twice.
 */
export function preload(this: BattleTable, urls: readonly string[]): void {
  const queue = urls.filter((url) => url && !this._textures.has(url));
  const step = () => {
    if (this._disposed) return;
    for (const url of queue.splice(0, 6)) this._texture(url);
    if (queue.length) window.setTimeout(step, 250);
  };
  window.setTimeout(step, 1200);
}

export function texture(this: BattleTable, url: string): THREE.Texture | null {
  if (!url) return null;
  let texture = this._textures.get(url);
  if (!texture) {
    const made = new THREE.Texture();
    made.colorSpace = THREE.SRGBColorSpace;
    made.anisotropy = Math.min(8, this._renderer.capabilities.getMaxAnisotropy());
    const show = (picture: HTMLImageElement | ImageBitmap) => {
      if (this._disposed) return;
      made.image = picture;
      // A bitmap comes decoded upside down already (`#bitmaps`); an <img> is turned over on the way to the GPU.
      made.flipY = !this._bitmaps;
      made.needsUpdate = true;
      this._requestFrame();
    };
    // A picture that fails is asked for again a little later, rather than leaving the card black all game.
    loadWithRetry(
      url,
      (attemptUrl, onError) =>
        this._bitmaps
          ? this._bitmaps.load(attemptUrl, show, undefined, onError)
          : this._images.load(attemptUrl, show, undefined, onError),
      () => !this._disposed,
    );
    this._textures.set(url, made);
    texture = made;
  }
  return texture;
}

export function cardOutline(this: BattleTable, id: string): string[] {
  const piece = this._pieces.get(id);
  if (!piece?.root.visible) return [];
  piece.root.updateMatrixWorld();
  return (piece.card.landscape ? this._landscapeOutline : this._outline).map(({ x, y }) => {
    this._scratch.set(x, y, 0.019).applyMatrix4(piece.root.matrixWorld).project(this._camera);
    return `${(((1 + this._scratch.x) * this._width) / 2).toFixed(1)} ${(((1 - this._scratch.y) * this._canvasHeight) / 2).toFixed(1)}`;
  });
}

/** The playmat's corners on screen (far left, far right, near right, near left): the campaign boxes page rolls its
 * own mat out onto exactly this spot before handing over to the table. */
export function matOutline(this: BattleTable): string[] {
  this._mat.updateMatrixWorld();
  return [
    [-0.5, 0.5],
    [0.5, 0.5],
    [0.5, -0.5],
    [-0.5, -0.5],
  ].map(([x, y]) => {
    this._scratch.set(x!, y!, 0).applyMatrix4(this._mat.matrixWorld).project(this._camera);
    return `${(((1 + this._scratch.x) * this._width) / 2).toFixed(1)} ${(((1 - this._scratch.y) * this._canvasHeight) / 2).toFixed(1)}`;
  });
}

/**
 * `extra`: cards the caller knows are held up in front (a revealed card being read). `except`: a card left out, for a
 * mark that sits on that card's own corner (its share of divided damage), so the card it belongs to never cuts it.
 */
export function foregroundCardClips(
  this: BattleTable,
  extra: readonly (string | null)[] = [],
  except: string | null = null,
): string[] {
  if (!this._state) return [];
  const ids = new Set(this._state.hand.map((card) => card.id));
  for (const id of extra) if (id) ids.add(id);
  if (this._flights.get(this._state.hero.id)?.kind === "flip") ids.add(this._state.hero.id);
  if (this._flights.get(this._state.villain.id)?.kind === "flip") ids.add(this._state.villain.id);
  if (this._revealing) ids.add(this._revealing);
  if (this._state.staged) ids.add(this._state.staged.id);
  // Anything raised off the table or moving over it sits in front of the labels, so it hides any it covers: a card
  // dealt or revealed from the encounter deck, a card in flight, an event at work, a card lifted by its ability.
  for (const [id, card] of this._encounters) if (!("boostFor" in card && card.boostFor)) ids.add(id);
  for (const [id, flight] of this._flights) if (flight.kind !== "tuck") ids.add(id);
  if (this._power) ids.add(this._power);
  // A table card lifted under the pointer rises over the plate of the card beside it (Melter rising over Vibro's
  // health and guard shield; Adam, 2026-11-28): the lifted card hides the part of that plate it covers.
  if (this._hovered) ids.add(this._hovered);
  if (this._interrupt) ids.add(this._interrupt.piece.card.id);
  for (const card of this._deckReveal) ids.add(card.id);
  if (this._state.discardOpen) for (const card of this._viewedPile(this._state)) ids.add(card.id);
  if (except) ids.delete(except);
  const clips: string[] = [];
  for (const id of ids) {
    const piece = this._pieces.get(id);
    if (!piece?.root.visible) continue;
    const outline = this.cardOutline(id);
    clips.push(`path(evenodd, "M0 0 H${this._width} V${this._canvasHeight} H0 Z M${outline.join(" L")} Z")`);
  }
  return clips;
}

export function anchor(this: BattleTable, root: THREE.Group, landscape = false) {
  root.updateMatrixWorld();
  this._scratch.copy(root.position).project(this._camera);
  const x = (0.5 + this._scratch.x / 2) * this._width;
  const y = (0.5 - this._scratch.y / 2) * this._canvasHeight;
  let bottom = y,
    top = y;
  let left = x,
    right = x;
  for (const [cx, cy] of corners) {
    this._scratch
      .set(landscape ? cy : cx, landscape ? cx : cy, 0.02)
      .applyMatrix4(root.matrixWorld)
      .project(this._camera);
    const cornerX = (0.5 + this._scratch.x / 2) * this._width;
    left = Math.min(left, cornerX);
    right = Math.max(right, cornerX);
    const cornerY = (0.5 - this._scratch.y / 2) * this._canvasHeight;
    top = Math.min(top, cornerY);
    bottom = Math.max(bottom, cornerY);
  }
  return { x, y, top, bottom, left, right, width: right - left };
}

export function setHovered(this: BattleTable, id: string | null): void {
  if (this._state?.menuCard) id = this._state.menuCard;
  if (this._hovered === id) return;
  const previous = this._hovered;
  this._hovered = id;
  this._layout();
  if (previous && !this._flights.has(previous) && !(this._press?.dragging && this._press.id === previous)) {
    const piece = this._pieces.get(previous);
    if (piece) {
      this._apply(piece, 1);
      piece.root.updateMatrixWorld();
    }
  }
  this._requestFrame();
}

export function resize(this: BattleTable): void {
  this._width = Math.max(1, this._viewport.clientWidth);
  this._height = Math.max(1, this._viewport.clientHeight);
  this._resizeCanvas();
  this._snapBoard = true;
  if (!this._state) this._defaultMat();
  this._layout();
  for (const [id, piece] of this._pieces) {
    if (!this._flights.has(id)) this._apply(piece, 1);
  }
  // Drawn now, in the same frame: resizing the canvas wipes it, and left for the next frame it showed blank for a
  // frame. The card panel folding or opening resizes it every frame for a quarter of a second, so the table flashed
  // as if the page were reloading (Adam, 2026-11-23: "seamless ... without having to reload the main screen").
  this._render();
  this._requestFrame();
}

/** Where a card will rest on screen once it gets there (its target pose), lying on the table. */
export function screenBox(this: BattleTable, id: string): ScreenBox | null {
  const piece = this._pieces.get(id);
  if (!piece) return null;
  const { position, scale, roll } = piece.target;
  const sideways = piece.card.landscape !== Math.abs(Math.sin(roll)) > 0.7;
  const halfX = (scale * (sideways ? HEIGHT : 1)) / 2;
  const halfZ = (scale * (sideways ? 1 : HEIGHT)) / 2;
  const corners = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => this._project(position.x + sx * halfX, position.y, position.z + sz * halfZ)),
  );
  return {
    left: Math.min(...corners.map((c) => c.x)),
    right: Math.max(...corners.map((c) => c.x)),
    top: Math.min(...corners.map((c) => c.y)),
    bottom: Math.max(...corners.map((c) => c.y)),
  };
}

/** Pose a card on the table, lifted while hovered or picked; returns where it rests, for fitting the table. */
export function tablePose(
  this: BattleTable,
  id: string,
  x: number,
  y: number,
  width: number,
  elevation: number,
  pitch: number,
): { center: THREE.Vector3; scale: number } {
  const center = this._point(x, y, elevation);
  const rest = { center, scale: this._point(x + width, y, elevation).x - center.x };
  const hovered = this._hovered === id;
  if ((hovered || this._state?.selected.includes(id)) && !this._flights.has(id)) {
    if (hovered) this._hoverRest = rest;
    this._pose(id, x, y - width * 0.09, width * 1.065, elevation + 0.35, pitch + 0.07);
  } else {
    this._pose(id, x, y, width, elevation, pitch);
  }
  return rest;
}

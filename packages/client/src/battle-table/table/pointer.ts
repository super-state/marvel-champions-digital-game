/**
 * Pointing at the table: which card is under the pointer, hover, press, drag and release.
 */
import { arrangeHand, moveInHand, rememberOrder, slotAt } from "../hand-order.js";
import type { BattleTable } from "../table.js";

/** `hovering`: only for showing what the pointer is over, so the card being paid for can be read too. */
export function hit(this: BattleTable, event: PointerEvent, hovering = false): string | null {
  const rect = this._renderer.domElement.getBoundingClientRect();
  this._ndc.set((2 * (event.clientX - rect.left)) / rect.width - 1, 1 - (2 * (event.clientY - rect.top)) / rect.height);
  this._ray.setFromCamera(this._ndc, this._camera);
  let nearest = Infinity;
  let id: string | null = null;
  // A card drawn on top of the rest (#render) is what the pointer is over, even where another is nearer in depth.
  let front: { id: string; distance: number } | null = null;
  let underZoom: { id: string; distance: number } | null = null;
  const handIds = new Set(this._state?.hand.map((card) => card.id));
  for (const piece of this._pieces.values()) {
    if (this._state?.defending && !this._state.targets.includes(piece.card.id)) continue;
    // While paying, only the resources can be picked; the card being paid for can still be pointed at to read it
    // (Adam, 2026-11-23: "what does that card do?").
    if (
      this._state?.paymentSources &&
      !this._state.paymentSources.includes(piece.card.id) &&
      !(hovering && piece.card.id === this._state.staged?.id)
    )
      continue;
    if (this._state?.discardOpen && !this._viewedPile(this._state).some((card) => card.id === piece.card.id)) continue;
    const [hit] = this._ray.intersectObjects(piece.card.reverseArt ? [piece.face, piece.back] : [piece.face], false);
    if (hit && piece.card.id !== this._zoom?.id && handIds.has(piece.card.id))
      if (!underZoom || hit.distance < underZoom.distance) underZoom = { id: piece.card.id, distance: hit.distance };
    if (hit && hit.distance < nearest) {
      nearest = hit.distance;
      id = piece.card.id;
    }
    if (hit && this._frontPick.has(piece.card.id) && (!front || hit.distance < front.distance))
      front = { id: piece.card.id, distance: hit.distance };
  }
  if (front) id = front.id;
  // Over the hand, the full-size card gives way to the hand card under the pointer, so the hand can be swept.
  if (id && id === this._zoom?.id && underZoom && event.clientY - rect.top - this._extension > this._zoom.handTop)
    return underZoom.id;
  // The bottom edge rises away from the pointer. Keep its resting footprint active until the user leaves it.
  const footprint = this._hoverFootprint;
  if (
    !id &&
    footprint &&
    Math.abs(event.clientX - rect.left - footprint.x) < footprint.width / 2 &&
    Math.abs(event.clientY - rect.top - this._extension - footprint.y) < footprint.width * 0.72
  )
    return this._hovered;
  return id;
}

export function notifyHover(this: BattleTable, id: string | null): void {
  this._renderer.domElement.style.cursor = id ? "var(--cursor-hand)" : "var(--cursor-arrow)";
  // The table sometimes marks a card hovered by itself (the card whose menu is open), so the handler is told about
  // every change from what it last heard, not from what the table shows.
  if (this._hovered !== id) this.setHovered(id);
  if (this._reported === id) return;
  this._reported = id;
  this._handlers.onHover(id);
}

export function move(this: BattleTable, event: PointerEvent): void {
  if (this._discardDeal) return;
  const press = this._press;
  if (!press) {
    if (event.pointerType !== "touch") {
      const rect = this._renderer.domElement.getBoundingClientRect();
      this._pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top - this._extension };
      this._notifyHover(this._hit(event, true));
      if (this._hovered && this._state?.hand.some((card) => card.id === this._hovered)) this._requestFrame();
    }
    return;
  }
  if (
    event.pointerId !== press.pointer ||
    this._state?.staged ||
    !this._state?.hand.some((card) => card.id === press.id)
  )
    return;
  if (!press.dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 9) return;
  const piece = this._pieces.get(press.id);
  if (!piece) return;
  press.dragging = true;
  const rect = this._renderer.domElement.getBoundingClientRect();
  // Any card can be dragged along the hand to file it in a new slot, even one that can't be played now; only a
  // playable one goes up towards the table (and an unplayable one held above the hand stays at the hand's top).
  const over = this._overPlayArea(event);
  const slot = over || !this._handSlots ? null : slotAt(event.clientX - rect.left, this._handSlots);
  if (slot !== this._dropSlot) {
    this._dropSlot = slot;
    this._layout();
  }
  const canPlay = piece.card.playable !== false || !!this._state?.paymentSources;
  const y = event.clientY - rect.top - this._extension;
  const top = this._handTop.resting;
  piece.root.position.copy(this._point(event.clientX - rect.left, canPlay ? y : Math.max(y, top), 1.9));
  piece.root.rotation.set(this._camera.rotation.x, 0, 0);
  this._renderer.domElement.style.cursor = "var(--cursor-held)";
  this._requestFrame();
}

/**
 * Over the table rather than the hand: a hand card let go here is played, not filed in a new slot. The table ends
 * at two thirds of the way down, or at the top of the hand where the hand stands higher (a phone, a raised hand).
 */
export function overPlayArea(this: BattleTable, event: PointerEvent): boolean {
  const rect = this._renderer.domElement.getBoundingClientRect();
  const edge = Math.min(this._height * 0.68, this._handTop.resting - 12);
  return (
    event.clientX >= rect.left &&
    event.clientX <= rect.right &&
    event.clientY >= rect.top &&
    event.clientY < rect.top + this._extension + edge
  );
}

export function down(this: BattleTable, event: PointerEvent): void {
  // A touch has no hover, so don't let an old mouse position aim the hand tilt.
  if (event.pointerType === "touch") this._pointer = null;
  if (event.button !== 0 || !event.isPrimary || this._press || this._discardDeal) return;
  const id = this._hit(event);
  if (!id) {
    if (this._state?.discardOpen) this._handlers.onDismissDiscard();
    return;
  }
  this._notifyHover(id);
  this._press = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
  this._renderer.domElement.setPointerCapture(event.pointerId);
}

export function up(this: BattleTable, event: PointerEvent): void {
  const press = this._press;
  if (!press || press.pointer !== event.pointerId) return;
  const playArea = this._overPlayArea(event);
  const activate = press.dragging
    ? playArea
    : Math.hypot(event.clientX - press.x, event.clientY - press.y) < 9 || this._hit(event) === press.id;
  // Let go along the hand: the card stays in the slot the hand opened for it.
  const state = this._state;
  if (press.dragging && !playArea && this._dropSlot !== null && state?.hand.some((card) => card.id === press.id)) {
    const others = state.hand.filter((card) => card.id !== state.staged?.id);
    const shown = moveInHand(others, press.id, this._dropSlot);
    // Cards not shown in the hand row (one being paid for) keep their places around it.
    const hand = arrangeHand(
      state.hand,
      shown.map((card) => card.id),
    );
    this._handOrder = rememberOrder(
      this._handOrder.filter((id) => id !== press.id),
      hand.map((card) => card.id),
    );
    this._state = { ...state, hand };
  }
  this._abort(event);
  if (activate) this._handlers.onPick(press.id);
  if (event.pointerType === "touch") this._notifyHover(null);
}

export function abort(this: BattleTable, event: PointerEvent): void {
  if (this._press?.pointer !== event.pointerId) return;
  this._press = null;
  this._dropSlot = null;
  const canvas = this._renderer.domElement;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  canvas.style.cursor = this._hovered ? "var(--cursor-hand)" : "var(--cursor-arrow)";
  this._layout();
  this._requestFrame();
}

export function loseContext(this: BattleTable, event: Event): void {
  event.preventDefault();
  this._contextLost = true;
  cancelAnimationFrame(this._frame);
  this._frame = 0;
  this._finishDiscards();
  for (const vapour of this._vapours.splice(0)) this._releaseVapour(vapour);
}

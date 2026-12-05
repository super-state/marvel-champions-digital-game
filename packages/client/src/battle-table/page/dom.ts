/**
 * The page's own elements, looked up once, and the small helpers to find and make them.
 */
import { BattleModel } from "../model.js";

export type Snapshot = ReturnType<BattleModel["snapshot"]>;
export type Beat = Snapshot["beats"][number];
export type Choice = NonNullable<Snapshot["choice"]>;
export type Payment = NonNullable<Snapshot["payment"]>;

export function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing battle element ${id}`);
  return node as T;
}

export function make<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const stage = element("stage");
const orderLayer = element("order-badges");
export const boardLabels = element("board-labels");
export const labelClips = [boardLabels];
export const anchors = element("anchors");
export const rail = element("rail");
export const boardViewport = element("board-viewport");
export const gameOver = element<HTMLDialogElement>("game-over");
export const gameOverUndo = element<HTMLButtonElement>("game-over-undo");
export const tryAgain = element<HTMLButtonElement>("try-again");
export const preview = element<HTMLImageElement>("preview");
export const decision = element("decision");
export const choiceShade = element("choice-shade");
export const focusBlur = element("focus-blur");
export const defenseShade = document.querySelector<SVGSVGElement>("#defense-shade")!;
export const abilityGlow = document.querySelector<SVGSVGElement>("#ability-glow")!;
export const askingGlow = document.querySelector<SVGSVGElement>("#asking-glow")!;
export const askingOutlines = askingGlow.querySelector<SVGGElement>("#asking-outlines")!;
export const abilityOutlines = document.querySelector<SVGGElement>("#ability-outlines")!;
export const defenderCutouts = document.querySelector<SVGGElement>("#defender-cutouts")!;
export const plateCutouts = document.querySelector<SVGGElement>("#plate-cutouts")!;
export const reticle = element("attack-reticle");
export const pendingMark = element("pending-mark");
export const instruction = element("instruction");
export const restart = element<HTMLButtonElement>("reset");
export const gameMenu = element<HTMLDialogElement>("menu");
export const menuButton = element<HTMLButtonElement>("menu-button");
export const pile = element<HTMLButtonElement>("discard-label");
export const discardFan = element("discard-fan");
export const pileCount = element("discard-count");
export const encounterPile = element<HTMLButtonElement>("encounter-discard");
export const encounterLabel = element("encounter-label");
export const deckLabel = element("deck-label");
export const deckCount = element("deck-count");
export const dock = element("dock");
export const dockTitle = element("dock-title");
/** Whose move it is, at a glance: your shield in blue, the enemy's mask in red, at the start of the turn bar. */
export const turnMark = element("turn-mark");
export const dockEyebrow = element("dock-eyebrow");
export const dockOptions = element("dock-options");
export const dockFeed = element("dock-feed");
export const dockMeter = element("dock-meter");
export const dockNeed = element("dock-need");
export const dockPrimary = element<HTMLButtonElement>("dock-primary");
export const dockSecondary = element<HTMLButtonElement>("dock-secondary");
/** A third, quieter answer, for the rare question that has one ("Not this phase" on a reaction asked again). */
export const dockTertiary = element<HTMLButtonElement>("dock-tertiary");
export const dockActions = dock.querySelector<HTMLElement>(".dock-actions")!;
export const arena = document.querySelector<HTMLElement>(".arena")!;
export const playfield = document.querySelector<HTMLElement>(".playfield")!;
/** Wider screens: Undo and End Turn keep the bottom corners, and the bar floats up only to say something. */
export const turnCorner = element("turn-corner");
export const railTurn = element("rail-turn");
export const undoCorner = element("undo-corner");
export const endTurnButton = element<HTMLButtonElement>("end-turn");
export const railToggle = element<HTMLButtonElement>("rail-toggle");
export const hoverPicture = element<HTMLImageElement>("hover-card");
export const hoverPeek = element("hover-peek");
export const previewFlip = element<HTMLButtonElement>("preview-flip");
export const hoverNotes = element("hover-notes");
export const previewNotes = element("preview-notes");
export const pinnedCard = element("pinned-card");
export const pinnedPicture = pinnedCard.querySelector("img")!;
export const roundLabel = element("round-label");
export const undoButton = element<HTMLButtonElement>("undo");
export const turnStatus = element("turn-status");
export const readReveal = element<HTMLButtonElement>("read-reveal");
export const revealHint = element("reveal-hint");

export type ResourceSource = Payment["sources"][number];
// The badges sit in the innermost of the clips, inside the layer that keeps them above the question's shade: a clip
// path makes a stacking context of its own, which would sink them under the shade if it were outside.
export const orderHost = orderLayer.appendChild(make("div", "label-clip"));
export const orderClips = [orderHost];
// The card lifted under the pointer wears its badge on its own raised corner: that badge sits in a second stack of
// clips, cut out by everything in front but the lifted card itself (Adam, 2026-11-28: hovering a character while
// dividing damage hid half its count).
export const liftedHost = orderLayer.appendChild(make("div", "label-clip"));
export const liftedClips = [liftedHost];

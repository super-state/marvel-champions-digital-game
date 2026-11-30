/**
 * Where the turn corner, the card panel, the end-turn and undo buttons and the dock sit on wider screens.
 */
import { besideSpot, dockSpot } from "../dock-spot.js";
import { pictureOf } from "../picture-retry.js";
import {
  arena,
  boardViewport,
  dock,
  dockActions,
  dockPrimary,
  element,
  hoverNotes,
  hoverPeek,
  hoverPicture,
  pinnedCard,
  pinnedPicture,
  playfield,
  railToggle,
  railTurn,
  readReveal,
  reducedMotion,
  stage,
  turnCorner,
  undoButton,
  undoCorner,
} from "./dom.js";
import { displayedHand, menuCard, roomy, state } from "./state.js";
import { revealFocus } from "./reveal-steps.js";
import { hoveredCard, paintStatusNotes, peekingOtherSide, sideToShow } from "./reading.js";
import { table } from "./deal.js";
import { cards } from "./game-view.js";

/** The card pinned at the table's side with a right-click (`pinCard`). */
export let pinnedId: string | null = null;
// While a revealed card waits to be read, the see-through Continue layer lies over the whole page, so the bar's own
// Continue under it never gets a real hover. Light it whenever the pointer is over where it shows.
export function mirrorRevealHover(event?: PointerEvent) {
  const box = dockPrimary.getBoundingClientRect();
  const over =
    !!event &&
    !readReveal.hidden &&
    event.clientX >= box.left &&
    event.clientX <= box.right &&
    event.clientY >= box.top &&
    event.clientY <= box.bottom;
  dockPrimary.toggleAttribute("data-hover", over);
}

/**
 * The table sinks the hand on a wider screen. A narrow table (a tablet held upright beside the card panel) has no
 * width to spare beside the corners, so its hand stands whole above them instead of sinking.
 */
let handOverCorner = false;
export function layoutHand() {
  handOverCorner = roomy.matches && boardViewport.clientWidth < 720;
  const sunk = roomy.matches && !handOverCorner;
  if (handOverCorner) table?.setBottomReserve(turnCorner.offsetHeight + 16);
  table?.setHandLayout({ sunk });
  placeDock();
}

/**
 * End Turn spans the foot of the card panel while the panel is open on a wider screen, and keeps the table's
 * bottom-right corner while it is folded (Adam, 2026-11-23). On a phone the bar carries it, as before.
 */
let endTurnMove = 0;
export function placeEndTurn(sliding = false) {
  const button = element<HTMLButtonElement>("end-turn");
  const home = roomy.matches && !arena.hasAttribute("data-collapsed") ? railTurn : turnCorner;
  const move = ++endTurnMove;
  if (button.parentElement === home) {
    button.style.opacity = "";
    return;
  }
  if (!sliding || reducedMotion()) {
    button.style.transition = button.style.opacity = "";
    home.append(button);
    return;
  }
  // While the card panel slides, End Turn is hidden: moved at once, it rode the widening table and flickered left
  // then right (Adam, 2026-11-23). Once the panel has settled it moves to its new place and fades quickly in.
  button.style.transition = "none";
  button.style.opacity = "0";
  // When the panel's slide has ended (a backstop timer in case the transition never reports, a hidden tab say).
  let settled = false;
  const show = () => {
    arena.removeEventListener("transitionend", ended);
    if (settled || move !== endTurnMove) return;
    settled = true;
    home.append(button);
    void button.offsetWidth;
    button.style.transition = "opacity 140ms ease-out";
    button.style.opacity = "1";
    window.setTimeout(() => {
      if (move === endTurnMove) button.style.transition = button.style.opacity = "";
    }, 160);
  };
  const ended = (event: TransitionEvent) => {
    if (event.target === arena && event.propertyName === "grid-template-columns") show();
  };
  arena.addEventListener("transitionend", ended);
  window.setTimeout(show, RAIL_SLIDE_MS * 3);
}

/** Undo has the bottom-left corner on a wider screen, opposite End Turn; on a phone it sits in the bar. */
export function placeUndo() {
  const home = roomy.matches ? undoCorner : dockActions;
  if (undoButton.parentElement !== home) home.prepend(undoButton);
}

// The card panel folds away completely; a card being read then floats over the table's edge instead.
export const RAIL_KEY = "battle-sidebar-collapsed";
/** How long the card panel takes to slide open or shut (`.arena`'s grid transition in battle.css). */
const RAIL_SLIDE_MS = 240;
export function paintRailToggle() {
  const collapsed = arena.hasAttribute("data-collapsed");
  const left = arena.dataset.rail === "left";
  railToggle.textContent = collapsed
    ? left
      ? "Card panel \u203a"
      : "\u2039 Card panel"
    : left
      ? "\u2039 Hide panel"
      : "Hide panel \u203a";
  railToggle.setAttribute("aria-expanded", String(!collapsed));
  railToggle.setAttribute("aria-label", collapsed ? "Show card panel" : "Hide card panel");
}
export function setRailCollapsed(collapsed: boolean, remember = true) {
  arena.toggleAttribute("data-collapsed", collapsed);
  paintRailToggle();
  if (remember)
    try {
      localStorage.setItem(RAIL_KEY, collapsed ? "1" : "0");
    } catch {
      // Private windows may refuse storage: the choice just lasts this visit.
    }
  placeEndTurn(remember);
  layoutHand();
}

/**
 * A folded card panel floats the card whose menu is open over the table's edge on a touch screen (no hover). A
 * hovered card shows beside itself instead (`placeHoverCard`), or full size in place if it is in the hand.
 */
export function paintReading() {
  // Only without a mouse: with one, the card being pointed at already shows beside itself or grows in the hand.
  arena.toggleAttribute("data-reading", !!menuCard && !hoveredCard && touchOnly.matches);
}
const touchOnly = matchMedia("(hover: none)");

/**
 * With the card panel folded, a hovered table card shows full size right beside it (`besideSpot`), following it on
 * every frame the table draws. A hand card needs none: the table grows it where it stands.
 */
/**
 * Right-click a card to pin it full size at the table's side (the card panel's side), to compare others against as
 * they are hovered. Right-clicking it again, its close button or Escape unpins it; another card replaces it.
 */
export function pinCard(id: string | null) {
  const card = id
    ? (cards().find((item) => item.id === id) ?? (state.payment?.subject.id === id ? state.payment.subject : undefined))
    : undefined;
  if (!card?.art || id === pinnedId) {
    pinnedId = null;
    pinnedCard.hidden = true;
    placeHoverCard();
    return;
  }
  pinnedId = card.id;
  pinnedPicture.src = card.art;
  pinnedPicture.alt = card.name;
  pinnedCard.toggleAttribute("data-landscape", !!card.landscape);
  pinnedCard.hidden = false;
  if (!reducedMotion()) pinnedCard.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 140, easing: "ease-out" });
  placeHoverCard();
}

/** The card is in the hand as the table shows it, a payment's stand-in for a resource ability included. */
export function inHand(id: string) {
  return displayedHand.some((card) => card.id === id) || !!state?.hand.some((card) => card.id === id);
}

export function placeHoverCard() {
  const preview = hoveredCard ? previewSpot(hoveredCard) : null;
  if (!preview) {
    hoverPicture.hidden = true;
    hoverNotes.hidden = true;
    hoverPeek.hidden = true;
    return;
  }
  const { card, size, spot } = preview;
  const peeking = peekingOtherSide && card.id === state.hero.id && !!card.reverseArt;
  const art = sideToShow(card, peeking);
  // A short fade as it appears or moves on to another card, so it never snaps in from nowhere.
  const shown = pictureOf(hoverPicture.getAttribute("src") ?? "");
  const fresh = hoverPicture.hidden || shown !== art;
  if (shown !== art) hoverPicture.src = art;
  hoverPeek.hidden = !peeking;
  if (peeking) {
    hoverPeek.style.left = `${Math.round(spot.left + size.width / 2)}px`;
    hoverPeek.style.top = `${Math.round(spot.top)}px`;
  }
  hoverPicture.alt = card.name;
  if (fresh && !reducedMotion())
    hoverPicture.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120, easing: "ease-out" });
  hoverPicture.style.width = `${Math.round(size.width)}px`;
  hoverPicture.style.height = `${Math.round(size.height)}px`;
  hoverPicture.style.left = `${Math.round(spot.left)}px`;
  hoverPicture.style.top = `${Math.round(spot.top)}px`;
  hoverPicture.hidden = false;
  if (paintStatusNotes(hoverNotes, card)) {
    hoverNotes.style.width = `${Math.round(Math.max(size.width, 240))}px`;
    hoverNotes.style.left = `${Math.round(spot.left)}px`;
    hoverNotes.style.top = `${Math.round(spot.top + size.height + 8)}px`;
  }
}

/**
 * Where a table card's full-size picture shows while it is hovered (the card panel folded), and on which side of the
 * card: `besideSpot`, clear of a pinned card. The card's own menu opens on the other side, so neither moves the other.
 */
export function previewSpot(id: string) {
  const folded = roomy.matches && arena.hasAttribute("data-collapsed");
  // The villain guard keeps out of reach, pointed at while picking whom to attack: its big picture would cover the
  // guard minion's "Guard" call-out, which is what the player needs to see (`showGuardHint`).
  if (state.choice?.guard?.blocked.includes(id)) return null;
  // A searched card is already full size in the search panel: no second picture.
  if (state.choice?.searched?.some((each) => each.id === id)) return null;
  const card = folded && !inHand(id) ? cards().find((item) => item.id === id) : undefined;
  const point = card?.art && table ? table.anchors().find((anchor) => anchor.id === id) : undefined;
  if (!card || !point) return null;
  const field = playfield.getBoundingClientRect();
  const view = stage.getBoundingClientRect();
  const dx = view.left - field.left;
  const dy = view.top - field.top;
  // Half the table's height for an upright card; a scheme lies on its side at the same long edge.
  const long = Math.min(field.height * 0.5, 440);
  const size = card.landscape ? { width: long, height: long / 1.4 } : { width: long / 1.4, height: long };
  // Clear of a pinned card, so the two can be read side by side.
  const pinned = pinnedCard.hidden ? 0 : pinnedCard.offsetWidth + 28;
  const pinnedLeft = arena.dataset.rail === "left";
  // A card attached to an enemy shows on the left, beside its tab, and is placed by its host, which holds still: the
  // tab itself slides out while hovered and would carry the picture with it (Adam, 2026-11-22).
  const host = card.attachedTo && state.enemyCards.some((c) => c.id === id) ? card.attachedTo : null;
  const hostPoint = host ? table!.anchors().find((anchor) => anchor.id === host) : undefined;
  const box = hostPoint ?? point;
  const around = { left: dx + box.left, right: dx + box.right, top: dy + box.top, bottom: dy + box.bottom };
  if (hostPoint) {
    const tabs = state.enemyCards.filter((c) => c.attachedTo === host).length;
    around.left -= hostPoint.width * (0.18 * tabs + 0.1);
  }
  const spot = besideSpot(
    around,
    size,
    { left: pinnedLeft ? pinned : 0, width: field.width - pinned, height: field.height },
    hostPoint ? "left" : "right",
    turnBarBox(field),
  );
  return { card, size, spot, side: spot.left >= around.right ? ("right" as const) : ("left" as const) };
}

/** The turn bar's box in the playfield's pixels while it shows (its buttons are what a big picture must not cover). */
function turnBarBox(field: DOMRect) {
  if (dock.hidden || (roomy.matches && dock.hasAttribute("data-idle"))) return [];
  const bar = dock.getBoundingClientRect();
  if (!bar.width || !bar.height) return [];
  // Its top raised by the notes that hang under the picture (hit points, counters), so they keep clear of it too.
  const notes = 56;
  return [
    {
      left: bar.left - field.left,
      right: bar.right - field.left,
      top: bar.top - field.top - notes,
      bottom: bar.bottom - field.top,
    },
  ];
}

/**
 * Float the bar where `dockSpot` says, on every frame the table draws (so it follows the hand as it rises to be paid
 * from) and whenever the bar changes size. Folding away it keeps its spot, so it fades out where it was.
 */
export function placeDock() {
  // The search panel sits in the middle of the table, placed by its own style.
  if (!roomy.matches || !table || dock.hasAttribute("data-search")) {
    for (const property of ["top", "left", "bottom", "translate"]) dock.style.removeProperty(property);
    return;
  }
  if (dock.hasAttribute("data-idle")) return;
  const field = playfield.getBoundingClientRect();
  const view = stage.getBoundingClientRect();
  const spot = dockSpot({
    field: { width: field.width, height: field.height },
    stage: { left: view.left - field.left, top: view.top - field.top, width: view.width },
    // Layout sizes, not the bounding box: the bar turning over to a new question must not shake it.
    bar: { width: dock.offsetWidth, height: dock.offsetHeight },
    handTop: table.handTop.resting,
    // A revealed card stands full size right above the bar: the bar keeps a little air below it.
    below: revealFocus ? table.anchors().find((anchor) => anchor.id === revealFocus)?.bottom : undefined,
  });
  dock.style.left = `${Math.round(spot.left)}px`;
  dock.style.top = `${Math.round(spot.top)}px`;
  dock.style.bottom = "auto";
  dock.style.translate = "none";
}

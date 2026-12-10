/**
 * Reading cards: hover and the big preview, a card's notes, its other side, the discard piles opened.
 */
import { sfx } from "../sound.js";
import { icon, type IconName } from "../icons.js";
import { isTraitMarker, readTraitMarker } from "../trait-marker.js";
import type { BattleCard } from "../model.js";
import { pictureOf } from "../picture-retry.js";
import {
  discardFan,
  element,
  encounterPile,
  make,
  pile,
  preview,
  previewFlip,
  previewNotes,
  rail,
  reducedMotion,
} from "./dom.js";
import {
  assignDiscardOpen,
  discardOpen,
  flying,
  heldEncounter,
  labels,
  menuCard,
  overMenu,
  panelFlippedFor,
  readingCard,
  setPanelFlippedFor,
  staged,
  state,
  viewedPile,
} from "./state.js";
import { presenting } from "./present.js";
import { placeLabels } from "./place-labels.js";
import { inHand, paintReading, placeHoverCard } from "./layout.js";
import { discarding } from "./picking.js";
import { cards } from "./game-view.js";
import { dropCrisisHint, dropGuardHint, hpPill, showCrisisHint, showGuardHint, threatPill } from "./nameplates.js";
import { render } from "./render.js";

/** What each status card does, in the Rules Reference's terms (v1.8: Tough, Stunned, Confused). */
const STATUS_NOTES: Record<string, { title: string; text: string }> = {
  tough: { title: "Tough", text: "The next time this character would take damage, discard Tough instead: no damage." },
  stunned: { title: "Stunned", text: "The next time this character would attack, discard Stunned instead: no attack." },
  confused: {
    title: "Confused",
    text: "The next time this character would thwart or scheme, discard Confused instead: it doesn't happen.",
  },
};

/** Stat changes a card wears as markers (`statModifiers` in the model): "+1 ATK", not a counter. */
const STAT_MARKERS = new Set(["THW", "ATK", "DEF", "SCH", "REC", "HP"]);
/** Markers the preview's numbers leave out: damage is in the health shown, a tucked card is under it. */
const UNSHOWN_MARKERS = new Set(["damage", "tucked"]);

/**
 * A card's numbers as they stand on the table now, for its preview: the health and threat its plate shows (read off
 * the plate, so the preview never runs ahead of a count still ticking up), and its counters and stat changes (a
 * player's report, 2026-11-26: the preview showed only the printed card, never the threat on the scheme). Only for a
 * card in play: a card in the hand or a pile has nothing on it.
 */
function liveFacts(card: Partial<BattleCard> & { id?: string }): HTMLElement[] {
  if (!card.id || !onTable(card.id) || inHand(card.id)) return [];
  const facts: HTMLElement[] = [];
  const plate = labels.get(card.id);
  const hp =
    plate?.dataset.hp !== undefined
      ? Number(plate.dataset.hp)
      : card.id === state.hero.id
        ? state.heroHp
        : card.id === state.villain.id
          ? state.villainHp
          : card.hp;
  if (hp !== undefined) facts.push(hpPill(hp));
  if (card.threat !== null && card.threat !== undefined) {
    const shown = plate?.querySelector<HTMLElement>(".scheme-threat")?.dataset.count;
    facts.push(
      threatPill(
        shown !== undefined ? Number(shown) : card.threat,
        card.threatTarget ?? null,
        card.threatLock,
        card.schemeOwner,
      ),
    );
  }
  for (const { name, count } of card.markers ?? []) {
    if (!count || STATUS_NOTES[name] || UNSHOWN_MARKERS.has(name)) continue;
    const pill = make("span", "stat-pill");
    if (isTraitMarker(name)) {
      // A gained trait (Rocket Boots' Aerial): what it is and how long it lasts.
      pill.dataset.kind = "trait";
      pill.append(make("b", "", `+ ${readTraitMarker(name)!.trait}`));
      const span = readTraitMarker(name)!.span;
      if (span) pill.append(` this ${span}`);
    } else if (STAT_MARKERS.has(name)) {
      pill.dataset.kind = "modifier";
      pill.append(make("b", "", `${count > 0 ? "+" : "−"}${Math.abs(count)}`), ` ${name}`);
    } else {
      pill.dataset.kind = name === "threat" || name === "acceleration" ? name : "counter";
      if (name === "threat" || name === "acceleration") pill.append(icon(name));
      pill.append(make("b", "", String(count)), name === "threat" ? " threat" : ` ${name}`);
    }
    facts.push(pill);
  }
  return facts;
}

/**
 * Under a card's picture: its live numbers (`liveFacts`), then a note for each status it has, saying what that
 * status does (Adam, 2026-11-23).
 */
export function paintStatusNotes(box: HTMLElement, card: (Partial<BattleCard> & { id?: string }) | null) {
  const notes = (card?.markers ?? []).filter((m) => m.count > 0 && STATUS_NOTES[m.name]);
  const facts = card ? liveFacts(card) : [];
  const row = facts.length ? make("div", "live-facts") : null;
  row?.append(...facts);
  box.replaceChildren(
    ...(row ? [row] : []),
    ...notes.map(({ name }) => {
      const note = make("div", "status-note");
      const text = make("span", "");
      text.append(make("b", "", STATUS_NOTES[name]!.title), ` · ${STATUS_NOTES[name]!.text}`);
      note.append(icon(name as IconName), text);
      return note;
    }),
  );
  box.hidden = !notes.length && !row;
  return !box.hidden;
}
export let viewingEncounterDiscard = false;

// ── Reading cards ─────────────────────────────────────────────────────────────────────────────────────────────────
export let hoveredCard: string | null = null;
/** The card the table (or a nameplate) says the pointer is on, and whether the pointer is in the open card menu. */
let pointedCard: string | null = null;
export function hoverCard(id: string | null) {
  // A soft tick as the pointer comes onto a new card, one for the hand and one for the table (Adam, 2026-11-24).
  if (id && id !== pointedCard) sfx.play(inHand(id) ? "hover-hand" : "hover-table");
  if (id !== pointedCard) {
    if (id && state.choice?.guard?.blocked.includes(id)) showGuardHint(id, true);
    else dropGuardHint();
    // The main scheme locked by a crisis icon: the side scheme doing it is stamped "Crisis" while it is pointed at.
    if (id && state.enemyCards.some((card) => card.id === id && card.crisisFrom?.length)) showCrisisHint(id, true);
    else dropCrisisHint();
  }
  pointedCard = id;
  showHovered();
}
/**
 * The card being read: the one pointed at, or the card whose menu is open while the pointer is in that menu, so
 * moving from Peter Parker onto his Flip button keeps his picture up until the pointer leaves both.
 */
let hoverGrace = 0;
export function showHovered() {
  const next = pointedCard ?? (overMenu && menuCard ? menuCard : null);
  clearTimeout(hoverGrace);
  // Crossing the gap between a card and its open menu lets go only after a moment, so the picture doesn't blink.
  if (!next && menuCard && hoveredCard === menuCard) {
    hoverGrace = window.setTimeout(() => {
      hoveredCard = null;
      paintReading();
      placeHoverCard();
      if (!readingCard) inspect(null);
    }, 220);
    return;
  }
  hoveredCard = next;
  paintReading();
  placeHoverCard();
  if (!readingCard) inspect(hoveredCard);
}

/**
 * Open the card reader wide over the table's edge for a landscape card (a scheme), or close it back to the sidebar.
 * Both ways it slides: the reader's width eases, and the card inside it grows or settles back with it.
 */
let readerSlide: Animation | null = null;
export function setWidePreview(wide: boolean) {
  const reader = element("reader");
  const opening = wide && !rail.hasAttribute("data-wide-preview");
  const closing = !wide && rail.hasAttribute("data-wide-preview") && !readerSlide?.id;
  if (!opening && !closing) {
    // Hovering back onto a scheme while the reader is closing: open it again from where it is.
    if (wide && readerSlide?.id === "closing") {
      readerSlide.cancel();
      readerSlide = null;
    }
    return;
  }
  const from = reader.getBoundingClientRect().width;
  readerSlide?.cancel();
  readerSlide = null;
  if (opening) {
    rail.setAttribute("data-wide-preview", "");
    if (reducedMotion()) return;
    const to = reader.getBoundingClientRect().width;
    readerSlide = reader.animate([{ width: `${from}px` }, { width: `${to}px` }], {
      duration: 240,
      easing: "cubic-bezier(.2,.8,.3,1)",
    });
    readerSlide.onfinish = () => (readerSlide = null);
    return;
  }
  if (reducedMotion()) {
    rail.removeAttribute("data-wide-preview");
    return;
  }
  const to = rail.getBoundingClientRect().width;
  const slide = reader.animate([{ width: `${from}px` }, { width: `${to}px` }], {
    duration: 200,
    easing: "cubic-bezier(.4,0,.6,1)",
    // Held at the narrow width until the reader is back in the sidebar, so it never flicks wide for a frame.
    fill: "forwards",
  });
  slide.id = "closing";
  readerSlide = slide;
  slide.onfinish = () => {
    rail.removeAttribute("data-wide-preview");
    slide.cancel();
    readerSlide = null;
  };
}

export function showPreview(card: Pick<BattleCard, "art" | "name" | "landscape">, expand: boolean) {
  setWidePreview(expand && card.landscape);
  if (pictureOf(preview.getAttribute("src") ?? "") !== card.art) preview.src = card.art;
  preview.alt = card.name;
  preview.hidden = false;
}

// ── The identity card's other side ─────────────────────────────────────────────────────────────────────────────────
// Before flipping, the player can read the side they would flip to (hand size, recover, abilities): hovering "Change to
// …" in the hero's menu shows it in place of the side up, and "Other side" in the card panel turns the picture over at
// any time (player report #215, Adam's pick, 2026-11-26). Both show the printed card, never a summary of it.
/** The pointer (or focus) is on the hero's "Change to …" button: the pictures show the side it would flip to. */
export let peekingOtherSide = false;
/** The card the card panel shows. */
export let inspectedId: string | null = null;
/** The picture to show for `card`: its other side while that is asked for, else the side up. */
export function sideToShow(card: { id: string; art: string; reverseArt?: string | null }, flipped: boolean): string {
  return flipped && card.reverseArt ? card.reverseArt : card.art;
}
export function peekOtherSide(on: boolean) {
  if (peekingOtherSide === on) return;
  peekingOtherSide = on;
  placeHoverCard();
  inspect(inspectedId ?? state.hero.id);
}

export function inspect(id: string | null) {
  if (discarding) return;
  const card = cards().find((item) => item.id === id) ?? state.payment?.subject;
  if (card?.art) {
    if (card.id !== inspectedId) setPanelFlippedFor(null);
    inspectedId = card.id;
    // The identity's other form, or the other face of a two-sided card in play (Norman Osborn / Green Goblin, player
    // report #319): the panel turns it over on "Other side", the 3D card stays as it lies.
    const reverse =
      ("reverseArt" in card ? card.reverseArt : null) || ("otherSideArt" in card ? card.otherSideArt : null) || null;
    const flipped = !!reverse && (panelFlippedFor === card.id || (peekingOtherSide && card.id === state.hero.id));
    previewFlip.hidden = !reverse;
    if (reverse) {
      previewFlip.replaceChildren(icon("flip"), make("span", "", flipped ? "This side" : "Other side"));
      previewFlip.setAttribute("aria-pressed", String(flipped));
      previewFlip.title = flipped ? "Show the side that's up" : "Show the other side of this card";
    }
    showPreview(
      { ...card, art: sideToShow({ ...card, reverseArt: reverse }, flipped) },
      card.id === hoveredCard || card.id === heldEncounter,
    );
    // The notes follow the picture: the panel keeps showing the last card read after the pointer leaves it.
    paintStatusNotes(previewNotes, "markers" in card ? card : null);
  } else if (!heldEncounter) setWidePreview(false);
}

export function setDiscardOpen(open: boolean, encounter = viewingEncounterDiscard) {
  if (
    presenting ||
    (discardOpen === open && viewingEncounterDiscard === encounter) ||
    (open && (flying || discarding || state.payment || !(encounter ? state.encounterDiscard : state.discard).length))
  )
    return;
  const restoreFocus = discardFan.contains(document.activeElement);
  viewingEncounterDiscard = encounter;
  assignDiscardOpen(open);
  render();
  inspect(viewedPile().at(-1)?.id ?? null);
  if (!open && restoreFocus) (encounter ? encounterPile : pile).focus({ preventScroll: true });
}

export function onTable(id: string | null) {
  return (
    !!id &&
    [state.hero, state.villain, ...state.enemyCards, ...state.inPlay, ...state.hand].some(
      (card) => card.id === id && card.id !== staged?.id,
    )
  );
}
export const formFlash = element("form-flash");
export const formHint = element("form-hint");

export function clearFormHint() {
  for (const node of [formFlash, formHint]) {
    node.getAnimations().forEach((a) => a.cancel());
    node.hidden = true;
  }
}

export let hintCardId = "";
export function showPlayHint(id: string, message: string, showMask = false) {
  hintCardId = id;
  formHint.querySelector("span")!.textContent = message;
  formHint.querySelector("svg")!.style.display = showMask ? "" : "none";
  clearFormHint();
  formFlash.hidden = formHint.hidden = false;
  placeLabels();
  const reduced = reducedMotion();
  formFlash.animate([{ opacity: 0.48 }, { opacity: 0 }], { duration: reduced ? 150 : 520 }).onfinish = () => {
    formFlash.hidden = true;
  };
  const rise = reduced ? "none" : "translateY(-18px)";
  formHint.animate(
    [
      { opacity: 1, transform: "none" },
      { opacity: 1, transform: rise, offset: 0.75 },
      { opacity: 0, transform: rise },
    ],
    { duration: 1500, easing: "ease-out" },
  ).onfinish = () => {
    formHint.hidden = true;
  };
}

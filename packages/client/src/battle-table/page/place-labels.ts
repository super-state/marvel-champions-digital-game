/**
 * Where everything over the table sits each frame: labels, badges, the aim line, the spotlight, plates.
 */
import { cardPlaces } from "../pick-order.js";
import { indirectShares } from "../indirect-split.js";
import { icon } from "../icons.js";
import { spreadPlates, type Obstacle, type Plate, type PlateShift } from "../plate-spread.js";
import type { Spot } from "../spotlight.js";
import { BattleTable } from "../table.js";
import {
  abilityGlow,
  abilityOutlines,
  anchors,
  askingGlow,
  askingOutlines,
  boardLabels,
  boardViewport,
  choiceShade,
  decision,
  deckLabel,
  defenderCutouts,
  defenseShade,
  dock,
  encounterLabel,
  encounterPile,
  focusBlur,
  labelClips,
  liftedClips,
  liftedHost,
  make,
  orderClips,
  orderHost,
  pendingMark,
  pile,
  plateCutouts,
  reducedMotion,
  reticle,
  revealHint,
  stage,
} from "./dom.js";
import {
  aimTarget,
  boostTags,
  choicePicks,
  discardOpen,
  displayedHand,
  dockFocus,
  heldEncounter,
  labels,
  menuCard,
  model,
  readingCard,
  setAimTarget,
  state,
} from "./state.js";
import { revealFocus, rowFocus } from "./reveal-steps.js";
import { formFlash, formHint, hintCardId, onTable, viewingEncounterDiscard } from "./reading.js";
import { previewSpot } from "./layout.js";
import { table } from "./deal.js";
import { orderBadge, updateOutlines, updatePlateCutouts } from "./nameplates.js";
import { boostBursts, dropBoostBurst, floats, placeBoostBurst } from "./present-effects.js";
import { shelfUp } from "./shelf.js";

/** What the table is darkened around right now (`spotlight.ts`). */
export let spot: Spot | null = null;
let markKey = "";

/** The attack target fades off once its attack is over. */
export function clearAim() {
  if (!aimTarget && reticle.hidden) return;
  setAimTarget(null);
  if (reticle.hidden || reducedMotion()) {
    reticle.hidden = true;
    return;
  }
  const fade = reticle.animate([{ opacity: 1 }, { opacity: 0, transform: "scale(0.7)" }], {
    duration: 220,
    easing: "ease-in",
    fill: "forwards",
  });
  fade.onfinish = () => {
    if (!aimTarget) reticle.hidden = true;
    fade.cancel();
  };
}

/** The attack target flies from the attacker onto its target. */
export function aimFrom(from: { x: number; y: number } | undefined, to: { x: number; y: number } | undefined) {
  if (!from || !to || reducedMotion()) return;
  reticle.animate(
    [
      { transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(1.45)`, opacity: 0.25 },
      { transform: "translate(0,0) scale(1)", opacity: 1 },
    ],
    { duration: 380, easing: "cubic-bezier(.2,.7,.2,1)" },
  );
}

/** Darken the table around the cards that matter now, or (null) lift the shade. */
/** `fade`: the darkening comes in slowly instead of at once, if the table isn't darkened already. */
export function setSpot(next: Spot | null, { fade = false } = {}) {
  const was = spot;
  spot = next?.cutouts.length ? next : null;
  // Set before the shade shows, so its fade plays from the start; kept while it stays up, so it never cuts short.
  if (!was) for (const layer of [defenseShade, abilityGlow]) layer.classList.toggle("fade-in", fade && !!spot);
  defenseShade.toggleAttribute("hidden", !spot);
  if (!spot?.plates) {
    plateCutouts.replaceChildren();
    for (const label of labels.values()) label.removeAttribute("data-lit");
  }
  abilityGlow.toggleAttribute("hidden", !spot?.glow.length);
  const mark = spot?.mark ?? null;
  pendingMark.hidden = !mark;
  const key = mark ? `${mark.kind}|${mark.amount}` : "";
  if (mark && key !== markKey) {
    pendingMark.dataset.kind = mark.kind;
    pendingMark.replaceChildren(
      icon(mark.kind),
      make("b", "", `${mark.kind === "threat" ? "+" : mark.kind === "thwart" ? "−" : ""}${mark.amount}`),
    );
  }
  markKey = key;
}

export function tagBoost(id: string) {
  if (boostTags.has(id)) return;
  const tag = make("span", "boost-tag");
  tag.append(icon("boost"), make("span", "", "Boost"));
  boardLabels.append(tag);
  boostTags.set(id, tag);
}

export function untagBoost(id: string) {
  boostTags.get(id)?.remove();
  boostTags.delete(id);
}

/**
 * An ordered question (Masters of Mayhem's "Order the enemies"): each picked card on the table wears its place, 1 going
 * first, on its top-left corner, above the shade the question draws over the table. They go as soon as the picks do.
 */
const orderBadges = new Map<string, HTMLElement>();
function setClips(stack: HTMLElement[], clips: readonly string[]) {
  if (stack.length < clips.length) {
    // Wrapping moves the layer, and a moved element loses the focus: a card's own button kept by the keys or a pad
    // (RB up to the hero lifts it, which adds a clip) would drop it and the ring would fall back to the hand.
    const focused = document.activeElement;
    const keep = focused instanceof HTMLElement && stack[stack.length - 1]!.contains(focused) ? focused : null;
    while (stack.length < clips.length) {
      const inner = stack[stack.length - 1]!;
      const outer = make("div", "label-clip");
      inner.before(outer);
      outer.append(inner);
      stack.push(outer);
    }
    if (keep && document.activeElement !== keep) keep.focus({ preventScroll: true });
  }
  stack.forEach((layer, i) => {
    layer.style.clipPath = clips[i] ?? "";
  });
}
function placeOrderBadges(projected: ReturnType<BattleTable["anchors"]>, clips: readonly string[]) {
  // The discard pile's fan covers the table: its cards wear no numbers.
  // Dividing indirect damage, each character wears the damage placed on it instead (`indirect-split.ts`).
  const damage = !!state.choice?.indirect;
  const order = discardOpen
    ? new Map<string, number>()
    : damage
      ? indirectShares(state.choice, choicePicks)
      : cardPlaces(state.choice, choicePicks);
  // Cut out under the cards held in front (the hand, a card being read), as the plates are (`placeLabels`).
  setClips(orderClips, clips);
  const lifted = table?.liftedCard ?? null;
  if (lifted && order.has(lifted))
    setClips(liftedClips, table!.foregroundCardClips([readingCard, heldEncounter, revealFocus], lifted));
  for (const [id, badge] of orderBadges)
    if (!order.has(id)) {
      badge.remove();
      orderBadges.delete(id);
    }
  for (const [id, place] of order) {
    const card = projected.find((p) => p.id === id);
    let badge = orderBadges.get(id);
    if (!card) {
      badge?.remove();
      orderBadges.delete(id);
      continue;
    }
    if (!badge) {
      badge = orderBadge(place);
      badge.dataset.card = id;
      orderBadges.set(id, badge);
    }
    const host = id === lifted ? liftedHost : orderHost;
    if (badge.parentElement !== host) host.append(badge);
    badge.textContent = String(place);
    badge.toggleAttribute("data-damage", damage && !state.choice?.indirect?.threat);
    badge.style.setProperty("--size", `${Math.round(Math.min(44, Math.max(24, card.width * 0.26)))}px`);
    badge.style.transform = `translate(${Math.round(card.left)}px,${Math.round(card.top)}px)`;
  }
}

/**
 * A spend's picks and the resource each pays, for the table to tint the card in that colour with the printed symbol on
 * it (`TableCards.spendMarks`), matching the lit symbol in the bar (Adam, 2026-11-26).
 */
export function spendMarks(): Record<string, string> | undefined {
  // A payment for typed resources (All Tied Up's Action): each picked card wears the symbol it pays.
  if (state.payment?.paidBy) return { ...state.payment.paidBy };
  const choice = state.choice;
  const meter = choice?.spending ? model.spendMeter([...choicePicks]) : null;
  if (!choice || !meter) return undefined;
  const marks: Record<string, string> = {};
  for (const [optionId, types] of meter.paidBy) {
    const cardId = choice.options.find((option) => option.id === optionId)?.cardId;
    const type = types.find((each) => each !== "any");
    if (cardId && type) marks[cardId] = type;
  }
  return marks;
}

export function syncBoostTags() {
  for (const id of [...boostTags.keys()]) if (!state.facedownBoosts.some((boost) => boost.id === id)) untagBoost(id);
  for (const boost of state.facedownBoosts) tagBoost(boost.id);
}

export function centerDecisionInViewport() {
  const height = boardViewport.clientHeight;
  decision.style.setProperty("--decision-viewport-center", `${boardViewport.scrollTop + height / 2}px`);
  decision.style.setProperty("--decision-viewport-height", `${height}px`);
}

export function placeLabels() {
  if (!table) return;
  // While the table brings its pieces in from the campaign shelf, their counts and health wait to show with them.
  anchors.toggleAttribute("data-entering", table.entering);
  // Intersect the cutouts so even overlapping hand cards hide the label beneath them.
  const clips = table.foregroundCardClips([readingCard, heldEncounter, revealFocus]);
  setClips(labelClips, clips);
  const discard = table.discardAnchor();
  const deck = table.deckAnchor();
  const encounter = table.encounterAnchor();
  const projected = table.anchors();
  // An encounter pile's count is wider than the pile on a small screen: where it would reach over a card on its left
  // (a minion at the end of its row), it steps right, still under its pile and never past the screen's edge (found on
  // a phone against Ultron, 2026-11-24).
  const piled = new Set([...state.encounterDiscard, ...state.discard].map((card) => card.id));
  const clearOfCards = (x: number, top: number, node: HTMLElement) => {
    const half = node.offsetWidth / 2;
    const bottom = top + (node.offsetHeight || 22);
    let at = x;
    for (const card of projected) {
      if (piled.has(card.id) || card.x >= x || card.bottom <= top || card.top >= bottom) continue;
      if (card.right + 2 > at - half) at = card.right + 2 + half;
    }
    return Math.min(at, stage.clientWidth - half - 2);
  };
  const encounterAt = { x: clearOfCards(encounter.x, encounter.bottom + 4, encounterLabel), top: encounter.bottom + 4 };
  encounterLabel.style.transform = `translate(${Math.round(encounterAt.x)}px,${Math.round(encounterAt.top)}px)`;
  deckLabel.style.transform = `translate(${Math.round(deck.x)}px,${Math.round(deck.bottom + 5)}px)`;
  const encounterDiscard = table.encounterDiscardAnchor();
  const encounterDiscardAt =
    discardOpen && viewingEncounterDiscard
      ? null
      : {
          x: clearOfCards(encounterDiscard.x, encounterDiscard.bottom + 4, encounterPile),
          top: encounterDiscard.bottom + 4,
        };
  encounterPile.style.transform = encounterDiscardAt
    ? `translate(${Math.round(encounterDiscardAt.x)}px,${Math.round(encounterDiscardAt.top)}px)`
    : "";
  pile.style.transform =
    discardOpen && !viewingEncounterDiscard
      ? ""
      : `translate(${Math.round(discard.x)}px,${Math.round(discard.bottom + 5)}px)`;
  if (!formHint.hidden || !formFlash.hidden) {
    const hero = projected.find((point) => point.id === hintCardId);
    if (hero) {
      formHint.style.left = hero.x + "px";
      formHint.style.top = hero.y + "px";
      formFlash.style.clipPath = `polygon(${table
        .cardOutline(hero.id)
        .map((point) =>
          point
            .split(" ")
            .map((n) => n + "px")
            .join(" "),
        )
        .join(",")})`;
    }
  }
  if (aimTarget) {
    const target = projected.find((p) => p.id === aimTarget);
    if (target) {
      reticle.style.left = target.x + "px";
      reticle.style.top = target.y + "px";
      reticle.style.width = Math.min(100, Math.max(34, target.width * 0.65)) + "px";
    }
  }
  // The card asking a dock-only question gets its violet rim while the table blurs around it.
  const asking = !spot && dockFocus?.keep && onTable(dockFocus.keep) ? dockFocus.keep : null;
  askingGlow.toggleAttribute("hidden", !asking);
  updateOutlines(askingOutlines, asking ? [asking] : []);
  if (spot) {
    updateOutlines(
      abilityOutlines,
      spot.glow.map((item) => item.id),
      spot.glow.map((item) => item.tone),
    );
    updateOutlines(defenderCutouts, spot.cutouts);
    const marked = spot.mark ? projected.find((p) => p.id === spot!.mark!.id) : undefined;
    if (marked) {
      pendingMark.style.left = marked.x + "px";
      pendingMark.style.top = marked.top + "px";
    }
  }
  // A boost label rides along with its card while the card is held up; it goes when the card leaves.
  for (const [id, burst] of boostBursts) {
    const card = projected.find((p) => p.id === id.replace(/#ability$/, ""));
    if (card) placeBoostBurst(burst.node, card);
    else dropBoostBurst(id);
  }
  placeOrderBadges(projected, clips);
  // Klaw's attacks deal him two boost cards, fanned beside him: one tag, on the outermost card, counts them
  // ("Boost ×2"), rather than a tag per card drawn over each other.
  const boostsBy = new Map<string, string[]>();
  for (const boost of state.facedownBoosts) {
    if (!boostTags.has(boost.id) || !projected.some((p) => p.id === boost.id)) continue;
    boostsBy.set(boost.enemy, [...(boostsBy.get(boost.enemy) ?? []), boost.id]);
  }
  for (const [id, tag] of boostTags) {
    const card = projected.find((p) => p.id === id);
    const stack = [...boostsBy.values()].find((ids) => ids.includes(id)) ?? [];
    tag.hidden = !card || stack[stack.length - 1] !== id;
    tag.lastElementChild!.textContent = stack.length > 1 ? `Boost ×${stack.length}` : "Boost";
    // The tag sits on the part of the card showing past its enemy's edge.
    if (card)
      tag.style.transform = `translate(${Math.round(card.right - card.width * 0.32)}px,${Math.round(card.y)}px)`;
  }
  if (!focusBlur.hidden && rowFocus.length) {
    // Everything but the cards in the row, cut out along their outlines. A mask, not a clip path: the cards overlap
    // as they come off the deck, and an even-odd path would blur where two of them cross.
    const { width, height } = focusBlur.getBoundingClientRect();
    const holes = rowFocus
      .map((id) => table!.cardOutline(id))
      .filter((outline) => outline.length)
      .map((outline) => `<polygon points='${outline.join(" ")}'/>`)
      .join("");
    const w = Math.round(width);
    const h = Math.round(height);
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'><mask id='m'><rect width='${w}' height='${h}' fill='white'/><g fill='black'>${holes}</g></mask><rect width='${w}' height='${h}' mask='url(%23m)'/></svg>`;
    focusBlur.style.clipPath = "";
    focusBlur.style.maskImage = focusBlur.style.webkitMaskImage = `url("data:image/svg+xml,${svg}")`;
    focusBlur.style.maskSize = focusBlur.style.webkitMaskSize = "100% 100%";
  } else if (!focusBlur.hidden && !revealFocus && dockFocus?.also.length) {
    // The card asking and the cards its options would change, each with its plate (the threat or health being
    // decided on), cut out of the blur. A mask, as for a row: the holes may overlap.
    const box = focusBlur.getBoundingClientRect();
    const sharp = [dockFocus.keep, ...dockFocus.also].filter((id): id is string => !!id);
    const holes = sharp.flatMap((id) => {
      const outline = table!.cardOutline(id);
      const shapes = outline.length ? [`<polygon points='${outline.join(" ")}'/>`] : [];
      const plate = labels.get(id);
      if (plate?.isConnected && plate.childElementCount) {
        const r = plate.getBoundingClientRect();
        const pad = 4;
        shapes.push(
          `<rect x='${Math.round(r.left - box.left - pad)}' y='${Math.round(r.top - box.top - pad)}' width='${Math.round(r.width + pad * 2)}' height='${Math.round(r.height + pad * 2)}' rx='12'/>`,
        );
      }
      return shapes;
    });
    const w = Math.round(box.width);
    const h = Math.round(box.height);
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'><mask id='m'><rect width='${w}' height='${h}' fill='white'/><g fill='black'>${holes.join("")}</g></mask><rect width='${w}' height='${h}' mask='url(%23m)'/></svg>`;
    focusBlur.style.clipPath = "";
    focusBlur.style.maskImage = focusBlur.style.webkitMaskImage = `url("data:image/svg+xml,${svg}")`;
    focusBlur.style.maskSize = focusBlur.style.webkitMaskSize = "100% 100%";
  } else if (!focusBlur.hidden && (revealFocus || dockFocus)) {
    const sharp = revealFocus ?? dockFocus?.keep ?? null;
    // Everything but the revealed card (or the card asking the dock's question), cut out along its outline.
    const outline = sharp ? table.cardOutline(sharp) : [];
    const { width, height } = focusBlur.getBoundingClientRect();
    focusBlur.style.maskImage = focusBlur.style.webkitMaskImage = "";
    focusBlur.style.clipPath = outline.length
      ? `path(evenodd, "M0 0 H${Math.round(width)} V${Math.round(height)} H0 Z M${outline.join(" L")} Z")`
      : "";
  } else if (!focusBlur.hidden) {
    focusBlur.style.clipPath = "";
    // Fades out above the hand with no edge to see, measured from where the hand rests, so hovering moves nothing.
    const edge = table.paymentEdge;
    const mask = `linear-gradient(to bottom, #000 ${Math.round(edge - 30)}px, transparent ${Math.round(edge + 90)}px)`;
    focusBlur.style.maskImage = focusBlur.style.webkitMaskImage = mask;
    // Fades in only once the dealt cards have landed in the hand; then it stays, whatever the hand does. While the
    // table is still behind the campaign shelf or bringing its pieces in from it, it waits for the last one to land
    // (Adam, 2026-11-24: the blur came up while cards were still being placed).
    if (shelfUp || table.entering) delete focusBlur.dataset.ready;
    else if (table.handSettled) focusBlur.dataset.ready = "";
  }
  // The mulligan question waits for the dealt cards to land too.
  dock.toggleAttribute(
    "data-waiting",
    !focusBlur.hidden && !revealFocus && !dockFocus && !rowFocus.length && !("ready" in focusBlur.dataset),
  );
  if (heldEncounter && !choiceShade.hidden) {
    const card = projected.find((p) => p.id === heldEncounter);
    if (card)
      choiceShade.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${card.left}px ${card.top}px, ${card.right}px ${card.top}px, ${card.right}px ${card.bottom}px, ${card.left}px ${card.bottom}px, ${card.left}px ${card.top}px)`;
  }
  if (readingCard) {
    const card = projected.find((p) => p.id === readingCard);
    if (card) {
      revealHint.style.left = card.x + "px";
      revealHint.style.top = card.bottom + 6 + "px";
    }
  }
  if (menuCard) {
    const hero = projected.find((p) => p.id === menuCard);
    if (hero) {
      // With the card's picture showing beside it, the menu opens over the card toward the other side, so the picture
      // stays where it is and never covers the buttons.
      const side = previewSpot(menuCard)?.side;
      decision.dataset.align = side === "right" ? "end" : side === "left" ? "start" : "";
      decision.style.setProperty(
        "--hero-x",
        (side === "right" ? hero.right : side === "left" ? hero.left : hero.x) + "px",
      );
      decision.style.setProperty("--hero-y", hero.y - (hero.bottom - hero.y) * 0.74 + "px");
    }
  }
  for (const float of floats) {
    const anchor = projected.find((p) => p.id === float.dataset.card);
    if (anchor) {
      float.style.left = anchor.x + "px";
      float.style.top = anchor.y + "px";
    }
  }
  const handIds = new Set(displayedHand.map((card) => card.id));
  const hand = projected.filter((point) => handIds.has(point.id)).sort((a, b) => a.x - b.x);
  const width = hand.reduce(
    (gap, point, index) => (index ? Math.min(gap, point.x - hand[index - 1]!.x - 4) : gap),
    142,
  );
  const placed: { anchor: (typeof projected)[number]; node: HTMLButtonElement; handCard: boolean }[] = [];
  for (const anchor of projected) {
    const node = labels.get(anchor.id);
    if (!node) continue;
    const handCard = !discardOpen && handIds.has(anchor.id);
    const labelWidth = discardOpen
      ? anchor.width * 0.82
      : handCard
        ? Math.max(32, width)
        : anchor.id === state.hero.id || anchor.id === state.villain.id
          ? Math.max(200, anchor.width * 1.3)
          : Math.max(104, anchor.width * 1.25);
    node.style.setProperty("--card-width", `${labelWidth}px`);
    placed.push({ anchor, node, handCard });
  }
  // The piles' counts take part too. The encounter piles' stand at the end of the minions' row and ease aside under
  // their pile (never further right than the screen's edge allows); the player's stay put and the plates beside make way.
  const piles: PileCount[] = [
    {
      node: encounterLabel,
      at: encounterAt,
      left: encounter.left,
      right: Math.min(encounter.right, stage.clientWidth - encounterLabel.offsetWidth / 2 - 2),
    },
    ...(encounterDiscardAt
      ? [
          {
            node: encounterPile,
            at: encounterDiscardAt,
            left: encounterDiscard.left,
            right: Math.min(encounterDiscard.right, stage.clientWidth - encounterPile.offsetWidth / 2 - 2),
          },
        ]
      : []),
    { node: deckLabel, at: { x: deck.x, top: deck.bottom + 5 }, pinned: true },
    { node: pile, at: { x: discard.x, top: discard.bottom + 5 }, pinned: true },
  ];
  plateShifts = discardOpen ? new Map() : spreadTablePlates(placed, projected, piles);
  for (const { node, at } of piles) {
    const shift = plateShifts.get(node.id);
    if (shift) node.style.transform = `translate(${Math.round(at.x + shift.dx)}px,${Math.round(at.top + shift.dy)}px)`;
  }
  for (const { anchor, node, handCard } of placed) {
    // A hand card wears its chip (Spend, Swap, Discard) low on its face; other cards' plates sit under them, eased
    // clear of their neighbours where the cards stand closer than the plates are wide (`plate-spread.ts`).
    const shift = plateShifts.get(anchor.id);
    const x = anchor.x + (shift?.dx ?? 0);
    const y = handCard ? anchor.bottom - 44 : anchor.bottom + PLATE_DROP + (shift?.dy ?? 0);
    node.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
  }
  if (spot) updatePlateCutouts(spot.plates ?? [], projected);
}

/** Where each plate under a card on the table moved to keep clear of its neighbours (`placeLabels`). */
export let plateShifts = new Map<string, PlateShift>();
/** How far below its card a plate hangs. */
export const PLATE_DROP = 5;

/** A pile's count, under the pile: between `left` and `right` if it may ease aside, `pinned` if it stays put. */
interface PileCount {
  node: HTMLElement;
  at: { x: number; top: number };
  left?: number;
  right?: number;
  pinned?: boolean;
}

/**
 * The plates under the cards on the table that would overlap, and how far each moves to stand clear. Reads every
 * plate's size before any is moved, so the page is laid out once.
 */
function spreadTablePlates(
  placed: readonly { anchor: ReturnType<BattleTable["anchors"]>[number]; node: HTMLButtonElement; handCard: boolean }[],
  projected: ReturnType<BattleTable["anchors"]>,
  piles: readonly PileCount[],
) {
  const handIds = new Set(placed.filter((one) => one.handCard).map((one) => one.anchor.id));
  const plates: Plate[] = placed.flatMap(({ anchor, node, handCard }) => {
    if (handCard || node.parentElement !== boardLabels || !node.childElementCount || node.hasAttribute("data-tucked"))
      return [];
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    if (!width || !height) return [];
    return [
      {
        id: anchor.id,
        x: anchor.x,
        top: anchor.bottom + PLATE_DROP,
        width,
        height,
        cardLeft: anchor.left,
        cardRight: anchor.right,
      },
    ];
  });
  for (const { node, at, left = at.x, right = at.x, pinned = false } of piles) {
    const width = node.offsetWidth;
    const height = node.offsetHeight;
    if (width && height)
      plates.push({ id: node.id, ...at, width, height, cardLeft: left, cardRight: right, keepsLine: true, pinned });
  }
  if (plates.length < 2) return new Map<string, PlateShift>();
  // What a plate stepping off its row must not land on: the other cards on the table and the encounter piles.
  const box = ({ left, right, top, bottom }: Obstacle): Obstacle => ({ left, right, top, bottom });
  const obstacles: Obstacle[] = [
    ...projected.filter((card) => !handIds.has(card.id)).map((card) => ({ ...box(card), id: card.id })),
    box(table!.encounterAnchor()),
    ...(state.encounterDiscard.length ? [box(table!.encounterDiscardAnchor())] : []),
  ];
  return spreadPlates(plates, obstacles, stage.clientWidth);
}

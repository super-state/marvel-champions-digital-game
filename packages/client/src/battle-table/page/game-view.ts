/**
 * The game as the table draws it: the cards to lay out, names and resource symbols.
 */
import { icon, RESOURCE_ICON } from "../icons.js";
import { DRONE_NAME } from "../model.js";
import { make, type ResourceSource } from "./dom.js";
import { beatsToCome, displayedHand, droneIds, staged, state } from "./state.js";

export function resourcePieceId(source: ResourceSource) {
  if (source.kind === "handCard") return source.cardId;
  const onBoard = state.inPlay.some((card) => card.id === source.cardId && card.showAsFullCard);
  const options = state.payment?.sources.filter((option) => option.cardId === source.cardId);
  return onBoard && options?.length === 1 ? source.cardId : `ability:${source.id}`;
}

export function encounterDiscards() {
  return state.encounterPiles?.flatMap((pile) => pile.discard) ?? state.encounterDiscard;
}

export function cards() {
  return [
    state.hero,
    state.villain,
    ...state.enemyCards,
    ...displayedHand,
    ...state.inPlay,
    ...state.discard,
    ...encounterDiscards(),
    // Last: a card on its way to the hand (Black Cat's pick-up) is named before it gets there.
    ...state.hand,
    // An event paid for and waiting on the mat for its target is in no zone, but is read like any card when pointed
    // at (Adam, 2026-11-28: "I should still be able to hover and get a preview of the card in mid flight").
    ...(staged ? [staged] : []),
    // Cards a question found in a deck or discard pile: named, and read when pointed at in the bar.
    ...(state.choice?.searched?.map((found) => found.card) ?? []),
  ];
}

/**
 * The threat a scheme shows as it arrives mid-move: the snapshot holds its threat once the whole move is done, so a
 * scheme revealed with threat still to come (Drone Factory's starting 4, then 1 per Drone) would land with all of it
 * and the chips the beats add would already be there (Adam, 2026-11-25: 7 chips at once while it said +4, then +3).
 * It shows what it had before the first threat beat still to come for it.
 */
export function threatOnArrival<T extends { id: string; threat: number | null }>(card: T): T {
  if (card.threat === null) return card;
  const first = beatsToCome.find((beat) => beat.threat?.scheme === card.id)?.threat;
  return first ? { ...card, threat: Math.max(0, first.to - first.delta) } : card;
}

export function nameOf(id: string | null | undefined): string {
  if (!id) return "";
  if (droneIds.has(id)) return DRONE_NAME;
  return (cards().find((card) => card.id === id) ?? (staged?.id === id ? staged : undefined))?.name ?? "";
}

export function resourceText(icons: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const type of icons) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts].map(([type, n]) => `${n} ${type}`).join(" + ");
}

export function resourcePips(icons: readonly string[]): HTMLElement {
  const pips = make("span", "pips");
  for (const type of icons) {
    const pip = make("span", "pip");
    pip.dataset.resource = type;
    pip.append(icon(RESOURCE_ICON[type] ?? "wild"));
    pips.append(pip);
  }
  return pips;
}

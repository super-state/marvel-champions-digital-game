/**
 * A trait a character has gained for now (Rocket Boots' Aerial "until the end of the phase", Cosmic Flight's Aerial
 * while it is in play) is worn on the card as a marker, like a status or a stat change, so it lands on the card when
 * gained and lifts off when it ends (playtest 2026-11-29: Iron Man went Aerial and nothing on his card said so).
 *
 * The marker's name carries the trait and how long it lasts: `trait:Aerial`, `trait:Aerial:phase`. No three.js here:
 * the model, the token kit and the dock all read it.
 */

/** How long a gained trait lasts, when it ends at a timing point the player can see coming. */
export type TraitSpan = "phase" | "round" | "turn";

const PREFIX = "trait:";

/** "AERIAL" to "Aerial", "S.H.I.E.L.D." left as printed. */
export function traitTitle(trait: string): string {
  return /[a-z.]/.test(trait) ? trait : trait.charAt(0) + trait.slice(1).toLowerCase();
}

/** The marker a gained trait is worn as: `trait:Aerial`, or `trait:Aerial:phase` while it lasts until a phase ends. */
export function traitMarker(trait: string, span?: TraitSpan): string {
  return `${PREFIX}${traitTitle(trait)}${span ? `:${span}` : ""}`;
}

export function isTraitMarker(name: string): boolean {
  return name.startsWith(PREFIX);
}

/** A trait marker's trait and span, or null for any other marker. */
export function readTraitMarker(name: string): { trait: string; span: TraitSpan | null } | null {
  if (!isTraitMarker(name)) return null;
  const [trait = "", span] = name.slice(PREFIX.length).split(":");
  return { trait, span: span === "phase" || span === "round" || span === "turn" ? span : null };
}

/** "Aerial until the end of the phase", "Aerial": what the marker means, in words. */
export function traitMarkerWords(name: string): string {
  const read = readTraitMarker(name);
  if (!read) return name;
  return read.span ? `${read.trait} until the end of the ${read.span}` : read.trait;
}

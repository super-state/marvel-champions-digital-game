/**
 * A card shown big for reading on a controller: holding LT brings up the focused card at most of the table's height,
 * its live numbers and statuses under it (Four, 2026-12-04, playing on a ROG Xbox Ally: LT should "bring up the hover
 * on a card"). The mouse's hover picture (`placeHoverCard`) only shows with the card panel folded, and a hand card only
 * grows where it stands; on a 7-inch screen neither is big enough to read the card's text. This one shows on any
 * screen, for any card the focus is on (the hand, the table, a card offered in the bar, a card whose actions are
 * open), and follows the focus while LT stays held. The controller decides when (`pad/controller.ts` paintZoom).
 */
import { pictureOf, retryFailedPictures } from "../picture-retry.js";
import { make, reducedMotion, stage } from "./dom.js";
import { cards } from "./game-view.js";
import { state } from "./state.js";
import { paintStatusNotes } from "./reading.js";

const zoom = make("figure", "pad-zoom");
zoom.id = "pad-zoom";
zoom.setAttribute("aria-hidden", "true");
zoom.hidden = true;
const picture = make("img", "");
picture.alt = "";
picture.draggable = false;
const notes = make("div", "status-notes pad-zoom-notes");
zoom.append(picture, notes);
document.body.append(zoom);
retryFailedPictures(picture);

/** Space kept round the card, and between it and the controller's strip and sheet. */
const GAP = 14;
/** A card's height over its width. */
const RATIO = 1.4;

let zoomedId: string | null = null;
let drawn = "";

/** The card shown big now, or null. */
export function zoomedCard(): string | null {
  return zoomedId;
}

/** Show `id` big for reading, or put it away with null. Called each frame while LT is held, so it is cheap if unchanged. */
export function zoomCard(id: string | null): void {
  const card = id
    ? (cards().find((item) => item.id === id) ?? (state.payment?.subject.id === id ? state.payment.subject : undefined))
    : undefined;
  if (!card?.art) {
    zoomedId = null;
    drawn = "";
    zoom.hidden = true;
    document.documentElement.removeAttribute("data-pad-zoom");
    return;
  }
  const fresh = zoomedId !== card.id || zoom.hidden;
  zoomedId = card.id;
  if (pictureOf(picture.getAttribute("src") ?? "") !== card.art) picture.src = card.art;
  picture.alt = card.name;
  zoom.toggleAttribute("data-landscape", !!card.landscape);
  const hasNotes = paintStatusNotes(notes, card);
  document.documentElement.setAttribute("data-pad-zoom", "");
  zoom.hidden = false;
  place(!!card.landscape, hasNotes);
  if (fresh && !reducedMotion())
    zoom.animate(
      [
        { opacity: 0, scale: 0.94 },
        { opacity: 1, scale: 1 },
      ],
      { duration: 130, easing: "ease-out" },
    );
}

/**
 * The biggest the card fits in the table's area, below the controller's strip of buttons and right of the LT sheet
 * (both stay readable), its notes under it.
 */
function place(landscape: boolean, hasNotes: boolean): void {
  const area = stage.getBoundingClientRect();
  const legend = visibleRect(".pad-legend");
  const sheet = visibleRect(".pad-sheet");
  const left = Math.max(area.left + GAP, sheet ? sheet.right + GAP : -Infinity);
  const right = area.right - GAP;
  const top = Math.max(
    area.top + GAP,
    legend && legend.bottom < area.top + area.height / 3 ? legend.bottom + GAP : -Infinity,
  );
  const bottom = area.bottom - GAP;
  const width = right - left;
  notes.style.width = `${Math.round(Math.min(width, 420))}px`;
  const notesHeight = hasNotes ? notes.offsetHeight + 8 : 0;
  const height = bottom - top - notesHeight;
  if (width <= 0 || height <= 0) return;
  const size = landscape
    ? { w: Math.min(width, height * RATIO), h: Math.min(width, height * RATIO) / RATIO }
    : { w: Math.min(height / RATIO, width), h: Math.min(height / RATIO, width) * RATIO };
  const x = left + (width - size.w) / 2;
  const y = top + (height - size.h) / 2;
  const key = `${Math.round(x)}|${Math.round(y)}|${Math.round(size.w)}|${notesHeight}`;
  if (key === drawn) return;
  drawn = key;
  zoom.style.left = `${Math.round(x)}px`;
  zoom.style.top = `${Math.round(y)}px`;
  zoom.style.width = `${Math.round(size.w)}px`;
  picture.style.height = `${Math.round(size.h)}px`;
}

function visibleRect(selector: string): DOMRect | null {
  const node = document.querySelector<HTMLElement>(selector);
  if (!node || node.hidden || !node.offsetParent) return null;
  const rect = node.getBoundingClientRect();
  return rect.width && rect.height ? rect : null;
}

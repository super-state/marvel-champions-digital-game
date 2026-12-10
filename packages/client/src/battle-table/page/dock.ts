/**
 * The turn dock (the bar at the foot of the table): its buttons, card choices, the feed and toasts.
 */
import type { PlainQuestion } from "../question-check.js";
import { padActive } from "../pad/controller.js";
import { icon, type IconName } from "../icons.js";
import { SPEND_GLYPH } from "../table.js";
import {
  type Choice,
  dock,
  dockEyebrow,
  dockFeed,
  dockMeter,
  dockNeed,
  dockOptions,
  dockPrimary,
  dockSecondary,
  dockTertiary,
  dockTitle,
  element,
  endTurnButton,
  instruction,
  make,
  type Payment,
  railTurn,
  reducedMotion,
  turnCorner,
  turnMark,
  undoButton,
  undoCorner,
} from "./dom.js";
import { feed, lastQuestion, roomy, searchPick, setFeed, setLastQuestion } from "./state.js";
import { revealFocus } from "./reveal-steps.js";
import { presenting } from "./present.js";
import { hoverCard } from "./reading.js";
import { placeDock } from "./layout.js";
import { table } from "./deal.js";
import { cancel, discarding, pay } from "./picking.js";
import { orderBadge } from "./nameplates.js";

// ── The turn dock ─────────────────────────────────────────────────────────────────────────────────────────────────
/**
 * The dock is the one place the game talks to the player: what is happening, what it is asking, and the buttons
 * that answer. The button that moves the game on is always the gold one in the bottom-right corner.
 */
interface DockButton {
  label: string;
  icon?: IconName;
  disabled?: boolean;
  /** Pulse: the game is waiting on exactly this. */
  attention?: boolean;
  /** The End Turn button: on a wider screen it lives in the turn corner, so the bar leaves its own copy out. */
  endTurn?: boolean;
  onClick(): void;
}
interface DockOption {
  id: string;
  label: string;
  detail?: string | null;
  icon?: IconName | null;
  pressed?: boolean;
  /** Where this pick stands in an ordered question: 1 goes first (`pick-order.ts`). */
  order?: number;
  /** Not an answer now (a card that can't pay a declinable spend). */
  disabled?: boolean;
  onClick(): void;
}
/** A card in the bar's row of searched cards: its picture, and which pile it was found in. */
interface DockCard {
  /** The option it answers. */
  id: string;
  cardId: string;
  name: string;
  art: string;
  from: string;
  pressed?: boolean;
  order?: number;
  onClick(): void;
}
export interface DockView {
  tone: "hero" | "villain";
  /** True while the game waits for the player's answer. */
  asking: boolean;
  eyebrow?: { text: string; icon?: IconName; tone?: "villain" | "hero" | "reaction" | "threat" } | null;
  /** Which question the bar asks; a new one flips the bar in and arms the double-click guard. */
  question?: string;
  title: string;
  help?: string | null;
  options?: readonly DockOption[];
  /** Cards offered from a deck or discard pile, laid out face up to read before choosing (`BattleChoice.searched`). */
  cards?: readonly DockCard[];
  meter?: { paid: number; required: number; balance: string } | null;
  /** The symbols a spend asks for, each lit once the picks pay it (`BattleModel.spendMeter`). */
  need?: readonly { type: string; paid: boolean }[] | null;
  primary?: DockButton | null;
  secondary?: DockButton | null;
  /** A third, quieter answer beside Pass ("Not this phase"): most questions have none. */
  tertiary?: DockButton | null;
  /** Nothing to say or answer: on a wider screen the bar folds away and End Turn waits in the turn corner. */
  idle?: boolean;
}

/** When the bar's current question appeared: its buttons wait out a double-click on the button that brought it. */
let questionAt = 0;
const QUESTION_GUARD_MS = 380;
export const settled = () => performance.now() - questionAt >= QUESTION_GUARD_MS;
function paintButton(button: HTMLButtonElement, spec: DockButton | null | undefined) {
  button.hidden = !spec;
  if (!spec) return;
  const key = `${spec.icon ?? ""}|${spec.label}`;
  if (button.dataset.key !== key) {
    button.dataset.key = key;
    button.replaceChildren(...(spec.icon ? [icon(spec.icon)] : []), make("span", "", spec.label));
  }
  button.disabled = !!spec.disabled;
  button.toggleAttribute("data-attention", !!spec.attention);
  button.toggleAttribute("data-end-turn", !!spec.endTurn);
  button.onclick = (event) => {
    if (!button.disabled && (event.detail === 0 || settled())) spec.onClick();
  };
}

/**
 * The bar's row of searched cards (Masters of Mayhem's Masters of Evil minions, a search of the player's own deck):
 * each card face up with the pile it came from. Pointing at one (or focusing it) shows it full size, as a table card
 * does; pressing it picks it, and the bar's Confirm takes it (Adam, 2026-11-25: "had the list of names but couldn't
 * preview the cards to know what they did"). The buttons are kept from paint to paint, so the one under the pointer
 * or the keyboard stays put.
 */
export const dockCards = make("div", "dock-cards");
function paintDockCards(list: readonly DockCard[]) {
  dockCards.hidden = !list.length;
  const keep = new Set(list.map((card) => card.id));
  for (const button of [...dockCards.children] as HTMLElement[])
    if (!keep.has(button.dataset.option ?? "")) button.remove();
  list.forEach((card, i) => {
    let button = dockCards.querySelector<HTMLButtonElement>(`[data-option="${CSS.escape(card.id)}"]`);
    if (!button) {
      button = make("button", "dock-card");
      button.type = "button";
      button.dataset.option = card.id;
      // Not `data-card`: that names a card on the table, which the controller steers to by its place there.
      button.dataset.found = card.cardId;
      const picture = make("img", "");
      picture.alt = "";
      picture.draggable = false;
      button.append(picture);
      button.onpointerenter = (event) => {
        if (event.pointerType !== "touch") hoverCard(card.cardId);
      };
      button.onpointerleave = () => hoverCard(null);
      // The keyboard or a controller arriving on a card reads it; the bar focusing its first card for a mouse does not.
      button.onfocus = () => {
        if (padActive() || button!.matches(":focus-visible")) hoverCard(card.cardId);
      };
      button.onblur = () => hoverCard(null);
    }
    button.onclick = (event) => {
      if (!discarding && !presenting && (event.detail === 0 || settled())) card.onClick();
    };
    const picture = button.querySelector("img")!;
    if (picture.getAttribute("src") !== card.art) picture.src = card.art;
    if (card.pressed !== undefined) button.setAttribute("aria-pressed", String(card.pressed));
    else button.removeAttribute("aria-pressed");
    button.setAttribute("aria-label", `${card.name}, from ${card.from.toLowerCase()}`);
    button.querySelector(".pick-order")?.remove();
    if (card.order !== undefined) button.append(orderBadge(card.order));
    if (dockCards.children[i] !== button) dockCards.insertBefore(button, dockCards.children[i] ?? null);
  });
}
export function searchPicked(choice: Choice): string | null {
  return searchPick?.choice === choice.id && choice.options.some((option) => option.id === searchPick!.option)
    ? searchPick.option
    : null;
}

/** Where on screen each card just taken from a search was, so it flies from there onto the table (Adam, 2026-11-25). */
export let foundAt = new Map<string, DOMRect>();
export function markFound(option: string) {
  const button = [...dockCards.children].find((node) => (node as HTMLElement).dataset.option === option);
  const art = button?.querySelector("img");
  const id = (button as HTMLElement | undefined)?.dataset.found;
  foundAt = id && art ? new Map([[id, art.getBoundingClientRect()]]) : new Map();
}

/**
 * Dev table only: a question the table shows only plainly (a bar of buttons, cards as names) wears a red tag at the
 * top of the screen until it is designed, so it is seen while playing rather than slipping by (question-check.ts).
 */
let plainTag: HTMLElement | null = null;
const plainWarned = new Set<string>();
export function tagPlainQuestion(found: PlainQuestion | null) {
  if (!found) {
    if (plainTag) plainTag.hidden = true;
    return;
  }
  plainTag ??= document.body.appendChild(make("div", "plain-question"));
  plainTag.hidden = false;
  const why = {
    unhandled: "the table can't show this question",
    "cards off the table": "cards shown only by name",
    "cards as name buttons": "cards shown as name buttons",
    "buttons only": "plain buttons",
    "boost card unnamed": "the boost card asking isn't shown",
  }[found.why];
  plainTag.textContent = `No designed screen yet · ${why}`;
  plainTag.title = `${found.asker}: ${found.key} (question-check.ts)`;
  if (!plainWarned.has(found.key)) {
    plainWarned.add(found.key);
    console.warn(`[question tripwire] ${found.key}, asked by ${found.asker}`);
  }
}

/** Paint the turn bar; true when it now asks a question it was not asking before. */
export function paintDock(view: DockView): boolean {
  dock.dataset.tone = view.tone;
  const side = view.tone === "hero" || view.tone === "villain" ? view.tone : null;
  turnMark.hidden = !side;
  if (side && turnMark.dataset.side !== side) {
    turnMark.dataset.side = side;
    turnMark.replaceChildren(icon(side));
  }
  dock.toggleAttribute("data-asking", view.asking);
  // A search lays its cards out full size: the bar opens into a panel in the middle of the table (`.dock[data-search]`).
  dock.toggleAttribute("data-search", !!view.cards?.length);
  // On a wider screen the bar shows only when there is something to press: a question, Continue, Play again. What
  // the game is doing (the villain phase, an ability resolving) plays out on the table and goes in the log.
  const pressable = [view.primary, view.secondary].some((button) => button && !button.endTurn && !button.disabled);
  const folded = !!view.idle || (!view.asking && !pressable && !view.options?.length);
  dock.toggleAttribute("data-idle", folded);
  // A revealed card's Continue moves nothing: the table stays still around the card, the bar fitting under it.
  table?.setQuestion(!folded && roomy.matches && !revealFocus);
  // The turn corner's End Turn answers only while nothing else is asked; the bar's own copy is the phone's.
  const ending = view.idle && view.primary?.endTurn ? view.primary : null;
  endTurnButton.disabled = !ending || !!ending.disabled;
  // Folding away with the keyboard on it (Enter on Keep hand): the keyboard goes on to End Turn, or else Undo. A
  // controller's focus goes back to the hand instead (`controller.ts`): a second A must never end the turn.
  if (folded && roomy.matches && dock.contains(document.activeElement) && !padActive())
    (endTurnButton.disabled ? undoButton : endTurnButton).focus({ preventScroll: true });
  const eyebrow = view.eyebrow;
  dockEyebrow.hidden = !eyebrow;
  if (eyebrow) {
    dockEyebrow.replaceChildren(...(eyebrow.icon ? [icon(eyebrow.icon)] : []), make("span", "", eyebrow.text));
    if (eyebrow.tone) dockEyebrow.dataset.tone = eyebrow.tone;
    else delete dockEyebrow.dataset.tone;
  }
  const key = `${view.title}|${eyebrow?.text ?? ""}`;
  // Picking cards for a mulligan changes the title, not the question; two offers of the same card are two questions.
  let asked = false;
  if (view.asking) {
    const question = view.question ?? key;
    asked = question !== lastQuestion;
    setLastQuestion(question);
  }
  if (asked) {
    questionAt = performance.now();
    // The bar turns over like a card to a new question, so it never reads as the button just pressed. Only its
    // turn is animated, never its opacity, so a bar told to wait (the mulligan, until the dealt cards land) stays
    // hidden through it.
    if (!reducedMotion())
      dock.animate(
        [
          { transform: "perspective(700px) rotateX(-78deg)" },
          { transform: "perspective(700px) rotateX(9deg)", offset: 0.68 },
          { transform: "none" },
        ],
        { duration: 360, easing: "cubic-bezier(.2,.8,.3,1)" },
      );
  }
  dockTitle.textContent = view.title;
  dockTitle.toggleAttribute("data-long", isSentence(view.title));
  instruction.textContent = view.help ?? "";
  instruction.hidden = !view.help;
  dockMeter.hidden = !view.meter;
  if (view.meter) {
    const { paid, required, balance } = view.meter;
    element("payment-total").textContent = `${paid}/${required}`;
    dockMeter.querySelector<HTMLElement>(".meter-track span")!.style.transform =
      `scaleX(${required ? Math.min(1, paid / required) : 1})`;
    element("payment-balance").textContent = balance;
  }
  dockNeed.hidden = !view.need?.length;
  dockNeed.replaceChildren(
    ...(view.need ?? []).map(({ type, paid }) => {
      const pip = make("span", "pip need-pip");
      pip.dataset.resource = type === "any" ? "any" : type;
      pip.toggleAttribute("data-paid", paid);
      // The symbol as printed on the cards (the Champions icon font), so the bar and the cards look alike.
      const glyph = SPEND_GLYPH[type];
      pip.append(glyph ? make("span", "need-glyph", glyph) : icon("wild"));
      return pip;
    }),
  );
  dockNeed.setAttribute(
    "aria-label",
    (view.need ?? [])
      .map(({ type, paid }) => `${type === "any" ? "any resource" : type}: ${paid ? "paid" : "needed"}`)
      .join(", "),
  );
  const focusedOption = dockOptions.contains(document.activeElement)
    ? (document.activeElement as HTMLElement).dataset.option
    : undefined;
  dockOptions.hidden = !view.options?.length;
  // An even grid: up to three side by side, four as two by two, more in rows of three.
  const optionCount = view.options?.length ?? 0;
  dockOptions.style.setProperty("--columns", String(optionCount === 4 ? 2 : Math.min(3, Math.max(1, optionCount))));
  dockOptions.replaceChildren(
    ...(view.options ?? []).map((option) => {
      const button = make("button", "btn btn-secondary btn-option");
      button.type = "button";
      button.dataset.option = option.id;
      if (option.pressed !== undefined) button.setAttribute("aria-pressed", String(option.pressed));
      button.disabled = !!option.disabled;
      if (option.order !== undefined) button.append(orderBadge(option.order, false));
      else if (option.icon) button.append(icon(option.icon));
      button.append(make("span", "", option.label));
      if (option.detail) button.append(make("small", "", option.detail));
      button.onclick = (event) => {
        if (!discarding && !presenting && (event.detail === 0 || settled())) option.onClick();
      };
      return button;
    }),
  );
  if (focusedOption)
    dockOptions
      .querySelector<HTMLElement>(`[data-option="${CSS.escape(focusedOption)}"]`)
      ?.focus({ preventScroll: true });
  paintDockCards(view.cards ?? []);
  paintButton(dockPrimary, view.primary);
  paintButton(dockSecondary, view.secondary);
  paintButton(dockTertiary, view.tertiary);
  paintFeed();
  // A new question takes the keyboard focus so it is read out and answerable from the keyboard.
  const pressing = [dock, turnCorner, railTurn, undoCorner].some((home) => home.contains(document.activeElement));
  if (asked && !presenting && !pressing) {
    const first = view.options?.length
      ? dockOptions.querySelector<HTMLElement>("button")
      : view.cards?.length
        ? dockCards.querySelector<HTMLElement>("button")
        : null;
    (first ?? dockTitle).focus({ preventScroll: true });
  }
  placeDock();
  return asked;
}

/** What just happened, newest first, so a fast villain phase can be followed. */
export interface FeedLine {
  text: string;
  icon: IconName;
  tone?: "villain" | "hero" | "damage" | "threat" | "heal" | undefined;
}
/** The whole story, oldest first, for the play hook (`play.ts`): the player's moves and every beat the game played. */
export const story: string[] = [];
export function pushFeed(line: FeedLine) {
  if (!line.text || feed[0]?.text === line.text) return;
  setFeed([line, ...feed].slice(0, 6));
}
export function paintFeed() {
  dockFeed.replaceChildren(
    ...feed.map((line) => {
      const item = make("li", "");
      if (line.tone) item.dataset.tone = line.tone;
      item.append(icon(line.icon), make("span", "", line.text));
      return item;
    }),
  );
}

/** The player's own moves go in the log beside the game's, so the turn reads as one story. */
export function say(text: string) {
  pushFeed({ text, icon: "action", tone: "hero" });
  paintFeed();
  story.push(text);
}

/** A short message over the table, for a move that couldn't be made. */
export function toast(text: string) {
  const refusal = element("play-refusal");
  refusal.getAnimations().forEach((a) => a.cancel());
  refusal.textContent = text;
  refusal.hidden = false;
  refusal.animate([{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: 3600 }).onfinish = () => {
    refusal.hidden = true;
  };
}

/** A symbol for a printed option ("Take 2 damage", "Place 1 threat…"), so choices read at a glance. */
export function optionIcon(label: string): IconName | null {
  const text = label.toLowerCase();
  // An either-or's "Spend 1 energy" half: the resource it asks for (several kinds read as wild).
  const spend = /^spend (.+)$/.exec(text)?.[1];
  if (spend) {
    const kinds = [...new Set(spend.match(/\b(energy|mental|physical)\b/g) ?? [])] as IconName[];
    return kinds.length === 1 ? kinds[0]! : "wild";
  }
  if (/\bheal/.test(text)) return "heal";
  // A card off the player's deck becoming a Drone (Ultron, Assault on NORAD, Android Efficiency).
  if (/\bdrone\b/.test(text)) return "deck";
  if (/remove .*threat|thwart/.test(text)) return "thwart";
  if (/threat/.test(text)) return "threat";
  if (/deal .*damage|attack/.test(text)) return "attack";
  if (/damage/.test(text)) return "damage";
  if (/draw/.test(text)) return "draw";
  if (/discard/.test(text)) return "discard";
  if (/stun/.test(text)) return "stunned";
  if (/confus/.test(text)) return "confused";
  if (/tough/.test(text)) return "tough";
  if (/exhaust/.test(text)) return "exhaust";
  return null;
}

/**
 * A dock title long enough to be a sentence ("Spend 1 energy, or put the top card of the deck into play facedown…")
 * is set in the regular weight: bold suits "Pay 2" or "Victory" but is too much over two lines (Adam, 2026-11-25).
 */
export function isSentence(title: string) {
  return title.length > 40;
}

export function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function paymentView(payment: Payment): DockView {
  const left = payment.required - payment.paid;
  return {
    tone: "hero",
    asking: true,
    eyebrow: { text: payment.subject.name, icon: "action", tone: "hero" },
    title: payment.spendX
      ? // "Spend X energy" (Energy Channel): how many is what the player picks.
        payment.paid
        ? `Spend ${payment.paid} ${payment.spendX}`
        : `Spend any ${payment.spendX}`
      : payment.required
        ? `Pay ${payment.required}`
        : payment.ability
          ? "Use it?"
          : "Play it?",
    // A cost of typed resources shows its symbols, lit as they are paid, as an either-or spend does.
    need: payment.need ?? null,
    meter: payment.required
      ? {
          paid: payment.paid,
          required: payment.required,
          // Only what the count and the symbols can't say: a resource type still owed, or an overspend.
          balance:
            payment.outstanding?.length && !payment.need
              ? `Need ${payment.outstanding.join(" + ")}`
              : left < 0
                ? `${-left} extra`
                : "",
        }
      : null,
    secondary: { label: "Cancel", disabled: discarding, onClick: cancel },
    primary: {
      label: payment.ability ? "Use" : "Play",
      icon: "next",
      disabled: !payment.canPay || discarding,
      attention: payment.canPay,
      onClick: pay,
    },
  };
}

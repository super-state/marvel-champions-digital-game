/**
 * Encounter reveals step by step: when-revealed effects, cards milled into a pile, reading a reveal.
 */
import { sfx } from "../sound.js";
import { icon } from "../icons.js";
import { ACTIVATION_MS, SHINE_MS } from "../table.js";
import {
  type Beat,
  deckCount,
  element,
  focusBlur,
  make,
  plural,
  readReveal,
  reducedMotion,
  revealHint,
  sleep,
  type Snapshot,
  stage,
} from "./dom.js";
import { displayedHand, dockFocus, state } from "./state.js";
import { placeLabels } from "./place-labels.js";
import { table } from "./deal.js";
import { encounterDiscards, nameOf, threatOnArrival } from "./game-view.js";
import { feedLineOf, floats, narrate, stampCard } from "./present-effects.js";

/** A revealed encounter card waiting on Continue: the table blurs around it. */
export let revealFocus: string | null = null;
/** Cards turned up off the top of the deck (Black Cat's discard): the table blurs around them while they are dealt with. */
export let rowFocus: string[] = [];

/** A numbered token travels between two cards, changing colour and symbol for damage/threat conversions. */
export async function flyToken(
  source: string,
  target: string,
  amount: number,
  start: "threat" | "damage",
  end: "threat" | "damage",
) {
  const projected = table?.anchors();
  const from = projected?.find((a) => a.id === source);
  const to = projected?.find((a) => a.id === target);
  if (!from || !to || reducedMotion()) return;
  const token = make("div", "convert-token");
  token.dataset.kind = start;
  token.append(icon(start), make("b", "", String(amount)));
  token.style.left = from.x + "px";
  token.style.top = from.y + "px";
  stage.append(token);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const appear = token.animate(
    [
      { transform: "scale(.3)", opacity: 0 },
      { transform: "scale(1.15)", opacity: 1, offset: 0.6 },
      { transform: "scale(1)", opacity: 1 },
    ],
    { duration: 320, easing: "ease-out" },
  );
  await appear.finished;
  await sleep(160);
  if (start !== end) {
    token.dataset.kind = end;
    token.replaceChildren(icon(end), make("b", "", String(amount)));
    await sleep(260);
  }
  sfx.play("whoosh");
  const fly = token.animate(
    [
      { transform: "translate(0, 0) scale(1)" },
      { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 70}px) scale(1.1)`, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(.85)` },
    ],
    { duration: 520, easing: "cubic-bezier(.45,0,.55,1)", fill: "forwards" },
  );
  await fly.finished;
  token.remove();
}

/** A When Revealed firing: the card rises with a flash, and the dock says what is happening. */
export async function whenRevealedFires(
  beat: Beat,
  card: {
    id: string;
    name: string;
    applies?: Applies | undefined;
    noHeroes?: true | undefined;
    noHeroToAttack?: { instead: string | null } | undefined;
  },
  eyebrow = "When Revealed",
) {
  table?.activateWhenRevealed(card.id);
  sfx.play("ability");
  if (card.noHeroToAttack) {
    // Its attack finds no hero, so nothing attacks: say so, as a choice with no target does (Adam, 2026-11-26,
    // issue 222: Swarm Attack in alter-ego). What the card does instead follows on its own beats.
    const instead = card.noHeroToAttack.instead;
    stampCard(card.id, "No hero", "status");
    narrate(
      beat,
      { text: `${card.name}: no hero`, icon: "forced", tone: "villain" },
      {
        eyebrow: { text: eyebrow, icon: "forced", tone: "villain" },
        title: `${card.name}: no hero`,
        help: `You're in alter-ego form, so nothing attacks you${instead ? ": the second half of the card happens instead" : ""}.`,
      },
    );
    await sleep(Math.max(ACTIVATION_MS, 1600));
    return;
  }
  if (card.noHeroes) {
    // It fires, but on no one: say so, or the flash looks like something went missing (Adam, 2026-11-22: Shocker).
    // Stamped on the card itself, because on a wide screen the bar stays folded while the villain side plays.
    stampCard(card.id, "No heroes to hit", "status");
    narrate(
      beat,
      { text: `${card.name}: no heroes to hit`, icon: "forced", tone: "villain" },
      {
        eyebrow: { text: eyebrow, icon: "forced", tone: "villain" },
        title: `${card.name}: no heroes to hit`,
        help: "You're in alter-ego form, so nobody takes damage.",
      },
    );
    await sleep(Math.max(ACTIVATION_MS, 1100));
    return;
  }
  narrate(beat, card.applies ? { text: `${card.name}: ${card.applies.text}`, icon: "forced", tone: "villain" } : null, {
    eyebrow: {
      text: card.applies
        ? `${eyebrow} (${"form" in card.applies ? card.applies.form : card.applies.villain})`
        : eyebrow,
      icon: "forced",
      tone: "villain",
    },
    title: card.applies ? `${card.name}: ${card.applies.text}` : card.name,
  });
  await sleep(ACTIVATION_MS);
}

type Applies = NonNullable<NonNullable<Beat["reveal"]>["applies"]>;

/** What the card being read will do, in the turn bar under its name: the half of it that matches the hero's form. */
function appliesHelp(reveal: Beat["reveal"]): string | null {
  const noHero = reveal?.noHeroToAttack;
  if (noHero)
    return `You're in alter-ego form: no hero${noHero.instead ? ", so the second half of the card happens instead" : ", so nothing attacks you"}.`;
  const applies = reveal?.applies;
  if (!applies) return null;
  // A half per side of the villain (Mad Genius): the side showing says which.
  if (!("form" in applies)) return `${applies.villain} is up: ${applies.text}`;
  return `You're in ${applies.form === "Hero" ? "hero" : "alter-ego"} form: ${applies.text}`;
}

/**
 * An effect picks cards from the hand at random (Highway Robbery, Eviction Notice): a light hops from card to card,
 * slowing down, and stops on the ones the game picked, which stay lit while `stamp` says where they go. The game
 * has already picked them: this only shows the pick being made, it never picks.
 */
export async function pickFromHandAtRandom(beat: Beat, ids: readonly string[], stamp: string) {
  if (!table) return;
  narrate(beat, feedLineOf(beat), {
    eyebrow: { text: "At random", icon: "forced", tone: "villain" },
    title: ids.length > 1 ? `Picking ${ids.length} cards from your hand` : "Picking a card from your hand",
  });
  const pool = displayedHand.map((card) => card.id);
  if (!reducedMotion() && pool.length > ids.length) {
    const hops = 7 + Math.min(4, pool.length);
    let last = "";
    for (let hop = 0; hop < hops; hop++) {
      const choices = pool.filter((id) => id !== last);
      last = choices[Math.floor(Math.random() * choices.length)]!;
      table.spotlightHand([last]);
      await sleep(70 + 230 * (hop / hops) ** 2);
    }
  }
  table.spotlightHand(ids);
  for (const id of ids) stampCard(id, stamp, "surge");
  await sleep(reducedMotion() ? 500 : 900);
}

/** A revealed card held up at full size, the table soft around it, until the player has read it and pressed Continue. */
export async function waitToBeRead(beat: Beat, reveal: NonNullable<Beat["reveal"]>) {
  readReveal.setAttribute("aria-label", `Continue after reading ${reveal.name}`);
  readReveal.hidden = false;
  // Known before the bar asks, so its Continue leaves the table where it is.
  revealFocus = reveal.id;
  narrate(beat, null, {
    eyebrow: { text: revealedBy(reveal), icon: "forced", tone: "villain" },
    title: reveal.name,
    help: appliesHelp(reveal),
    primary: { label: "Continue", icon: "next", attention: true, onClick: () => readReveal.click() },
  });
  readReveal.focus({ preventScroll: true });
  table?.holdReveal(true);
  // The table goes soft around the revealed card while it waits to be read.
  focusBlur.hidden = false;
  placeLabels();
  requestAnimationFrame(() => (focusBlur.dataset.ready = ""));
  await new Promise<void>((resolve) => readReveal.addEventListener("click", () => resolve(), { once: true }));
  table?.holdReveal(false);
  revealFocus = null;
  delete focusBlur.dataset.ready;
  focusBlur.hidden = !handQuestion();
  focusBlur.style.clipPath = "";
  revealHint.hidden = readReveal.hidden = true;
  narrate(beat, null);
}

/** How a revealed card is introduced: dealt and turned over, or brought in by another card (your nemesis, by Shadow). */
export function revealedBy(reveal: NonNullable<Beat["reveal"]>): string {
  if (reveal.fromDeck)
    return reveal.broughtBy ? `${reveal.broughtBy} reveals from the ${reveal.fromDeck}` : `From the ${reveal.fromDeck}`;
  if (!reveal.broughtBy) return "Revealed";
  return reveal.nemesis ? `${reveal.broughtBy} brings in your nemesis` : `${reveal.broughtBy} brings in`;
}

/**
 * A revealed encounter card that is done being read leaves the middle of the table. One that stays in play lands in
 * its place. A treachery whose effect still has something to show (the attack Assault calls, a question it asks, the
 * card its surge deals) stands aside by the villain until its own beat in `upcoming` sends it to the discard pile
 * (RRG 1.8: a treachery is discarded once its When Revealed has resolved). One with nothing left goes there now.
 */
export function leaveEncounter(id: string, upcoming: readonly Beat[]): "landed" | "parked" | "retired" {
  const permanent = state.enemyCards.find((c) => c.id === id);
  if (permanent) {
    table?.landEncounter(threatOnArrival(permanent));
    return "landed";
  }
  const leaves = upcoming.findIndex((beat) => beat.encounterResolved === id);
  const discarded = encounterDiscards().some((c) => c.id === id);
  // An obligation answered in the turn bar leaves on a beat of its own too, once its answer has played out: to the
  // encounter discard pile, or off the table when it is removed from the game (Eviction Notice).
  const leavesPlay = upcoming.some((beat) => beat.leftPlay === id);
  if (leavesPlay || leaves > 0 || (leaves < 0 && !discarded)) {
    table?.parkEncounter(id);
    return "parked";
  }
  table?.retireEncounter(
    id,
    state.encounterDiscard.find((c) => c.id === id),
  );
  return "retired";
}

/**
 * Cards discarded off the top of the player's deck are seen going: the card whose ability does it fires first (Black
 * Cat's Forced Response), the cards turn up off the deck into a row, the ones its effect keeps (a printed [mental]
 * resource, for Black Cat) rise and glow, and the rest go to the discard pile. The kept ones go to the hand on the
 * `returned` beat that follows.
 */
export async function revealMilled(beat: Beat, next: Beat | undefined) {
  // Off the encounter deck (Masterplan's "until a side scheme"): the same row, then the encounter discard pile.
  const encounter = !!beat.encounterMilled;
  const milled = beat.encounterMilled ?? beat.milled!;
  const source = beat.millSource;
  if (source && table?.anchors().some((point) => point.id === source.card)) {
    narrate(beat, null, {
      eyebrow: { text: source.label, icon: "response", tone: "hero" },
      title: nameOf(source.card),
    });
    // Just played (Black Cat): it lands in its place first, then shines as its ability starts. A card already in play
    // fires the way any ability on the table does.
    if (table.landStaged(source.card)) {
      await sleep(reducedMotion() ? 150 : 620);
      table.shinePlayed(source.card);
      sfx.play("ability");
      await sleep(reducedMotion() ? 200 : SHINE_MS);
    } else {
      table.activateWhenRevealed(source.card);
      await sleep(ACTIVATION_MS);
    }
  }
  narrate(beat, feedLineOf(beat));
  // There is only one physical encounter stack. Name an off-table mill and leave that stack alone.
  if (beat.offTableMill) {
    if (beat.offTableMill.fromVisibleDeck) {
      const count = element("encounter-count");
      count.textContent = String(Math.max(0, Number(count.textContent) - milled.length));
    }
    await sleep(reducedMotion() ? 150 : 700);
    return;
  }
  const cards = milled.flatMap((id) => {
    const card =
      state.discard.find((c) => c.id === id) ??
      state.hand.find((c) => c.id === id) ??
      encounterDiscards().find((c) => c.id === id) ??
      state.enemyCards.find((c) => c.id === id);
    return card ? [card] : [];
  });
  const counter = encounter ? element("encounter-count") : deckCount;
  // One rule for both decks (Adam, 2026-11-28: a fix made only for the encounter deck left the player's deck with the
  // same problem): a long run, or a search that puts the card it finds into play, flips card by card onto that deck's
  // own discard pile. The row is only for a few cards the player has to read (Black Cat's, Repulsor Blast's).
  const putIntoPlay = !!next?.entersPlay && milled.includes(next.entersPlay);
  if (table && cards.length && (cards.length > ROW_MILL_MAX || putIntoPlay)) {
    await millToPile(beat, cards, next, counter, encounter);
    return;
  }
  counter.textContent = String(Math.max(0, Number(counter.textContent) - milled.length));
  if (!table || !cards.length) {
    await sleep(700);
    return;
  }
  // The table goes soft around the cards as they come off the deck, so the eye follows them and nothing else.
  rowFocus = cards.map((card) => card.id);
  focusBlur.dataset.row = "";
  focusBlur.hidden = false;
  table.revealFromDeck(cards, encounter ? "encounterDeck" : "deck");
  cards.forEach((_, i) => sfx.play("flip", { delay: i * 180, gain: 0.8 }));
  placeLabels();
  // Laid out once hidden-at-0 first, so the fade-in runs from the same moment the first card lifts.
  void focusBlur.offsetWidth;
  focusBlur.dataset.ready = "";
  await sleep(reducedMotion() ? 300 : 560 + (cards.length - 1) * 180 + 650);
  const kept = next?.returned?.filter((id) => milled.includes(id)) ?? [];
  if (kept.length) {
    table.pickFromReveal(kept);
    sfx.play("draw");
    for (const id of kept) stampCard(id, "To hand", "boost");
    await sleep(reducedMotion() ? 300 : 900);
  } else if (source?.miss) {
    // None of them is one the effect keeps: say so over the row, so the hand staying as it is reads as nothing found.
    narrate(beat, feedLineOf(beat), {
      eyebrow: { text: nameOf(source.card) || source.label, icon: "response", tone: "hero" },
      title: source.miss,
    });
    stampRow(rowFocus, source.miss);
    await sleep(reducedMotion() ? 500 : 1200);
  }
  const going = milled.filter((id) => !kept.includes(id));
  if (going.length) {
    table.discardFromReveal(going, encounter ? "encounterDiscard" : "discard");
    sfx.play("discard");
    await sleep(reducedMotion() ? 200 : 520);
  }
  // The blur fades with the cards still cut out of it, then goes.
  delete focusBlur.dataset.ready;
  await sleep(reducedMotion() ? 0 : 320);
  rowFocus = [];
  delete focusBlur.dataset.row;
  focusBlur.hidden = !handQuestion() && !revealFocus && !dockFocus;
  focusBlur.style.maskImage = focusBlur.style.webkitMaskImage = "";
  // A dock question still waiting keeps its own blur.
  if (dockFocus) focusBlur.dataset.ready = "";
}

/** More cards than this off one deck go card by card onto its discard pile instead of standing in a row. */
const ROW_MILL_MAX = 5;

/**
 * Off a deck until a card is found, or a long run off it (The Masters of Evil's "until a Masters of Evil minion is discarded"): the
 * misses turn up one by one off the deck straight onto the encounter discard pile, the deck's count going down with
 * each, and only the card found is held up in the middle, named, before it is put into play (Adam, 2026-11-28: forty
 * cards laid out tiny across the screen told the player nothing).
 */
async function millToPile(
  beat: Beat,
  cards: readonly Snapshot["encounterDiscard"][number][],
  next: Beat | undefined,
  counter: HTMLElement,
  encounter: boolean,
) {
  // The card the search stops on: put into play (The Masters of Evil's minion) or added to the hand (Piotr's Studio).
  const kept = next?.returned ?? [];
  const found = cards.filter((card) => card.id === next?.entersPlay || kept.includes(card.id));
  const going = cards.filter((card) => !found.includes(card));
  // A long run goes quicker card by card, so forty cards take a few seconds, not ten.
  const gap = reducedMotion() ? 0 : Math.round(Math.min(240, Math.max(85, 2600 / Math.max(1, going.length))));
  const left = Number(counter.textContent) || 0;
  narrate(beat, feedLineOf(beat), {
    title: `Discarding ${plural(cards.length, "card")} from ${encounter ? "the encounter deck" : "your deck"}`,
  });
  if (going.length) {
    table!.millToPile(going, gap, encounter ? "encounter" : "player");
    going.forEach((_, i) => {
      sfx.play("flip", { delay: i * gap, gain: 0.55 });
      window.setTimeout(() => (counter.textContent = String(Math.max(0, left - i - 1))), i * gap + 280);
    });
    await sleep(reducedMotion() ? 250 : (going.length - 1) * gap + 620);
  }
  counter.textContent = String(Math.max(0, left - cards.length));
  const miss = beat.millSource?.miss;
  if (!found.length && miss && going.length) {
    // None of them is one the effect keeps (Black Cat): said on the pile they landed on.
    stampCard(going.at(-1)!.id, miss, "status");
    await sleep(reducedMotion() ? 500 : 1200);
  }
  if (!found.length) return;
  // The card found turns up off the deck and stands in the middle, the table soft around it, named in the dock; the
  // beat that follows puts it into play, or in the hand, from there.
  rowFocus = found.map((card) => card.id);
  focusBlur.dataset.row = "";
  focusBlur.hidden = false;
  table!.revealFromDeck(found, encounter ? "encounterDeck" : "deck");
  sfx.play("flip");
  placeLabels();
  void focusBlur.offsetWidth;
  focusBlur.dataset.ready = "";
  narrate(beat, null, {
    eyebrow: { text: "Found", icon: "flip", tone: encounter ? "villain" : "hero" },
    title: found.map((card) => nameOf(card.id)).join(", "),
  });
  // Stamped on the card once it stands up: the villain phase shows no dock line, so the card itself says why it stopped.
  await sleep(reducedMotion() ? 100 : 560);
  for (const card of found) stampCard(card.id, "Found", "boost");
  await sleep(reducedMotion() ? 600 : 1500);
  delete focusBlur.dataset.ready;
  await sleep(reducedMotion() ? 0 : 320);
  rowFocus = [];
  delete focusBlur.dataset.row;
  focusBlur.hidden = !handQuestion() && !revealFocus && !dockFocus;
  focusBlur.style.maskImage = focusBlur.style.webkitMaskImage = "";
  if (dockFocus) focusBlur.dataset.ready = "";
}

/**
 * A question about the hand (the mulligan, the end-of-turn discard): the table softens above the hand while it is
 * answered (Adam, 2026-11-23: the discard should blur like the mulligan).
 */
export function handQuestion(): boolean {
  return !!(state.choice?.mulligan || state.choice?.discardFromHand);
}

/** A word stamped across the middle of a row of cards ("No mental resources" over Black Cat's discards). */
function stampRow(ids: readonly string[], text: string) {
  const row = table?.anchors().filter((point) => ids.includes(point.id)) ?? [];
  if (!row.length) return;
  const node = make("div", "card-stamp", text);
  node.dataset.tone = "status";
  node.style.left = row.reduce((sum, point) => sum + point.x, 0) / row.length + "px";
  node.style.top = row.reduce((sum, point) => sum + point.y, 0) / row.length + "px";
  stage.append(node);
  floats.add(node);
  const animation = node.animate(
    reducedMotion()
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
      : [
          { transform: "scale(2.4)", opacity: 0 },
          { transform: "scale(.92)", opacity: 1, offset: 0.12 },
          { transform: "scale(1)", opacity: 1, offset: 0.2 },
          { transform: "scale(1)", opacity: 1, offset: 0.85 },
          { transform: "scale(1.05)", opacity: 0 },
        ],
    { duration: 1500, easing: "cubic-bezier(.2,.8,.3,1)" },
  );
  animation.onfinish = () => {
    node.remove();
    floats.delete(node);
  };
}

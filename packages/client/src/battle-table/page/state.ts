/**
 * What the page shares between its areas: the model, the snapshot on show, what is held, picked or flying. A value
 * written from more than one area lives here with a setter (`setX`): an imported `let` reads live but cannot be
 * assigned from another module, so each write elsewhere calls the setter.
 */
import type { PadController } from "../pad/controller.js";
import type { Reaction } from "../reveal-hold.js";
import { BattleModel, type BattleCard, type HeroId } from "../model.js";
import type { Beat, Snapshot } from "./dom.js";
import { viewingEncounterDiscard } from "./reading.js";
import type { FeedLine } from "./dock.js";
import type { TriggerChoice } from "./questions.js";

export const model = new BattleModel();
/**
 * A question answered only in the dock ("Choose one"): the table blurs, all but the card asking it, if on the table,
 * and the cards its options would change (`also`: Ultron's "Place 1 threat on the main scheme" keeps the main scheme
 * and its threat readable; a player's report, 2026-11-26, issue 210).
 */
export let dockFocus: { keep: string | null; also: string[] } | null = null;
export function setDockFocus(value: typeof dockFocus) {
  dockFocus = value;
}
export let aimTarget: string | null = null;
export function setAimTarget(value: typeof aimTarget) {
  aimTarget = value;
}
export let heldEncounter: string | null = null;
export function setHeldEncounter(value: typeof heldEncounter) {
  heldEncounter = value;
}
/** The held encounter card is up because a card can interrupt its reveal (Enhanced Spider-Sense): passed, it fires. */
export let revealWindowHeld: string | null = null;
export function setRevealWindowHeld(value: typeof revealWindowHeld) {
  revealWindowHeld = value;
}
/** A held card let go as new beats arrive: it plays out (When Revealed, then away) before them. */
export let releaseHeld: string | null = null;
export function setReleaseHeld(value: typeof releaseHeld) {
  releaseHeld = value;
}
/** A revealed card whose own question was just answered, standing aside: it fires before the answer's beats play. */
export let answeredHeld: string | null = null;
export function setAnsweredHeld(value: typeof answeredHeld) {
  answeredHeld = value;
}
/** Revealed cards whose When Revealed fired before their question was asked (a search), so it isn't fired again. */
export const firedBeforeAsking = new Set<string>();
/** The reveal of the card held up, kept for moves whose own beats don't carry it (paying for a reaction to it). */
export let heldReveal: Beat["reveal"] = undefined;
export function setHeldReveal(value: typeof heldReveal) {
  heldReveal = value;
}
/** How long the table takes to darken where it fades in (`.fade-in` in battle.css). */
export const SPOT_FADE_MS = 700;
/** Facedown boost cards beside their enemies, each with a "Boost" tag until an activation turns it up. */
export const boostTags = new Map<string, HTMLElement>();
/** Wider than a phone: the hand sinks, the turn corner shows and the card panel can fold away. */
export const roomy = matchMedia("(min-width: 741px)");
export const choicePicks = new Set<string>();
export let state: Snapshot;
export function setState(value: typeof state) {
  state = value;
}
export let staged: BattleCard | null = null;
export function setStaged(value: typeof staged) {
  staged = value;
}
/**
 * A card played in answer to a moment goes to whatever that moment is happening to: the scheme about to get threat
 * (Great Responsibility), the hero about to take damage (Backflip), the treachery being revealed, the enemy about to
 * activate. The rule is the reaction window's own subject, so it holds for every card, not one by one. Threat stopped
 * at a scheme that the card turns into damage is shown turning into a damage token and flying to the hero.
 */
export let reacting: Reaction | null = null;
export function setReacting(value: typeof reacting) {
  reacting = value;
}
export let readingCard: string | null = null;
export function setReadingCard(value: typeof readingCard) {
  readingCard = value;
}
export let menuCard: string | null = null;
export function setMenuCard(value: typeof menuCard) {
  menuCard = value;
}
export let actionCard: string | null = null;
export function setActionCard(value: typeof actionCard) {
  actionCard = value;
}
export const moveViews = new WeakMap<
  Snapshot["beats"],
  {
    staged: BattleCard | null;
    reveal: Beat["reveal"];
    aim: string | null;
    reacting?: Reaction | null;
    /** Revealed cards standing aside by the villain while they resolve (Assault during its attack). */
    parked?: { id: string; name: string; art: string; landscape: boolean }[];
  }
>();
/** How each revealed encounter card was shown, so Undo can stand a parked one back up by the villain. */
export const parkedViews = new Map<string, { id: string; name: string; art: string; landscape: boolean }>();
export let presented: Snapshot["beats"] | undefined;
export function setPresented(value: typeof presented) {
  presented = value;
}
export let flying = false;
export function setFlying(value: typeof flying) {
  flying = value;
}
export let discardOpen = false;
export function assignDiscardOpen(value: typeof discardOpen) {
  discardOpen = value;
}
export const viewedPile = () => (viewingEncounterDiscard ? state.encounterDiscard : state.discard);
export const labels = new Map<string, HTMLButtonElement>();
/** Hand cards the player's own payment or discard already flew to the pile, so their beat doesn't fly them again. */
export const preAnimated = new Set<string>();
export let displayedHand: BattleCard[] = [];
export function setDisplayedHand(value: typeof displayedHand) {
  displayedHand = value;
}

/**
 * The facedown Drones on the table (Ultron's): each is "Drone" in every line until its defeat has played out, though
 * by the end of a move it may already lie faceup in the discard pile under its own name.
 */
export let droneIds = new Set<string>();
export function setDroneIds(value: typeof droneIds) {
  droneIds = value;
}
/** The beats still to play after the one playing now (empty outside a move). */
export let beatsToCome: readonly Beat[] = [];
export function setBeatsToCome(value: typeof beatsToCome) {
  beatsToCome = value;
}
export let lastQuestion = "";
export function setLastQuestion(value: typeof lastQuestion) {
  lastQuestion = value;
}

/** The picked card of a one-card search, until Confirm: a press only picks it, so it can be read first. */
export let searchPick: { choice: string; option: string } | null = null;
export function setSearchPick(value: typeof searchPick) {
  searchPick = value;
}
export let feed: FeedLine[] = [];
export function setFeed(value: typeof feed) {
  feed = value;
}
/** Where the game on the table starts in `story` (the page keeps one story across games): its log is kept with it. */
export let storyFrom = 0;
export function setStoryFrom(value: typeof storyFrom) {
  storyFrom = value;
}
export let triggerChoice: TriggerChoice | null = null;
export function setTriggerChoice(value: typeof triggerChoice) {
  triggerChoice = value;
}
export let defenderSelection: TriggerChoice | null = null;
export function setDefenderSelection(value: typeof defenderSelection) {
  defenderSelection = value;
}
export let overMenu = false;
export function setOverMenu(value: typeof overMenu) {
  overMenu = value;
}
/** The card panel's picture is turned over by its "Other side" button, for this card. */
export let panelFlippedFor: string | null = null;
export function setPanelFlippedFor(value: typeof panelFlippedFor) {
  panelFlippedFor = value;
}
export let guardHintAt = 0;
export function setGuardHintAt(value: typeof guardHintAt) {
  guardHintAt = value;
}

/**
 * The engine's state before its latest change (`render` keeps it), so a drift kept below can be dealt again from the
 * moment before the move that went wrong, not only after it.
 */
export let engineSettled: unknown = null;
export function setEngineSettled(value: typeof engineSettled) {
  engineSettled = value;
}
export let engineBefore: unknown = null;
export function setEngineBefore(value: typeof engineBefore) {
  engineBefore = value;
}

/** The villain phase's threat step, called out on the scheme before a card gets the chance to interrupt it. */
export let threatStepCalled: string | null = null;
export function setThreatStepCalled(value: typeof threatStepCalled) {
  threatStepCalled = value;
}

/** Free Play's hero, while its game is the one dealt (a campaign deals the hero chosen at the bench). */
export let freePlayHero: HeroId | null = null;
export function setFreePlayHero(value: typeof freePlayHero) {
  freePlayHero = value;
}
export let dismissTarget: EventTarget | null = null;
export function setDismissTarget(value: typeof dismissTarget) {
  dismissTarget = value;
}
// The controller (`main.ts` starts it as the page loads; `present.ts` rumbles it on a hit).
export let pad: PadController | undefined;
export function setPad(value: typeof pad) {
  pad = value;
}

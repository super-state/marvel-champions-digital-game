/**
 * Starting a game: which villain, hero, difficulty and modules; dealing, resuming a kept game, undo.
 */
import { perfTime } from "../perf.js";
import { revealWindowFor } from "../reveal-hold.js";
import { arrangeScene, sceneOptions, sceneVillain } from "../debug-scenes.js";
import {
  HEROES,
  isDifficulty,
  isHeroId,
  isModuleId,
  isVillainId,
  loadPackBuilder,
  moduleName,
  needsPackBuilder,
  packBuilderLoaded,
  recommendedModule,
  VILLAINS,
  type BuiltDeck,
  type DealOptions,
  type HeroId,
  type VillainId,
} from "../model.js";
import { STARTER, chosenDeck } from "../decks/chosen-deck.js";
import { dealVerdict } from "../decks/deal-gate.js";
import { browserDeckStore } from "../decks/deck-store.js";
import type { RoomGame } from "../room/index.js";
import { startGame, type GameHandle } from "../test-site/player.js";
import {
  addressAllows,
  capture,
  keep,
  keepBoardPicture,
  loadKept,
  restore,
  type InProgress,
} from "../record/in-progress.js";
import { BattleTable } from "../table.js";
import { type Beat, boardViewport, dock, dockTitle, element, gameMenu, pileCount, restart } from "./dom.js";
import {
  assignDiscardOpen,
  choicePicks,
  firedBeforeAsking,
  flying,
  freePlayHero,
  heldEncounter,
  model,
  moveViews,
  parkedViews,
  reacting,
  revealWindowHeld,
  roomy,
  setActionCard,
  setAimTarget,
  setAnsweredHeld,
  setFeed,
  setFlying,
  setFreePlayHero,
  setHeldEncounter,
  setHeldReveal,
  setLastQuestion,
  setMenuCard,
  setPresented,
  setReacting,
  setReadingCard,
  setReleaseHeld,
  setRevealWindowHeld,
  setStaged,
  setState,
  setStoryFrom,
  staged,
  state,
} from "./state.js";
import { presenting } from "./present.js";
import { placeLabels } from "./place-labels.js";
import { hoverCard, inspect, setDiscardOpen } from "./reading.js";
import { layoutHand, pinCard, placeDock, placeHoverCard } from "./layout.js";
import { awaitsTarget, discarding, landed, pick } from "./picking.js";
import { foundAt, paintFeed, pushFeed, say, story } from "./dock.js";
import { guardsCalled } from "./nameplates.js";
import { feedLineOf } from "./present-effects.js";
import { render } from "./render.js";
import { rememberAtTable } from "./shelf.js";

export let table: BattleTable | undefined;

// ── Starting a game ───────────────────────────────────────────────────────────────────────────────────────────────
function seedFromUrl(): number | undefined {
  const seed = Number(new URLSearchParams(location.search).get("seed"));
  return Number.isInteger(seed) && seed > 0 ? seed : undefined;
}

// ── Which villain ─────────────────────────────────────────────────────────────────────────────────────────────────
// The campaign shelf's box is the villain Play deals, and what Try Again deals again; the game in progress keeps its
// own. `?villain=klaw` in the address picks one for that page (tests, scenes, the play hook); otherwise the last
// choice on this device, and Rhino on a first visit.
export const villainName = (id: VillainId) => VILLAINS.find((villain) => villain.id === id)!.name;
function initialVillain(): VillainId {
  const asked = new URLSearchParams(location.search).get("villain");
  if (isVillainId(asked)) return asked;
  try {
    const saved = localStorage.getItem("battle-villain");
    if (isVillainId(saved)) return saved;
  } catch {
    // Private windows may refuse storage: Rhino it is.
  }
  return "rhino";
}
let villainChoice: VillainId = initialVillain();
/** The villain of the game on the table. */
export let villainDealt: VillainId = villainChoice;

export function setVillainChoice(villain: VillainId) {
  villainChoice = villain;
  try {
    localStorage.setItem("battle-villain", villain);
  } catch {
    // The choice just lasts this visit.
  }
  // An address that named a villain follows the choice, so a reload deals the one chosen.
  const params = new URLSearchParams(location.search);
  if (params.has("villain")) {
    params.set("villain", villain);
    history.replaceState(history.state, "", `${location.pathname}?${params.toString()}${location.hash}`);
  }
}

// ── Which hero ────────────────────────────────────────────────────────────────────────────────────────────────────
// The hero Play deals, with their starter deck. As with the villain, `?hero=captain-marvel` in the address picks one
// for that page (tests, the play hook); otherwise the last choice on this device (`battle-hero`, which the room's
// bench will save when it offers the choice on screen), and Spider-Man on a first visit.
export const heroName = (id: HeroId) => HEROES.find((hero) => hero.id === id)!.name;
function initialHero(): HeroId {
  const asked = new URLSearchParams(location.search).get("hero");
  if (isHeroId(asked)) return asked;
  try {
    const saved = localStorage.getItem("battle-hero");
    if (isHeroId(saved)) return saved;
  } catch {
    // Private windows may refuse storage: Spider-Man it is.
  }
  return "spider-man";
}
const heroChoice: HeroId = initialHero();
/** The hero of the game on the table. */
export let heroDealt: HeroId = heroChoice;
/** The name of the deck the hero was dealt, when it is one built at the bench (null for their starter deck). */
let deckDealt: string | null = null;

// ── Which difficulty and modules ──────────────────────────────────────────────────────────────────────────────────
// Standard with the villain's recommended module, unless the address asks otherwise for that page (`?difficulty=expert`,
// `?modules=legions_of_hydra`, comma-separated for more than one) or Free Play's tray chose them. A campaign box
// always deals Standard with its recommended module; Try again deals what the last game had.
function addressEncounter(): Pick<DealOptions, "difficulty" | "modules"> {
  const params = new URLSearchParams(location.search);
  const difficulty = params.get("difficulty");
  const modules = (params.get("modules") ?? "").split(",").filter(isModuleId);
  return {
    ...(isDifficulty(difficulty) ? { difficulty } : {}),
    ...(modules.length ? { modules: [...new Set(modules)] } : {}),
  };
}
export let encounterChoice: Pick<DealOptions, "difficulty" | "modules"> = addressEncounter();
export function setEncounterChoice(value: typeof encounterChoice) {
  encounterChoice = value;
}

// ── Free Play's game ──────────────────────────────────────────────────────────────────────────────────────────────
// The game Free Play's tray built (its hero, difficulty and modules) is the one Play, Try again and a reload deal,
// until a campaign box deals one of its own. Kept for this tab (`battle-free-play`), beside `battle-at-table`, so the
// reload that a code change brings deals it again. An address naming a hero or the encounter wins over it.
export const FREE_PLAY = "battle-free-play";
/**
 * The hero's chosen deck (`decks/chosen-deck.ts`: the bench or Free Play's deck slot), as the deal takes it, when the
 * table can deal it (`decks/deal-gate.ts`); otherwise the starter deck, and a note saying why when a chosen deck was
 * held back (deleted, no longer legal, or of an aspect not yet on the table).
 */
function chosenBuiltDeck(hero: HeroId): { deck?: BuiltDeck; note?: string } {
  const id = chosenDeck(hero);
  if (id === STARTER) return {};
  const saved = browserDeckStore().get(id);
  if (!saved) return {};
  const verdict = dealVerdict(saved);
  if (verdict.ok) return { deck: verdict.deck };
  return {
    note: `${saved.name} couldn't be dealt (${verdict.reason}), so ${heroName(hero)} plays their starter deck.`,
  };
}
export function chooseFreePlay(game: RoomGame | null) {
  setFreePlayHero(game?.hero ?? null);
  encounterChoice = {
    ...(game?.difficulty ? { difficulty: game.difficulty } : {}),
    ...(game?.modules ? { modules: game.modules } : {}),
  };
  try {
    if (game) sessionStorage.setItem(FREE_PLAY, JSON.stringify(game));
    else sessionStorage.removeItem(FREE_PLAY);
  } catch {
    // Private windows may refuse storage: a reload deals the campaign's game.
  }
}

/**
 * What the game on the table was dealt with beyond its matchup, in words: a deck built at the bench, then "Expert ·
 * Legions of Hydra" ("" for none of them).
 */
export function encounterNote(): string {
  const { difficulty, modules } = model.encounter;
  const recommended = modules.length === 1 && modules[0] === recommendedModule(villainDealt);
  return [
    ...(deckDealt ? [deckDealt] : []),
    ...(difficulty === "expert" ? ["Expert"] : []),
    ...(recommended ? [] : modules.map(moduleName)),
  ].join(" · ");
}

function paintMatchup() {
  const hero = heroName(heroDealt);
  const villain = villainName(villainDealt);
  const note = encounterNote();
  const extra = note ? ` · ${note}` : "";
  document.title = `${hero} vs. ${villain}${extra} · Marvel Champions`;
  element("matchup").textContent = `${hero} vs. ${villain}${extra}`;
  const title = element("menu-title");
  title.replaceChildren(`${hero} `, Object.assign(document.createElement("i"), { textContent: "vs." }), ` ${villain}`);
  if (note)
    title.append(Object.assign(document.createElement("small"), { className: "menu-title-note", textContent: note }));
}

/** A game has been dealt in this page, so a `?scene=` set-up has had its turn. */
let sceneDealt = false;
/** The game on the table, as the test site saves it to the player's record (null when nothing is saved). */
export let gameSaved: GameHandle | null = null;

/** A kept game being picked up didn't play back the same on this code (`record/in-progress.ts`). */
class NotPickedUp extends Error {}

function deal(kept: InProgress | null = null) {
  if (gameMenu.open) gameMenu.close();
  setLastQuestion("");
  setMenuCard(null);
  setActionCard(null);
  restart.disabled = true;
  setFlying(false);
  assignDiscardOpen(false);
  choicePicks.clear();
  setStaged(null);
  setAnsweredHeld(null);
  setReleaseHeld(null);
  setRevealWindowHeld(null);
  setHeldEncounter(null);
  firedBeforeAsking.clear();
  foundAt.clear();
  setHeldReveal(undefined);
  setReadingCard(null);
  setAimTarget(null);
  setReacting(null);
  parkedViews.clear();
  // Every card from the last game leaves the table, even one left standing aside when it ended.
  table?.newGame();
  setFeed([]);
  paintFeed();
  const seed = seedFromUrl() ?? Math.floor(Math.random() * 2 ** 31) + 1;
  // Dev builds only: `?scene=crowded` skips the mulligan and lays out a busy table for checking the presentation.
  // A set-up is the first game's only: Try again or New game after it starts a real game from the opening (no threat
  // already on the scheme), and the address drops it so a reload does too.
  const params = new URLSearchParams(location.search);
  if (sceneDealt && params.has("scene")) {
    params.delete("scene");
    const query = params.toString();
    history.replaceState(history.state, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
  }
  sceneDealt = true;
  // A scene names its own villain (Rhino unless it says Klaw).
  const sceneName = kept ? "" : (params.get("scene") ?? "");
  const arrange = import.meta.env.DEV ? arrangeScene(sceneName) : undefined;
  const villain = kept ? kept.replay.deal.villain : arrange ? sceneVillain(sceneName) : villainChoice;
  // The scenes are laid out with Spider-Man's cards. Otherwise the hero chosen now (the bench may have changed it since
  // the page opened), with their chosen deck when the table can deal it.
  const scene = sceneOptions(sceneName);
  const hero = kept
    ? kept.replay.deal.hero
    : arrange && !scene.anyHero
      ? "spider-man"
      : (freePlayHero ?? initialHero());
  const deck = arrange || kept ? null : chosenBuiltDeck(hero);
  // A kept game is played back, its log from the beats each move made (no beats shown): the table opens settled.
  const pickedUp: Beat[][] = [];
  keeping = false;
  if (kept) {
    if (!restore(kept, model, (played) => pickedUp.push([...played.beats]))) throw new NotPickedUp();
    // Try again and a reload deal this game's matchup, as if it had been dealt from the room.
    const { deal: was } = kept.replay;
    setVillainChoice(villain);
    setFreePlayHero(hero);
    encounterChoice = { difficulty: was.difficulty, modules: was.modules };
    rememberAtTable(villain);
  } else
    model.reset(
      arrange
        ? { hero, villain, seed, arrange, ...(scene.modules ? { modules: scene.modules } : {}) }
        : { hero, villain, seed, mulligan: true, ...encounterChoice, ...(deck?.deck ? { deck: deck.deck } : {}) },
    );
  heroDealt = hero;
  deckDealt = kept ? (kept.replay.deal.deck?.name ?? null) : (deck?.deck?.name ?? null);
  villainDealt = villain;
  // A set-up or a chosen shuffle is a check, not a game: it never goes on a record.
  // The finish scene is the exception when the address asks for it (`&record=1`, the driven win's browser test): it
  // is there to follow a win onto the record. Without it, opening the scene on Adam's table adds no win to his record.
  const recorded = scene.recorded && params.get("record") === "1";
  gameSaved = kept
    ? kept.record && { ...kept.record }
    : (arrange && !recorded) || seedFromUrl() !== undefined
      ? null
      : startGame(villain);
  // Kept in this browser as it is played (a set-up is a check, and leaves a kept game be): this game replaces it.
  // A remote-played page (`?remote`, Claude's games) is never picked up again, so it isn't kept either.
  keeping = !arrange && !params.has("remote");
  // A new game's board isn't the last one's: its picture goes until this one's is taken.
  if (!kept && keeping) keepBoardPicture(null);
  keepGame();
  setStoryFrom(story.length);
  paintMatchup();
  // The table opens with what the scenario's setup already did (Ultron's Drones environment and the first Drone off
  // the player's deck): the log says so, so nothing on it is there unexplained.
  for (const note of model.setupNotes) {
    story.push(note);
    pushFeed({ text: note, icon: "deck", tone: "villain" });
  }
  if (deck?.note) {
    story.push(deck.note);
    pushFeed({ text: deck.note, icon: "deck", tone: "hero" });
  }
  setState(model.snapshot());
  setPresented(state.beats);
  if (kept) {
    for (const beats of pickedUp) for (const beat of beats) if (beat.text) story.push(beat.text);
    // The log shows the last few lines as they were (it holds six).
    for (const beat of pickedUp.slice(-4).flat()) {
      const line = feedLineOf(beat);
      if (line) pushFeed(line);
    }
    pushFeed({ text: "Picked up where you left off", icon: "action", tone: "hero" });
  }
  paintFeed();
  if (!table) {
    table = new BattleTable(element("space"), boardViewport, {
      onPick: pick,
      onHover: hoverCard,
      onLanded: landed,
      onDismissDiscard: () => setDiscardOpen(false),
      onDraw: () => {
        perfTime("main.labels", placeLabels);
        perfTime("main.dock", placeDock);
        perfTime("main.hover", placeHoverCard);
      },
      onDiscardLanded: (count) => {
        pileCount.textContent = String(count);
      },
    });
    // Dev builds expose the scene for checking it from the console and from scripted screenshots.
    if (import.meta.env.DEV) (window as unknown as { battleTable?: BattleTable }).battleTable = table;
  }
  if (!roomy.matches)
    table?.setBottomReserve(
      Math.max(0, boardViewport.getBoundingClientRect().bottom - dock.getBoundingClientRect().top),
    );
  // Every picture this game can show starts loading now, so no card turns over black (online they download).
  table?.preload(model.pictures());
  layoutHand();
  render();
  // Picked up mid-game: encounter cards dealt facedown and not yet revealed lie by their enemies, as after an undo.
  if (kept)
    for (const id of state.facedownEncounters)
      table?.dealEncounter(id, state.facedownBoosts.find((boost) => boost.id === id)?.enemy ?? null);
  inspect(state.hand.find((card) => card.playable)?.id ?? state.hero.id);
  restart.disabled = false;
  placeLabels();
}

/** Whether the game on the table is kept in this browser as it is played (`record/in-progress.ts`). */
let keeping = false;
/** Keeps the game on the table as it stands now, or drops it once it has ended. */
export function keepGame() {
  if (!keeping) return;
  keep(capture(model, { version: import.meta.env.VITE_TABLE_VERSION ?? "dev", record: gameSaved }));
  keepBoardSoon();
}

/** How long the board stands still before its picture is taken, and how many times a busy table is tried again. */
const BOARD_PICTURE_AFTER_MS = 1500;
const BOARD_PICTURE_TRIES = 8;
const BOARD_PICTURE_AGAIN_MS = 6000;
let boardTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * Takes the board's picture once it has settled after a move, for the room's table under Continue (Adam, 2026-12-03:
 * "when there is a continue game we need the table to show the mat with the cards on"). Only while a game is kept.
 */
function keepBoardSoon(tries = 0, again = true, after = BOARD_PICTURE_AFTER_MS) {
  clearTimeout(boardTimer);
  boardTimer = setTimeout(() => {
    if (!keeping || !table || !loadKept()) return;
    const picture = table.boardPicture();
    if (!picture) {
      if (tries < BOARD_PICTURE_TRIES) keepBoardSoon(tries + 1, again);
      return;
    }
    keepBoardPicture(picture);
    // Once more a little later: a card's picture still loading (a freshly dealt hero) is blank in the first.
    if (again) keepBoardSoon(0, false, BOARD_PICTURE_AGAIN_MS);
  }, after);
}

/** The game kept in this browser that this page may pick up; null when there is none, or the address asks for another. */
export function keptGame(): InProgress | null {
  const kept = loadKept();
  return kept && addressAllows(kept, location.search) ? kept : null;
}

/**
 * Picks the kept game up on the table. False, with the kept game dropped, when it doesn't play back the same on this
 * code (an older version's, or a fix pulled since): the caller opens what it would have without it.
 */
export function pickUp(kept: InProgress): boolean {
  // A pack game whose cards haven't loaded (`waitForPack` failed) is kept for the next try, not dropped as unplayable.
  if (packNotReady(kept)) return false;
  guardsCalled.clear();
  pinCard(null);
  table?.holdReveal(false);
  try {
    deal(kept);
    return true;
  } catch (error) {
    if (!(error instanceof NotPickedUp)) console.error(error);
    keeping = false;
    keep(null);
    return false;
  }
}

/** A kept game that deals from wave 1's builder before it has loaded (`model.ts`, `loadPackBuilder`). */
function packNotReady(kept: InProgress): boolean {
  return !packBuilderLoaded() && needsPackBuilder(kept.replay.deal.villain, kept.replay.deal.modules);
}

/**
 * Loads wave 1's builder before `then` when `kept` needs it; `then` runs either way (a failed load leaves the kept game
 * for the next try: `pickUp` refuses it without dropping it).
 */
export function waitForPack(kept: InProgress | null, then: () => void): void {
  if (!kept || !packNotReady(kept)) return then();
  void loadPackBuilder().then(then, (error: unknown) => {
    console.error(error);
    then();
  });
}

/** The villain and modules the next `deal()` of a new game deals: a dev set-up's own on the page's first deal. */
function nextDealt(): { villain: VillainId; modules: readonly string[] | undefined } {
  const sceneName = sceneDealt ? "" : (new URLSearchParams(location.search).get("scene") ?? "");
  return import.meta.env.DEV && arrangeScene(sceneName)
    ? { villain: sceneVillain(sceneName), modules: sceneOptions(sceneName).modules }
    : { villain: villainChoice, modules: encounterChoice.modules };
}

let packWaiting = false;
export function start() {
  // Green Goblin, or a Core villain with a pack's module, deals from every box's cards, which the page loads only for
  // such a game (`loadPackBuilder`): fetch them first. A second press while they load does nothing.
  const next = nextDealt();
  if (!packBuilderLoaded() && needsPackBuilder(next.villain, next.modules)) {
    if (packWaiting) return;
    packWaiting = true;
    restart.disabled = true;
    void loadPackBuilder().then(
      () => {
        packWaiting = false;
        start();
      },
      (error: unknown) => {
        packWaiting = false;
        dockTitle.textContent = "Couldn't load this game's cards. Reload the page to try again.";
        restart.disabled = false;
        console.error(error);
      },
    );
    return;
  }
  // A new game calls out its guard minions afresh (instance ids repeat from game to game).
  guardsCalled.clear();
  pinCard(null);
  table?.holdReveal(false);
  try {
    deal();
  } catch (error) {
    dockTitle.textContent = error instanceof Error ? error.message : "Could not open the table.";
    restart.disabled = false;
    console.error(error);
  }
}
/** Undo the last move; `message` is what the feed says about it. */
export function undoMove(message = "Move undone") {
  if (presenting || flying || discarding || !model.undo()) return;
  if (gameSaved) {
    gameSaved.undone = true;
    keepGame();
  }
  setState(model.snapshot());
  setPresented(state.beats);
  const view = moveViews.get(state.beats);
  setStaged(view?.staged ?? null);
  setHeldEncounter(view?.reveal?.id ?? null);
  setReacting(view?.reacting ?? null);
  setRevealWindowHeld(heldEncounter && revealWindowFor(state, reacting, heldEncounter) ? heldEncounter : null);
  setAnsweredHeld(null);
  setReleaseHeld(null);
  setAimTarget(view?.aim ?? null);
  setActionCard(null);
  setMenuCard(null);
  assignDiscardOpen(false);
  choicePicks.clear();
  table?.reconcileEncounters([]);
  say(message);
  render();
  for (const id of state.facedownEncounters)
    table?.dealEncounter(id, state.facedownBoosts.find((boost) => boost.id === id)?.enemy ?? null);
  for (const card of view?.parked ?? []) {
    table?.revealEncounter(card);
    table?.parkEncounter(card.id);
  }
  if (view?.reveal) {
    // Full size only when it waits on a reaction to its reveal; a card's own question shows it at table size.
    if (revealWindowHeld) table?.holdReveal(true);
    table?.revealEncounter(view.reveal);
  }
  // An event being paid for waits where payments put it, not on the hero.
  if (staged?.type === "event" && !state.payment) {
    if (awaitsTarget(staged.id)) table?.holdEvent(staged.id);
    else table?.channelEvent(staged.id);
  }
  inspect(heldEncounter ?? state.hero.id);
}

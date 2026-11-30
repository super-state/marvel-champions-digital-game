/**
 * The one card pool this app runs: Core, wave 1 and cycles 1 to 10's shipped-so-far packs (cycle 10: the Civil War box and the Wonder Man and Hercules packs)
 * (PLAN.md Phase 7). Every scene, the deck screens and the engine worker read the app's pool from here
 * — never from `@mc/content`'s `CORE_*` exports or `@mc/cards`' `CORE_DEPS`
 * directly — so the client can only ever run one pool at a time and adding a
 * later wave is a one-file change.
 *
 * `playableScenario` is the app's scenario builder: it hands a scenario to
 * its own wave's builder (Core's, wave 1's, cycle 1's, cycle 2's, cycle 3's or cycle 4's) and widens the game's
 * card pool to every playable card, so any deck can sit at any scenario.
 */
import { placeHeroShelfPacks } from "../packs/custom-placement.js";
import { customContentPrefsNow, type CustomPlacement } from "../packs/custom-content-prefs.js";
import {
  PLAYABLE_DEPS,
  PLAYABLE_SCENARIO_RECORDS,
  UNSCRIPTED_ENCOUNTER_SET_IDS,
  playableScenario,
  type PlayableScenarioOptions,
} from "@mc/cards";
import {
  BKW_CYCLE,
  BKW_PACK,
  ANT_CYCLE,
  ANT_PACK,
  CAP_CYCLE,
  CAP_PACK,
  CORE_CYCLE,
  CORE_ENCOUNTER_SETS,
  CORE_PACK,
  CORE_SCENARIOS,
  CORE_STARTER_DECKS,
  DRAX_CYCLE,
  DRAX_PACK,
  DRS_CYCLE,
  DRS_PACK,
  GAM_CYCLE,
  GAM_PACK,
  GMW_CYCLE,
  GMW_PACK,
  GOB_CYCLE,
  GOB_PACK,
  HLK_CYCLE,
  HLK_PACK,
  HOOD_CYCLE,
  HOOD_PACK,
  IRONHEART_CYCLE,
  IRONHEART_PACK,
  MUT_GEN_CYCLE,
  MUT_GEN_PACK,
  CYCLOPS_CYCLE,
  CYCLOPS_PACK,
  PHOENIX_CYCLE,
  PHOENIX_PACK,
  WOLV_CYCLE,
  WOLV_PACK,
  STORM_CYCLE,
  STORM_PACK,
  MOJO_CYCLE,
  MOJO_PACK,
  GAMBIT_CYCLE,
  GAMBIT_PACK,
  ROGUE_CYCLE,
  ROGUE_PACK,
  NEXT_EVOL_CYCLE,
  NEXT_EVOL_PACK,
  PSYLOCKE_CYCLE,
  PSYLOCKE_PACK,
  ANGEL_CYCLE,
  ANGEL_PACK,
  X23_CYCLE,
  X23_PACK,
  DEADPOOL_CYCLE,
  DEADPOOL_PACK,
  MSM_CYCLE,
  MSM_PACK,
  MTS_CYCLE,
  MTS_PACK,
  NEBU_CYCLE,
  NEBU_PACK,
  NOVA_CYCLE,
  NOVA_PACK,
  QSV_CYCLE,
  QSV_PACK,
  RON_CYCLE,
  RON_PACK,
  SCW_CYCLE,
  SCW_PACK,
  SM_CYCLE,
  SM_PACK,
  SPDR_CYCLE,
  SPDR_PACK,
  SPIDERHAM_CYCLE,
  SPIDERHAM_PACK,
  STLD_CYCLE,
  STLD_PACK,
  THOR_CYCLE,
  THOR_PACK,
  TOAFK_CYCLE,
  TOAFK_PACK,
  TRORS_CYCLE,
  TRORS_PACK,
  TWC_CYCLE,
  TWC_PACK,
  VALK_CYCLE,
  VALK_PACK,
  VISION_CYCLE,
  VISION_PACK,
  VNM_CYCLE,
  VNM_PACK,
  WARM_CYCLE,
  WARM_PACK,
  WAVE1_ENCOUNTER_SETS,
  WAVE1_SCENARIOS,
  WAVE1_STARTER_DECKS,
  WAVE2_ENCOUNTER_SETS,
  WAVE2_SCENARIOS,
  WAVE2_STARTER_DECKS,
  WAVE3_ENCOUNTER_SETS,
  WAVE3_SCENARIOS,
  WAVE3_STARTER_DECKS,
  WAVE4_ENCOUNTER_SETS,
  WAVE4_SCENARIOS,
  WAVE4_STARTER_DECKS,
  WAVE5_ENCOUNTER_SETS,
  WAVE5_SCENARIOS,
  WAVE5_STARTER_DECKS,
  WAVE6_ENCOUNTER_SETS,
  WAVE6_STARTER_DECKS,
  WAVE7_ENCOUNTER_SETS,
  WAVE7_SCENARIOS,
  WAVE7_STARTER_DECKS,
  WAVE8_ENCOUNTER_SETS,
  WAVE8_SCENARIOS,
  WAVE8_STARTER_DECKS,
  AOA_CYCLE,
  AOA_PACK,
  ICEMAN_CYCLE,
  ICEMAN_PACK,
  JUBILEE_CYCLE,
  JUBILEE_PACK,
  NCRAWLER_CYCLE,
  NCRAWLER_PACK,
  MAGNETO_CYCLE,
  MAGNETO_PACK,
  MUT_GEN_SCENARIOS,
  MOJO_SCENARIOS,
  WSP_CYCLE,
  WSP_PACK,
  AOS_CYCLE,
  AOS_PACK,
  BP_CYCLE,
  BP_PACK,
  SILK_CYCLE,
  SILK_PACK,
  FALCON_CYCLE,
  FALCON_PACK,
  WINTER_CYCLE,
  WINTER_PACK,
  TT_CYCLE,
  TT_PACK,
  CW_CYCLE,
  CW_PACK,
  SYNTHEZOID_CYCLE,
  SYNTHEZOID_PACK,
  WONDER_MAN_CYCLE,
  WONDER_MAN_PACK,
  HERCULES_CYCLE,
  HERCULES_PACK,
  WAVE9_ENCOUNTER_SETS,
  WAVE9_SCENARIOS,
  WAVE9_STARTER_DECKS,
  WAVE10_ENCOUNTER_SETS,
  WAVE10_SCENARIOS,
  WAVE10_STARTER_DECKS,
  FNE_CYCLE,
  FNE_PACK,
  FNE_STARTER_DECKS,
  FNE_SCENARIOS,
  JJ_CYCLE,
  JJ_PACK,
  JJ_STARTER_DECKS,
  LUKE_CAGE_CYCLE,
  LUKE_CAGE_PACK,
  LUKE_CAGE_STARTER_DECKS,
  WAVE11_ENCOUNTER_SETS,
  SHADOWLAND_CYCLE,
  SHADOWLAND_PACK,
  SHADOWLAND_SCENARIOS,
  poolVersionOf,
  type AnyCard,
  type Cycle,
  type EncounterSet,
  type Pack,
  type Scenario,
  type StarterDeck,
} from "@mc/content";
import type { EngineDeps } from "@mc/engine";
import { POOL_CARDS } from "./pool-cards.js";
import type { ShelfPack } from "../view/roster-shelves.js";
import { packEncounterSetRecords, packScenarioRecords, scenarioWithPacks } from "@mc/mod-sdk/game";
import { useGamePool } from "./game-deps.js";
import { loadedPacks } from "../packs/pack-registry.js";
import {
  depsWithPacks,
  isHouseRulePack,
  packsOwningContent,
  poolWithPacks,
  seatsWithPackDecks,
  type PackRuntime,
} from "../packs/pack-runtime.js";

// Defined in `pool-cards.ts` so the build can read it without the rules engine; re-exported so this stays the one import site.
export { POOL_CARDS };

/** Every card in `POOL_CARDS`, by id — the one lookup every setup screen needs (a scenario's villain/main scheme, a deck's identity, a seat's hero). Built once, from the pool alone, so no screen keeps its own copy. */
export const CARDS_BY_ID: ReadonlyMap<string, AnyCard> = new Map(POOL_CARDS.map((card) => [card.id as string, card]));

/** Every encounter set the app's pool knows (Core's plus every wave 1 and cycle 1 pack's), for a screen that names one (a scenario's own sets, a modular set picker, an encounter deck preview). `WAVE1_ENCOUNTER_SETS` and `WAVE2_ENCOUNTER_SETS` deliberately exclude Core's own sets (`@mc/content`'s own doc comment), so all three are combined here. */
export const POOL_ENCOUNTER_SETS: readonly EncounterSet[] = [
  ...CORE_ENCOUNTER_SETS,
  ...WAVE1_ENCOUNTER_SETS,
  ...WAVE2_ENCOUNTER_SETS,
  ...WAVE3_ENCOUNTER_SETS,
  ...WAVE4_ENCOUNTER_SETS,
  ...WAVE5_ENCOUNTER_SETS,
  ...WAVE6_ENCOUNTER_SETS,
  ...WAVE7_ENCOUNTER_SETS,
  ...WAVE8_ENCOUNTER_SETS,
  // Cycle 9 minus the sets `@mc/cards` has not scripted yet (`playable/unscripted.ts`: Trickster Magic, Techno, Whiteout, and the two Trickster Takeover villains' sets).
  ...WAVE9_ENCOUNTER_SETS.filter((set) => !UNSCRIPTED_ENCOUNTER_SET_IDS.has(set.id as string)),
  // Cycle 10: Civil War's sixteen modular sets, four leaders' sets and difficulty sets, both hero packs' nemesis sets and All Versus All.
  ...WAVE10_ENCOUNTER_SETS.filter((set) => !UNSCRIPTED_ENCOUNTER_SET_IDS.has(set.id as string)),
  // Cycle 11: Fear No Evil's, Jessica Jones' and Luke Cage's sets and Shadowland's seven (unlocked 2026-10-22).
  ...WAVE11_ENCOUNTER_SETS.filter((set) => !UNSCRIPTED_ENCOUNTER_SET_IDS.has(set.id as string)),
];

/**
 * The five Core modular encounter sets a table setup may pick between
 * (docs/phase4-screen-gaps.md §5): every other Core encounter set is a
 * villain's own set, a nemesis set, or a difficulty set (Standard/Expert), not
 * a modular a scenario picks at setup. Wave 1's own scenarios (Green Goblin's
 * Risky Business/Mutagen Formula) each recommend a set of their own
 * ("power_drain", "goblin_gimmicks") that isn't one of these five — those stay
 * pickable too, via `view/modular-sets.ts`'s `modularSetCandidatesFor`, which
 * adds a scenario's own recommended set(s) to this fixed list rather than
 * replacing it.
 */
export const CORE_MODULAR_SET_IDS: readonly string[] = [
  "bomb_scare",
  "masters_of_evil",
  "under_attack",
  "legions_of_hydra",
  "the_doomsday_chair",
];

/** Every ability script for `POOL_CARDS` (Core's own scripts included — every wave's registry starts from `CORE_ABILITIES`). */
export const POOL_DEPS: EngineDeps = PLAYABLE_DEPS;

export interface PoolView {
  readonly packs: readonly PackRuntime[];
  readonly cards: readonly AnyCard[];
  readonly cardsById: ReadonlyMap<string, AnyCard>;
  readonly deps: EngineDeps;
}

const BASE_VIEW: PoolView = { packs: [], cards: POOL_CARDS, cardsById: CARDS_BY_ID, deps: POOL_DEPS };
let view: PoolView = BASE_VIEW;

/**
 * The pool and deps with `packs` added (the base ones, untouched, for none). Throws if a pack shadows a base card or
 * ability. A game's view (`poolViewOfPacks`) applies its house rules' trait additions; the app's browsing view
 * (`currentPool`) passes `houseRules: false`, so installing a house rule never changes a card outside a game that has it on.
 */
export function poolViewWithPacks(packs: readonly PackRuntime[], houseRules = true): PoolView {
  if (packs.length === 0) return BASE_VIEW;
  const cards = poolWithPacks(POOL_CARDS, packs, houseRules);
  return {
    packs,
    cards,
    cardsById: new Map(cards.map((card) => [card.id as string, card])),
    deps: depsWithPacks(POOL_DEPS, packs),
  };
}

const VIEWS = new WeakMap<object, PoolView>();

/**
 * `poolViewWithPacks` cached per `packs` array, so the engine worker and the main thread's game scenes build a game's merged
 * pool and deps once, not per command or per frame. The one derivation both sides use for an existing game.
 */
export function poolViewOfPacks(packs: readonly PackRuntime[] | undefined): PoolView {
  if (!packs || packs.length === 0) return BASE_VIEW;
  let view = VIEWS.get(packs);
  if (!view) {
    view = poolViewWithPacks(packs);
    VIEWS.set(packs, view);
  }
  return view;
}

/**
 * The pool the app runs right now: `POOL_CARDS` plus the cards of every installed pack that loaded
 * (`packs/active-packs.ts`), or `POOL_CARDS` itself when none did. The deck builder, pickers and anything that names a
 * card read this, not `POOL_CARDS`, wherever a pack's card could appear. Cached until the loaded packs change.
 */
export function currentPool(): readonly AnyCard[] {
  return currentPoolView().cards;
}

/** `currentPool()` by card id. */
export function currentCardsById(): ReadonlyMap<string, AnyCard> {
  return currentPoolView().cardsById;
}

/** The engine deps for `currentPool()`, with every loaded pack's abilities merged in. */
export function currentDeps(): EngineDeps {
  return currentPoolView().deps;
}

/** `POOL_VERSION`, plus every loaded pack's id and version: what a cache of anything derived from `currentPool()` is keyed by. */
export function currentPoolKey(): string {
  const packs = loadedPacks();
  return packs.length === 0
    ? POOL_VERSION
    : `${POOL_VERSION}+${packs.map((pack) => `${pack.id}@${pack.version}`).join(",")}`;
}

const STARTER_VIEWS = new WeakMap<object, readonly StarterDeck[]>();

/**
 * Every precon the app offers right now: `POOL_STARTER_DECKS` plus the precons of every loaded pack (a pack deck never
 * takes a base deck's id, `active-packs.ts`), or `POOL_STARTER_DECKS` itself when no pack is loaded. The same array until
 * the loaded packs change, so what is cached against it stays valid.
 */
export function currentStarterDecks(): readonly StarterDeck[] {
  const packs = loadedPacks();
  if (packs.length === 0) return POOL_STARTER_DECKS;
  let decks = STARTER_VIEWS.get(packs);
  if (!decks) {
    decks = [...POOL_STARTER_DECKS, ...packs.flatMap((pack) => pack.decks)];
    STARTER_VIEWS.set(packs, decks);
  }
  return decks;
}

const SHELF_VIEWS = new WeakMap<object, Map<CustomPlacement, readonly ShelfPack[]>>();

/** The shelf every installed custom pack's heroes share, after every release wave (or first: Settings, issue #734). */
export { CUSTOM_SHELF_ID } from "../packs/custom-placement.js";

/**
 * `POOL_HERO_SHELF_PACKS` plus one entry per loaded pack's code, where the player's custom content placement puts it
 * (`packs/custom-placement.ts`): on the shared "Custom packs" shelf after the last wave or before the first, or beside
 * the wave the pack names. A pack hero's precon so lands on a shelf instead of being dropped as a pack the roster does
 * not know.
 */
export function currentHeroShelfPacks(
  placement: CustomPlacement = customContentPrefsNow().placement,
): readonly ShelfPack[] {
  const packs = loadedPacks();
  if (packs.length === 0) return POOL_HERO_SHELF_PACKS;
  let views = SHELF_VIEWS.get(packs);
  if (!views) {
    views = new Map();
    SHELF_VIEWS.set(packs, views);
  }
  let shelf = views.get(placement);
  if (!shelf) {
    shelf = placeHeroShelfPacks(
      POOL_HERO_SHELF_PACKS,
      // A house rule brings no hero of its own: it has no shelf entry.
      packs
        .filter((pack) => !isHouseRulePack(pack))
        .map((pack) => ({
          id: pack.id,
          codes: pack.decks.map((deck) => deck.packCode as string),
          ...(pack.wave ? { wave: pack.wave } : {}),
        })),
      placement,
    );
    views.set(placement, shelf);
  }
  return shelf;
}

const SCENARIO_VIEWS = new WeakMap<object, readonly Scenario[]>();
const SET_VIEWS = new WeakMap<object, readonly EncounterSet[]>();

/**
 * `POOL_SCENARIOS` plus the scenarios of every loaded pack (`packScenarioRecords`), or `POOL_SCENARIOS` itself when no pack
 * brings one. The same array until the loaded packs change. The scenario picker reads this (a game in progress reads
 * `game-deps.ts`'s `gameScenarios()`, from its own packs); the base game's own tables (achievements, unlocks, stats) keep `POOL_SCENARIOS`.
 */
export function currentScenarios(): readonly Scenario[] {
  const packs = loadedPacks();
  const own = packScenarioRecords(packs);
  if (own.length === 0) return POOL_SCENARIOS;
  let scenarios = SCENARIO_VIEWS.get(packs);
  if (!scenarios) {
    scenarios = [...POOL_SCENARIOS, ...own];
    SCENARIO_VIEWS.set(packs, scenarios);
  }
  return scenarios;
}

/** `POOL_ENCOUNTER_SETS` plus every loaded pack's encounter sets (names for its sets, and the pack's modular picks). */
export function currentEncounterSets(): readonly EncounterSet[] {
  const packs = loadedPacks();
  const own = packEncounterSetRecords(packs);
  if (own.length === 0) return POOL_ENCOUNTER_SETS;
  let sets = SET_VIEWS.get(packs);
  if (!sets) {
    sets = [...POOL_ENCOUNTER_SETS, ...own];
    SET_VIEWS.set(packs, sets);
  }
  return sets;
}

/** Whether `scenarioId` is one a loaded pack brings (not a base game scenario). */
export function isPackScenario(scenarioId: string): boolean {
  return packScenarioRecords(loadedPacks()).some((scenario) => (scenario.id as string) === scenarioId);
}

/** Whether `setId` is an encounter set a loaded pack brings. */
export function isPackEncounterSet(setId: string): boolean {
  return packEncounterSetRecords(loadedPacks()).some((set) => (set.id as string) === setId);
}

function currentPoolView(): PoolView {
  const packs = loadedPacks();
  if (view.packs !== packs && !(packs.length === 0 && view === BASE_VIEW)) {
    try {
      view = poolViewWithPacks(packs, false);
    } catch {
      // A pack that now collides with the base game (a newer app added the same code) must not break the app: base pool only.
      view = BASE_VIEW;
    }
    // Remember which array this answered for, so a failure is not retried on every read.
    view = { ...view, packs };
  }
  return view;
}

/** Every scenario, Core first (Rhino, Klaw, Ultron), then wave 1 (Risky Business, Mutagen Formula, Breakout), then cycle 1 (The Rise of Red Skull's five, and Kang), then cycle 2 (The Galaxy's Most Wanted's five), then cycle 3 (The Mad Titan's Shadow's five, and The Hood). */
export const POOL_SCENARIOS: readonly Scenario[] = [
  ...CORE_SCENARIOS,
  ...WAVE1_SCENARIOS,
  ...WAVE2_SCENARIOS,
  ...WAVE3_SCENARIOS,
  ...WAVE4_SCENARIOS,
  ...WAVE5_SCENARIOS,
  // Mutant Genesis' five and MojoMania's three (MaGog, Spiral, Mojo): the other cycle 6 hero packs define no scenarios.
  ...MUT_GEN_SCENARIOS,
  ...MOJO_SCENARIOS,
  // NeXt Evolution's five (Morlock Siege, On the Run, Juggernaut, Mister Sinister, Stryfe): the four hero packs define none.
  ...WAVE7_SCENARIOS,
  // Age of Apocalypse's five (Unus, Four Horsemen, Apocalypse, Dark Beast, En Sabah Nur): the four hero packs define none.
  ...WAVE8_SCENARIOS,
  // Agents of S.H.I.E.L.D.'s five (Black Widow, Batroc, M.O.D.O.K., Thunderbolts, Baron Zemo), as the playable pool has them: Thunderbolts' pool of ten without Techno and Whiteout. Trickster Takeover's two are not scripted yet and are not offered (`playable/unscripted.ts`).
  ...PLAYABLE_SCENARIO_RECORDS.filter((scenario) => WAVE9_SCENARIOS.some((s) => s.id === scenario.id)),
  // Civil War's four, one per leader (Iron Man, Captain Marvel, Captain America, Spider-Woman), as the playable pool has them.
  ...PLAYABLE_SCENARIO_RECORDS.filter((scenario) => WAVE10_SCENARIOS.some((s) => s.id === scenario.id)),
  // Fear No Evil's six (Art Museum Heist, The Getaway, Protection Racket, The Raft Breakout, Stop the Presses, Kingpin): the five underling scenarios are played against a villain picked at setup (`Scenario.villainOptions`). `@mc/cards` builds them from the record (`wave11Scenario`) before `PLAYABLE_SCENARIO_RECORDS` lists them, so they come from the content record here.
  ...FNE_SCENARIOS,
  // Shadowland's three (Shadows in the Night, Shadow Labyrinth, Heart of Shadow), each played against a villain picked at setup (`Scenario.villainOptions`, keyed by card). Also cycle 11 and unlocked with it.
  ...SHADOWLAND_SCENARIOS,
];

/** Every starter deck, Core's six precons first, then the six wave 1 hero packs', then cycle 1's six, then cycle 2's six (Groot, Rocket Raccoon, Star-Lord, Gamora, Drax, Venom), then cycle 3's six (Spectrum, Adam Warlock, Nebula, War Machine, Vision, Valkyrie). */
export const POOL_STARTER_DECKS: readonly StarterDeck[] = [
  ...CORE_STARTER_DECKS,
  ...WAVE1_STARTER_DECKS,
  ...WAVE2_STARTER_DECKS,
  ...WAVE3_STARTER_DECKS,
  ...WAVE4_STARTER_DECKS,
  ...WAVE5_STARTER_DECKS,
  ...WAVE6_STARTER_DECKS,
  ...WAVE7_STARTER_DECKS,
  ...WAVE8_STARTER_DECKS,
  // Maria Hill, Nick Fury, Black Panther, Silk, Falcon, Winter Soldier.
  ...WAVE9_STARTER_DECKS,
  // Tigra, Hulkling, Wonder Man and Hercules.
  ...WAVE10_STARTER_DECKS,
  // Daredevil and Echo (Fear No Evil's cast), then Jessica Jones and Luke Cage (their lists are stand-ins, not printed lists: `provenance.verified` is false).
  ...FNE_STARTER_DECKS,
  ...JJ_STARTER_DECKS,
  ...LUKE_CAGE_STARTER_DECKS,
];

/**
 * This build's pool version — bumps whenever `POOL_CARDS` changes shape, which retires an older save/deck against it.
 * It is a hash of the card data (`poolVersionOf`), not a hand-kept number: wave 9 (cycle 9: `aos`, `bp`, `silk`, `falcon`,
 * `winter`, `tt`) moved it once, when its cards joined `PLAYABLE_CARDS`. Trickster Takeover's scripts landing later on
 * this unreleased branch changes no card data, so it needs no second bump; un-gating its sets (`playable/unscripted.ts`)
 * never touches the pool either.
 */
export const POOL_VERSION: string = poolVersionOf(POOL_CARDS);

/**
 * Every physical product's own display name, by `Pack.code` (`Scenario.packCode`) — Core, all eight wave 1
 * packs and all six cycle 1 packs, not only the ones that define a scenario today, so a Title row naming a future scenario pack's own product
 * doesn't need this list touched again. `@mc/content` has no aggregated "every pack" export yet (PLAN.md Phase 7:
 * each pack module exports its own `*_PACK` constant), so this is that aggregate, scoped to what the app's pool
 * actually knows.
 */
export const POOL_PACKS: readonly Pack[] = [
  CORE_PACK,
  GOB_PACK,
  TWC_PACK,
  CAP_PACK,
  MSM_PACK,
  THOR_PACK,
  BKW_PACK,
  DRS_PACK,
  HLK_PACK,
  TRORS_PACK,
  TOAFK_PACK,
  ANT_PACK,
  WSP_PACK,
  QSV_PACK,
  SCW_PACK,
  GMW_PACK,
  STLD_PACK,
  GAM_PACK,
  DRAX_PACK,
  VNM_PACK,
  RON_PACK,
  MTS_PACK,
  NEBU_PACK,
  WARM_PACK,
  VISION_PACK,
  HOOD_PACK,
  VALK_PACK,
  SM_PACK,
  NOVA_PACK,
  IRONHEART_PACK,
  SPIDERHAM_PACK,
  SPDR_PACK,
  MUT_GEN_PACK,
  CYCLOPS_PACK,
  PHOENIX_PACK,
  WOLV_PACK,
  STORM_PACK,
  MOJO_PACK,
  GAMBIT_PACK,
  ROGUE_PACK,
  NEXT_EVOL_PACK,
  PSYLOCKE_PACK,
  ANGEL_PACK,
  X23_PACK,
  DEADPOOL_PACK,
  AOA_PACK,
  ICEMAN_PACK,
  JUBILEE_PACK,
  NCRAWLER_PACK,
  MAGNETO_PACK,
  AOS_PACK,
  BP_PACK,
  SILK_PACK,
  FALCON_PACK,
  WINTER_PACK,
  TT_PACK,
  CW_PACK,
  SYNTHEZOID_PACK,
  WONDER_MAN_PACK,
  HERCULES_PACK,
  FNE_PACK,
  JJ_PACK,
  LUKE_CAGE_PACK,
  SHADOWLAND_PACK,
];

/** A pack's own display name ("The Wrecking Crew") by its code ("twc"), falling back to the code itself if the pool ever names one this list doesn't have. */
export function packNameOf(code: string): string {
  return (
    POOL_PACKS.find((pack) => (pack.code as string) === code)?.name ??
    // An installed custom pack's cards and precons carry its id as their set and pack code.
    loadedPacks().find((pack) => pack.id === code)?.name ??
    code
  );
}

/**
 * Every `POOL_PACKS` entry paired with its own `Cycle` record — each pack module's own `*_CYCLE` export, not
 * derived or guessed, so a pack's cycle name/order here is exactly what `packages/content/src/data/<pack>/packs.ts`
 * prints. Order matches `POOL_PACKS`; every pack in the same cycle carries an identical `Cycle`.
 */
const POOL_PACK_CYCLES: readonly (readonly [Pack, Cycle])[] = [
  [CORE_PACK, CORE_CYCLE],
  [GOB_PACK, GOB_CYCLE],
  [TWC_PACK, TWC_CYCLE],
  [CAP_PACK, CAP_CYCLE],
  [MSM_PACK, MSM_CYCLE],
  [THOR_PACK, THOR_CYCLE],
  [BKW_PACK, BKW_CYCLE],
  [DRS_PACK, DRS_CYCLE],
  [HLK_PACK, HLK_CYCLE],
  [TRORS_PACK, TRORS_CYCLE],
  [TOAFK_PACK, TOAFK_CYCLE],
  [ANT_PACK, ANT_CYCLE],
  [WSP_PACK, WSP_CYCLE],
  [QSV_PACK, QSV_CYCLE],
  [SCW_PACK, SCW_CYCLE],
  [GMW_PACK, GMW_CYCLE],
  [STLD_PACK, STLD_CYCLE],
  [GAM_PACK, GAM_CYCLE],
  [DRAX_PACK, DRAX_CYCLE],
  [VNM_PACK, VNM_CYCLE],
  [RON_PACK, RON_CYCLE],
  [MTS_PACK, MTS_CYCLE],
  [NEBU_PACK, NEBU_CYCLE],
  [WARM_PACK, WARM_CYCLE],
  [VISION_PACK, VISION_CYCLE],
  [HOOD_PACK, HOOD_CYCLE],
  [VALK_PACK, VALK_CYCLE],
  [SM_PACK, SM_CYCLE],
  [NOVA_PACK, NOVA_CYCLE],
  [IRONHEART_PACK, IRONHEART_CYCLE],
  [SPIDERHAM_PACK, SPIDERHAM_CYCLE],
  [SPDR_PACK, SPDR_CYCLE],
  [MUT_GEN_PACK, MUT_GEN_CYCLE],
  [CYCLOPS_PACK, CYCLOPS_CYCLE],
  [PHOENIX_PACK, PHOENIX_CYCLE],
  [WOLV_PACK, WOLV_CYCLE],
  [STORM_PACK, STORM_CYCLE],
  [MOJO_PACK, MOJO_CYCLE],
  [GAMBIT_PACK, GAMBIT_CYCLE],
  [ROGUE_PACK, ROGUE_CYCLE],
  [NEXT_EVOL_PACK, NEXT_EVOL_CYCLE],
  [PSYLOCKE_PACK, PSYLOCKE_CYCLE],
  [ANGEL_PACK, ANGEL_CYCLE],
  [X23_PACK, X23_CYCLE],
  [DEADPOOL_PACK, DEADPOOL_CYCLE],
  [AOA_PACK, AOA_CYCLE],
  [ICEMAN_PACK, ICEMAN_CYCLE],
  [JUBILEE_PACK, JUBILEE_CYCLE],
  [NCRAWLER_PACK, NCRAWLER_CYCLE],
  [MAGNETO_PACK, MAGNETO_CYCLE],
  [AOS_PACK, AOS_CYCLE],
  [BP_PACK, BP_CYCLE],
  [SILK_PACK, SILK_CYCLE],
  [FALCON_PACK, FALCON_CYCLE],
  [WINTER_PACK, WINTER_CYCLE],
  [TT_PACK, TT_CYCLE],
  [CW_PACK, CW_CYCLE],
  [SYNTHEZOID_PACK, SYNTHEZOID_CYCLE],
  [WONDER_MAN_PACK, WONDER_MAN_CYCLE],
  [HERCULES_PACK, HERCULES_CYCLE],
  [FNE_PACK, FNE_CYCLE],
  [JJ_PACK, JJ_CYCLE],
  [LUKE_CAGE_PACK, LUKE_CAGE_CYCLE],
  [SHADOWLAND_PACK, SHADOWLAND_CYCLE],
];

/**
 * `POOL_PACKS`, reshaped into what `view/roster-shelves.ts`'s `cycleShelvesOf` needs to group the hero roster into
 * one shelf per release wave instead of one per pack (the "Take your seats" screen, docs/phase4-screen-gaps.md
 * §3 W2b superseded by the maintainer's 2026-09-23 call): each pack's own `cycleId`/`Cycle.order`/`releaseDate`,
 * nothing hand-curated per hero or pack name.
 */
export const POOL_HERO_SHELF_PACKS: readonly ShelfPack[] = POOL_PACK_CYCLES.map(([pack, cycle]) => ({
  code: pack.code as string,
  cycleId: cycle.id as string,
  cycleName: cycle.name,
  cycleOrder: cycle.order,
  ...(pack.releaseDate !== undefined ? { releaseDate: pack.releaseDate } : {}),
}));

/** The app's one scenario builder: Core, wave 1, cycle 1, cycle 2, cycle 3 and cycle 4 scenarios alike. */
export const buildScenario = playableScenario;

/**
 * `buildScenario` for a game the loaded packs touch: a pack's own scenario, or a pack's modular set picked at any
 * scenario, is built by the SDK's `scenarioWithPacks`; anything else is `buildScenario` exactly as before. For the setup
 * screen's preview; a started game builds the same way in `engine/session-core.ts` from the packs its config carries.
 */
export function buildScenarioWithLoadedPacks(scenarioId: string, rawOptions: PlayableScenarioOptions) {
  const packs = loadedPacks();
  // A seat with a pack's precon is turned into the deck it names first, as the engine session does (`scenarioFor`):
  // the scenario builders know only the base game's starter decks and throw "no playable starter deck" for a pack's,
  // which left the setup screen's Play button with a blank screen.
  const options: PlayableScenarioOptions =
    packs.length > 0 && rawOptions.players
      ? {
          ...rawOptions,
          players: seatsWithPackDecks(
            rawOptions.players,
            packs,
            new Set(POOL_STARTER_DECKS.map((deck) => deck.id as string)),
          ),
        }
      : rawOptions;
  const modular = [
    ...(options.modularSetIds ?? []),
    ...(options.extraModularSetIds ?? []),
    ...(options.houseModularSetIds ?? []),
  ];
  return packsOwningContent(scenarioId, modular, packs).length > 0
    ? scenarioWithPacks(scenarioId, options, packs)
    : playableScenario(scenarioId, options);
}

export type { PlayableScenarioOptions };

// The 2D game's games read this whole pool through `game-deps.ts` (the 3D table chooses its own first, and keeps it).
useGamePool(
  { view: poolViewOfPacks, scenarios: POOL_SCENARIOS, encounterSets: POOL_ENCOUNTER_SETS },
  { ifUnset: true },
);

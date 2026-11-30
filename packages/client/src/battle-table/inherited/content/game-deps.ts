/**
 * The card pool and engine deps of the game on the table, on the main thread. A game carries its own packs
 * (`SessionConfig.packs`, what the engine worker built it with), so every in-game screen and view model reads its deps and
 * cards from here, never from `POOL_DEPS` / `currentDeps()` (which follow what is installed now, not what this game used).
 * `SessionStore` calls `setGamePacks` with each update's config; the merge is `poolViewOfPacks`' cache, the same one
 * the worker uses, so a base-game game gets `POOL_DEPS` / `CARDS_BY_ID` themselves.
 *
 * Which pool that is comes from whoever runs the game (`useGamePool`): the 2D game's whole pool (`pool.ts` installs it
 * when it loads) or the 3D table's own Core and wave 1 (`battle-table/model.ts`). This file never imports the whole pool
 * itself, so a page that plays only some boxes (the 3D table) doesn't download every box's cards to draw its first game.
 */
import type { AnyCard, EncounterSet, Scenario } from "@mc/content";
import { packEncounterSetRecords, packScenarioRecords } from "@mc/mod-sdk/game";
import type { EngineDeps } from "@mc/engine";
import type { PackRuntime } from "../packs/pack-runtime.js";

/** Where the game on the table takes its cards, deps, scenarios and encounter sets from. */
export interface GamePool {
  /** The cards and deps of a game built with `packs` (none for a base-game game). */
  view(packs: readonly PackRuntime[] | undefined): {
    readonly deps: EngineDeps;
    readonly cardsById: ReadonlyMap<string, AnyCard>;
    readonly cards: readonly AnyCard[];
  };
  readonly scenarios: readonly Scenario[];
  readonly encounterSets: readonly EncounterSet[];
}

let pool: GamePool | undefined;

/**
 * Makes `next` the pool every game on this page reads. `ifUnset`: only when none has been chosen yet (the 2D game's whole
 * pool, installed by `pool.ts` whenever it loads, never replaces the 3D table's own when the table loads it later).
 */
export function useGamePool(next: GamePool, { ifUnset = false } = {}): void {
  if (ifUnset && pool) return;
  pool = next;
}

function gamePool(): GamePool {
  if (!pool) throw new Error("No card pool for the game: load `content/pool.ts` or the 3D table's model first.");
  return pool;
}

let packs: readonly PackRuntime[] | undefined;

/** Records which packs the game on the table was built with (`undefined` for none or no game). */
export function setGamePacks(next: readonly PackRuntime[] | undefined): void {
  // The worker sends a fresh array with every snapshot; the same packs keep the same array, so the merged pool is built once.
  if (
    packs &&
    next &&
    packs.length === next.length &&
    packs.every((pack, i) => pack.id === next[i]!.id && pack.version === next[i]!.version)
  )
    return;
  packs = next;
}

/** The engine deps the game on the table runs with. */
export function gameDeps(): EngineDeps {
  return gamePool().view(packs).deps;
}

/** Every card of the game on the table, by id. */
export function gameCardsById(): ReadonlyMap<string, AnyCard> {
  return gamePool().view(packs).cardsById;
}

/** Every card of the game on the table. */
export function gameCards(): readonly AnyCard[] {
  return gamePool().view(packs).cards;
}

const SET_NAMES = new WeakMap<object, ReadonlyMap<string, string>>();

/** An encounter set's name in the game on the table, by a map cached per set list; undefined for an unknown id. */
export function gameEncounterSetName(id: string): string | undefined {
  const sets = gameEncounterSets();
  let names = SET_NAMES.get(sets);
  if (!names) {
    names = new Map(sets.map((set) => [set.id as string, set.name]));
    SET_NAMES.set(sets, names);
  }
  return names.get(id);
}

const GAME_SCENARIOS = new WeakMap<object, readonly Scenario[]>();
const GAME_SETS = new WeakMap<object, readonly EncounterSet[]>();

/** Every scenario of the game on the table: the base pool's plus its own packs' (not what is installed now). */
export function gameScenarios(): readonly Scenario[] {
  const base = gamePool().scenarios;
  if (!packs || packs.length === 0) return base;
  let list = GAME_SCENARIOS.get(packs);
  if (!list) {
    list = [...base, ...packScenarioRecords(packs)];
    GAME_SCENARIOS.set(packs, list);
  }
  return list;
}

/** Every encounter set of the game on the table: the base pool's plus its own packs'. */
export function gameEncounterSets(): readonly EncounterSet[] {
  const base = gamePool().encounterSets;
  if (!packs || packs.length === 0) return base;
  let list = GAME_SETS.get(packs);
  if (!list) {
    list = [...base, ...packEncounterSetRecords(packs)];
    GAME_SETS.set(packs, list);
  }
  return list;
}

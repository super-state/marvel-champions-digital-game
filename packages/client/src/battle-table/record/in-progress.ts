/**
 * The game in progress, kept in this browser as it is played, so a reload, a closed tab opened again or the page
 * reloading itself (a fix pulled on Adam's table) comes back to the same game at the same point, not a fresh deal
 * (found 2026-11-30: the table kept nothing of a game until it ended).
 *
 * What is kept is what a finished game keeps (`replay-pack.ts`): the deal and the player's moves, undone ones left out.
 * With them the steps taken towards a move not made yet (a card picked and being paid for, the resources picked so
 * far: `BattleModel.openSteps`), which the engine knows nothing of. Played again through the model, without the beats
 * being shown, they rebuild the game exactly: the engine is deterministic from its seed.
 *
 * Only on code that plays the game the same way. A fingerprint of the engine's state after the last move is kept with
 * it: a move the engine refuses, a step that turns into a move, or a game that comes out different (an older version's
 * moves, a fix pulled since) and the saved game is dropped. The table then opens as it would have without it, never on
 * a half-right game.
 *
 * Kept in `localStorage` under one key: plain JSON of a few KB (tens for a long game), written in the same moment a
 * move goes in and read before anything is drawn. Cleared when the game ends and when another game is dealt.
 */
import type { Command } from "@mc/engine";
import { BattleModel, type GameReplay, type OpenStep } from "../model.js";

export const IN_PROGRESS_KEY = "battle-game-in-progress";

/** The record's handle on the game (`test-site/player.ts` `GameHandle`), so it is recorded once, as the one game. */
export interface KeptHandle {
  id: string;
  villain: string;
  startedAt: number;
  sent: string | null;
  undone: boolean;
}

export interface InProgress {
  v: 1;
  /** The table version that kept it ("dev" on Adam's table). */
  version: string;
  savedAt: number;
  replay: GameReplay;
  steps: OpenStep[];
  /** The engine's state after the last move, as `fingerprint` gives it. */
  print: string;
  /** The round it was in, for the room's Continue line. */
  round: number;
  /** The record's handle on it, or null when the game isn't being recorded. */
  record: KeptHandle | null;
}

/** The longest saved game kept (characters of JSON): far above any real game, so a runaway one can't fill storage. */
export const KEPT_LIMIT = 1_500_000;

/**
 * A short fingerprint of a game state: a 53-bit hash of its JSON. The engine builds its state the same way every time
 * it plays the same moves, keys in the same order, so the same game gives the same text.
 */
export function fingerprint(state: unknown): string {
  const text = JSON.stringify(state);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${text.length.toString(36)}-${(4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)}`;
}

/** The last state fingerprinted and its print: a step (a resource picked) saves again without hashing the game again. */
let printed: { state: unknown; print: string } | null = null;
function printOf(state: unknown): string {
  if (printed?.state !== state) printed = { state, print: fingerprint(state) };
  return printed!.print;
}

/**
 * The game on the table as it would be kept; null when it isn't one to keep: a dev set-up (no replay), or a game
 * that has ended.
 */
export function capture(
  model: BattleModel,
  extra: { version: string; record: KeptHandle | null; now?: number },
): InProgress | null {
  const replay = model.replay;
  if (!replay) return null;
  const snapshot = model.snapshot();
  if (snapshot.outcome) return null;
  return {
    v: 1,
    version: extra.version,
    savedAt: extra.now ?? Date.now(),
    replay,
    steps: [...model.openSteps],
    print: printOf(model.engineState),
    round: snapshot.round,
    record: extra.record ? { ...extra.record } : null,
  };
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** A kept game read back from its text; null when it isn't one (nothing kept, bad JSON, a shape this code can't read). */
export function readKept(text: string | null | undefined): InProgress | null {
  if (!text || text.length > KEPT_LIMIT) return null;
  try {
    const kept = JSON.parse(text) as InProgress;
    if (!isObject(kept) || kept.v !== 1 || typeof kept.print !== "string" || typeof kept.version !== "string")
      return null;
    if (!isObject(kept.replay) || kept.replay.v !== 1 || !isObject(kept.replay.deal)) return null;
    if (!Array.isArray(kept.replay.moves) || !kept.replay.moves.every(isObject)) return null;
    if (!Array.isArray(kept.steps) || !kept.steps.every(isObject)) return null;
    if (typeof kept.round !== "number") return null;
    const record = kept.record;
    if (record !== null && (!isObject(record) || typeof record.id !== "string" || typeof record.startedAt !== "number"))
      return null;
    return kept;
  } catch {
    return null;
  }
}

/**
 * Plays a kept game back into `model` (a fresh one by default): deals it, makes its moves and takes its open steps, no
 * beats shown. Null, with the model left mid-way, when this code doesn't play it the same way: a move refused, the
 * game coming out different from its fingerprint, a step that becomes a move, or anything throwing on the way.
 * `each` hears the model after every move (the table rebuilds its log from the beats).
 */
export function restore(
  kept: InProgress,
  model: BattleModel = new BattleModel(),
  each?: (model: BattleModel) => void,
): BattleModel | null {
  try {
    const { deal, moves } = kept.replay;
    model.reset({
      hero: deal.hero,
      villain: deal.villain,
      difficulty: deal.difficulty,
      modules: deal.modules,
      seed: deal.seed,
      mulligan: deal.mulligan,
      ...(deal.deck ? { deck: deal.deck } : {}),
    });
    for (const move of moves) {
      if (!model.replayMove(move as Command)) return null;
      each?.(model);
    }
    if (fingerprint(model.engineState) !== kept.print) return null;
    const made = model.replay?.moves.length;
    for (const step of kept.steps) {
      // A step that won't go through now leaves the question before it: still this game, a step short.
      if (!model.redoStep(step)) break;
      if (model.replay?.moves.length !== made) return null;
    }
    return model;
  } catch {
    return null;
  }
}

/** The kept game in this browser; null when there is none (or storage is refused). */
export function loadKept(storage: Pick<Storage, "getItem"> | null = safeStorage()): InProgress | null {
  try {
    return readKept(storage?.getItem(IN_PROGRESS_KEY));
  } catch {
    return null;
  }
}

/** Keeps `kept` (or, given null, drops what was kept). False when storage refused it. */
export function keep(
  kept: InProgress | null,
  storage: Pick<Storage, "setItem" | "removeItem"> | null = safeStorage(),
): boolean {
  try {
    if (!storage) return false;
    if (!kept) {
      storage.removeItem(IN_PROGRESS_KEY);
      storage.removeItem(BOARD_PICTURE_KEY);
      return true;
    }
    const text = JSON.stringify(kept);
    if (text.length > KEPT_LIMIT) {
      storage.removeItem(IN_PROGRESS_KEY);
      return false;
    }
    storage.setItem(IN_PROGRESS_KEY, text);
    return true;
  } catch {
    return false;
  }
}

/**
 * A picture of the kept game's board (`BattleTable.boardPicture`), for the room's table under Continue. Kept beside the
 * game, not in it, so the game's own size limit and fingerprint are untouched; dropped with it.
 */
export const BOARD_PICTURE_KEY = "battle-game-in-progress-board";

/** Keeps the board's picture (or, given null, drops it). False when storage refused it. */
export function keepBoardPicture(
  picture: string | null,
  storage: Pick<Storage, "setItem" | "removeItem"> | null = safeStorage(),
): boolean {
  try {
    if (!storage) return false;
    if (picture) storage.setItem(BOARD_PICTURE_KEY, picture);
    else storage.removeItem(BOARD_PICTURE_KEY);
    return true;
  } catch {
    return false;
  }
}

/** The kept board's picture; null when there is none. */
export function loadBoardPicture(storage: Pick<Storage, "getItem"> | null = safeStorage()): string | null {
  try {
    return storage?.getItem(BOARD_PICTURE_KEY) ?? null;
  } catch {
    return null;
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * Whether a page whose address asks for a game may pick up the kept one: a set-up, the Sound Studio or a remote
 * player never does; an address naming a shuffle, a villain or a hero only when it is the kept game's.
 */
export function addressAllows(kept: InProgress, search: string): boolean {
  const params = new URLSearchParams(search);
  if (["scene", "remote", "studio"].some((key) => params.has(key))) return false;
  const { deal } = kept.replay;
  const seed = params.get("seed");
  if (seed !== null && Number(seed) !== deal.seed) return false;
  const villain = params.get("villain");
  if (villain !== null && villain !== deal.villain) return false;
  const hero = params.get("hero");
  if (hero !== null && hero !== deal.hero) return false;
  return true;
}

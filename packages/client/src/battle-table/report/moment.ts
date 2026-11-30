/**
 * "Report a bug" (Adam, 2026-11-25): what a player's report keeps of the moment they pressed it, so whoever reads it
 * can see what was on the table and deal the same game again. The words are the player's; everything else is read off
 * the table at that moment.
 *
 * Pure data and no imports but types, so the filing script (`scripts/file-table-reports.mjs`, plain Node) can load the
 * issue text from `issue.ts` beside it.
 */

/** What the table looked like when the player pressed Report a bug. */
export interface ReportMoment {
  /** The shipped version (`VITE_TABLE_VERSION`), or null on Adam's own dev table. */
  version: string | null;
  /** The page's address, without its query (which can carry a `?scene=`): `/battle/`. */
  page: string;
  /** Whether a game was on the table, or the player was somewhere else (the room, the shelf). */
  inGame: boolean;
  hero: string;
  villain: string;
  difficulty: string;
  modules: string[];
  /** The shuffle: with the hero, villain, difficulty and modules it deals the same game again. */
  seed: number;
  round: number;
  /** Whose turn: player, enemy, ending, finished. */
  turn: string;
  /** Still being set up (the mulligan). */
  setup: boolean;
  outcome: string | null;
  heroHp: number;
  villainHp: number;
  /** The hero card's name as it stands (hero or alter-ego side). */
  heroCard: string;
  villainCard: string;
  hand: string[];
  inPlay: string[];
  /** The villain's side of the table: the main scheme, side schemes, minions, attachments. */
  enemies: string[];
  /** What the game was asking, in its own words (the bar's title and help line). */
  asking: string;
  /** The log, newest last: at most `LOG_LINES` lines. */
  log: string[];
  screen: { width: number; height: number; pixelRatio: number };
  /** Mouse, touch or controller, as the table last saw. */
  input: string;
  browser: string;
  /** The engine's own state at that moment (plain JSON), to load the moment again. Can be large. */
  state?: unknown;
  /** Set when the table caught something going wrong by itself and offered the report (`crash.ts`). */
  crash?: CrashInfo;
}

/**
 * What the table caught going wrong (Adam, 2026-11-30: a crash on a friend's PC should reach him without the friend
 * working out what to do):
 *
 * - `error`: an error thrown by the table's own scripts and not caught;
 * - `rejection`: the same from a promise nobody waited on;
 * - `drift`: a number on screen disagreed with the game once a move had played out (`main.ts` `checkShownNumbers`);
 * - `webgl`: the graphics card dropped the table's 3D view and didn't give it back;
 * - `stuck`: the table stayed busy with one step of a move far longer than any step takes.
 */
export type CrashKind = "error" | "rejection" | "drift" | "webgl" | "stuck";
export const CRASH_KINDS: readonly CrashKind[] = ["error", "rejection", "drift", "webgl", "stuck"];

export interface CrashInfo {
  kind: CrashKind;
  /** The error's first line. */
  message: string;
  /** Where it was thrown, as the browser gives it ("" for a drift, a lost view or a stall). */
  stack: string;
  /** The same for the same fault on every player's table (`crashSignature`). */
  signature: string;
  /** How many more times it happened on this table before the report was sent. */
  repeats: number;
}

/** The first line of an error's message, as the issue's title and the notice use it. */
export function firstLine(message: string, max = 300): string {
  return (message.split(/\r?\n/).find((line) => line.trim()) ?? "").trim().slice(0, max);
}

/**
 * One fault, whoever hits it: the kind, the first line of the message with its numbers taken out (a drift names the
 * numbers it saw, a minified script its line and column) and the name of the function it was thrown in. A short hash,
 * so it fits a title or a search. The site works it out again from what a report carries rather than trusting it.
 */
export function crashSignature(kind: CrashKind, message: string, stack = ""): string {
  const words = firstLine(message, 400)
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\d+/g, "#");
  // The first frame's function: Chrome writes "    at name (where)", Firefox and Safari "name@where".
  const frame = stack
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /^at\s/.test(line) || /@\S+:\d+/.test(line));
  const where = frame ? (/^at\s+([^\s(]+)\s+\(/.exec(frame)?.[1] ?? /^([^@\s]+)@/.exec(frame)?.[1] ?? "") : "";
  let hash = 0x811c9dc5;
  for (const char of `${kind}|${words}|${where}`) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${kind}-${hash.toString(16).padStart(8, "0")}`;
}

/** A report as sent by the table: the player's words and the moment. */
export interface ReportSent {
  text: string;
  moment: ReportMoment;
}

/** A report as stored and filed: who sent it and when, besides what they sent. */
export interface ReportRecord extends ReportSent {
  id: string;
  /** The player's name on the test site; on Adam's own table, "Adam (dev table)". */
  from: string;
  at: number;
}

export const LOG_LINES = 40;
/** The longest a player's words can be. */
export const TEXT_LIMIT = 4000;
/** The most a whole report can weigh as JSON, state and all (an engine state is ~50 to 300 KB). */
export const REPORT_LIMIT = 900_000;

const str = (value: unknown, max = 200): string => (typeof value === "string" ? value.slice(0, max) : "");
const num = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0);
const strs = (value: unknown, count = 60, max = 200): string[] =>
  Array.isArray(value) ? value.slice(-count).map((each) => str(each, max)) : [];

/** A player's words as typed: no control characters but line breaks and tabs, at most `TEXT_LIMIT` characters. */
export function cleanText(raw: unknown): string {
  if (typeof raw !== "string") return "";
  return (
    raw
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
      .replace(/\r\n?/g, "\n")
      .trim()
      .slice(0, TEXT_LIMIT)
  );
}

/** What a report says went wrong, read field by field; null when it says nothing went wrong. */
export function parseCrash(raw: unknown): CrashInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const kind = CRASH_KINDS.find((each) => each === c.kind);
  if (!kind) return null;
  const message = firstLine(str(c.message, 2000));
  if (!message) return null;
  // eslint-disable-next-line no-control-regex
  const stack = str(c.stack, 4000).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  return {
    kind,
    message,
    stack,
    signature: crashSignature(kind, message, stack),
    repeats: Math.min(10_000, Math.max(0, Math.floor(num(c.repeats)))),
  };
}

/**
 * A report as it arrives from a browser, read field by field so nothing but what's listed here is kept and nothing is
 * longer than it should be. Null when it has no words (a blank report says nothing), unless the table caught
 * something going wrong: then the words are the player's to add or not.
 */
export function parseReport(raw: unknown): ReportSent | null {
  if (!raw || typeof raw !== "object") return null;
  const body = raw as { text?: unknown; moment?: unknown };
  const text = cleanText(body.text);
  const m = (body.moment && typeof body.moment === "object" ? body.moment : {}) as Record<string, unknown>;
  const crash = parseCrash(m.crash);
  if (!text && !crash) return null;
  const screen = (m.screen && typeof m.screen === "object" ? m.screen : {}) as Record<string, unknown>;
  const moment: ReportMoment = {
    version: typeof m.version === "string" ? m.version.slice(0, 20) : null,
    page: str(m.page),
    inGame: m.inGame === true,
    hero: str(m.hero, 60),
    villain: str(m.villain, 60),
    difficulty: str(m.difficulty, 20),
    modules: strs(m.modules, 10, 60),
    seed: num(m.seed),
    round: num(m.round),
    turn: str(m.turn, 20),
    setup: m.setup === true,
    outcome: typeof m.outcome === "string" ? m.outcome.slice(0, 60) : null,
    heroHp: num(m.heroHp),
    villainHp: num(m.villainHp),
    heroCard: str(m.heroCard, 80),
    villainCard: str(m.villainCard, 80),
    hand: strs(m.hand, 30, 80),
    inPlay: strs(m.inPlay, 40, 80),
    enemies: strs(m.enemies, 40, 120),
    asking: str(m.asking, 600),
    log: strs(m.log, LOG_LINES, 400),
    screen: { width: num(screen.width), height: num(screen.height), pixelRatio: num(screen.pixelRatio) },
    input: str(m.input, 20),
    browser: str(m.browser, 300),
    ...(m.state !== undefined ? { state: m.state } : {}),
    ...(crash ? { crash } : {}),
  };
  return { text, moment };
}

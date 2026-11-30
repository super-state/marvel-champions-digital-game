/**
 * The table notices by itself when it breaks during a game (Adam, 2026-11-30: a crash on a friend's PC should reach him
 * without the friend having to work out what to do), and offers the player a ready-filled bug report: the same report
 * as "Report a bug" (`report.ts`), with what went wrong added (`moment.ts` `crash`).
 *
 * This file is the judgement, with no page in it, so the tests can drive it: what counts as the table's own fault
 * (`ownFault`), when an offer is made (`CrashWatch`: once per fault per game, a few per page at most) and when a busy
 * table counts as stuck (`StallClock`). `crash-notice.ts` listens on the page and shows the notice.
 */
import { crashSignature, firstLine, type CrashInfo, type CrashKind } from "./moment.js";

/**
 * The longest one step of a move plays out is about 3 s: its longest pause is 1.8 s (a beat's text before the next),
 * plus a card flying (up to ~1 s), a boost turning over (0.86 s) or the activation flash (1 s). A whole villain phase
 * is many steps and can take a minute; a revealed card waiting to be read waits on the player for as long as they
 * like. So the table counts as stuck only when it has been busy with no step moving on for 20 s while the page is in
 * front (over six times the longest step), and never while it waits for the player.
 */
export const STUCK_MS = 20_000;
/** A lost 3D view the browser gives back (as it usually does) inside this long is not a fault. */
export const WEBGL_RESTORE_MS = 5_000;
/** However many different faults a page hits, it offers at most this many reports before it is reloaded. */
export const MAX_OFFERS = 3;

/** An error as the page reported it. */
export interface Caught {
  kind: Extract<CrashKind, "error" | "rejection">;
  message: string;
  stack: string;
  /** The script an `error` event names ("" when the browser names none). */
  filename: string;
}

const EXTENSION = /^(?:chrome|moz|safari|safari-web|ms-browser|edge)-extension:|^webkit-masked-url:/;
/** Every address in a stack, in order (the frames), with their line and column taken off. */
const frames = (stack: string) =>
  [...stack.matchAll(/\b([a-z][\w+.-]*:\/\/[^\s)]+?)(?::\d+){1,2}\)?(?=\s|$)/gi)].map((m) => m[1]!);

/**
 * Whether an error is the table's own: thrown by a script the page served itself. Browser extensions (their scripts
 * run in the page and throw there too), other sites' scripts ("Script error.", nothing else said), the browser's
 * "ResizeObserver loop" note (harmless; the table watches several boxes), a request called off on purpose and a
 * promise turned down with no error of the table's own are none of the table's business.
 */
export function ownFault(caught: Caught, origin: string): boolean {
  const message = caught.message.trim();
  if (!message || /^Script error\.?$/i.test(message)) return false;
  if (/ResizeObserver loop/i.test(message)) return false;
  if (/^AbortError\b/.test(message) || /\bThe (?:operation|user) (?:was )?abort/i.test(message)) return false;
  // The connection dropping for a moment (Chrome, Firefox and Safari's words) isn't the table breaking.
  if (/^TypeError: (?:Failed to fetch|NetworkError when attempting to fetch|Load failed)/.test(message)) return false;
  const where = frames(caught.stack);
  // The innermost frame says whose code threw: an extension wrapping the page's calls throws from its own.
  if (where[0] && EXTENSION.test(where[0])) return false;
  if (caught.filename && (EXTENSION.test(caught.filename) || !caught.filename.startsWith(origin))) return false;
  if (caught.kind === "error" && caught.filename) return true;
  // A rejection (or an error event that names no script) counts only when the page's own code is in its stack.
  return where.some((url) => url.startsWith(origin));
}

/** What a caught error, a drift, a lost view or a stall becomes in a report. */
export function crashOf(kind: CrashKind, message: string, stack = ""): CrashInfo {
  const line = firstLine(message) || "(no message)";
  return { kind, message: line, stack: stack.slice(0, 4000), signature: crashSignature(kind, line, stack), repeats: 0 };
}

/** An error, or whatever a promise was turned down with, as words and a stack. */
export function describe(reason: unknown): { message: string; stack: string } {
  if (reason instanceof Error) {
    const head = `${reason.name && reason.name !== "Error" ? `${reason.name}: ` : ""}${reason.message}`;
    return { message: head || reason.name || "Error", stack: reason.stack ?? "" };
  }
  if (typeof reason === "string") return { message: reason, stack: "" };
  try {
    return { message: JSON.stringify(reason) ?? String(reason), stack: "" };
  } catch {
    return { message: String(reason), stack: "" };
  }
}

export interface CrashWatchOptions {
  /** Shows the offer. Called at most once per fault per game, and never while an offer is up. */
  offer: (crash: CrashInfo) => void;
  /** Which game is on the table (its deal): a new game may offer a fault it offered before. */
  game: () => string;
  /** Whether an offer is up now: what comes in meanwhile is counted, not offered. */
  showing: () => boolean;
  maxOffers?: number;
}

/**
 * Decides which faults become an offer. An error loop must never become a stream of reports: each fault (its
 * signature) is offered once a game, everything that comes while an offer is up is only counted on it, and a page
 * offers `MAX_OFFERS` at most. A stall that follows another fault is that fault's doing, so it isn't offered on top.
 */
export class CrashWatch {
  readonly #options: CrashWatchOptions;
  readonly #seen = new Set<string>();
  #offers = 0;
  #current: CrashInfo | null = null;
  #faultsThisGame = new Map<string, number>();

  constructor(options: CrashWatchOptions) {
    this.#options = options;
  }

  /** Notes a fault; true when it was offered. */
  note(crash: CrashInfo): boolean {
    const game = this.#options.game();
    const key = `${game}|${crash.signature}`;
    if (this.#current && this.#options.showing()) {
      if (this.#current.signature === crash.signature) this.#current.repeats++;
      this.#seen.add(key);
      return false;
    }
    if (this.#seen.has(key)) return false;
    this.#seen.add(key);
    const faults = this.#faultsThisGame.get(game) ?? 0;
    this.#faultsThisGame.set(game, faults + 1);
    if ((crash.kind === "stuck" || crash.kind === "webgl") && faults > 0) return false;
    if (this.#offers >= (this.#options.maxOffers ?? MAX_OFFERS)) return false;
    this.#offers++;
    this.#current = crash;
    this.#options.offer(crash);
    return true;
  }
}

/** What the table says each second: whether it is playing a move out, and how far it has got. */
export interface TableBusy {
  /** Playing a move out, a card flying or cards going to a pile; not waiting on the player. */
  busy: boolean;
  /** Changes every time the move moves on (the steps still to play). */
  progress: string;
  /** The page is in front (a tab in the background runs its timers slowly, or not at all). */
  visible: boolean;
}

/**
 * Counts how long the table has been busy without moving on, in front of the player. Fires once per stall; the
 * table moving on, finishing, or going behind another tab starts the count again.
 */
export class StallClock {
  #since: number | null = null;
  #progress = "";
  #fired = false;

  constructor(readonly limit = STUCK_MS) {}

  /** True the once a stall passes the limit. */
  tick(now: number, table: TableBusy): boolean {
    if (!table.busy || !table.visible || table.progress !== this.#progress) {
      this.#progress = table.progress;
      this.#since = table.busy && table.visible ? now : null;
      this.#fired = false;
      return false;
    }
    this.#since ??= now;
    if (this.#fired || now - this.#since < this.limit) return false;
    this.#fired = true;
    return true;
  }
}

/**
 * Lost 3D views: the browser drops one now and then (a driver update, the graphics card busy elsewhere) and usually
 * gives it back within a second. One still gone after `WEBGL_RESTORE_MS` in front of the player is a fault.
 */
export class LostViews<View> {
  readonly #lost = new Map<View, number>();

  constructor(readonly limit = WEBGL_RESTORE_MS) {}

  lost(view: View): void {
    if (!this.#lost.has(view)) this.#lost.set(view, 0);
  }

  restored(view: View): void {
    this.#lost.delete(view);
  }

  /**
   * Adds the time since the last tick (only while the page is in front); the views gone too long, each once. A view
   * no longer on the page (the table put away, back to the room) is forgotten: putting a table away drops its view.
   */
  tick(elapsed: number, visible: boolean, onPage: (view: View) => boolean): View[] {
    const gone: View[] = [];
    for (const [view, time] of this.#lost) {
      if (!onPage(view)) {
        this.#lost.delete(view);
        continue;
      }
      const total = time + (visible ? elapsed : 0);
      if (total >= this.limit) {
        this.#lost.delete(view);
        gone.push(view);
      } else this.#lost.set(view, total);
    }
    return gone;
  }
}

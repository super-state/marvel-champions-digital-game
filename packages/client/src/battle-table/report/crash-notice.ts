/**
 * When the table breaks during a game, it says so and offers a ready-filled bug report (Adam, 2026-11-30), so a crash
 * on a friend's PC reaches Adam without the friend having to work out what to do. What counts and when it is offered
 * is `crash.ts`; this file listens on the page and shows the notice.
 *
 * It catches the table's own uncaught errors and unhandled promise rejections, a "[table drift]" from `main.ts`
 * `checkShownNumbers` (`noteDrift`), a 3D view the browser drops and doesn't give back, and a table stuck on one step
 * of a move. The notice is calm and small, in the table's own look, never a browser alert: it says what happened and
 * offers "Send a report" (one press; a few words of theirs optional) and "Reload". It asks rather than filing by
 * itself: the issues are public, and the player decides. What it sends is the same report as "Report a bug"
 * (`report.ts` `sendReport`), the moment read at the fault, with what went wrong added (`moment.ts` `crash`).
 *
 * The notice is a dialog shown without a backdrop (`show()`, not `showModal()`): the table behind it stays as it was
 * and still takes the mouse, and the controller works the notice's buttons as it does any open dialog's (B is Keep
 * playing). Its keys stay its own: Enter there never reaches the table's End Turn.
 */
import "./crash.css";
import { icon } from "../icons.js";
import { CrashWatch, crashOf, describe, LostViews, ownFault, StallClock, type Caught } from "./crash.js";
import { type CrashInfo, type CrashKind, type ReportMoment, TEXT_LIMIT } from "./moment.js";
import { sendReport } from "./report.js";

export interface CrashNoticeOptions {
  /** Reads the moment off the table, as Report a bug does (`main.ts` `captureMoment`). */
  capture: () => ReportMoment;
  /** Which game is on the table (its deal), so a new game can offer a fault again. */
  game: () => string;
  /** Whether the table is playing a move out without waiting on the player, and how far it has got. */
  table: () => { busy: boolean; progress: string };
}

const WORDS: Record<CrashKind, { title: string; help: string }> = {
  error: {
    title: "Something went wrong",
    help: "The table hit an error it didn't expect, so it may not carry on as it should.",
  },
  rejection: {
    title: "Something went wrong",
    help: "The table hit an error it didn't expect, so it may not carry on as it should.",
  },
  drift: {
    title: "The table is out of step",
    help: "A number on the table doesn't match the game after that move.",
  },
  webgl: {
    title: "The table's picture stopped",
    help: "Your browser dropped the table's 3D view and hasn't given it back.",
  },
  stuck: {
    title: "The table seems stuck",
    help: "Nothing has moved on for a while in the middle of a move.",
  },
};

let watch: CrashWatch | null = null;

/** `checkShownNumbers` found a number on the table the game disagrees with. */
export function noteDrift(message: string): void {
  watch?.note(crashOf("drift", message));
}

function make<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** What can still be said about the page when the table itself can't be read (it is what broke). */
function bareMoment(): ReportMoment {
  return {
    version: import.meta.env.VITE_TABLE_VERSION ?? null,
    page: location.pathname,
    inGame: false,
    hero: "",
    villain: "",
    difficulty: "",
    modules: [],
    seed: 0,
    round: 0,
    turn: "",
    setup: false,
    outcome: null,
    heroHp: 0,
    villainHp: 0,
    heroCard: "",
    villainCard: "",
    hand: [],
    inPlay: [],
    enemies: [],
    asking: "",
    log: [],
    screen: {
      width: innerWidth,
      height: innerHeight,
      pixelRatio: Math.round(devicePixelRatio * 100) / 100,
    },
    input: document.documentElement.dataset.input ?? "mouse",
    browser: navigator.userAgent,
  };
}

export function installCrashWatch({ capture, game, table }: CrashNoticeOptions): void {
  const notice = make("dialog", "crash-notice");
  notice.id = "crash-notice";
  notice.setAttribute("aria-labelledby", "crash-title");
  notice.setAttribute("aria-describedby", "crash-help");
  const eyebrow = make("p", "eyebrow");
  eyebrow.dataset.tone = "threat";
  eyebrow.append(icon("forced"), make("span", "", "Not your fault"));
  const title = make("h3", "crash-title");
  title.id = "crash-title";
  const help = make("p", "crash-help");
  help.id = "crash-help";
  const ask = make(
    "p",
    "crash-ask",
    "Send a report and it goes straight to the people making the game, with what's on the table now. Reload picks this game up where you were.",
  );
  const box = make("textarea", "crash-text");
  box.id = "crash-text";
  Object.assign(box, { rows: 2, maxLength: TEXT_LIMIT, spellcheck: true });
  box.placeholder = "What were you doing? (optional)";
  box.setAttribute("aria-label", "What were you doing? (optional)");
  const status = make("p", "crash-status");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  const keep = make("button", "btn btn-ghost", "Keep playing");
  keep.type = "button";
  keep.id = "crash-keep";
  keep.dataset.padBack = "";
  const reload = make("button", "btn btn-ghost", "Reload");
  reload.type = "button";
  reload.id = "crash-reload";
  const send = make("button", "btn btn-primary", "Send a report");
  send.type = "button";
  send.id = "crash-send";
  const buttons = make("div", "crash-actions");
  buttons.append(keep, reload, send);
  notice.append(eyebrow, title, help, ask, box, status, buttons);
  document.body.append(notice);

  let crash: CrashInfo | null = null;
  let moment: ReportMoment | null = null;

  const offer = (caught: CrashInfo) => {
    crash = caught;
    // Read at the fault, before anything else moves; the table may be what broke, so a reading that fails still
    // leaves what the page can say.
    try {
      moment = capture();
    } catch {
      moment = bareMoment();
    }
    const words = WORDS[caught.kind];
    title.textContent = words.title;
    help.textContent = words.help;
    ask.hidden = box.hidden = send.hidden = false;
    send.disabled = false;
    box.value = "";
    status.textContent = "";
    status.removeAttribute("data-error");
    keep.textContent = "Keep playing";
    // It doesn't take the keyboard's focus: an Enter already on its way to the table's Continue must not land on
    // Send. A controller moves into it as into any open dialog (its first A shows where it is).
    // (`show()` moves the focus into a dialog by itself, so it goes back where it was.)
    if (!notice.open) {
      const before = document.activeElement;
      notice.show();
      if (before instanceof HTMLElement && before !== document.body) before.focus({ preventScroll: true });
      else if (document.activeElement instanceof HTMLElement && notice.contains(document.activeElement))
        document.activeElement.blur();
    }
  };

  watch = new CrashWatch({ offer, game, showing: () => notice.open });

  const handle = (caught: Caught) => {
    if (!ownFault(caught, location.origin)) return;
    watch?.note(crashOf(caught.kind, caught.message, caught.stack));
  };
  addEventListener("error", (event) => {
    if (!(event instanceof ErrorEvent)) return;
    const { message, stack } =
      event.error !== undefined && event.error !== null ? describe(event.error) : { message: event.message, stack: "" };
    handle({ kind: "error", message, stack, filename: event.filename ?? "" });
  });
  addEventListener("unhandledrejection", (event) => {
    const { message, stack } = describe(event.reason);
    handle({ kind: "rejection", message, stack, filename: "" });
  });

  // The 3D view: the events go to the canvas and don't bubble, so they are caught on the way down.
  const views = new LostViews<EventTarget>();
  document.addEventListener("webglcontextlost", (event) => event.target && views.lost(event.target), true);
  document.addEventListener("webglcontextrestored", (event) => event.target && views.restored(event.target), true);
  const stall = new StallClock();
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const visible = document.visibilityState === "visible";
    for (const _view of views.tick(now - last, visible, (view) => view instanceof Node && view.isConnected))
      watch?.note(crashOf("webgl", "The browser lost the table's 3D view (WebGL context lost) and didn't restore it"));
    last = now;
    let busy: { busy: boolean; progress: string };
    try {
      busy = table();
    } catch {
      return;
    }
    if (stall.tick(now, { ...busy, visible }))
      watch?.note(crashOf("stuck", `The table was busy for ${Math.round(stall.limit / 1000)} s without moving on`));
  }, 1000);

  send.onclick = async () => {
    if (!crash || send.disabled) return;
    send.disabled = true;
    status.removeAttribute("data-error");
    status.textContent = "Sending…";
    const result = await sendReport(box.value.trim(), { ...(moment ?? bareMoment()), crash });
    status.textContent = result.ok ? "Thanks: that's sent to the people making the game." : result.message;
    if (result.ok) {
      ask.hidden = box.hidden = send.hidden = true;
      keep.textContent = "Back to the game";
      keep.focus({ preventScroll: true });
    } else {
      status.setAttribute("data-error", "");
      send.disabled = false;
    }
  };
  reload.onclick = () => location.reload();
  keep.onclick = () => notice.close();
  // The notice's keys are its own: Enter presses the button it is on (never the table's End Turn), Escape puts it
  // away, and typing a note doesn't undo a move. Ctrl+Enter in the note sends it, as in Report a bug.
  notice.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      notice.close();
    } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && event.target === box) {
      event.preventDefault();
      send.click();
    }
  });

  // Dev builds and the browser tests: a fault thrown from the table's own code, as a real one would be.
  if (import.meta.env.DEV) {
    (window as unknown as { __battleCrash?: (kind?: string, message?: string) => void }).__battleCrash = (
      kind = "error",
      message = "Test fault from __battleCrash",
    ) => {
      if (kind === "drift") noteDrift(`[table drift] ${message}`);
      else if (kind === "rejection") void Promise.reject(new Error(message));
      else
        setTimeout(() => {
          throw new Error(message);
        });
    };
  }
}

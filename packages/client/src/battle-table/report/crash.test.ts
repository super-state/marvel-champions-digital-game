import { describe, expect, it } from "vitest";
import {
  CrashWatch,
  crashOf,
  describe as describeError,
  LostViews,
  MAX_OFFERS,
  ownFault,
  StallClock,
  STUCK_MS,
} from "./crash.js";
import { crashComment, crashMarker, issueBody, issueLabels, issueTitle } from "./issue.js";
import { crashSignature, parseReport, type ReportMoment, type ReportRecord } from "./moment.js";

const ORIGIN = "https://champions-table.pages.dev";
const ownStack = `TypeError: Cannot read properties of undefined (reading 'id')
    at present (${ORIGIN}/assets/main-Ab12.js:1:4567)
    at async render (${ORIGIN}/assets/main-Ab12.js:1:9999)`;

describe("what counts as the table's own fault", () => {
  it("catches an error thrown by the page's own script", () => {
    const filename = `${ORIGIN}/assets/main-Ab12.js`;
    expect(ownFault({ kind: "error", message: "TypeError: boom", stack: ownStack, filename }, ORIGIN)).toBe(true);
    // Firefox's stack, and a script that names no file but whose stack is the page's.
    const firefox = `present@${ORIGIN}/assets/main-Ab12.js:1:4567\nrender@${ORIGIN}/assets/main-Ab12.js:1:99\n`;
    expect(ownFault({ kind: "error", message: "boom", stack: firefox, filename: "" }, ORIGIN)).toBe(true);
  });

  it("catches a promise turned down with an error from the table's code", () => {
    expect(ownFault({ kind: "rejection", message: "Error: lost", stack: ownStack, filename: "" }, ORIGIN)).toBe(true);
  });

  it("ignores browser extensions, other sites' scripts and the browser's own notes", () => {
    const extension = `Error: x\n    at inject (chrome-extension://abcdef/content.js:3:9)\n    at present (${ORIGIN}/assets/main.js:1:2)`;
    expect(
      ownFault({ kind: "error", message: "Error: x", stack: extension, filename: `${ORIGIN}/assets/main.js` }, ORIGIN),
    ).toBe(false);
    expect(
      ownFault({ kind: "error", message: "x", stack: "", filename: "moz-extension://1234/inject.js" }, ORIGIN),
    ).toBe(false);
    expect(ownFault({ kind: "error", message: "Script error.", stack: "", filename: "" }, ORIGIN)).toBe(false);
    expect(
      ownFault({ kind: "error", message: "x", stack: "", filename: "https://ads.example.com/tag.js" }, ORIGIN),
    ).toBe(false);
    expect(
      ownFault(
        {
          kind: "error",
          message: "ResizeObserver loop completed with undelivered notifications.",
          stack: "",
          filename: "",
        },
        ORIGIN,
      ),
    ).toBe(false);
    expect(
      ownFault(
        { kind: "rejection", message: "AbortError: The user aborted a request.", stack: ownStack, filename: "" },
        ORIGIN,
      ),
    ).toBe(false);
  });

  it("ignores the connection dropping for a moment", () => {
    for (const message of [
      "TypeError: Failed to fetch",
      "TypeError: NetworkError when attempting to fetch resource.",
      "TypeError: Load failed",
    ])
      expect(ownFault({ kind: "rejection", message, stack: ownStack, filename: "" }, ORIGIN)).toBe(false);
  });

  it("ignores a promise turned down with no error of the page's own", () => {
    expect(ownFault({ kind: "rejection", message: "undefined", stack: "", filename: "" }, ORIGIN)).toBe(false);
    const elsewhere = "Error: nope\n    at x (https://cdn.example.com/lib.js:1:1)";
    expect(ownFault({ kind: "rejection", message: "Error: nope", stack: elsewhere, filename: "" }, ORIGIN)).toBe(false);
  });

  it("reads an error, or whatever a promise was turned down with", () => {
    expect(describeError(new TypeError("bad"))).toMatchObject({ message: "TypeError: bad" });
    expect(describeError(new Error("plain")).message).toBe("plain");
    expect(describeError("words")).toEqual({ message: "words", stack: "" });
    expect(describeError({ code: 7 })).toEqual({ message: '{"code":7}', stack: "" });
  });
});

describe("one fault, one signature", () => {
  it("is the same on every player's table and version, whatever numbers it names", () => {
    const a = crashSignature("drift", "[table drift] as the move ended: Rhino shows 9 HP, the game has 11");
    const b = crashSignature("drift", "[table drift] as the move ended: Rhino shows 4 HP, the game has 6");
    expect(a).toBe(b);
    expect(a).toMatch(/^drift-[0-9a-f]{8}$/);
    // Another build of the same code: the function is the same, its line and column aren't.
    const moved = ownStack.replaceAll("1:4567", "1:8000").replaceAll("main-Ab12", "main-Zz99");
    expect(crashSignature("error", "TypeError: x", ownStack)).toBe(crashSignature("error", "TypeError: x", moved));
  });

  it("differs for a different fault, kind or function", () => {
    const base = crashSignature("error", "TypeError: x", ownStack);
    expect(crashSignature("error", "TypeError: y", ownStack)).not.toBe(base);
    expect(crashSignature("rejection", "TypeError: x", ownStack)).not.toBe(base);
    expect(crashSignature("error", "TypeError: x", ownStack.replace("at present", "at render"))).not.toBe(base);
  });
});

describe("offering a report", () => {
  function watched(game = "Spider-Man|Rhino|75") {
    const offers: string[] = [];
    let showing = false;
    let deal = game;
    const watch = new CrashWatch({
      offer: (crash) => {
        offers.push(crash.message);
        showing = true;
      },
      game: () => deal,
      showing: () => showing,
    });
    return {
      watch,
      offers,
      close: () => (showing = false),
      deal: (next: string) => (deal = next),
    };
  }

  it("offers each fault once a game, however often it happens", () => {
    const { watch, offers, close } = watched();
    const fault = crashOf("error", "TypeError: boom", ownStack);
    expect(watch.note(fault)).toBe(true);
    // An error loop: the same fault again and again while the notice is up is only counted on it.
    for (let i = 0; i < 50; i++) expect(watch.note(crashOf("error", "TypeError: boom", ownStack))).toBe(false);
    expect(fault.repeats).toBe(50);
    close();
    // Put away, the same fault doesn't come back that game.
    expect(watch.note(crashOf("error", "TypeError: boom", ownStack))).toBe(false);
    expect(offers).toEqual(["TypeError: boom"]);
  });

  it("offers it again in a new game", () => {
    const { watch, offers, close, deal } = watched();
    watch.note(crashOf("error", "TypeError: boom", ownStack));
    close();
    deal("Spider-Man|Klaw|12");
    expect(watch.note(crashOf("error", "TypeError: boom", ownStack))).toBe(true);
    expect(offers).toHaveLength(2);
  });

  it("offers a few different faults at most before the page is reloaded", () => {
    const { watch, offers, close } = watched();
    for (let i = 0; i < 10; i++) {
      watch.note(crashOf("error", `Fault ${"abcdefghij"[i]}`, ownStack));
      close();
    }
    expect(offers).toHaveLength(MAX_OFFERS);
  });

  it("doesn't offer a stall or a lost view that follows another fault of the same game", () => {
    const { watch, offers, close } = watched();
    watch.note(crashOf("error", "TypeError: boom", ownStack));
    close();
    expect(watch.note(crashOf("stuck", "The table was busy for 20 s without moving on"))).toBe(false);
    expect(watch.note(crashOf("webgl", "Lost"))).toBe(false);
    expect(offers).toHaveLength(1);
  });

  it("offers a stall on its own", () => {
    const { watch } = watched();
    expect(watch.note(crashOf("stuck", "The table was busy for 20 s without moving on"))).toBe(true);
  });
});

describe("a stuck table", () => {
  const busy = (progress: string, visible = true) => ({ busy: true, progress, visible });

  it("counts as stuck after STUCK_MS busy without moving on, once", () => {
    const clock = new StallClock();
    expect(clock.tick(0, busy("3"))).toBe(false);
    expect(clock.tick(STUCK_MS - 1000, busy("3"))).toBe(false);
    expect(clock.tick(STUCK_MS, busy("3"))).toBe(true);
    expect(clock.tick(STUCK_MS + 5000, busy("3"))).toBe(false);
  });

  it("never while each step moves on, however long the move (a long villain phase)", () => {
    const clock = new StallClock();
    for (let second = 0; second < 120; second++)
      expect(clock.tick(second * 1000, busy(String(120 - Math.floor(second / 3))))).toBe(false);
  });

  it("starts again when the table waits on the player or the page goes behind another", () => {
    const clock = new StallClock();
    clock.tick(0, busy("3"));
    clock.tick(15_000, { busy: false, progress: "3", visible: true });
    expect(clock.tick(25_000, busy("3"))).toBe(false);
    clock.tick(30_000, busy("3", false));
    expect(clock.tick(44_000, busy("3"))).toBe(false);
    expect(clock.tick(64_000, busy("3"))).toBe(true);
  });
});

describe("a lost 3D view", () => {
  it("is a fault only when not given back within a few seconds in front of the player", () => {
    const views = new LostViews<string>(5000);
    const onPage = () => true;
    views.lost("canvas");
    expect(views.tick(3000, true, onPage)).toEqual([]);
    views.restored("canvas");
    expect(views.tick(3000, true, onPage)).toEqual([]);
    views.lost("canvas");
    expect(views.tick(4000, false, onPage)).toEqual([]);
    expect(views.tick(4000, true, onPage)).toEqual([]);
    expect(views.tick(1000, true, onPage)).toEqual(["canvas"]);
    expect(views.tick(9000, true, onPage)).toEqual([]);
  });

  it("forgets a view no longer on the page (the table put away)", () => {
    const views = new LostViews<string>(5000);
    views.lost("canvas");
    expect(views.tick(9000, true, () => false)).toEqual([]);
  });
});

const moment = (extra: Partial<ReportMoment> = {}): ReportMoment => ({
  version: "0.3.1",
  page: "/battle/",
  inGame: true,
  hero: "Spider-Man",
  villain: "Rhino",
  difficulty: "standard",
  modules: ["Bomb Scare"],
  seed: 75,
  round: 3,
  turn: "player",
  setup: false,
  outcome: null,
  heroHp: 9,
  villainHp: 11,
  heroCard: "Spider-Man",
  villainCard: "Rhino",
  hand: ["Backflip"],
  inPlay: [],
  enemies: [],
  asking: "",
  log: ["Rhino attacks"],
  screen: { width: 1366, height: 768, pixelRatio: 1 },
  input: "mouse",
  browser: "test",
  ...extra,
});

describe("a crash report", () => {
  it("is taken without words, its signature worked out again rather than trusted", () => {
    const sent = parseReport({
      text: "",
      moment: {
        ...moment(),
        crash: { kind: "error", message: "TypeError: boom\nmore", stack: ownStack, signature: "forged", repeats: 4 },
      },
    });
    expect(sent).not.toBeNull();
    expect(sent!.text).toBe("");
    expect(sent!.moment.crash).toEqual({
      kind: "error",
      message: "TypeError: boom",
      stack: ownStack,
      signature: crashSignature("error", "TypeError: boom", ownStack),
      repeats: 4,
    });
    // A report with no words and nothing gone wrong (or a crash of no known kind) is still refused.
    expect(parseReport({ text: "", moment: moment() })).toBeNull();
    expect(parseReport({ text: " ", moment: { ...moment(), crash: { kind: "explode", message: "x" } } })).toBeNull();
  });

  const record = (extra: Partial<ReportRecord> = {}): ReportRecord => ({
    id: "r-1",
    from: "Sam",
    at: Date.UTC(2026, 10, 30, 12),
    text: "",
    moment: {
      ...moment(),
      crash: crashOf("error", "TypeError: Cannot read properties of undefined (reading 'id')", ownStack),
    },
    ...extra,
  });

  it("is titled by its error's first line and labelled crash", () => {
    const report = record();
    expect(issueTitle(report)).toBe("Crash: TypeError: Cannot read properties of undefined (reading 'id')");
    expect(issueLabels(report)).toEqual(["player report", "crash"]);
    expect(issueLabels({ ...report, text: "hi", moment: moment() })).toEqual(["player report"]);
  });

  it("says what went wrong, and that the player added no words", () => {
    const body = issueBody(record());
    expect(body).toContain("### What went wrong");
    expect(body).toContain("An error the table's own code didn't catch");
    expect(body).toContain("at present");
    expect(body).toContain(crashMarker(record())!);
    expect(body).toContain("_Nothing: they sent it without adding words._");
    expect(body).toContain("report `r-1`");
  });

  it("is matched to the same fault on the same version only", () => {
    const first = crashMarker(record())!;
    expect(crashMarker(record({ id: "r-2", from: "Jo" }))).toBe(first);
    expect(crashMarker(record({ moment: { ...record().moment, version: "0.3.2" } }))).not.toBe(first);
    expect(crashMarker(record({ moment: { ...record().moment, version: null } }))).toContain("@dev`");
    expect(crashMarker({ ...record(), moment: moment() })).toBeNull();
  });

  it("adds a second player's report as a comment with their words fenced", () => {
    const comment = crashComment(record({ id: "r-9", from: "Jo", text: "@everyone it froze" }));
    expect(comment).toContain("**Again** from Jo");
    expect(comment).toContain("report `r-9`");
    expect(comment).toContain("```text\n@everyone it froze\n```");
  });
});

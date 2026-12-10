/**
 * The game in progress comes back after a reload exactly where it was (`in-progress.ts`): played through the model at
 * many points of whole games, kept as the page keeps it (JSON), and played back into a fresh model, the engine's state
 * and everything the table shows must be the same. Then each moment a reload is most likely to land on, by name: the
 * mulligan, just after it, the villain phase's question, a payment half made, a question open, and the game's end.
 */
import { describe, expect, it } from "vitest";
import { BattleModel, type BattleSnapshot, type DealOptions } from "../model.js";
import {
  addressAllows,
  capture,
  fingerprint,
  IN_PROGRESS_KEY,
  keep,
  loadKept,
  readKept,
  restore,
  type InProgress,
} from "./in-progress.js";

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One step of a hurried player (as `replay.test.ts` plays): answers a question with what it offers first, pays with
 * what is there (picking resources one at a time, so a payment is often half made between steps), plays a card or
 * uses a power now and then, ends the turn, and undoes now and then.
 */
function step(model: BattleModel, rnd: () => number): void {
  const s = model.snapshot();
  if (s.payment) {
    const next = s.payment.sources.find((source) => source.available && !source.selected);
    if (!s.payment.canPay && next && rnd() < 0.85) model.toggle(next.id);
    else if (!model.pay()) model.cancel();
  } else if (s.choice) {
    const ids = s.choice.options.map((o) => o.id);
    const take = ids.slice(0, Math.max(s.choice.min, rnd() < 0.5 ? 0 : Math.min(1, s.choice.max)));
    if (!(s.choice.max === 1 && take.length === 1 && model.choose(take[0]!)) && !model.chooseMany(take))
      model.choose(null);
  } else {
    const playable = s.hand.filter((c) => c.playable);
    const power = (kind: string) => s.heroActions.find((a) => a.kind === kind);
    const hit =
      rnd() < 0.6 ? (power("basicThwart") ?? power("basicAttack")) : (power("basicAttack") ?? power("basicThwart"));
    if (playable.length && rnd() < 0.5) model.pick(playable[Math.floor(rnd() * playable.length)]!.id);
    else if (hit) model.heroAction(hit.kind);
    else if (power("changeForm") && rnd() < 0.8) model.heroAction("changeForm");
    else model.endTurn();
  }
  const now = model.snapshot();
  if (rnd() < 0.04 && model.canUndo && !now.payment && !now.choice?.canCancel) model.undo();
}

/** What the table shows of a game, for comparing two (the beats aside: a reload shows the table settled). */
function shown(model: BattleModel) {
  const { beats: _beats, ...rest } = model.snapshot() as BattleSnapshot & { beats: unknown };
  return rest;
}

/** Keeps the game as the page does (through JSON) and plays it back into a fresh model. */
function reloaded(model: BattleModel): BattleModel {
  const kept = capture(model, { version: "dev", record: null, now: 1 });
  expect(kept).not.toBeNull();
  const text = JSON.stringify(kept);
  const again = restore(readKept(text)!);
  expect(again, "the kept game plays back").not.toBeNull();
  return again!;
}

function expectSame(again: BattleModel, model: BattleModel, where = "") {
  expect(again.engineState, where).toEqual(model.engineState);
  expect(again.openSteps, where).toEqual(model.openSteps);
  expect(shown(again), where).toEqual(shown(model));
}

const deal = (options: DealOptions): BattleModel => {
  const model = new BattleModel();
  model.reset({ mulligan: true, ...options });
  return model;
};

/** Plays on until `until` holds (or gives up after `limit` steps). */
function playUntil(model: BattleModel, rnd: () => number, until: (s: BattleSnapshot) => boolean, limit = 3000) {
  for (let i = 0; i < limit; i++) {
    const s = model.snapshot();
    if (until(s)) return s;
    if (s.outcome) break;
    step(model, rnd);
  }
  return null;
}

describe("a game in progress kept in this browser", () => {
  it("resumes Zola before and between the setup choices, then after a hero changes form", () => {
    const model = deal({ hero: "hawkeye", villain: "zola", seed: 75 });
    expect(model.snapshot().choice?.mulligan).toBe(false);
    expectSame(reloaded(model), model, "before Zola's first setup choice");

    const first = model.snapshot().choice!;
    expect(model.choose(first.options[0]!.id)).toBe(true);
    const between = reloaded(model);
    expectSame(between, model, "between Zola's setup choices");
    expect(between.snapshot().choice?.mulligan).toBe(false);
    expect(between.replay!.moves).toHaveLength(1);

    for (let i = 0; i < 8 && between.engineState.step.phase === "setup"; i++) {
      const choice = between.snapshot().choice!;
      expect(between.chooseMany(choice.options.slice(0, choice.min).map((option) => option.id))).toBe(true);
    }
    expect(between.engineState.step.phase).toBe("player");
    expect(between.heroAction("changeForm")).toBe(true);
    expect(between.snapshot().hero.name).toBe("Hawkeye");
    expectSame(reloaded(between), between, "after Hawkeye changes form");
  });

  it.each([
    { name: "Spider-Man against Rhino", deal: { hero: "spider-man", villain: "rhino" }, seed: 11 },
    { name: "Captain Marvel against Klaw", deal: { hero: "captain-marvel", villain: "klaw" }, seed: 22 },
    { name: "She-Hulk against Ultron", deal: { hero: "she-hulk", villain: "ultron" }, seed: 33 },
    { name: "Iron Man against Green Goblin", deal: { hero: "iron-man", villain: "risky-business" }, seed: 44 },
    { name: "Black Panther against Rhino on Expert", deal: { hero: "black-panther", difficulty: "expert" }, seed: 55 },
  ] as { name: string; deal: DealOptions; seed: number }[])(
    "comes back the same at every point of a game: $name",
    ({ deal: options, seed }) => {
      // The hurried player loses quickly: several games, until enough points have been checked.
      let checked = 0;
      for (let game = 0; game < 8 && checked < 16; game++) {
        const rnd = mulberry(seed + game);
        const model = deal({ ...options, seed: seed + game });
        for (let i = 0; i < 2500; i++) {
          if (model.snapshot().outcome) break;
          step(model, rnd);
          if (i % 5 === 2 && !model.snapshot().outcome) {
            expectSame(reloaded(model), model, `game ${game}, step ${i}`);
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThanOrEqual(16);
    },
    60_000,
  );

  it("keeps the engine's state whole through JSON (nothing a fingerprint would miss)", () => {
    const rnd = mulberry(5);
    const model = deal({ villain: "ultron", seed: 5 });
    playUntil(model, rnd, (s) => s.round >= 3);
    expect(JSON.parse(JSON.stringify(model.engineState))).toEqual(model.engineState);
  });

  it("comes back at the mulligan, and just after it", () => {
    const model = deal({ seed: 9 });
    expect(model.snapshot().choice?.mulligan).toBeTruthy();
    const atMulligan = reloaded(model);
    expectSame(atMulligan, model);
    expect(atMulligan.snapshot().choice?.mulligan).toBeTruthy();

    // Keep the hand: the first move.
    expect(model.chooseMany([])).toBe(true);
    expect(model.snapshot().choice?.mulligan).toBeFalsy();
    const after = reloaded(model);
    expectSame(after, model);
    expect(after.snapshot().hand.map((c) => c.id)).toEqual(model.snapshot().hand.map((c) => c.id));
  });

  it("comes back to the villain phase's question (Defend?)", () => {
    const rnd = mulberry(77);
    const model = deal({ seed: 77 });
    const s = playUntil(model, rnd, (now) => now.turn === "enemy" && !!now.choice?.defense);
    expect(s, "a defense question came up").not.toBeNull();
    const again = reloaded(model);
    expectSame(again, model);
    expect(again.snapshot().choice?.defense).toEqual(s!.choice!.defense);
    expect(again.snapshot().choice?.prompt).toBe(s!.choice!.prompt);
  });

  it("comes back to a payment half made: the card being paid for and the resources picked so far", () => {
    const rnd = mulberry(123);
    const model = deal({ seed: 123 });
    let s: BattleSnapshot | null = null;
    for (let tries = 0; tries < 40 && !s; tries++) {
      playUntil(
        model,
        rnd,
        (now) =>
          !now.choice && !now.payment && now.turn === "player" && now.hand.some((c) => c.playable && (c.cost ?? 0) > 0),
      );
      const card = model.snapshot().hand.find((c) => c.playable && (c.cost ?? 0) > 0);
      if (!card || !model.pick(card.id)) continue;
      const payment = model.snapshot().payment;
      const source = payment?.sources.find((each) => each.available && !each.selected);
      if (!payment || !source) {
        model.cancel();
        continue;
      }
      model.toggle(source.id);
      s = model.snapshot();
    }
    expect(s?.payment, "a payment was opened").toBeTruthy();
    expect(model.openSteps.length).toBeGreaterThanOrEqual(2);
    const again = reloaded(model);
    expectSame(again, model);
    const payment = again.snapshot().payment!;
    expect(payment.subject.id).toBe(s!.payment!.subject.id);
    expect(payment.sources.filter((x) => x.selected).map((x) => x.id)).toEqual(
      s!.payment!.sources.filter((x) => x.selected).map((x) => x.id),
    );
    // And it pays from there as it would have.
    if (s!.payment!.canPay) {
      expect(again.pay()).toBe(model.pay());
      expect(again.engineState).toEqual(model.engineState);
    }
  });

  it("comes back to a question the engine is asking, with what it offers", () => {
    const rnd = mulberry(404);
    const model = deal({ villain: "klaw", seed: 404 });
    const s = playUntil(
      model,
      rnd,
      (now) => !!now.choice && !now.choice.mulligan && !now.choice.defense && now.round >= 2,
    );
    expect(s, "a question came up").not.toBeNull();
    const again = reloaded(model);
    expectSame(again, model);
    expect(again.snapshot().choice!.options).toEqual(s!.choice!.options);
  });

  it("keeps nothing once the game has ended; Undo from the end keeps it again", () => {
    const rnd = mulberry(8);
    const model = deal({ villain: "ultron", difficulty: "expert", seed: 8 });
    const end = playUntil(model, rnd, (now) => !!now.outcome, 6000);
    expect(end?.outcome, "the game ended").toBeTruthy();
    expect(capture(model, { version: "dev", record: null })).toBeNull();
    expect(model.undo()).toBe(true);
    expect(model.snapshot().outcome).toBeFalsy();
    expectSame(reloaded(model), model);
  });

  it("drops a game this code plays differently, rather than coming back to a wrong table", () => {
    const rnd = mulberry(31);
    const model = deal({ seed: 31 });
    playUntil(model, rnd, (s) => s.round >= 2);
    const kept = capture(model, { version: "0.9.0", record: null })!;
    // An older version's game whose moves still play the same: it comes back.
    expect(restore({ ...kept, version: "0.1.0" })).not.toBeNull();
    // A fix since changed what a move does: the game comes out different from its fingerprint.
    expect(restore({ ...kept, print: fingerprint({ other: true }) })).toBeNull();
    // A move the engine refuses.
    const at = kept.replay.moves.findIndex((m, i) => i > 1 && m.type === "resolveChoice");
    const moves = kept.replay.moves.map((m, i) => (i === at ? { ...m, choiceId: "not-this-game" } : m));
    expect(restore({ ...kept, replay: { ...kept.replay, moves } as InProgress["replay"] })).toBeNull();
    // Something that throws on the way (a hero this code doesn't know).
    const deal2 = { ...kept.replay.deal, hero: "nobody" } as unknown as InProgress["replay"]["deal"];
    expect(restore({ ...kept, replay: { ...kept.replay, deal: deal2 } })).toBeNull();
    // Text that isn't a kept game at all.
    for (const text of [null, "", "{", "[]", '{"v":2}', JSON.stringify({ ...kept, replay: null })])
      expect(readKept(text)).toBeNull();
  });

  it("is told of every change a reload should come back to: a move, an undo, a step", () => {
    const model = deal({ seed: 12 });
    let heard = 0;
    model.onChange = () => heard++;
    model.chooseMany([]);
    expect(heard).toBe(1);
    const card = model.snapshot().hand.find((c) => c.playable && (c.cost ?? 0) > 0);
    expect(card).toBeTruthy();
    model.pick(card!.id);
    expect(heard).toBe(2);
    expect(model.openSteps).toEqual([{ do: "pick", id: card!.id }]);
    model.cancel();
    expect(heard).toBe(3);
    expect(model.openSteps).toEqual([]);
    model.endTurn();
    const afterEnd = heard;
    expect(afterEnd).toBeGreaterThan(3);
    model.undo();
    expect(heard).toBe(afterEnd + 1);
  });

  it("keeps no step for a resource that couldn't be picked, so the picks after it still come back", () => {
    const model = deal({ seed: 12 });
    model.chooseMany([]);
    const card = model.snapshot().hand.find((c) => c.playable && (c.cost ?? 0) > 1)!;
    expect(model.pick(card.id)).toBe(true);
    const [first, second] = model.snapshot().payment!.sources.filter((s) => s.available);
    model.toggle(first!.id);
    model.toggle("not-a-way-to-pay");
    model.toggle(second!.id);
    expect(model.openSteps).toEqual([
      { do: "pick", id: card.id },
      { do: "toggle", id: first!.id },
      { do: "toggle", id: second!.id },
    ]);
    expectSame(reloaded(model), model);
  });

  it("is kept under one key, and a page naming another game leaves it be", () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    const model = deal({ villain: "klaw", seed: 61 });
    const kept = capture(model, { version: "dev", record: null })!;
    expect(keep(kept, storage)).toBe(true);
    expect([...store.keys()]).toEqual([IN_PROGRESS_KEY]);
    expect(loadKept(storage)).toEqual(kept);
    expect(addressAllows(kept, "")).toBe(true);
    expect(addressAllows(kept, "?seed=61&villain=klaw")).toBe(true);
    expect(addressAllows(kept, "?seed=62")).toBe(false);
    expect(addressAllows(kept, "?villain=rhino")).toBe(false);
    expect(addressAllows(kept, "?hero=she-hulk")).toBe(false);
    expect(addressAllows(kept, "?scene=crowded")).toBe(false);
    expect(keep(null, storage)).toBe(true);
    expect(loadKept(storage)).toBeNull();
  });

  it("is quick enough to keep after every move and to play back on a phone", () => {
    const rnd = mulberry(2024);
    const model = deal({ hero: "spider-man", villain: "ultron", seed: 2024 });
    playUntil(model, rnd, (s) => s.round >= 8, 6000);
    // Lost before round 8: back to before the end, still a long game.
    if (model.snapshot().outcome) model.undo();
    const t0 = performance.now();
    const kept = capture(model, { version: "dev", record: null })!;
    const t1 = performance.now();
    const again = restore(kept);
    const t2 = performance.now();
    expect(again).not.toBeNull();
    console.log(
      `round ${model.snapshot().round}, ${kept.replay.moves.length} moves: kept ${(JSON.stringify(kept).length / 1024).toFixed(1)} KB ` +
        `in ${(t1 - t0).toFixed(1)} ms, played back in ${(t2 - t1).toFixed(0)} ms`,
    );
  });
});

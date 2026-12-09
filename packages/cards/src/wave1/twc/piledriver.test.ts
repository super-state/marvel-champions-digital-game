import {
  cannotLeavePlay,
  characterProfile,
  notDefeatedWithoutThreat,
  schemeThreatDestination,
  villainOf,
  type GameState,
} from "@mc/engine";
import {
  P1,
  endTurn,
  identityOf,
  inst,
  patchInstance,
  settle,
  stackEncounterDeck,
  toHero,
} from "../../testing/harness.js";
import { driveEvents, withActive } from "../../testing/staging.js";
import { wave1Scenario } from "../setup.js";
import { runTwc, startTwcGame, TWC_DEPS } from "./testing.js";

const spiderManVsBreakout = () =>
  startTwcGame(wave1Scenario("breakout", { players: [{ starterDeckId: "core-spider-man-justice" }], seed: 41 }));
const play = (state: GameState, ...commands: Parameters<typeof runTwc>[1][]): GameState =>
  settle(runTwc(state, ...commands), undefined, (s) => s.step.phase === "player" && s.step.kind === "turn", TWC_DEPS);

const piledriverId = (state: GameState) => state.villains[2]!.instanceId;
const pileItOnId = (state: GameState) => villainOf(state, piledriverId(state))!.signatureSideSchemeId!;

describe("Piledriver (07032/07033)", () => {
  it("redirects his own scheme threat to Pile It On! instead of the main scheme", () => {
    const state = spiderManVsBreakout();
    expect(schemeThreatDestination(state, TWC_DEPS, piledriverId(state))).toBe(pileItOnId(state));
  });
});

describe("Pile It On! (07034)", () => {
  it("cannot leave play while Piledriver is in play, and is not defeated at 0 threat", () => {
    const state = spiderManVsBreakout();
    const scheme = pileItOnId(state);
    expect(cannotLeavePlay(state, TWC_DEPS, scheme)).toBe(true);
    expect(notDefeatedWithoutThreat(state, TWC_DEPS, scheme)).toBe(true);
  });
});

describe("Escape Plan (07043)", () => {
  it("When Revealed: if you are already confused, Piledriver schemes (redirected onto Pile It On!)", () => {
    let state = withActive(spiderManVsBreakout(), piledriverId(spiderManVsBreakout()));
    const heroId = identityOf(state, P1);
    state = patchInstance(state, heroId, { statuses: { stunned: 0, confused: 1, tough: 0 } });
    // Breakout 1B re-picks the active villain every round by highest post-step-one side-scheme threat; keep
    // Piledriver active for this round (otherwise it reverts to Wrecker before step two, and Piledriver never
    // activates at all). 8 (9 after step one's own +1) safely beats every other villain's own post-step-one total
    // (Wrecker 6+1=7 is the highest of the rest) without itself already being 10-or-more when step one's +1 lands —
    // crossing Pile Drive's own threshold before the re-pick reads the totals would hand the active counter to
    // Wrecker instead, the same interaction `wave1/twc/breakout.test.ts`'s own test now documents.
    state = patchInstance(state, pileItOnId(state), { threat: 8 });
    const before = inst(state, pileItOnId(state)).threat;
    // The top card is the boost for Piledriver's own attack (the other Escape Plan: tough, no icons), the next is the
    // card dealt to the player (Escape Plan, revealed), and the third the boost for the scheme it causes (Uncanny
    // Resilience, no icons), so no part of this depends on the shuffle.
    state = stackEncounterDeck(state, "07043", "07043", "07045");
    state = play(state, endTurn());
    // The hero is in alter-ego, so Piledriver's own activation is a scheme: 9 + his SCH of 2 crosses Pile Drive's
    // 10-or-more threshold and is capped to 3 (`07034.pile-drive`). Escape Plan is then revealed to a confused player,
    // so Piledriver schemes again, and that threat (2, no boost icons) also lands on Pile It On!
    // (`07032.piledriver-constant`), not the main scheme: 3 + 2.
    expect(inst(state, pileItOnId(state)).threat).toBe(5);
    expect(before).toBe(8);
  });
});

describe("Pummel (07044)", () => {
  it.each([
    { form: "hero", tough: 0 },
    { form: "hero", tough: 1 },
    { form: "alter-ego", tough: 0 },
    { form: "alter-ego", tough: 1 },
  ])("Piledriver gets the bonus only on Pummel's activation ($form, $tough tough)", ({ form, tough }) => {
    let state = spiderManVsBreakout();
    const villain = piledriverId(state);
    state = withActive(state, villain);
    state = patchInstance(state, villain, { statuses: { ...inst(state, villain).statuses, tough } });
    state = patchInstance(state, pileItOnId(state), { threat: 8 });
    state = stackEncounterDeck(state, "07037", "07044", "07035");
    const profile = characterProfile(state, villain, TWC_DEPS)!;
    const { events } = driveEvents(TWC_DEPS, state, ...(form === "hero" ? [toHero()] : []), endTurn());
    const activations = events.flatMap((e) =>
      e.type === "attackResolved" && e.enemyInstanceId === villain
        ? [e.baseAtk]
        : e.type === "schemeResolved" && e.enemyInstanceId === villain
          ? [e.baseSch]
          : [],
    );
    const printed = form === "hero" ? profile.atk! : profile.sch!;
    expect(activations).toEqual([printed, printed + 2 * tough]);
  });
});

describe("Uncanny Resilience (07045)", () => {
  it("When Revealed: removes every villain's stunned/confused status cards", () => {
    let state = withActive(spiderManVsBreakout(), piledriverId(spiderManVsBreakout()));
    // See Escape Plan's own comment above: 8 keeps Piledriver picked active without prematurely tripping Pile
    // Drive during step one, so his own encounter deck (holding the stacked cards below) is the one actually used.
    state = patchInstance(state, pileItOnId(state), { threat: 8 });
    const bulldozer = state.villains[3]!.instanceId;
    state = patchInstance(state, bulldozer, { statuses: { stunned: 1, confused: 0, tough: 0 } });
    expect(inst(state, bulldozer).statuses.stunned).toBe(1);
    // Piledriver, active, draws his own boost card first in his step-two activation ("07037", no ability); "07045"
    // is then the card dealt to the lone player.
    state = stackEncounterDeck(state, "07037", "07045");
    state = play(state, endTurn());
    expect(inst(state, bulldozer).statuses.stunned).toBe(0);
  });
});

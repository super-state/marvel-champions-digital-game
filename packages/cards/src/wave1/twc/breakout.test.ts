import { cardId } from "@mc/content";
import {
  activeEncounterDeckId,
  activeVillain,
  cardsInPlay,
  characterProfile,
  createGame,
  discardZoneFor,
  encounterDeckOf,
  villainOf,
  type GameState,
  type InstanceId,
} from "@mc/engine";
import {
  P1,
  endTurn,
  firstLegal,
  identityOf,
  inst,
  moveToHand,
  patchInstance,
  settle,
  toHero,
} from "../../testing/harness.js";
import { conjure, playOut, rhino } from "../../testing/qa-bench.js";
import { withActive } from "../../testing/staging.js";
import { PLAYABLE_DEPS, playableScenario } from "../../playable/index.js";
import { wave1Scenario } from "../setup.js";
import { runTwc, startTwcGame, TWC_DEPS } from "./testing.js";

/** Runs commands, then settles every resulting choice (least-committal pick) up to the next player phase. */
const play = (state: GameState, ...commands: Parameters<typeof runTwc>[1][]): GameState =>
  settle(runTwc(state, ...commands), undefined, (s) => s.step.phase === "player" && s.step.kind === "turn", TWC_DEPS);

/**
 * Breakout end to end (docs/phase7-wave1.md §2.3, §3.1, §3.2): four villains in play at once, the active counter,
 * Breakout 1B's own "move the active counter" forced response, and — with the real Breakout card/ability data
 * rather than the synthetic fixtures `packages/engine/src/multi-villain.test.ts` already proves the underlying
 * mechanism with — a real villain defeat moving "active" to another villain and routing an encounter card to its
 * own villain's discard (ruling, Jan 17, 2026 (5)).
 */
const spiderManVsBreakout = () =>
  startTwcGame(wave1Scenario("breakout", { players: [{ starterDeckId: "core-spider-man-justice" }], seed: 41 }));

/**
 * Each villain's set minus the villain and his signature side scheme, a card with two copies listed twice (The
 * Wrecking Crew insert p. 4: "its own encounter deck of 15 cards"). Written out rather than derived from the card data,
 * so a card lost or swapped by the deck's construction fails here.
 */
const ENCOUNTER_DECKS = {
  Wrecker: [
    "07005",
    "07006",
    "07007",
    "07008",
    "07009",
    "07010",
    "07011",
    "07012",
    "07012",
    "07013",
    "07014",
    "07015",
    "07015",
    "07016",
    "07016",
  ],
  Thunderball: [
    "07020",
    "07021",
    "07022",
    "07023",
    "07024",
    "07025",
    "07026",
    "07027",
    "07027",
    "07028",
    "07029",
    "07030",
    "07030",
    "07031",
    "07031",
  ],
  Piledriver: [
    "07035",
    "07035",
    "07036",
    "07037",
    "07038",
    "07039",
    "07040",
    "07041",
    "07042",
    "07042",
    "07043",
    "07043",
    "07044",
    "07044",
    "07045",
  ],
  Bulldozer: [
    "07049",
    "07050",
    "07051",
    "07051",
    "07052",
    "07053",
    "07054",
    "07055",
    "07055",
    "07056",
    "07057",
    "07058",
    "07058",
    "07059",
    "07059",
  ],
};

const nameOf = (state: GameState, id: InstanceId): string => state.cardPool[inst(state, id).cardId]?.name ?? id;
const villainNamed = (state: GameState, name: string): InstanceId => {
  const found = state.villains.find((v) => nameOf(state, v.instanceId) === name);
  if (!found) throw new Error(`no villain ${name}`);
  return found.instanceId;
};

describe("wave1Scenario('breakout')", () => {
  it("1A's setup puts the four signature side schemes into play and leaves a 'Pool deck's Dreadpool set aside", () => {
    const config = playableScenario("breakout", { players: [{ starterDeckId: "deadpool-pool" }], seed: 41 });
    const created = createGame(config, PLAYABLE_DEPS);
    if (!created.ok) throw new Error(created.error.message);
    const { state } = created;
    expect(cardsInPlay(state).map((id) => nameOf(state, id))).toEqual(
      expect.arrayContaining(["Day of Reckoning", "Thunderstruck", "Pile It On!", "Clear the Road"]),
    );
    for (const name of ["Dreadpool", "Dreadful Deeds", "Anti-Regeneration Ray", "'Pool-ized", "Metacidal Tendencies"]) {
      expect(cardsInPlay(state).map((id) => nameOf(state, id))).not.toContain(name);
      expect(state.encounterSetAside.map((id) => nameOf(state, id))).toContain(name);
    }
    expect(state.encounterSetAside.map((id) => nameOf(state, id))).not.toContain("Crisis of Infinite Deadpools");
  });

  it("each villain's encounter deck holds its exact 15 cards and not its signature side scheme, which starts in play", () => {
    const state = spiderManVsBreakout();
    const decks = Object.fromEntries(
      state.villains.map((villain) => {
        const deck = encounterDeckOf(state, villain.encounterDeckId);
        const ids = [...deck.deck, ...deck.discard].map((id) => inst(state, id).cardId as string);
        return [nameOf(state, villain.instanceId), ids.sort()];
      }),
    );
    expect(decks).toEqual(ENCOUNTER_DECKS);
    const schemes = ["Day of Reckoning", "Thunderstruck", "Pile It On!", "Clear the Road"];
    const everywhere = Object.values(state.instances).map((i) => state.cardPool[i.cardId]?.name);
    for (const name of schemes) expect(everywhere.filter((n) => n === name)).toHaveLength(1);
  });

  it("a Dreadpool card discards to the active villain's pile, having no villain's deck of its own", () => {
    const created = createGame(
      playableScenario("breakout", { players: [{ starterDeckId: "deadpool-pool" }], seed: 41 }),
      PLAYABLE_DEPS,
    );
    if (!created.ok) throw new Error(created.error.message);
    const { state } = created;
    const metacidal = state.encounterSetAside.find((id) => nameOf(state, id) === "Metacidal Tendencies")!;
    const pileOf = (villain: string) => {
      const active = withActive(state, villainNamed(state, villain));
      return { kind: "encounterDiscard", deckId: activeEncounterDeckId(active) };
    };
    expect(discardZoneFor(state, metacidal)).toEqual(pileOf("Wrecker"));
    expect(discardZoneFor(withActive(state, villainNamed(state, "Thunderball")), metacidal)).toEqual(
      pileOf("Thunderball"),
    );
  });

  it("1A's setup puts all four villains and their signature side schemes into play, Wrecker active", () => {
    const state = spiderManVsBreakout();
    expect(state.villains.map((v) => nameOf(state, v.instanceId))).toEqual([
      "Wrecker",
      "Thunderball",
      "Piledriver",
      "Bulldozer",
    ]);
    expect(state.activeVillainId).toBe(villainNamed(state, "Wrecker"));
    expect(activeVillain(state).instanceId).toBe(villainNamed(state, "Wrecker"));
    const schemeThreat = (villainName: string) =>
      inst(state, villainOf(state, villainNamed(state, villainName))!.signatureSideSchemeId!).threat;
    expect(schemeThreat("Wrecker")).toBe(6); // Day of Reckoning
    expect(schemeThreat("Thunderball")).toBe(5); // Thunderstruck
    expect(schemeThreat("Piledriver")).toBe(3); // Pile It On!
    expect(schemeThreat("Bulldozer")).toBe(4); // Clear the Road
    expect(state.villains.every((v) => v.encounterDeckId)).toBe(true);
    expect(new Set(state.villains.map((v) => v.encounterDeckId)).size).toBe(4);
  });

  it("1B's Forced Response places 1 threat on every side scheme after villain phase step one", () => {
    const before = spiderManVsBreakout();
    const after = play(before, endTurn(P1));
    const schemeThreat = (state: GameState, villainName: string) =>
      inst(state, villainOf(state, villainNamed(state, villainName))!.signatureSideSchemeId!).threat;
    // Thunderball, Piledriver and Bulldozer don't activate this round (only the active villain, Wrecker, does in
    // villain phase step 2), so 1B's own +1 is the only thing that touches their side schemes.
    for (const name of ["Thunderball", "Piledriver", "Bulldozer"]) {
      expect(schemeThreat(after, name)).toBe(schemeThreat(before, name) + 1);
    }
    // Wrecker's own scheme redirect (07002.wrecker-constant) also fires: step two has him scheme (nothing is
    // engaged with him), and his own "When Wrecker schemes, place the threat on his side scheme instead of the
    // main scheme" constant redirects that onto Day of Reckoning too, on top of 1B's +1 — for this seed, enough
    // (6 base + 1 + 2 SCH + a boost icon) to cross Hard Hitter's own 10-or-more threshold, which then removes all
    // but 3 threat from the scheme (`wrecker.ts`'s `07004.hard-hitter`, scripted since the wave B primitives batch).
    expect(schemeThreat(after, "Wrecker")).toBe(3);
    // The active counter only moves when a villain is defeated (the third test below), not merely when another
    // side scheme's threat overtakes it, so it stays on Wrecker here even though Day of Reckoning (3) is now below
    // Thunderstruck (6).
    expect(after.activeVillainId).toBe(villainNamed(after, "Wrecker"));
  });

  it("updates every side scheme and moves the counter when Great Responsibility replaces the main scheme threat", () => {
    const start = spiderManVsBreakout();
    const thunderball = villainOf(start, villainNamed(start, "Thunderball"))!;
    const staged = patchInstance(start, thunderball.signatureSideSchemeId!, { threat: 7 });
    const { state, ids } = moveToHand(staged, P1, "01061");
    const beforeAttack = settle(
      runTwc(state, toHero(), endTurn()),
      (s) => {
        const interrupt = s.pendingChoice?.options.find((o) =>
          o.optionId.endsWith("01061.great-responsibility-interrupt"),
        );
        return interrupt ? [interrupt.optionId] : firstLegal(s);
      },
      (s) => s.pendingChoice?.prompt.kind === "declareDefender",
      TWC_DEPS,
    );
    expect(beforeAttack.pendingChoice?.prompt.kind).toBe("declareDefender");
    expect(beforeAttack.players[0]!.discard).toContain(ids[0]);
    expect(inst(beforeAttack, state.mainScheme.instanceId).threat).toBe(
      inst(state, state.mainScheme.instanceId).threat,
    );
    for (const villain of state.villains) {
      const scheme = villain.signatureSideSchemeId!;
      expect(inst(beforeAttack, scheme).threat).toBe(inst(state, scheme).threat + 1);
    }
    expect(beforeAttack.activeVillainId).toBe(thunderball.instanceId);
  });

  it("defeating the active villain moves the counter to the next-highest side scheme and routes cards per villain", () => {
    let state = spiderManVsBreakout();
    state = runTwc(state, { type: "changeForm", playerId: P1 });
    const wrecker = villainNamed(state, "Wrecker");
    const heroId = identityOf(state, P1);
    const heroAtk = characterProfile(state, heroId, TWC_DEPS)?.atk ?? 1;
    const maxHp = characterProfile(state, wrecker, TWC_DEPS)?.maxHp ?? 0;
    state = patchInstance(state, wrecker, { damage: Math.max(0, maxHp - heroAtk), exhausted: false });
    state = runTwc(state, { type: "basicAttack", playerId: P1, attackerInstanceId: heroId, targetInstanceId: wrecker });

    expect(villainOf(state, wrecker)?.defeated).toBe(true);
    // Day of Reckoning is removed from the game (not defeated: no discard), and Thunderstruck (5) is now the
    // highest of the three remaining villains' side schemes (Pile It On! 3, Clear the Road 4), so the counter moves
    // to Thunderball.
    const dayOfReckoning = villainOf(state, wrecker)?.signatureSideSchemeId as InstanceId;
    expect(state.removedFromGame).toContain(dayOfReckoning);
    expect(state.villainArea).not.toContain(dayOfReckoning);
    expect(state.activeVillainId).toBe(villainNamed(state, "Thunderball"));

    // A Corrupt Prison Guard from Piledriver's own deck, defeated while Thunderball is active, goes to Piledriver's
    // own discard pile — never the active villain's (ruling, Jan 17, 2026 (5); §3.2).
    const piledriver = villainNamed(state, "Piledriver");
    const piledriverDeckId = villainOf(state, piledriver)!.encounterDeckId;
    const guardId = encounterDeckOf(state, piledriverDeckId).deck.find(
      (id) => inst(state, id).cardId === cardId("07037"),
    );
    if (!guardId) throw new Error("no Corrupt Prison Guard in Piledriver's deck");
    state = {
      ...state,
      encounterDecks: {
        ...state.encounterDecks,
        [piledriverDeckId]: {
          ...encounterDeckOf(state, piledriverDeckId),
          deck: encounterDeckOf(state, piledriverDeckId).deck.filter((id) => id !== guardId),
        },
      },
      players: state.players.map((p) => (p.playerId === P1 ? { ...p, playArea: [...p.playArea, guardId] } : p)),
      instances: { ...state.instances, [guardId]: { ...inst(state, guardId), faceup: true, engagedWith: P1 } },
    };
    const guardHp = characterProfile(state, guardId, TWC_DEPS)?.maxHp ?? 0;
    state = patchInstance(state, guardId, { damage: Math.max(0, guardHp - heroAtk) });
    state = patchInstance(state, heroId, { exhausted: false });
    state = runTwc(state, { type: "basicAttack", playerId: P1, attackerInstanceId: heroId, targetInstanceId: guardId });
    expect(encounterDeckOf(state, piledriverDeckId).discard).toContain(guardId);
    const thunderballDeckId = villainOf(state, villainNamed(state, "Thunderball"))!.encounterDeckId;
    expect(encounterDeckOf(state, thunderballDeckId).discard).not.toContain(guardId);
  });
});

describe("June 13, 2024 - Ruling 212 (post-RRG 1.5): 'the villain' in The Wrecking Crew", () => {
  // Ruling 212: "any card ability (played, triggered, Action, constant, keyword) that refers to 'the villain' always
  // refers to the active villain" in Wrecking Crew (Tower Defense / Sinister Six / Four Horsemen let the player choose;
  // Wrecking Crew does not). RRG 1.8 is silent on this (the scenario insert is the source).
  it("Spider-Woman (01011, 'confuse the villain') played in Breakout confuses the active villain; the player is not asked", () => {
    const start = rhino(1, "core-spider-man-justice", "breakout");
    const active = start.activeVillainId!;
    const other = start.villains.find((v) => v.instanceId !== active)!.instanceId;
    const { state, id } = conjure(start, "01011");
    // Were the player (wrongly) offered the villains, the pick would go to a non-active one.
    const played = playOut(state, id, 3, { use: ["spider-woman"], target: other });
    expect(played.accepted).toBe(true);
    const confused = (v: InstanceId) => inst(played.state, v).statuses.confused ?? 0;
    expect([nameOf(played.state, active), confused(active), confused(other)]).toEqual(["Wrecker", 1, 0]);
  });
});

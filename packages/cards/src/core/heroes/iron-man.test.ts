import type { GameState, InstanceId } from "@mc/engine";
import { coreScenario } from "../setup.js";
import { answer, identityOf, P1, playerOf, run, startCoreGame, use } from "../../testing/harness.js";

// Real Core data: the Iron Man (Aggression) precon against Rhino, standard, solo. Tony Stark starts in alter ego.
const ironManVsRhino = () =>
  startCoreGame(coreScenario("rhino", { players: [{ starterDeckId: "core-iron-man-aggression" }], seed: 11 }));

/** Leaves `n` cards in the deck; the rest go to the discard pile (so a reshuffle has something to shuffle). */
function deckOf(state: GameState, n: number): GameState {
  return {
    ...state,
    players: state.players.map((p) =>
      p.playerId === P1 ? { ...p, deck: p.deck.slice(0, n), discard: [...p.discard, ...p.deck.slice(n)] } : p,
    ),
  };
}

const futurist = (state: GameState) => run(state, use(P1, identityOf(state), "01029b.futurist"));

describe("Iron Man kit", () => {
  // Futurist — Action: Look at the top 3 cards of your deck. Add 1 to your hand and discard the others.
  it("Futurist with 3 or more cards: takes 1 of the top 3, discards the other 2", () => {
    const start = ironManVsRhino();
    const [a, b, c] = playerOf(start, P1).deck as [InstanceId, InstanceId, InstanceId];
    const asked = futurist(start);
    expect(asked.pendingChoice?.options.map((o) => o.optionId)).toEqual([a, b, c]);
    const after = answer(asked, [b]);
    expect(playerOf(after, P1).hand).toContain(b);
    expect(playerOf(after, P1).discard).toEqual(expect.arrayContaining([a, c]));
    expect(playerOf(after, P1).deck.length).toBe(playerOf(start, P1).deck.length - 3);
  });

  // FFG ruling (Iron Man, RRG 1.0-1.4 era; docs/rulings/rrg-1-0-to-1-4/08-iron-man.md): with fewer than 3 cards, look at
  // just those, take 1, discard the other, then reshuffle. RRG 1.8 "Player Deck" (p. 33): once the deck empties and
  // reshuffles while discarding, no further cards are discarded from the new deck.
  it("Futurist with 2 cards: looks at those 2 only, and discards nothing from the reshuffled deck", () => {
    const start = deckOf(ironManVsRhino(), 2);
    const [a, b] = playerOf(start, P1).deck as [InstanceId, InstanceId];
    const piles = playerOf(start, P1).discard.length;
    const asked = futurist(start);
    expect(asked.pendingChoice?.options.map((o) => o.optionId)).toEqual([a, b]);
    const after = answer(asked, [a]);
    expect(playerOf(after, P1).hand).toContain(a);
    // The old discard pile plus b became the new deck; nothing was discarded from it.
    expect(playerOf(after, P1).discard).toEqual([]);
    expect(playerOf(after, P1).deck.length).toBe(piles + 1);
  });

  it("Futurist with 1 card: takes it, and discards nothing from the reshuffled deck", () => {
    const start = deckOf(ironManVsRhino(), 1);
    const [a] = playerOf(start, P1).deck as [InstanceId];
    const piles = playerOf(start, P1).discard.length;
    const asked = futurist(start);
    expect(asked.pendingChoice?.options.map((o) => o.optionId)).toEqual([a]);
    const after = answer(asked, [a]);
    expect(playerOf(after, P1).hand).toContain(a);
    expect(playerOf(after, P1).discard).toEqual([]);
    expect(playerOf(after, P1).deck.length).toBe(piles);
  });
});

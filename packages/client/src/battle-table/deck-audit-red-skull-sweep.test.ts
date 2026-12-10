import { expect, test } from "vitest";
import { WAVE2_CARDS } from "@mc/content";
import { activeEncounterDeckId, cardOf, type GameState, type InstanceId } from "@mc/engine";
import { Player, villainPhase } from "./deck-audit-driver.js";
import { BattleModel, type VillainId } from "./model.js";

const scenarioBySet: Readonly<Record<string, VillainId>> = {
  crossbones: "crossbones",
  exper_weapon: "crossbones",
  absorbing_man: "absorbing-man",
  taskmaster: "taskmaster",
  zola: "zola",
  red_skull: "red-skull",
  hydra_assault: "crossbones",
  weap_master: "crossbones",
  hydra_patrol: "absorbing-man",
};

// Hydra Prison and The Red House start in play. The Sleeper is set aside for The Sleeper Awakened.
const cards = WAVE2_CARDS.flatMap((card) => {
  if (
    card.setCode !== "trors" ||
    !("encounterSetIds" in card) ||
    card.type === "villain" ||
    card.type === "main_scheme"
  )
    return [];
  const set = card.encounterSetIds[0];
  const villain = set && scenarioBySet[set];
  if (!villain || card.id === "04122" || card.id === "04130" || card.id === "04139") return [];
  return [{ code: String(card.id), name: card.name, villain }];
});

/** Deal the named card first to the player, or leave it facedown atop its own scenario pile. */
function arrangeCard(state: GameState, code: string, record: (id: InstanceId) => void): GameState {
  for (const [name, pile] of Object.entries(state.scenarioDecks)) {
    const id = pile.deck.find((card) => state.instances[card]?.cardId === code);
    if (!id) continue;
    record(id);
    const main = state.mainScheme.instanceId;
    return {
      ...state,
      // Mount Athena at two advances on step one and draws from Experimental Weapons.
      ...(name === "Experimental Weapons"
        ? { instances: { ...state.instances, [main]: { ...state.instances[main]!, threat: 2 } } }
        : {}),
      scenarioDecks: { ...state.scenarioDecks, [name]: { ...pile, deck: [id, ...pile.deck.filter((c) => c !== id)] } },
    };
  }
  const key = activeEncounterDeckId(state);
  const pile = state.encounterDecks[key]!;
  const id = pile.deck.find((c) => state.instances[c]?.cardId === code);
  if (!id) return state; // Absorbing Man can start with the target environment in play. Try another actual deal.
  record(id);
  const player = state.players[0]!;
  return {
    ...state,
    encounterDecks: { ...state.encounterDecks, [key]: { ...pile, deck: pile.deck.filter((c) => c !== id) } },
    players: [{ ...player, dealtEncounter: [id, ...player.dealtEncounter] }],
  };
}

const cases = cards.flatMap((card) => (["hero", "alterEgo"] as const).map((form) => ({ ...card, form })));

test.each(cases)("$villain · $code $name in $form form", ({ code, name, villain, form }) => {
  const battle = new BattleModel();
  let id: InstanceId | undefined;
  for (const seed of [75, 24, 55, 207]) {
    battle.reset({
      villain,
      seed,
      arrange: (state) =>
        arrangeCard(state, code, (chosen) => {
          id = chosen;
        }),
    });
    new Player(battle).drive();
    if (id) break;
  }
  expect(id, `no dealt copy of ${code}`).toBeDefined();
  const p = new Player(battle);
  if (form === "hero") {
    expect(p.form()).toBe(true);
    p.drive();
  }
  villainPhase(p);
  const reveal = p.beats.find((b) => b.reveal && b.reveal.id === id && !b.reveal.boost);
  expect(reveal?.reveal?.name, p.beats.map((b) => b.text).join(" | ")).toBe(name);
  expect(cardOf(p.battle.game, id!)?.name).toBe(name);
  expect(p.snap.choice).toBeNull();
});

import { describe, expect, test } from "vitest";
import * as content from "../index.js";
import type { Scenario } from "../schema/index.js";
import { PLAYABLE_CARDS } from "./card-pools.js";
import { SCENARIO_SPECIFIC_SET_IDS, SIDED_SCENARIO_LEADER_NAMES } from "./scenario-set-facts.js";

// The written-out facts must be exactly what the cards say. When a box changes them, copy the expected list or map
// from the failure into `scenario-set-facts.ts`.
describe("scenario-set facts written out for the 3D table's first download", () => {
  test("SCENARIO_SPECIFIC_SET_IDS is every set holding a villain or main scheme card, in pool order", () => {
    const derived: string[] = [];
    for (const card of PLAYABLE_CARDS)
      if ("encounterSetIds" in card && (card.type === "villain" || card.type === "main_scheme"))
        for (const id of card.encounterSetIds as readonly string[]) if (!derived.includes(id)) derived.push(id);
    expect(SCENARIO_SPECIFIC_SET_IDS).toEqual(derived);
  });

  test("SIDED_SCENARIO_LEADER_NAMES names the villain of every sided scenario, and nothing else", () => {
    const names = new Map(PLAYABLE_CARDS.map((card) => [card.id as string, card.name]));
    const derived: Record<string, string> = {};
    for (const [name, value] of Object.entries(content))
      if (name.endsWith("_SCENARIOS") && Array.isArray(value))
        for (const scenario of value as readonly Scenario[])
          if (scenario.side !== undefined) {
            const leader = names.get(scenario.villainCardId as string);
            if (leader !== undefined) derived[scenario.villainCardId as string] = leader;
          }
    expect(SIDED_SCENARIO_LEADER_NAMES).toEqual(derived);
  });
});

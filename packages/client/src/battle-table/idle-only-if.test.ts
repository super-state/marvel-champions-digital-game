/**
 * "Nothing to do" (`BattleBeat.idle`) is for an encounter card's forced ability that came up with nothing to act on
 * (Program Transmitter with no side scheme, `ultron-scenes.test.ts`), never for one that only acts "if" something holds
 * and it doesn't: The Wrecking Crew's side schemes ("After threat is placed here, if there is 10 or more threat here,
 * ...") were stamped "nothing to do" every time Breakout placed its threat on them, which read as the table going wrong
 * (Adam, 2026-12-04: "why does it say 'nothing to do' when schemes happen?").
 */
import { expect, test } from "vitest";
import { scenarioOf, villainPhase } from "./deck-audit-driver.js";
import type { ModuleId, VillainId } from "./model.js";

test("a side scheme's 'if there is 10 or more threat here' is not stamped 'nothing to do' below 10", () => {
  // Breakout (The Wrecking Crew) is dealt by the pack builder; it has no modular set.
  const p = scenarioOf({ hero: "spider-man", villain: "breakout" as VillainId, modules: [] as ModuleId[] });
  p.mark();
  villainPhase(p);
  // Breakout's own step-one placement put 1 threat on each side scheme, none of them near 10.
  expect(p.beats.some((beat) => /places 1 threat on Day of Reckoning/.test(beat.text ?? ""))).toBe(true);
  expect(p.beats.filter((beat) => beat.idle).map((beat) => beat.text)).toEqual([]);
});

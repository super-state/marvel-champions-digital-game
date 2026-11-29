import { describe, expect, test } from "vitest";
import { BADGE, PRINTED, TRAIT_TAB, placeTokens, type CardBox } from "./tokens3d.js";
import { traitMarker } from "./trait-marker.js";

/**
 * Tokens never cover what a character card prints (playtest 2026-11-29: Iron Man's "+1 ATK" and "+1 HP" lay over his
 * printed DEF). Every stat change sits beside the stat it changes, and a gained trait's tab peeks over the top edge;
 * neither covers a printed stat, the traits line, the hit points or the title, nor the damage disc, a status card or a
 * counter beside them.
 */

const STATS: Record<string, readonly string[]> = {
  hero_identity: ["THW", "ATK", "DEF", "HP"],
  // The alter-ego side: REC where THW is.
  alter_ego: ["REC", "HP"],
  ally: ["THW", "ATK", "HP"],
  villain: ["SCH", "ATK", "HP"],
  minion: ["SCH", "ATK", "HP"],
};
const kindOf = (kind: string) => (kind === "alter_ego" ? "hero_identity" : kind);

/** A token's footprint, as a box (a disc by the square around it, a little generous). */
function footprint(place: { name: string; x: number; y: number; scale: number }): CardBox {
  const [w, h] = place.name.startsWith("trait:")
    ? [TRAIT_TAB.width, TRAIT_TAB.height]
    : place.name === "damage"
      ? [0.31, 0.31]
      : place.name === "stunned"
        ? [0.42, 0.19]
        : place.name === "web"
          ? [0.24, 0.24]
          : [BADGE.width, BADGE.height];
  return { name: place.name, x0: place.x - w / 2, x1: place.x + w / 2, y0: place.y - h / 2, y1: place.y + h / 2 };
}

const overlaps = (a: CardBox, b: CardBox) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

describe.each(Object.keys(STATS))("on a %s", (kind) => {
  const printed = PRINTED[kindOf(kind)]!;
  const stats = STATS[kind]!;
  // The busiest such a card gets: every stat changed, damage, a status, a counter, two gained traits.
  const markers = [
    { name: "damage", count: 3 },
    { name: "stunned", count: 1 },
    { name: "web", count: 1 },
    ...stats.map((name) => ({ name, count: 1 })),
    { name: traitMarker("AERIAL", "phase"), count: 1 },
    { name: traitMarker("AVENGER"), count: 1 },
  ];
  const places = placeTokens(markers, false, kindOf(kind));
  const added = places.filter((p) => stats.includes(p.name) || p.name.startsWith("trait:"));

  test("no stat change or trait tab covers anything printed", () => {
    const covered = added.flatMap((p) =>
      printed.filter((box) => overlaps(footprint(p), box)).map((box) => `${p.name} over ${box.name}`),
    );
    expect(covered).toEqual([]);
  });

  test("no stat change or trait tab lies on another token", () => {
    const clashes = added.flatMap((p) =>
      places
        .filter((other) => other !== p && overlaps(footprint(p), footprint(other)))
        .map((other) => `${p.name} on ${other.name}`),
    );
    expect(clashes).toEqual([]);
  });

  test("each stat change sits on the row of the stat it changes", () => {
    for (const p of places.filter((place) => stats.includes(place.name) && place.name !== "HP")) {
      const row = printed.find((box) => box.name === (p.name === "REC" ? "THW" : p.name))!;
      expect(p.y, p.name).toBeGreaterThan(row.y0);
      expect(p.y, p.name).toBeLessThan(row.y1);
      // Just right of the printed column.
      expect(footprint(p).x0, p.name).toBeGreaterThanOrEqual(row.x1);
      expect(footprint(p).x0 - row.x1, p.name).toBeLessThan(0.05);
    }
  });
});

test("a hero's or alter-ego's hit point change sits on the foot's bar, beside the printed hit points", () => {
  const [hp] = placeTokens([{ name: "HP", count: 1 }], false, "hero_identity");
  const printed = PRINTED.hero_identity!.find((box) => box.name === "HP")!;
  expect(hp!.y).toBeGreaterThan(printed.y0 - 0.02);
  expect(hp!.y).toBeLessThan(printed.y1 + 0.02);
  expect(footprint(hp!).x0).toBeGreaterThan(printed.x1);
});

test("a gained trait's tab peeks over the card's top edge", () => {
  const [tab] = placeTokens([{ name: traitMarker("AERIAL", "phase"), count: 1 }], false, "hero_identity");
  expect(footprint(tab!).y1).toBeGreaterThan(1.407 / 2);
  expect(footprint(tab!).y0).toBeLessThan(1.407 / 2);
});

import { describe, expect, it } from "vitest";
import { SHELF_HEROES } from "./hero-catalogue.js";
import { HERO_COLOURS } from "./hero-colours.js";

/** A colour's hue (degrees), lightness and saturation, 0 to 1. */
function hsl(colour: number) {
  const [r, g, b] = [(colour >> 16) & 255, (colour >> 8) & 255, colour & 255].map((v) => v / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const light = (max + min) / 2;
  const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * light - 1));
  let hue = 0;
  if (d) hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { hue: (hue * 60 + 360) % 360, light, sat };
}

/** Two main colours a player would mix up: the same hue, or two greys of about the same lightness. */
function alike(a: number, b: number) {
  const x = hsl(a);
  const y = hsl(b);
  if (x.sat < 0.25 || y.sat < 0.25) return x.sat < 0.25 && y.sat < 0.25 && Math.abs(x.light - y.light) < 0.25;
  const gap = Math.abs(x.hue - y.hue);
  return Math.min(gap, 360 - gap) < 25;
}

describe("hero colours", () => {
  it("gives every hero on the shelf their own colours, and lists no one who isn't there", () => {
    const missing = SHELF_HEROES.filter((hero) => !HERO_COLOURS[hero.code]).map((hero) => hero.name);
    expect(missing).toEqual([]);
    const codes = new Set(SHELF_HEROES.map((hero) => hero.code));
    expect(Object.keys(HERO_COLOURS).filter((code) => !codes.has(code))).toEqual([]);
  });

  it("never gives two heroes side by side in release order the same main colour", () => {
    const clashes = SHELF_HEROES.slice(1)
      .map((hero, i) => [SHELF_HEROES[i]!, hero] as const)
      .filter(([a, b]) => alike(HERO_COLOURS[a.code]![0], HERO_COLOURS[b.code]![0]))
      .map(([a, b]) => `${a.name} / ${b.name}`);
    expect(clashes).toEqual([]);
  });
});

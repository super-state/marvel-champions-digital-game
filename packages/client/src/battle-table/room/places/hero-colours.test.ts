import { describe, expect, it } from "vitest";
import { SHELF_HEROES } from "./hero-catalogue.js";
import { HERO_COLOURS } from "./hero-colours.js";

describe("hero colours", () => {
  it("gives every hero on the shelf their own colours, and lists no one who isn't there", () => {
    const missing = SHELF_HEROES.filter((hero) => !HERO_COLOURS[hero.code]).map((hero) => hero.name);
    expect(missing).toEqual([]);
    const codes = new Set(SHELF_HEROES.map((hero) => hero.code));
    expect(Object.keys(HERO_COLOURS).filter((code) => !codes.has(code))).toEqual([]);
  });
});

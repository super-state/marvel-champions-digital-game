/**
 * The long games are dealt round numbered slice files so they run on several cores (`battle-fuzz.ts`,
 * `ultron-scenes-deal.ts`). A game belongs to slice `position % SLICES`, so a slice with no file, or a file asking for
 * another file's slice, would drop games without any test failing. This is the check that every slice has its file.
 */
import { describe, expect, test } from "vitest";
import { FUZZ_SLICES } from "./battle-fuzz.js";
import { ULTRON_DEAL_SLICES } from "./ultron-scenes-deal.js";

const sources = import.meta.glob<string>(["./battle-fuzz-*.test.ts", "./ultron-scenes-deal-*.test.ts"], {
  query: "?raw",
  import: "default",
  eager: true,
});

describe.each([
  { family: "battle-fuzz", call: "fuzzSlice", slices: FUZZ_SLICES },
  { family: "ultron-scenes-deal", call: "ultronDealSlice", slices: ULTRON_DEAL_SLICES },
])("$family slice files", ({ family, call, slices }) => {
  const files = Object.keys(sources).filter((path) => path.startsWith(`./${family}-`));

  test("one file per slice, no more and no fewer", () => {
    const expected = Array.from({ length: slices }, (_, i) => `./${family}-${i + 1}.test.ts`);
    expect([...files].sort()).toEqual([...expected].sort());
  });

  test("each file runs the slice in its name", () => {
    for (const path of files) {
      const slice = /-(\d+)\.test\.ts$/.exec(path)![1];
      expect(sources[path], path).toContain(`${call}(${slice});`);
    }
  });
});

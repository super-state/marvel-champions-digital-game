import { defineConfig } from "vitest/config";
import { BaseSequencer, type TestSpecification } from "vitest/node";

/**
 * The 3D table's longest games are split into small slice files (`battle-fuzz-<k>.test.ts`,
 * `ultron-scenes-deal-<k>.test.ts`) so they run on several cores at once. Vitest starts the files it has no timings
 * for largest first, which would leave these few-line files until last (every new worktree and the push check start
 * with no timings), so they go to the front of the queue.
 */
const SLICES_FIRST = /[\\/](battle-fuzz|ultron-scenes-deal)-\d+\.test\.ts$/;

class SlicesFirst extends BaseSequencer {
  override async sort(files: TestSpecification[]): Promise<TestSpecification[]> {
    const sorted = await super.sort(files);
    const first = (spec: TestSpecification) => SLICES_FIRST.test(spec.moduleId);
    return [...sorted.filter(first), ...sorted.filter((spec) => !first(spec))];
  }
}

export default defineConfig({
  test: {
    globals: true,
    include: ["src/**/*.test.ts"],
    passWithNoTests: true,
    setupFiles: ["src/test-setup.ts"],
    // The store tests build and play real games (2 to 3 s each on a quiet machine); the 5 s default times out on a
    // four-core CI runner and whenever several suites run at once. Same headroom as `@mc/cards`.
    testTimeout: 30_000,
    sequence: { sequencer: SlicesFirst },
  },
});

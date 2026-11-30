import { expect, test, type Page } from "./battle-test";

/**
 * Green Goblin's last three checks on the table (`.claude/skills/new-content/ledgers/green-goblin.md`), each measured
 * on the table itself, not just its words:
 *
 * - `?scene=goblincrowd`: Goblin Nation's busiest table (the main scheme and four side schemes, six minions, two
 *   attachments on the Green Goblin). No card above the hand lies on the player's deck: a third row of schemes came
 *   down onto it (2026-11-30).
 * - `?scene=pumpkin`: Pumpkin Bombs' 2 indirect damage split 1 and 1 between Spider-Man and Black Cat. Each of them is
 *   struck and takes its own damage, not the hero alone.
 * - `?scene=regenerative`: Regenerative Healing heals the Green Goblin 2: the healing burst plays on him and his
 *   health goes up by 2.
 */

interface PlayHook {
  moves(): { n: number; label: string }[];
  play(move: number | string): Promise<string>;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

type Call = [string, unknown[]];

const hook = (page: Page) => page.evaluate(() => !!(window as unknown as { __battlePlay?: PlayHook }).__battlePlay);
const moves = (page: Page) =>
  page.evaluate(() => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.moves().map((m) => m.label));
const play = (page: Page, move: string) =>
  page.evaluate((m) => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.play(m), move);

async function open(page: Page, url: string) {
  await page.goto(url);
  await expect.poll(() => hook(page), { timeout: 60_000 }).toBe(true);
  await expect.poll(async () => (await moves(page)).length, { timeout: 60_000 }).toBeGreaterThan(0);
}

/** Answers whatever the table asks until a move passing `until` is offered (or fails, with the moves on offer). */
async function playUntil(page: Page, until: (labels: string[]) => boolean) {
  for (let i = 0; i < 30; i++) {
    const labels = await moves(page);
    if (until(labels)) return labels;
    const pick =
      labels.find((l) => /^(Keep hand|Pass|Defend|Continue)/.test(l)) ??
      labels.find((l) => /^Discard \d/.test(l)) ??
      labels[0];
    expect(pick, labels.join("\n")).toBeDefined();
    await play(page, pick!);
  }
  throw new Error(`never offered: ${(await moves(page)).join(" | ")}`);
}

/** Records the table's strikes, status changes and healing bursts from now on. */
const spy = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { battleTable: Record<string, (...a: unknown[]) => unknown>; __calls: Call[] };
    type Call = [string, unknown[]];
    w.__calls = [];
    for (const name of ["strike", "changeStatus", "healBurst"]) {
      const real = w.battleTable[name]!;
      w.battleTable[name] = function (this: unknown, ...args: unknown[]) {
        w.__calls.push([name, args]);
        return real.apply(this, args);
      };
    }
  });
const calls = (page: Page) => page.evaluate(() => (window as unknown as { __calls: Call[] }).__calls);

test("Goblin Nation's busiest table keeps every card off the player's deck", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "/battle/?seed=3&scene=goblincrowd");
  const onDeck = await page.evaluate(() => {
    type Anchor = Box & { id: string };
    const table = (window as unknown as { battleTable: { anchors(): Anchor[]; deckAnchor(): Box } }).battleTable;
    const deck = table.deckAnchor();
    const stage = document.getElementById("deck-label")!.offsetParent!.getBoundingClientRect();
    const overlaps = (a: Box, b: Box) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    return table
      .anchors()
      .filter((card) => card.top < stage.height * 0.72 && overlaps(card, deck))
      .map((card) => card.id);
  });
  expect(onDeck, "cards lying on the player's deck").toEqual([]);
});

test("Pumpkin Bombs' indirect damage split between Spider-Man and Black Cat strikes each of them", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, "/battle/?seed=3&scene=pumpkin");
  await play(page, "End Turn");
  // Seven cards in hand: one goes at the end of the turn.
  await play(page, "Pick Avengers Mansion");
  await play(page, "Discard 1");
  await playUntil(page, (labels) => labels.includes("Put 1 damage on Black Cat"));
  await play(page, "Put 1 damage on Spider-Man");
  await play(page, "Put 1 damage on Black Cat");
  await spy(page);
  await play(page, "Take 2 damage");
  const seen = await calls(page);
  const struck = seen.filter(([name]) => name === "strike").map(([, args]) => args[1]);
  const damaged = seen.filter(([name, args]) => name === "changeStatus" && args[1] === "damage" && args[2] === 1);
  expect(new Set(struck).size, "both characters struck").toBe(2);
  expect(new Set(damaged.map(([, args]) => args[0])).size, "both characters take 1 damage").toBe(2);
});

test("Regenerative Healing heals the Green Goblin on the table", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, "/battle/?seed=3&scene=regenerative");
  await play(page, "End Turn");
  await spy(page);
  await playUntil(page, (labels) => labels.includes("End Turn") && !labels.some((l) => l.startsWith("Continue")));
  const seen = await calls(page);
  const healed = seen.filter(([name, args]) => name === "changeStatus" && args[1] === "damage" && args[2] === -2);
  expect(healed, "the Green Goblin's damage goes down by 2").toHaveLength(1);
  expect(seen.filter(([name, args]) => name === "healBurst" && args[0] === healed[0]![1][0])).toHaveLength(1);
});

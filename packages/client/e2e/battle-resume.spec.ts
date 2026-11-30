import { expect, test, type Page } from "./battle-test";

/**
 * A game in progress comes back after a reload (`src/battle-table/record/in-progress.ts`): played a few moves through
 * the play hook, reloaded at the moments a reload is most likely to land on (just after the mulligan, half way
 * through paying for a card, at a villain-phase question), the hand, the board's numbers and the open question are
 * what they were. A tab opened again offers Continue at the top of the room's menu, and a kept game this code plays
 * differently is dropped for the room rather than coming back wrong.
 */

interface PlayHook {
  look(): string;
  moves(): { n: number; label: string }[];
  play(move: number | string): Promise<string>;
  wait(): Promise<string>;
}

const KEY = "battle-game-in-progress";
const hook = (page: Page) => page.evaluate(() => !!(window as unknown as { __battlePlay?: PlayHook }).__battlePlay);
const moves = (page: Page) =>
  page.evaluate(() => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.moves().map((m) => m.label));
const play = (page: Page, move: number | string) =>
  page.evaluate((m) => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.play(m), move);
/**
 * The table in words, without what the last move said ("You: ...", "What happened: ..."): a reload shows the table
 * settled, not the beats that led there. Everything else (round, phase, every card's numbers, the hand, the open
 * question and its moves) must match.
 */
const table = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __battlePlay: PlayHook }).__battlePlay
      .look()
      .replace(/^You: [^\n]*\n\n/, "")
      .replace(/^What happened:\n(?: {2}[^\n]*\n)*\n/, ""),
  );

async function ready(page: Page) {
  await expect.poll(() => hook(page), { timeout: 60_000 }).toBe(true);
  await expect.poll(async () => (await moves(page)).length, { timeout: 60_000 }).toBeGreaterThan(0);
  // The question's double-press guard and any beats still landing.
  await page.evaluate(() => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.wait());
}

/** Reloads and checks the table comes back as it was. */
async function reloadSame(page: Page, where: string) {
  const before = await table(page);
  await page.reload();
  await ready(page);
  expect(await table(page), `after a reload ${where}`).toBe(before);
  return before;
}

test("a reload picks the game up where it was: after the mulligan, mid-payment, at a villain-phase question", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto("/battle/?villain=rhino&seed=4242");
  await ready(page);
  expect(await moves(page)).toContain("Keep hand");

  // At the mulligan: the same opening hand, not a new shuffle.
  await reloadSame(page, "at the mulligan");

  // Just after it.
  await play(page, "Keep hand");
  await ready(page);
  const afterMulligan = await reloadSame(page, "just after the mulligan");
  expect(afterMulligan).toContain("Round 1, your turn");

  // Half way through paying for a card: the card is still being paid for, with the resource already picked.
  const card = (await moves(page)).find((m) => /^Play .*\(cost [2-9]\)$/.test(m));
  expect(card, "a card to pay for").toBeTruthy();
  await play(page, card!);
  const pay = (await moves(page)).find((m) => m.startsWith("Pay with"));
  expect(pay, "a way to pay").toBeTruthy();
  await play(page, pay!);
  const paying = await reloadSame(page, "mid-payment");
  expect(paying).toMatch(/Turn bar: .*: Pay \d+ \(paid \d+ of \d+\)/);
  expect(paying).toContain("Unselect ");
  await play(page, "Cancel");

  // Into the villain phase as the hero (so Rhino attacks, and asks), to its first question.
  const change = (await moves(page)).find((m) => m.includes("Change to Spider-Man"));
  if (change) await play(page, change);
  await play(page, "End Turn");
  let asked = "";
  for (let i = 0; i < 30 && !asked; i++) {
    const now = await moves(page);
    const bar = (await table(page)).split("Turn bar: ")[1] ?? "";
    if (/Villain phase|villain phase/.test(await table(page)) && /\?/.test(bar.split("\n")[0]!)) asked = bar;
    else if (now.includes("End Turn")) break;
    else
      await play(
        page,
        now.find((m) => m === "Keep hand") ??
          now.find((m) => /^Discard \d/.test(m)) ??
          now.find((m) => m.startsWith("Pick ")) ??
          now.find((m) => m.startsWith("Continue")) ??
          now[0]!,
      );
  }
  expect(asked, "a villain-phase question came up").toBeTruthy();
  await reloadSame(page, "at a villain-phase question");

  // The tab closed and opened again: the room's doorway, with Continue first on the menu.
  const kept = await table(page);
  await page.evaluate(() => sessionStorage.clear());
  await page.goto("/battle/");
  const shelf = page.locator("#shelf");
  await expect(shelf).toHaveAttribute("data-place", "title", { timeout: 60_000 });
  await page.locator(".room-press").click();
  const resume = shelf.getByRole("button", { name: /^Continue/ });
  await expect(resume).toContainText("Spider-Man vs. Rhino");
  await expect(resume).toBeFocused();
  await page.waitForTimeout(400);
  await resume.click();
  await expect(shelf).toBeHidden({ timeout: 60_000 });
  await ready(page);
  expect(await table(page), "after Continue").toBe(kept);

  // A kept game this code doesn't play back the same (here, its fingerprint changed): dropped, and the room opens.
  await page.evaluate((key) => {
    const kept = JSON.parse(localStorage.getItem(key)!) as { print: string };
    kept.print = "not-this-game";
    localStorage.setItem(key, JSON.stringify(kept));
  }, KEY);
  await page.reload();
  await expect(shelf).toHaveAttribute("data-place", "title", { timeout: 60_000 });
  await expect(shelf.locator(".shelf-toast")).toHaveText(
    "Your last game couldn't be picked up on this version of the table.",
  );
  expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBeNull();
});

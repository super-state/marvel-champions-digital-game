import { expect, test, type Page } from "./battle-test";

/**
 * Choosing a card found in a deck (Adam, 2026-11-25: Masters of Mayhem listed the Masters of Evil minions by name and
 * the player couldn't see what they did). The bar lays the found cards out face up; pointing at one shows it full
 * size; pressing one picks it and Confirm takes it. Driven through the play hook (`src/battle-table/play.ts`) up to
 * the question, then by the pointer.
 */

interface PlayHook {
  look(): string;
  moves(): { n: number; label: string }[];
  play(move: number | string): Promise<string>;
  wait(): Promise<string>;
}

const hook = (page: Page) => page.evaluate(() => !!(window as unknown as { __battlePlay?: PlayHook }).__battlePlay);
const moves = (page: Page) =>
  page.evaluate(() => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.moves().map((m) => m.label));

test("Jessica Drew reads a deck's top card and dismisses it without taking it", async ({ page }, testInfo) => {
  await page.goto("/battle/?hero=spider-woman&villain=rhino&seed=7");
  await expect.poll(() => hook(page), { timeout: 60_000 }).toBe(true);
  await page.getByRole("button", { name: "Keep hand", exact: true }).click();
  const peek = /^Jessica Drew: (?!Change to |Recover)/i;
  await expect.poll(() => moves(page)).toEqual(expect.arrayContaining([expect.stringMatching(peek)]));
  const ability = (await moves(page)).find((label) => peek.test(label))!;
  await page.evaluate((move) => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.play(move), ability);
  await page.getByRole("button", { name: "The encounter deck", exact: true }).click();
  const card = page.locator(".dock-card");
  await expect(card).toHaveCount(1);
  await expect(card).toHaveAttribute("aria-label", /encounter deck/i);
  await card.click();
  await expect(card).not.toHaveAttribute("aria-pressed", /.+/);
  await expect(page.locator("#dock-title")).toHaveText("Look at these cards");
  expect(await moves(page)).not.toEqual(expect.arrayContaining([expect.stringMatching(/^(Pick|Choose) /)]));
  await testInfo.attach("Jessica Drew reads the encounter deck", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(card).toHaveCount(0);
  await expect.poll(() => moves(page)).toContain("End Turn");
  expect(await moves(page)).not.toContain(ability);
});

test("Masters of Mayhem's search shows the minions as cards to read, pick and confirm", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/battle/?scene=klawsearch&seed=7");
  await expect.poll(() => hook(page), { timeout: 60_000 }).toBe(true);
  await expect.poll(async () => (await moves(page)).length, { timeout: 60_000 }).toBeGreaterThan(0);
  // End the turn and answer everything until the search: discard down, pass Spider-Sense, don't defend.
  const reached = await page.evaluate(async () => {
    const play = (window as unknown as { __battlePlay: PlayHook }).__battlePlay;
    await play.wait();
    await play.play("End Turn");
    for (let i = 0; i < 12; i++) {
      await play.wait();
      if (
        /Masters of Mayhem/.test(
          play
            .look()
            .split("\n")
            .find((l) => l.startsWith("Turn bar")) ?? "",
        )
      )
        return true;
      const labels = play.moves().map((m) => m.label);
      const next =
        labels.find((l) => /^(Pass|Don’t defend|Discard 1)$/.test(l)) ?? labels.find((l) => l.startsWith("Pick "));
      if (!next) return false;
      await play.play(next);
    }
    return false;
  });
  expect(reached).toBe(true);

  // The card is revealed and read first, like any other (Adam, 2026-11-25): the search waits for its Continue.
  const row = page.locator(".dock-cards");
  await expect(page.locator("#dock")).not.toHaveAttribute("data-search", "");
  await expect(row).toBeHidden();
  expect(await moves(page)).toEqual(["Continue (after reading Masters of Mayhem)"]);
  await expect(page.locator("#dock-primary")).toHaveText("Continue");
  // The revealed card holds the keyboard, as it does for any reveal: Enter reads on.
  await expect(page.locator("#read-reveal")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row).toBeVisible();
  const cards = row.locator(".dock-card");
  await expect(cards).toHaveCount(4);
  await expect(cards.first()).toHaveAttribute("aria-label", /^Tiger Shark, from /);
  // Only what to choose, and where it goes: no piles searched, no shuffle (Adam, 2026-11-25).
  await expect(page.locator("#dock-title")).toHaveText("Choose a Masters of Evil minion");
  await expect(page.locator("#instruction")).toHaveText("It comes into play engaged with you.");
  // Full size in a panel in the middle of the table: no second picture on hover.
  await expect(page.locator("#dock")).toHaveAttribute("data-search", "");
  expect((await cards.first().boundingBox())!.height).toBeGreaterThan(200);
  await expect(cards.first().locator("img")).toHaveJSProperty("complete", true);
  // The new question puts the keyboard on the first card, and Enter picks it (a controller's A steps the same way).
  await expect(cards.first()).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(cards.first()).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#dock-primary")).toHaveText("Confirm");

  // Picking the end card doesn't push the row wider than the panel: its tick sits inside the card (Adam, 2026-11-25).
  await cards.last().click();
  await expect(cards.last()).toHaveAttribute("aria-pressed", "true");
  expect(await row.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);

  const melter = page.locator('.dock-card[aria-label^="Melter"]');
  const confirmBox = await page.locator("#dock-primary").boundingBox();

  // Picking another card moves the pick to it.
  const confirm = page.locator("#dock-primary");
  await melter.click();
  await expect(melter).toHaveAttribute("aria-pressed", "true");
  await expect(cards.first()).toHaveAttribute("aria-pressed", "false");
  await expect(confirm).toHaveText("Confirm");
  // The button keeps its size as the pick changes.
  expect((await confirm.boundingBox())!.width).toBe(confirmBox!.width);
  await confirm.click();
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.look()), {
      timeout: 30_000,
    })
    .toContain("- Melter (minion");
  await expect(row).toBeHidden();
});

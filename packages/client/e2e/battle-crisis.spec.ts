import { expect, test, type Page } from "./battle-test";

/**
 * A crisis icon shown like guard (player report #320: "I didn't realise that was happening ... a bit like how guard
 * has a symbol"). The side scheme with the icon is called out "Crisis" as it is on the table and wears the icon on its
 * plate; the main scheme's threat wears the same icon as its lock; pointing at the main scheme stamps "Crisis" on the
 * side scheme doing it, while the pointer stays.
 */

interface PlayHook {
  wait(): Promise<string>;
}

const hook = (page: Page) => page.evaluate(() => !!(window as unknown as { __battlePlay?: PlayHook }).__battlePlay);

test("a crisis side scheme is called out, wears its icon, and the locked main scheme points to it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() => {
    const seen: string[] = [];
    (window as unknown as { __crisisStamps: string[] }).__crisisStamps = seen;
    new MutationObserver((records) => {
      for (const record of records)
        for (const node of record.addedNodes)
          if (node instanceof HTMLElement && node.matches('.card-stamp[data-tone="crisis"]'))
            seen.push(node.textContent ?? "");
    }).observe(document, { subtree: true, childList: true });
  });
  await page.goto("/battle/?scene=crisis&seed=7");
  await expect.poll(() => hook(page), { timeout: 60_000 }).toBe(true);
  await page.evaluate(() => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.wait());

  const stamps = () => page.evaluate(() => (window as unknown as { __crisisStamps: string[] }).__crisisStamps);
  // "Crisis" on Collapsing Bridge, "Locked" (by Collapsing Bridge) on the main scheme.
  await expect.poll(async () => (await stamps()).join(" | "), { timeout: 20_000 }).toMatch(/Crisis.*Locked/);
  await expect(page.locator('.stat-pill[data-kind="crisis"]')).toHaveCount(1);
  const locked = page.locator('.stat-pill[data-kind="threat"][data-locked="crisis"]');
  await expect(locked).toHaveCount(1);
  await expect(locked.locator(".icon-crisis")).toHaveCount(1);

  // Wait for the arrival stamps to go, then point at the main scheme: "Crisis" stands on the bridge until it leaves.
  const held = page.locator('.card-stamp[data-tone="crisis"]');
  await expect(held).toHaveCount(0, { timeout: 5_000 });
  await page.locator("#board-labels .anchor", { has: locked }).hover();
  await expect(held).toHaveCount(1);
  await page.waitForTimeout(1600);
  await expect(held).toHaveCount(1);
  await page.mouse.move(5, 5);
  await expect(held).toHaveCount(0);
});

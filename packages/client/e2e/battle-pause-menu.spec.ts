import { expect, test } from "./battle-test";

/**
 * The menu in a game (`page/menu.ts`, Adam 2026-12-02): Resume, Restart, Settings (a page of its own), Save & quit.
 * Restart asks first and deals the same matchup again from the start; Save & quit lands on the title's menu with
 * Continue at the top, which picks the game up where it was.
 */

test("the menu: Restart asks first, Save & quit and Continue pick the game up", async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto("/battle/?seed=11");
  const title = page.locator("#dock-title");
  await expect(title).toHaveText("Keep your hand?", { timeout: 60_000 });
  const menu = page.locator("#menu");

  // The order, top to bottom.
  await page.locator("#menu-button").click();
  const order = await menu
    .locator("button:visible")
    .evaluateAll((buttons) => buttons.map((b) => b.textContent?.trim()));
  expect(order).toEqual(["Resume", "Restart", "Settings", "Save & quit", "What's new", "Report a bug"]);

  // Settings is a page of its own; Escape (or Back) goes back to the menu's choices, not out of the menu.
  await page.locator("#menu-settings").click();
  await expect(page.locator("#menu-settings-panel")).toBeVisible();
  await expect(page.locator("#menu-resume")).toBeHidden();
  await expect(page.locator('#menu [data-sound="off"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveJSProperty("open", true);
  await expect(page.locator("#menu-settings-panel")).toBeHidden();
  await page.locator("#menu-settings").click();
  await page.locator("#menu-settings-back").click();
  await expect(page.locator("#menu-resume")).toBeVisible();

  // Restart asks; Cancel goes back to the menu's choices, and the question is gone when the menu opens again.
  await expect(page.locator("#reset")).toBeEnabled({ timeout: 15_000 });
  await page.locator("#reset").click();
  await expect(page.locator("#menu-confirm")).toBeVisible();
  await expect(page.locator("#menu-resume")).toBeHidden();
  await page.locator("#menu-restart-no").click();
  await expect(page.locator("#menu-confirm")).toBeHidden();
  await expect(page.locator("#menu-resume")).toBeVisible();
  await page.locator("#reset").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#menu-confirm")).toBeHidden();
  await page.locator("#reset").click();
  await page.locator("#menu-resume").evaluate((b) => (b.closest("dialog") as HTMLDialogElement).close());
  await page.locator("#menu-button").click();
  await expect(page.locator("#menu-confirm")).toBeHidden();
  await page.locator("#menu-resume").click();

  // A move made (the hand kept), then Save & quit: the title's menu, Continue first, naming the game.
  await page.locator("#dock-primary").click();
  await expect(title).toHaveText("Your turn", { timeout: 60_000 });
  await page.locator("#menu-button").click();
  await expect(page.locator("#menu-quit")).toHaveText("Save & quit");
  await expect(page.locator("#menu-quit")).toBeEnabled({ timeout: 15_000 });
  await page.locator("#menu-quit").click();
  const room = page.locator("#shelf");
  await expect(room).toHaveAttribute("data-place", "title", { timeout: 30_000 });
  const resume = room.locator('[data-go="continue"]');
  await expect(resume).toBeVisible({ timeout: 30_000 });
  await expect(resume).toContainText("Spider-Man vs. Rhino");

  // Continue: back at the table, at the same point.
  await resume.click();
  await expect(room).toBeHidden({ timeout: 60_000 });
  await expect(title).toHaveText("Your turn", { timeout: 60_000 });

  // Restart, answered yes: the same matchup from its opening hand.
  await page.locator("#menu-button").click();
  await expect(page.locator("#reset")).toBeEnabled({ timeout: 15_000 });
  await page.locator("#reset").click();
  await page.locator("#menu-restart-yes").click();
  await expect(menu).not.toHaveJSProperty("open", true);
  await expect(title).toHaveText("Keep your hand?", { timeout: 60_000 });
  await expect(page).toHaveTitle(/Spider-Man vs\. Rhino/);
});

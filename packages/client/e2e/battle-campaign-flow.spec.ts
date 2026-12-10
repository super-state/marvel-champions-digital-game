import { expect, test } from "./battle-test";
import { arrivedAt, pickCoreScenario, pickHeroForCampaign } from "./campaign-steps.js";

/**
 * Campaign's play flow (Adam, 2026-11-27): the scenario shelf, a box up close and a scenario in it; the hero shelf
 * asked for a hero for it; then the table, where the scenario's box opens and Play deals the game with that hero.
 */
test("Campaign: a scenario from the shelf, a hero from the heroes, then the game is dealt with them", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto("/battle/?room=campaign");
  await arrivedAt(page, "campaign");
  const room = page.locator("#shelf");
  await expect(room.getByRole("heading", { name: "Choose a scenario" })).toBeVisible();

  // A box the table doesn't deal from yet opens too, and says so.
  await room.locator('[data-scn="box:toafk"]').focus();
  await page.keyboard.press("Enter");
  const kang = room.locator('[data-scn="scenario:kang"]');
  await expect(kang).toBeVisible({ timeout: 30_000 });
  await expect(kang).toHaveAttribute("aria-disabled", "true");
  await expect(kang).toContainText("Not on the table yet");
  await page.keyboard.press("Escape");
  await expect(room.locator(".scn-card")).toBeHidden();

  // The road holds on every table: with nothing beaten, Klaw waits on Rhino.
  await room.locator('[data-scn="box:core"]').focus();
  await page.keyboard.press("Enter");
  const klaw = room.locator('[data-scn="scenario:klaw"]');
  await expect(klaw).toHaveAttribute("aria-disabled", "true", { timeout: 30_000 });
  await expect(klaw).toContainText("Complete Rhino");

  // Rhino, played by She-Hulk: the table deals that matchup.
  await pickCoreScenario(page, "Rhino", "she-hulk");
  expect(await page.evaluate(() => localStorage.getItem("battle-hero"))).toBe("she-hulk");
  await expect(page.locator("#shelf-play")).toHaveText("Play vs Rhino", { timeout: 30_000 });
  await page.locator("#shelf-play").click();
  await expect(room).toBeHidden({ timeout: 60_000 });
  await expect(page).toHaveTitle(/She-Hulk vs\. Rhino/);
});

test("the first Red Skull scenario opens after the Core prologue and deals Hawkeye from the shelf", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    const games = ["rhino", "klaw", "ultron"].map((villain) => ({
      id: villain,
      hero: "Spider-Man",
      villain,
      reason: "villainDefeated",
      result: "win",
      rounds: 4,
      startedAt: 1,
      endedAt: 2,
    }));
    localStorage.setItem("mc-table-record", JSON.stringify({ v: 1, games }));
  });
  await page.goto("/battle/?room=campaign");
  await arrivedAt(page, "campaign");
  const room = page.locator("#shelf");
  await room.locator('[data-scn="box:trors"]').press("Enter");
  await expect(room.locator('[data-scn="scenario:absorbing-man"]')).toContainText("Complete Crossbones");
  await room.locator('[data-scn="scenario:crossbones"]').press("Enter");
  await pickHeroForCampaign(page, "Crossbones", "hawkeye");
  await expect(page.locator("#shelf-play")).toHaveText("Play vs Crossbones");
  await page.locator("#shelf-play").click();
  await expect(room).toBeHidden({ timeout: 60_000 });
  await expect(page).toHaveTitle(/Hawkeye vs\. Crossbones/);
});

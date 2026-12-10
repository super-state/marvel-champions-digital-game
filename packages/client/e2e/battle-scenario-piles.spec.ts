import { expect, test } from "./battle-test";

for (const pile of [
  {
    scene: "crossbonesweapon",
    name: "Experimental Weapons",
    summary: /4 in deck$/,
    rule: "Discarded cards go to the encounter discard pile.",
  },
  {
    scene: "redskullschemes",
    name: "side-scheme deck",
    summary: /\d+ in deck · 0 discarded$/,
    rule: "Discard pile is empty.",
  },
]) {
  test(`${pile.name} has a visible count and its own discard rule without exposing its facedown cards`, async ({
    page,
  }) => {
    await page.goto(`/battle/?scene=${pile.scene}&seed=75`);
    const inspect = page.getByRole("button", { name: new RegExp(`^Inspect ${pile.name}, \\d+ in deck$`) });
    await expect(inspect).toBeVisible({ timeout: 60_000 });
    await expect(inspect).toHaveText(new RegExp(`^${pile.name} · \\d+$`));
    await inspect.click();
    const dialog = page.getByRole("dialog", { name: "Scenario decks" });
    const summary = dialog.getByRole("button", { name: pile.summary });
    await expect(summary).toContainText(pile.name);
    await summary.click();
    await expect(dialog.getByText(pile.rule)).toBeVisible();
    await expect(dialog.locator("img, figcaption")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toBeHidden();
    await expect(inspect).toBeFocused();
  });
}

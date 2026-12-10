import { expect, test, type Page } from "./battle-test";
import { installPad, PAD, tap } from "./pad-e2e-helpers.js";

/**
 * Heroes & Decks at the room's bench (`src/battle-table/room/places/decks.ts`): walked to by keyboard and by a fake
 * Xbox pad, a hero's box (a see-through button over it) brought up close, chosen, and a game dealt with them; the
 * shelf's search, sorts and favourites, and a hero not on the table yet.
 */

const room = (page: Page) => page.locator("#shelf");

async function at(page: Page, place: string): Promise<void> {
  await expect(room(page)).toHaveAttribute("data-place", place, { timeout: 30_000 });
  await expect(room(page)).not.toHaveAttribute("data-moving", "", { timeout: 30_000 });
}

const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    return active?.getAttribute("aria-label") || active?.textContent?.trim() || active?.tagName || "";
  });

/** Presses an arrow until the focus is on a control whose name matches. */
async function keyTo(page: Page, key: string, name: RegExp, max = 8): Promise<void> {
  for (let i = 0; i < max && !name.test(await focused(page)); i++) await page.keyboard.press(key);
  expect(await focused(page)).toMatch(name);
}

async function nudge(page: Page, index: number): Promise<void> {
  // A tap, let go as soon as the game acts on it (`tap`): a fixed hold could read as held on a busy PC and sweep.
  await tap(page, index);
}

async function padTo(page: Page, direction: number, name: RegExp, max = 8): Promise<void> {
  for (let i = 0; i < max && !name.test(await focused(page)); i++) await nudge(page, direction);
  expect(await focused(page)).toMatch(name);
}

test.describe("battle table: Deck Building at the bench", () => {
  test("by keyboard: bring Captain Marvel up close, open her decks, and go back", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/battle/?unlock");
    await at(page, "title");
    await page.keyboard.press("x");
    await expect(page.getByRole("navigation", { name: "Main menu" })).toBeVisible();
    await page.waitForTimeout(400);
    await keyTo(page, "ArrowDown", /^Deck Building/);
    expect(await focused(page)).not.toMatch(/Coming soon/);
    await page.keyboard.press("Enter");
    await at(page, "decks");
    const bench = room(page).locator('[data-for="decks"]');

    // A deck box (a button over it) for every hero in the game, in release order, the seven the table deals among
    // them. Nothing up close until one is picked.
    await expect(bench.locator(".bench-card")).toBeHidden();
    expect(await bench.locator(".bench-hero").count()).toBeGreaterThan(60);
    await expect(bench.locator('.bench-hero[data-bench^="hero:"]')).toHaveCount(7);
    await expect(bench.locator(".bench-hero").nth(0)).toHaveText("Spider-Man");
    await expect(bench.locator(".bench-hero").nth(1)).toHaveText("Captain Marvel");
    await expect.poll(() => focused(page)).toBe("Spider-Man");
    await page.keyboard.press("ArrowRight");
    await expect.poll(() => focused(page)).toBe("Captain Marvel");

    // Picked: up close, once landed, her decks to manage (Adam, 2026-12-02): one Decks list, New deck its dotted first
    // row, then her starter deck (it can't be edited), then her own decks, none yet. No Play as, favourites or "Playing" in Heroes & Decks.
    await page.keyboard.press("Enter");
    await expect(bench.locator(".bench-card")).toBeVisible();
    await expect(bench.locator(".bench-card .bench-who")).toHaveText("Carol Danvers");
    await expect.poll(() => focused(page)).toBe("New deck");
    await expect(bench.getByRole("button", { name: /^Play as/ })).toHaveCount(0);
    await expect(bench.getByRole("button", { name: "Favourite", exact: true })).toHaveCount(0);
    await expect(bench.locator(".bench-decks-head")).toHaveText(["Decks · 1"]);
    await expect(bench.locator(".bench-decks > *").first()).toHaveAttribute("data-bench", "deck:new");
    await expect(bench.locator(".bench-new-row")).not.toHaveClass(/btn-primary/);
    const decks = bench.locator('[data-bench="deck:starter"]');
    await expect(decks).toContainText("Captain Marvel Leadership");
    await expect(decks).toContainText("Can't be edited");
    await expect(bench.locator(".bench-card")).not.toContainText("Playing");
    // A deck opens in the builder over the room, and its Back comes back to her card.
    await decks.click();
    await expect(page.locator("#view-builder")).toBeVisible();
    await expect(page.locator("#deck-name")).toHaveValue("Captain Marvel Leadership");
    // The starter deck is looked at, not changed (Adam, 2026-12-01): no aspect choice, no Delete, Save is Exit, and a
    // card taken out says so and stays.
    await expect(page.locator("#aspect-dialog")).not.toHaveAttribute("open", "");
    await expect(page.locator("#deck-save")).toHaveText("Exit");
    await expect(page.locator("#deck-delete")).toBeHidden();
    await expect(page.locator("#deck-duplicate")).toBeEnabled();
    await page.locator(".binder-card[data-full]").first().focus();
    await page.keyboard.press("Delete");
    await expect(page.locator("#builder-notice")).toHaveText(
      "The starter deck can't be edited. Duplicate it to make your own.",
    );
    await page.locator("#builder-back").click();
    await expect(page.locator("#view-builder")).toBeHidden();
    await expect(bench.locator(".bench-card")).toBeVisible();
    // New deck opens her own 15 cards.
    await bench.getByRole("button", { name: "New deck", exact: true }).click();
    await expect(page.locator("#view-builder")).toBeVisible();
    // A new deck asks for its aspect first; its back arrow leaves the choice for later.
    await expect(page.locator("#aspect-dialog")).toHaveAttribute("open", "");
    await page.locator("#aspect-close").click();
    await expect(page.locator("#aspect-dialog")).not.toHaveAttribute("open", "");
    await page.locator("#builder-back").click();
    await expect(page.locator("#view-builder")).toBeHidden();

    // A deck of hers: last edited shown, renamed in its row, then deleted after asking.
    await page.evaluate(() =>
      localStorage.setItem(
        "mc-table-decks-v1",
        JSON.stringify([
          {
            id: "cm1",
            name: "Binary Blast",
            identityCardId: "01010a",
            aspects: ["aggression"],
            cards: [],
            updatedAt: new Date().toISOString(),
          },
        ]),
      ),
    );
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    const mine = bench.locator('[data-bench="deck:cm1"]');
    await expect(mine).toContainText("Binary Blast");
    await expect(mine).toContainText("Edited just now");
    await expect(mine).toContainText("Not legal yet");
    // Its "⋯" menu: Edit, Rename, Duplicate, Delete (Adam, 2026-12-01; Edit 2026-12-02).
    await bench.getByRole("button", { name: "More for Binary Blast" }).click();
    await expect(bench.getByRole("menuitem")).toHaveText(["Edit", "Rename", "Duplicate", "Delete"]);
    await bench.getByRole("menuitem", { name: "Rename" }).click();
    await page.keyboard.press("Control+A");
    await page.keyboard.type("Higher Further Faster");
    await page.keyboard.press("Enter");
    await expect(mine).toContainText("Higher Further Faster");
    await bench.getByRole("button", { name: "More for Higher Further Faster" }).click();
    await bench.getByRole("menuitem", { name: "Duplicate" }).click();
    await expect(bench.locator(".bench-deck-name")).toContainText(["Higher Further Faster"]);
    await expect(bench.locator(".bench-decks [data-deck]")).toHaveCount(2);

    // Custom: the decks dragged into her own order, kept.
    await bench.locator('[data-bench="order:custom"]').click();
    const rows = bench.locator(".bench-decks-mine .bench-deck-row");
    const firstName = await rows.nth(0).locator(".bench-deck-name").textContent();
    const grip = rows.nth(0).locator(".bench-grip");
    const target = await rows.nth(1).boundingBox();
    const from = await grip.boundingBox();
    await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
    await page.mouse.down();
    await page.mouse.move(from!.x + from!.width / 2, target!.y + target!.height - 4, { steps: 8 });
    await page.mouse.up();
    await expect(rows.nth(1).locator(".bench-deck-name")).toHaveText(firstName!);
    await expect(bench.locator('[data-bench="order:custom"]')).toHaveAttribute("aria-pressed", "true");

    // Delete, from the menu, after asking.
    await bench.getByRole("button", { name: "More for Higher Further Faster", exact: true }).click();
    await bench.getByRole("menuitem", { name: "Delete" }).click();
    await bench.locator('[data-bench="delete:yes"]').click();
    await expect(mine).toHaveCount(0);
    await expect(bench.locator(".bench-decks [data-deck]")).toHaveCount(1);

    // Escape puts her back on the shelf, the focus on her box; Escape again, back to the doorway.
    await page.keyboard.press("Escape");
    await expect(bench.locator(".bench-card")).toBeHidden();
    await expect.poll(() => focused(page)).toBe("Captain Marvel");
    await page.keyboard.press("Escape");
    await at(page, "title");
  });

  test("one delayed frame lands the selected box and focuses its card", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.clock.install({ time: new Date("2026-01-01T00:00:00Z") });
    await page.goto("/battle/?room=decks");
    await at(page, "decks");
    await page.clock.pauseAt(new Date("2026-01-01T00:10:00Z"));

    const bench = room(page).locator('[data-for="decks"]');
    await bench.getByRole("button", { name: "Captain Marvel", exact: true }).press("Enter");
    await expect(bench.locator(".bench-card")).toHaveClass(/bench-waiting/);
    // Deliver one animation frame after the half-second pull, as on a busy renderer.
    await page.clock.fastForward(750);
    await expect(bench.getByRole("button", { name: "Play as Captain Marvel" })).toBeFocused();
  });

  test("the search, the sorts, favourites, and a hero not on the table yet", async ({ page }) => {
    await page.goto("/battle/?room=decks");
    await at(page, "decks");
    const bench = room(page).locator('[data-for="decks"]');
    const shown = bench.locator(".bench-hero:not([hidden])");

    // The search finds her by her alter ego; Playable only leaves the seven.
    await bench.getByRole("searchbox", { name: "Find a hero" }).fill("carol");
    await expect(shown).toHaveText(["Captain Marvel"]);
    await bench.getByRole("searchbox", { name: "Find a hero" }).fill("");
    await bench.getByRole("button", { name: "Playable only" }).click();
    await expect(shown).toHaveCount(7);
    await bench.getByRole("button", { name: "Playable only" }).click();

    // A–Z puts Adam Warlock first: up close he is not on the table yet, with no Play, but can be a favourite.
    await bench.getByRole("button", { name: "A–Z" }).click();
    const warlock = bench.getByRole("button", { name: "Adam Warlock, not on the table yet" });
    await expect(shown.first()).toHaveAccessibleName("Adam Warlock, not on the table yet");
    await warlock.press("Enter");
    await expect(bench.locator(".bench-card")).toBeVisible();
    await expect(bench.locator(".bench-card .bench-line")).toHaveText(
      "Not on the table yet: from The Mad Titan's Shadow.",
    );
    await expect(bench.getByRole("button", { name: /^Play as/ })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(bench.locator(".bench-card")).toBeHidden();

    // Favourites first, in release order after them (a favourite is chosen at Campaign's hero pick); the choice of
    // sort is kept.
    await page.evaluate(() =>
      localStorage.setItem("mc-hero-shelf", JSON.stringify({ sort: "release", favourites: ["21031a"] })),
    );
    await page.reload();
    await at(page, "decks");
    await expect(shown.first()).toHaveText("Spider-Man");
    await bench.getByRole("button", { name: "Favourites" }).click();
    await expect(shown.first()).toHaveAccessibleName("Adam Warlock, not on the table yet");
    await page.reload();
    await at(page, "decks");
    await expect(bench.getByRole("button", { name: "Favourites" })).toHaveAttribute("aria-pressed", "true");
  });

  test("by controller: A to the bench, the D-pad one step at a time, A up close, B back", async ({ page }) => {
    test.setTimeout(120_000);
    await installPad(page);
    await page.goto("/battle/?unlock");
    await at(page, "title");
    await nudge(page, PAD.a);
    await expect(page.getByRole("navigation", { name: "Main menu" })).toBeVisible();
    await page.waitForTimeout(400);
    await padTo(page, PAD.down, /^Deck Building/);
    await nudge(page, PAD.a);
    await at(page, "decks");
    await expect.poll(() => focused(page)).toBe("Spider-Man");
    // One nudge, one step: the table's controller moves the focus, and nothing else does.
    await nudge(page, PAD.right);
    await expect.poll(() => focused(page)).toBe("Captain Marvel");
    await page.waitForTimeout(300);
    const bench = room(page).locator('[data-for="decks"]');
    await nudge(page, PAD.a);
    await expect(bench.locator(".bench-card")).toBeVisible();
    await expect.poll(() => focused(page)).toBe("New deck");
    // B puts it back, the focus on her box; B again, back to the doorway.
    await nudge(page, PAD.b);
    await expect(bench.locator(".bench-card")).toBeHidden();
    await expect.poll(() => focused(page)).toBe("Captain Marvel");
    await nudge(page, PAD.b);
    await at(page, "title");
  });
});

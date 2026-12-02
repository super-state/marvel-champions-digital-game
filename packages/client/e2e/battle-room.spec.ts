import { expect, test, type Page } from "./battle-test";
import { frames, installPad, PAD, setButton } from "./pad-e2e-helpers.js";

/**
 * The room (`src/battle-table/room/`): the table page opens in its doorway on "press any button", then a menu whose
 * choices glide the camera to places in the room, and Back (Escape, or B on a pad) goes one step back towards the
 * doorway. Walked here by keyboard, then by a fake Xbox pad through the table's own controller code.
 */

const room = (page: Page) => page.locator("#shelf");

/** The camera has come to rest at a place. */
async function at(page: Page, place: string): Promise<void> {
  await expect(room(page)).toHaveAttribute("data-place", place, { timeout: 30_000 });
  await expect(room(page)).not.toHaveAttribute("data-moving", "", { timeout: 30_000 });
}

/** What the focus is on: its accessible name, else its text. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    return active?.getAttribute("aria-label") || active?.textContent?.trim() || active?.tagName || "";
  });

/** One press of a pad button, let go once the page has seen it (a held direction would repeat). */
async function nudge(page: Page, index: number): Promise<void> {
  await setButton(page, index, true);
  // Held for two frames: the pad reads a direction held over three reads and 400 ms as held, and repeats it, so on a
  // busy PC (slow frames) a three-frame tap could step twice.
  await frames(page, 2);
  await setButton(page, index, false);
  await frames(page, 3);
}

/** Steps the pad's focus one way until it is on a control whose text matches. */
async function padTo(page: Page, direction: number, name: RegExp, max = 6): Promise<void> {
  for (let i = 0; i < max && !name.test(await focused(page)); i++) await nudge(page, direction);
  expect(await focused(page)).toMatch(name);
}

test.describe("battle table: the room", () => {
  test("walked by keyboard: press any button, the menu (every place open), Settings, Campaign and back", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    await page.goto("/battle/");
    await at(page, "title");
    await expect(room(page).getByRole("heading", { name: "Marvel Champions" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Press any button" })).toBeVisible();
    // The table underneath can't be reached while the room is up.
    await expect(page.locator("main.battle")).toHaveJSProperty("inert", true);

    // Any key brings up the menu, its first choice focused.
    await page.keyboard.press("x");
    const menu = page.getByRole("navigation", { name: "Main menu" });
    await expect(menu).toBeVisible();
    await expect.poll(() => focused(page)).toMatch(/^Campaign/);
    // The menu waits out the press that brought it up.
    await page.waitForTimeout(400);

    // Up and down move through it; Settings goes to the radio.
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
    await expect.poll(() => focused(page)).toMatch(/^Settings/);
    await page.keyboard.press("Enter");
    await at(page, "settings");
    await expect(room(page).getByRole("heading", { name: "Settings" })).toBeVisible();
    // The table's own settings, changed from here.
    const soundOff = room(page).getByRole("group", { name: "Sound" }).getByRole("button", { name: "Off" });
    await soundOff.click();
    await expect(soundOff).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('#menu [data-sound="off"]')).toHaveAttribute("aria-pressed", "true");
    await room(page).getByRole("group", { name: "Sound" }).getByRole("button", { name: "On" }).click();

    // Escape goes back to the doorway, with the focus on the choice it came from.
    await page.keyboard.press("Escape");
    await at(page, "title");
    await expect.poll(() => focused(page)).toMatch(/^Settings/);
    // Escape at the doorway goes nowhere, and never opens the table's menu underneath.
    await page.keyboard.press("Escape");
    await expect(page.locator("#menu")).not.toHaveJSProperty("open", true);

    // Held back for release (Adam, 2026-11-28): Free Play, Heroes & Decks and Trophies & Stats stay on the menu as
    // "Coming soon", and choosing one goes nowhere. Campaign and Settings are the only ways in.
    await expect(menu.locator('[aria-disabled="true"]')).toHaveCount(3);
    for (const name of [/^Free Play/, /^Deck Building/, /^Trophies & Stats/])
      await expect(menu.getByRole("button", { name })).toContainText("Coming soon");
    await page.keyboard.press("ArrowUp");
    await expect.poll(() => focused(page)).toMatch(/^Trophies & Stats/);
    await page.keyboard.press("Enter");
    await expect(room(page)).toContainText("Trophies & Stats is coming soon.");
    await expect(room(page)).toHaveAttribute("data-place", "title");
    await expect(menu).toBeVisible();

    // Campaign: the scenario shelf. The Core Set up close, Rhino; the hero shelf asks for a hero, the same deck panel as
    // Deck Building opens with her starter deck picked, and Continue goes on to the table. Escape goes back one step at a time: to the heroes, to the Core Set up close, to the shelf, to the
    // doorway.
    for (let i = 0; i < 5 && !(await focused(page)).startsWith("Campaign"); i++) await page.keyboard.press("ArrowUp");
    await expect.poll(() => focused(page)).toMatch(/^Campaign/);
    await page.keyboard.press("Enter");
    await at(page, "campaign");
    await expect(room(page).getByRole("heading", { name: "Choose a scenario" })).toBeVisible();
    await expect.poll(() => focused(page)).toBe("Core Set");
    await page.keyboard.press("Enter");
    await expect.poll(() => focused(page)).toBe("Rhino");
    await page.keyboard.press("Enter");
    await at(page, "decks");
    await expect(room(page).locator('[data-for="decks"] .room-place-head h2')).toHaveText("Pick your hero");
    await expect.poll(() => focused(page)).toBe("Spider-Man");
    await page.keyboard.press("Enter");
    await expect.poll(() => focused(page)).toBe("Continue");
    await expect(room(page).locator(".bench-deck-picked")).toContainText("Spider-Man Justice");
    // Continue is the one main button; editing or viewing a deck is in its "⋯" (Adam, 2026-12-02).
    await expect(room(page).getByRole("button", { name: "View this deck" })).toHaveCount(0);
    await expect(room(page).getByRole("button", { name: "More for Spider-Man Justice" })).toBeVisible();
    await expect(room(page).getByRole("button", { name: /^Play as/ })).toHaveCount(0);
    await page.keyboard.press("Enter");
    await at(page, "campaign");
    await expect(page.locator("#shelf-play")).toHaveText("Play vs Rhino", { timeout: 30_000 });
    await page.keyboard.press("Escape");
    await expect(room(page).locator(".shelf-opened")).toBeHidden();
    await at(page, "decks");
    await page.keyboard.press("Escape");
    await at(page, "campaign");
    await expect(room(page).locator(".scn-card")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(room(page).locator(".scn-card")).toBeHidden();
    await expect.poll(() => focused(page)).toBe("Core Set");
    await page.keyboard.press("Escape");
    await at(page, "title");
    await expect.poll(() => focused(page)).toMatch(/^Campaign/);
  });

  test("?room= starts at a place", async ({ page }) => {
    await page.goto("/battle/?room=trophies");
    await at(page, "trophies");
    await expect(room(page).getByRole("heading", { name: "Trophies & Stats" })).toBeVisible();
    await room(page).getByRole("button", { name: "Back", exact: true }).click();
    await at(page, "title");
  });

  test.describe("the menu's camera", () => {
    // The camera cuts here (the other specs fade, with reduced motion).
    test.use({ reducedMotion: "no-preference" });

    test("highlighting each choice takes the camera to its place's own view; choosing it opens there, Back stays", async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.goto("/battle/?unlock");
      await at(page, "title");
      await expect(room(page)).toHaveAttribute("data-view", "doorway");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(400);
      // Down the menu by keyboard: each highlight goes all the way to that place's close angle.
      for (const [i, place] of ["campaign", "free-play", "decks", "trophies", "settings"].entries()) {
        if (i) await page.keyboard.press("ArrowDown");
        await expect(room(page)).toHaveAttribute("data-view", place);
        await expect(room(page)).toHaveAttribute("data-view-settled", "", { timeout: 15_000 });
      }
      // Quickly up two and down one: no glides queue up, the camera turns for the last one.
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowUp");
      await page.keyboard.press("ArrowDown");
      await expect(room(page)).toHaveAttribute("data-view", "trophies");
      await expect(room(page)).toHaveAttribute("data-view-settled", "", { timeout: 15_000 });
      // Choosing it pulls out quickly from the close angle to the place itself.
      const chosen = Date.now();
      await page.keyboard.press("Enter");
      await at(page, "trophies");
      // A quick pull-out (about half a second; a headless browser draws its frames slowly), never the old long glide.
      expect(Date.now() - chosen).toBeLessThan(2000);
      // Back: the menu, pushed in to the cabinet's close angle again.
      await page.keyboard.press("Escape");
      await at(page, "title");
      await expect(room(page)).toHaveAttribute("data-view", "trophies");
      await expect(page.getByRole("navigation", { name: "Main menu" })).toBeVisible();
    });

    test("the pointer settles before the camera goes; a tap on a phone goes in one", async ({ page }) => {
      test.setTimeout(150_000);
      await page.goto("/battle/");
      await at(page, "title");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(400);
      await expect(room(page)).toHaveAttribute("data-view", "campaign");
      // Sweeping the pointer straight down across Free Play, Heroes & Decks and Trophies to Settings: the camera only
      // ever heads for Settings (every view it heads for is written down as it changes).
      await page.evaluate(() => {
        const seen: string[] = [];
        (window as unknown as { __views: string[] }).__views = seen;
        const shelf = document.getElementById("shelf")!;
        new MutationObserver(() => seen.push(shelf.dataset.view ?? "")).observe(shelf, {
          attributes: true,
          attributeFilter: ["data-view"],
        });
      });
      const choice = (name: RegExp) => room(page).getByRole("button", { name });
      const from = (await choice(/^Free Play/).boundingBox())!;
      const to = (await choice(/^Settings/).boundingBox())!;
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 6 });
      await expect(room(page)).toHaveAttribute("data-view", "settings");
      await expect(room(page)).toHaveAttribute("data-view-settled", "", { timeout: 15_000 });
      const views = await page.evaluate(() => (window as unknown as { __views: string[] }).__views);
      expect([...new Set(views)].filter((view) => view !== "campaign")).toEqual(["settings"]);
    });

    test("the mouse off the menu for a few seconds pans back out to the doorway; the keys keep their highlight", async ({
      page,
    }) => {
      test.setTimeout(150_000);
      await page.goto("/battle/");
      await at(page, "title");
      await page.keyboard.press("Enter");
      await page.waitForTimeout(400);
      // The keys light Settings: left alone, it stays lit.
      for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowDown");
      await expect(room(page)).toHaveAttribute("data-view", "settings");
      await page.waitForTimeout(4000);
      await expect(room(page)).toHaveAttribute("data-view", "settings");
      // The mouse rests on Campaign, then wanders off the menu: a few seconds later the camera is back in the doorway.
      const campaign = (await room(page)
        .getByRole("button", { name: /^Campaign/ })
        .boundingBox())!;
      await page.mouse.move(campaign.x + campaign.width / 2, campaign.y + campaign.height / 2, { steps: 3 });
      await expect(room(page)).toHaveAttribute("data-view", "campaign");
      await page.mouse.move(page.viewportSize()!.width - 40, 60, { steps: 3 });
      await page.waitForTimeout(1500);
      await expect(room(page)).toHaveAttribute("data-view", "campaign");
      await expect(room(page)).toHaveAttribute("data-view", "doorway", { timeout: 5000 });
      await expect(room(page)).toHaveAttribute("data-view-settled", "", { timeout: 15_000 });
      // An arrow lights a choice again.
      await page.keyboard.press("ArrowDown");
      await expect(room(page)).not.toHaveAttribute("data-view", "doorway");
    });

    test("on a phone, one tap on a choice goes there", async ({ browser }) => {
      test.setTimeout(150_000);
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        isMobile: true,
      });
      const page = await context.newPage();
      await page.goto("/battle/");
      await at(page, "title");
      await page.getByRole("button", { name: "Press any button" }).tap();
      await expect(page.getByRole("navigation", { name: "Main menu" })).toBeVisible();
      await page.waitForTimeout(400);
      await room(page)
        .getByRole("button", { name: /^Settings/ })
        .tap();
      await at(page, "settings");
      await context.close();
    });
  });

  test.describe("by controller, gliding", () => {
    // The camera glides here, as it does for most players (the other specs fade, with reduced motion).
    test.use({ reducedMotion: "no-preference" });

    test("A brings up the menu, the D-pad moves through it, A goes, B comes back", async ({ page }) => {
      test.setTimeout(150_000);
      await installPad(page);
      await page.goto("/battle/");
      await at(page, "title");

      // Any button is "any button": A brings up the menu.
      await nudge(page, PAD.a);
      await expect(page.getByRole("navigation", { name: "Main menu" })).toBeVisible();
      await expect.poll(() => page.evaluate(() => document.documentElement.dataset.input ?? null)).toBe("pad");
      await expect.poll(() => focused(page)).toMatch(/^Campaign/);
      await page.waitForTimeout(400);

      await padTo(page, PAD.down, /^Settings/);
      await nudge(page, PAD.a);
      await at(page, "settings");
      await expect.poll(() => focused(page)).toBe("Left");
      await nudge(page, PAD.b);
      await at(page, "title");
      await expect.poll(() => focused(page)).toMatch(/^Settings/);

      await padTo(page, PAD.up, /^Campaign/);
      await nudge(page, PAD.a);
      await at(page, "campaign");
      await expect.poll(() => focused(page)).toBe("Core Set");
      await nudge(page, PAD.a);
      await expect.poll(() => focused(page)).toBe("Rhino");
      // Right goes to Klaw (locked: the road holds on every table) and left comes back.
      await padTo(page, PAD.right, /^Klaw$/);
      await padTo(page, PAD.left, /^Rhino$/);
      await nudge(page, PAD.a);
      await at(page, "decks");
      await expect.poll(() => focused(page)).toBe("Spider-Man");
      await nudge(page, PAD.a);
      await expect.poll(() => focused(page)).toBe("Continue");
      await nudge(page, PAD.a);
      await at(page, "campaign");
      await expect(page.locator("#shelf-play")).toHaveText("Play vs Rhino", { timeout: 30_000 });
      await nudge(page, PAD.b);
      await expect(room(page).locator(".shelf-opened")).toBeHidden();
      await at(page, "decks");
      await nudge(page, PAD.b);
      await at(page, "campaign");
      await nudge(page, PAD.b);
      await expect(room(page).locator(".scn-card")).toBeHidden();
      await nudge(page, PAD.b);
      await at(page, "title");
    });
  });
});

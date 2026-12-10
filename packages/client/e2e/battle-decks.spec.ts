import { expect, test, type Page } from "./battle-test";
import { frames, installPad, PAD, setButton } from "./pad-e2e-helpers.js";

/**
 * The deck builder (`battle/decks.html`, dev server only; room plan step 0.9.0): a legal deck built by mouse and by
 * keyboard, an illegal one explained in the engine's words, a deck saved and opened again, and a short pass on a pad.
 * Saved decks live in this browser's storage, which each test starts without.
 */

const legality = (page: Page) => page.locator("#legality");
const total = (page: Page) => page.locator("#tray-total");

async function pictureCheck(page: Page): Promise<void> {
  // Every card scan on the page loads (no broken picture falls back to the card back).
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          [...document.querySelectorAll<HTMLImageElement>(".binder-card-art")].every(
            (img) => img.complete && img.naturalWidth > 0 && !img.src.endsWith("marvel-player-back.webp"),
          ),
        ),
      { timeout: 30_000 },
    )
    .toBe(true);
}

/** The deck's size, from the tray's total ("43 cards"). */
async function deckSize(page: Page): Promise<number> {
  return Number((await total(page).textContent())?.split(" ")[0] ?? 0);
}

/**
 * Clicks every card on the open binder page up to `times` times, while the engine still lets a copy in (a card that
 * can't take one more is `aria-disabled`, which Playwright won't click).
 */
async function clickEveryCard(page: Page, times: number): Promise<void> {
  const cards = page.locator(".binder-card");
  const count = await cards.count();
  for (let i = 0; i < count; i++) {
    // The pool grows with each box that comes in: stop once the deck is legal rather than run past 50.
    if ((await deckSize(page)) >= 44) return;
    for (let t = 0; t < times; t++) {
      if ((await cards.nth(i).getAttribute("aria-disabled")) === "true") break;
      await cards.nth(i).click();
    }
  }
}

/** Presses Enter `times` times on each card of the open binder page, stepping on with Tab, from the first card. */
async function enterEveryCard(page: Page, times: number): Promise<void> {
  const count = await page.locator(".binder-card").count();
  for (let i = 0; i < count; i++) {
    if ((await deckSize(page)) >= 44) return;
    for (let t = 0; t < times; t++) await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
  }
}

test("build a legal deck by mouse, save it, and open it again", async ({ page }) => {
  await page.goto("/battle/decks.html");
  // No card panel until something asks for one; hovering a hero's box shows their card full size.
  await expect(page.locator("#card-panel")).toBeHidden();
  await page.getByRole("button", { name: /She-Hulk/ }).hover();
  await expect(page.locator("#card-panel")).toBeVisible();
  await expect(page.locator("#card-panel-img")).toHaveAttribute("src", /01019a\.png$/);
  await page.getByRole("button", { name: /Spider-Man/ }).click();
  await page.getByRole("button", { name: /New deck/ }).click();
  await expect(total(page)).toHaveText("15 cards");
  await expect(legality(page)).toContainText("The deck has 15 cards; a deck must have between 40 and 50");

  // A new deck chooses its aspect first; the pool is then that aspect's cards and Basic's, together.
  const aspects = page.locator("#aspect-dialog");
  await expect(aspects).toHaveAttribute("open", "");
  await aspects.getByRole("button", { name: /Aggression/ }).click();
  await expect(aspects).not.toHaveAttribute("open", "");
  await expect(page.locator("#deck-aspect")).toContainText("Aggression");
  await expect(page.locator("#pool-count")).toHaveText("25 cards for Spider-Man · Aggression");
  await pictureCheck(page);
  await clickEveryCard(page, 2);
  await expect(legality(page)).toHaveText(/Legal deck: 4\d cards\./);
  const built = await total(page).textContent();

  // Each copy in the deck is its own card: a click on one takes that copy out.
  const line = page.locator("#tray-groups .deck-card:not(.own)").first();
  const cardId = await line.getAttribute("data-deck-card");
  const copies = page.locator(`#tray-groups .deck-card[data-deck-card="${cardId}"]`);
  const before = await copies.count();
  await line.click();
  await expect(total(page)).not.toHaveText(built!);
  await expect(copies).toHaveCount(before - 1);

  await page.getByLabel("Deck name").fill("Spidey Smash");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("#builder-notice")).toHaveText(/Saved as “Spidey Smash”/);

  await page.reload();
  await page.getByRole("button", { name: /Spider-Man/ }).click();
  await expect(page.getByRole("button", { name: /Spidey Smash/ })).toContainText("Aggression");
  await page.getByRole("button", { name: /Spidey Smash/ }).click();
  await expect(page.getByLabel("Deck name")).toHaveValue("Spidey Smash");
  await expect(page.locator("#deck-aspect")).toContainText("Aggression");
  const reopened = Number((await total(page).textContent())!.split(" ")[0]);
  expect(reopened).toBe(Number(built!.split(" ")[0]) - 1);
});

test("build a legal deck by keyboard alone", async ({ page }) => {
  await page.goto("/battle/decks.html");
  // The heroes: arrows move along the boxes, Enter opens one, Enter on New deck.
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toContainText("She-Hulk");
  await page.keyboard.press("Enter");
  // New deck first, at the top of her decks (Adam, 2026-12-01).
  await expect(page.locator(":focus")).toContainText("New deck");
  await page.keyboard.press("Enter");
  await expect(total(page)).toHaveText("15 cards");

  // The aspect choice opens on She-Hulk's starter aspect (Aggression, the first): along to Protection, Enter chooses it,
  // and the focus goes to the pool's first card.
  await expect(page.locator(":focus")).toContainText("Aggression");
  for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
  await expect(page.locator(":focus")).toContainText("Protection");
  await page.keyboard.press("Enter");
  await expect(page.locator("#deck-aspect")).toContainText("Protection");
  const firstCard = await page.locator(".binder-card").first().getAttribute("data-deck-card");
  await expect(page.locator(":focus")).toHaveAttribute("data-deck-card", firstCard!);

  // ] narrows the pool to the next kind (Allies), [ goes back to All; Page Down steps through the costs.
  await page.keyboard.press("BracketRight");
  await expect(page.getByRole("button", { name: "Allies" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#pool-count")).toHaveText(/^\d+ of \d+ cards match$/);
  await page.keyboard.press("BracketLeft");
  await expect(
    page.getByRole("group", { name: "Kind" }).getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("PageDown");
  await expect(page.getByRole("button", { name: "Cost 0" })).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("PageUp");
  await expect(page.getByRole("button", { name: "Cost 0" })).toHaveAttribute("aria-pressed", "false");

  // Two of each, from the first card along.
  await page.locator(".binder-card").first().focus();
  await enterEveryCard(page, 2);
  await expect(legality(page)).toHaveText(/Legal deck: 4\d cards\./);

  // Delete takes the focused card's copy out again.
  await page.locator(".binder-card[data-full]").first().focus();
  const before = await total(page).textContent();
  await page.keyboard.press("Delete");
  await expect(total(page)).not.toHaveText(before!);

  // Full size from a card with two of three copies: adding the third greys out Add, and the focus moves on to Take
  // one out rather than being lost.
  const two = page.locator(".binder-card", { has: page.locator(".binder-count", { hasText: /^2\/3$/ }) }).first();
  await two.focus();
  await page.keyboard.press("f");
  await expect(page.locator(":focus")).toHaveId("zoom-add");
  await page.keyboard.press("+");
  await expect(page.locator("#zoom-add")).toBeDisabled();
  await expect(page.locator(":focus")).toHaveId("zoom-remove");
  await page.keyboard.press("Escape");
  await expect(page.locator("#zoom")).not.toHaveAttribute("open", "");

  // F shows the focused card full size; Escape closes it. (The focus is back on a card once the last one closed.)
  await expect(page.locator(":focus")).toHaveClass(/binder-card/);
  await page.keyboard.press("f");
  await expect(page.locator("#zoom")).toHaveAttribute("open", "");
  await page.keyboard.press("Escape");
  await expect(page.locator("#zoom")).not.toHaveAttribute("open", "");
});

test("an illegal deck says, in the engine's words, the one thing to fix first", async ({ page }) => {
  // The starter deck is view only (Adam, 2026-12-01): Duplicate makes a copy to edit.
  await page.goto("/battle/decks.html?hero=01001a&deck=starter");
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator("#deck-save")).toHaveText("Save");
  await expect(legality(page)).toHaveText("✓Legal deck: 40 cards.");
  await expect(legality(page)).toHaveAttribute("data-legal", "true");

  // Changing the aspect takes out the old aspect's cards, says so, and leaves the deck short.
  // The aspect choice marks the deck's own; a pick asks first, showing the cards that would go.
  await page.locator("#deck-aspect").click();
  await expect(page.locator('#aspect-tiles [data-aspect="justice"]')).toContainText("Current");
  const aggression = page.locator("#aspect-dialog").getByRole("button", { name: /Aggression/ });
  await aggression.click();
  await expect(page.locator("#confirm")).toHaveAttribute("open", "");
  await expect(page.locator("#confirm-text")).toHaveText("Change to Aggression?");
  await expect(page.locator("#confirm-more")).toHaveText("14 Justice cards leave your deck.");
  await expect(page.locator("#confirm-fan .confirm-card")).toHaveCount(7);
  // Keep Justice leaves the deck as it was.
  await expect(page.locator("#confirm-no")).toHaveText("Keep Justice");
  await page.locator("#confirm-no").click();
  await expect(page.locator("#deck-aspect")).toContainText("Justice");
  await expect(legality(page)).toHaveText("✓Legal deck: 40 cards.");
  await aggression.click();
  await page.locator("#confirm-yes").click();
  await expect(page.locator("#builder-notice")).toHaveText(/Aggression chosen: took out \d+ cards of the old aspect\./);
  await expect(legality(page)).toHaveAttribute("data-legal", "false");
  await expect(legality(page)).toContainText(/The deck has \d+ cards; a deck must have between 40 and 50/);
  // Undo puts them back (the button, or Ctrl+Z); the change is made again for the rest of the test.
  await page.locator("#deck-undo").click();
  await expect(page.locator("#deck-aspect")).toContainText("Justice");
  await expect(legality(page)).toHaveText("✓Legal deck: 40 cards.");
  await expect(page.locator("#deck-undo")).toBeDisabled();
  await page.locator("#deck-aspect").click();
  await aggression.click();
  await page.locator("#confirm-yes").click();
  await expect(page.locator("#deck-aspect")).toContainText("Aggression");
  await page.locator(".binder-card").first().focus();
  await page.keyboard.press("Control+z");
  await expect(page.locator("#deck-aspect")).toContainText("Justice");
  await page.locator("#deck-aspect").click();
  await aggression.click();
  await page.locator("#confirm-yes").click();
  await expect(legality(page)).toHaveAttribute("data-legal", "false");

  // The hero's own cards are among the deck's in the All view (never in the binder): they can't be taken out, so a
  // press only says so, with no box to close.
  await expect(page.locator("#tray-groups .deck-card.own")).toHaveCount(15);
  const count = await total(page).textContent();
  await expect(page.locator(".deck-card.own").first()).toHaveAttribute("data-hint", "Can't remove");
  await page.locator(".deck-card.own").first().click();
  await expect(page.locator("#zoom")).not.toHaveAttribute("open", "");
  await expect(page.locator("#builder-notice")).toHaveText("Spider-Man's own cards stay in the deck.");
  await expect(total(page)).toHaveText(count!);

  // An illegal deck asks first, saying what is wrong; it saves all the same, and the deck choice says it is not legal
  // yet.
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator("#confirm-text")).toHaveText("This deck isn't legal yet");
  await expect(page.locator("#confirm-more")).toContainText(/The deck has \d+ cards/);
  await page.locator("#confirm-yes").click();
  await expect(page.locator("#builder-notice")).toHaveText(/\(not legal yet\)/);
  await page.locator("#builder-back").click();
  await expect(page.locator(".deck-option", { hasText: "not legal yet" })).toBeVisible();
});

test("a controller: D-pad through the binder, A adds, X takes out, Y full size, LB / RB change kind", async ({
  page,
}) => {
  await installPad(page);
  await page.goto("/battle/decks.html?hero=01001a&deck=new");
  await expect(page.locator("#aspect-dialog")).toHaveAttribute("open", "");

  const press = async (button: number): Promise<void> => {
    await setButton(page, button, true);
    await page.waitForFunction((i) => navigator.getGamepads()[0]?.buttons[i]?.pressed === true, button);
    await frames(page, 2);
    await setButton(page, button, false);
    await frames(page, 3);
  };

  // B closes the aspect choice (the pool is Basic alone until one is chosen).
  await press(PAD.b);
  await expect(page.locator("#aspect-dialog")).not.toHaveAttribute("open", "");

  // A mouse click first: the pad must still show where its focus is afterwards.
  await page.locator("#pool-count").click();
  await page.locator(".binder-card").first().focus();
  const first = await page.locator(":focus").getAttribute("data-deck-card");
  await press(PAD.right);
  await expect(page.locator(":focus")).not.toHaveAttribute("data-deck-card", first!);
  const ring = await page.locator(":focus").evaluate((el) => getComputedStyle(el).outlineStyle);
  expect(ring).not.toBe("none");
  await press(PAD.a);
  await expect(total(page)).toHaveText("16 cards");
  await press(PAD.x);
  await expect(total(page)).toHaveText("15 cards");
  await press(PAD.y);
  await expect(page.locator("#zoom")).toHaveAttribute("open", "");
  await press(PAD.b);
  await expect(page.locator("#zoom")).not.toHaveAttribute("open", "");
  await press(PAD.rb);
  await expect(page.getByRole("button", { name: "Allies" })).toHaveAttribute("aria-pressed", "true");
  await press(PAD.lb);
  await expect(
    page.getByRole("group", { name: "Kind" }).getByRole("button", { name: "All", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
});

test("the list view sets copies straight", async ({ page }) => {
  // The starter deck is view only (Adam, 2026-12-01): Duplicate makes a copy to edit.
  await page.goto("/battle/decks.html?hero=01001a&deck=starter");
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator("#deck-save")).toHaveText("Save");
  // V switches the pool to a list; the same cards, a row each, with cost, kind, aspect, resources and traits.
  await page.locator(".binder-card").first().focus();
  await page.keyboard.press("v");
  await expect(page.locator("#view-list")).toHaveAttribute("aria-pressed", "true");
  const rows = page.locator(".pool-row");
  await expect(rows).toHaveCount(25);
  const fury = rows.filter({ hasText: "Nick Fury" });
  await expect(fury).toContainText("S.H.I.E.L.D., Spy");
  // The copies picker: Haymaker from one copy to three, then none.
  const haymaker = rows.filter({ hasText: "Haymaker" });
  await expect(haymaker.locator(".row-count")).toHaveText("1/3");
  await haymaker.getByRole("button", { name: "3 copies" }).click();
  await expect(haymaker.locator(".row-count")).toHaveText("3/3");
  await expect(total(page)).toHaveText("42 cards");
  await haymaker.getByRole("button", { name: "0 copies" }).click();
  await expect(total(page)).toHaveText("39 cards");
  await expect(legality(page)).toHaveAttribute("data-legal", "false");
});

test("save, rename, duplicate and delete a deck", async ({ page }) => {
  await page.goto("/battle/decks.html?hero=01001a&deck=new");
  await page.locator("#aspect-close").click();
  const name = page.getByLabel("Deck name");
  const notice = page.locator("#builder-notice");
  // Duplicate copies a saved deck, so it waits for the first save.
  await expect(page.getByRole("button", { name: "Duplicate" })).toBeDisabled();
  await page.goto("/battle/decks.html?hero=01001a&deck=starter");
  // The starter deck is view only (Adam, 2026-12-01): its Save is Exit, and Duplicate makes the copy to edit.
  await expect(page.locator("#deck-save")).toHaveText("Exit");
  await expect(name).not.toBeEditable();
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(notice).toHaveText(/Saved a copy as “Spider-Man Justice copy”/);
  await name.fill("Webs");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notice).toHaveText("Renamed and saved as “Webs”.");

  // Rename: a new name and Save keeps the one deck, under the new name.
  await name.fill("Webs Deluxe");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(notice).toHaveText("Renamed and saved as “Webs Deluxe”.");

  // Duplicate: a second deck, and the builder now edits the copy.
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(notice).toHaveText(/Saved a copy as “Webs Deluxe copy”/);
  await expect(name).toHaveValue("Webs Deluxe copy");

  const options = page.locator(".deck-option");
  await page.locator("#builder-back").click();
  await expect(options).toHaveText([/New deck/, /Starter deck/, /Webs Deluxe copy/, /Webs Deluxe/]);

  // Delete asks first; Cancel keeps it, Delete removes it.
  await options.filter({ hasText: "Webs Deluxe copy" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.locator("#confirm")).toHaveAttribute("open", "");
  await expect(page.locator("#confirm-text")).toHaveText("Delete “Webs Deluxe copy”? This can't be undone.");
  await page.locator("#confirm-no").click();
  await expect(name).toHaveValue("Webs Deluxe copy");
  await page.getByRole("button", { name: "Delete" }).click();
  await page.locator("#confirm-yes").click();
  await expect(options).toHaveText([/New deck/, /Starter deck/, /Webs Deluxe/]);

  // Unsaved changes ask before leaving.
  await options.filter({ hasText: "Webs Deluxe" }).click();
  await page.locator('.binder-card[aria-disabled="false"]').first().click();
  await page.locator("#builder-back").click();
  await expect(page.locator("#confirm-text")).toHaveText("Leave without saving your changes?");
  await page.locator("#confirm-yes").click();
  await expect(options).toHaveText([/New deck/, /Starter deck/, /Webs Deluxe40 cards/]);
});

test.describe("at phone width", () => {
  test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

  test("a card opens full size from its magnifier, with add and take out", async ({ page }) => {
    await page.goto("/battle/decks.html?hero=01001a&deck=new");
    await page.locator("#aspect-close").tap();
    await page.locator(".zoom-btn").first().tap();
    await expect(page.locator("#zoom")).toHaveAttribute("open", "");
    await page.locator("#zoom-add").tap();
    await expect(page.locator("#zoom-count")).toHaveText("1 in the deck.");
    await expect(total(page)).toHaveText("16 cards");
    await page.locator("#zoom-remove").tap();
    await expect(total(page)).toHaveText("15 cards");
    await page.locator("#zoom-close").tap();
    await expect(page.locator("#zoom")).not.toHaveAttribute("open", "");
  });

  test("a swipe through the binder that ends over a card or its magnifier presses nothing", async ({ page }) => {
    await page.goto("/battle/decks.html?hero=01001a&deck=new");
    await page.locator("#aspect-close").tap();
    const scroller = page.locator("#binder-cards");
    await expect(page.locator(".binder-card")).toHaveCount(14);
    const zoom = (await page.locator(".zoom-btn").nth(1).boundingBox())!;
    const card = (await page.locator(".binder-card").nth(7).boundingBox())!;
    // From a card low in the binder, up to where the second card's magnifier sits, and lift there.
    const from = { x: card.x + card.width / 2, y: card.y + card.height / 2 };
    const to = { x: zoom.x + zoom.width / 2, y: zoom.y + zoom.height / 2 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ ...from, id: 1 }] });
    for (let i = 1; i <= 12; i++) {
      const at = { x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 };
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ ...at, id: 1 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await cdp.detach();
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await frames(page, 6);
    await expect(total(page)).toHaveText("15 cards");
    await expect(page.locator("#zoom")).not.toHaveAttribute("open", "");
  });
});

test("the screen is shared between the deck and the card pool, and the deck shows all at once or by type", async ({
  page,
}) => {
  await page.goto("/battle/decks.html?hero=01001a&deck=starter");
  await expect(page.locator("#deck-save")).toHaveText("Exit");
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator("#deck-save")).toHaveText("Save");
  const body = page.locator("#builder-body");
  test.skip((page.viewportSize()?.width ?? 0) < 900, "a phone shows one column, with no layout guide");
  // Half and half at first: the deck as its cards, each copy shown, beside the card pool; the card pointed at in the
  // preview.
  await expect(body).toHaveAttribute("data-split", "even");
  await expect(page.locator("#tray-groups .deck-card").first()).toBeVisible();
  await page.locator(".binder-card").nth(1).hover();
  await expect(page.locator("#preview-name")).toHaveText(/Mockingbird/);
  await expect(page.locator("#card-panel")).toBeHidden();
  const cardWidth = async () => (await page.locator(".binder-card").first().boundingBox())!.width;
  const evenWidth = await cardWidth();
  // Each copy is a card of its own: Great Responsibility (two in the starter) shows two, and all 40 are there.
  await expect(page.locator('#tray-groups .deck-card[data-deck-card="01061"]')).toHaveCount(2);
  await expect(page.locator("#tray-groups .deck-card")).toHaveCount(40);
  const deckCardWidth = (await page.locator("#tray-groups .deck-card").first().boundingBox())!.width;
  expect(Math.abs(deckCardWidth - evenWidth)).toBeLessThan(2);
  // Q gives the deck more room; E twice gives the card pool most of it.
  await page.locator(".binder-card").first().focus();
  await page.keyboard.press("q");
  await expect(body).toHaveAttribute("data-split", "deck");
  await page.keyboard.press("e");
  await page.keyboard.press("e");
  await expect(body).toHaveAttribute("data-split", "cards");
  // The cards keep their one size; more of them fit across.
  await expect.poll(cardWidth).toBe(evenWidth);
  await expect(page.locator("#tray-groups .deck-card").first()).toBeVisible();
  // The little screens in the guide pick a layout straight.
  await page.locator('.layout-pick[data-split="even"]').click();
  await expect(body).toHaveAttribute("data-split", "even");
  // The line between the deck and the card pool drags anywhere between; a double-click puts it back half and half.
  const handle = (await page.locator("#col-resize").boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle.x - 150, handle.y + handle.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(body).toHaveAttribute("data-split", "custom");
  expect((await page.locator("#tray").boundingBox())!.width).toBeLessThan(handle.x - 100);
  await page.locator("#col-resize").dblclick();
  await expect(body).toHaveAttribute("data-split", "even");
  // By type: the player's own picks under their kinds, without the hero's cards; kept after a reload.
  await page.locator("#deck-view-type").click();
  await expect(page.locator("#deck-view-type")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#tray-groups .deck-card.own")).toHaveCount(0);
  await expect(page.locator("#tray-groups .deck-card")).toHaveCount(25);
  await expect(page.locator("#tray-groups .tray-group h3").first()).toHaveText("Allies");
  await page.reload();
  await expect(page.locator("#deck-view-type")).toHaveAttribute("aria-pressed", "true");
  // The reload opens the starter deck again, view only: a copy of it to drag cards in and out of below.
  await expect(page.locator("#deck-save")).toHaveText("Exit");
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator("#deck-save")).toHaveText("Save");
  await page.locator("#deck-view-all").click();
  await expect(page.locator("#tray-groups .deck-card")).toHaveCount(40);
  // All shows the hero's own cards first, since they can't change; they hide at a press.
  await expect(page.locator("#tray-groups .deck-card").first()).toHaveClass(/own/);
  await page.locator("#deck-hide-hero").click();
  await expect(page.locator("#tray-groups .deck-card")).toHaveCount(25);
  await expect(page.locator("#deck-hide-hero")).toHaveText("Show Spider-Man's cards");
  await page.locator("#deck-hide-hero").click();
  await expect(page.locator("#tray-groups .deck-card")).toHaveCount(40);
  // A card dragged from the card pool onto the deck goes in; one dragged from the deck onto the pool comes out.
  const pool = page.locator(".binder-card:not([aria-disabled='true'])").first();
  const added = await pool.getAttribute("data-deck-card");
  await pool.dragTo(page.locator("#tray"));
  await expect(page.locator("#tray-groups .deck-card")).toHaveCount(41);
  await page
    .locator(`#tray-groups .deck-card[data-deck-card="${added}"]`)
    .first()
    .dragTo(page.locator("#binder-cards"));
  await expect(page.locator("#tray-groups .deck-card")).toHaveCount(40);
});

test("in the card pool left click puts a copy in, right click takes one out, and the deck scrolls to show a new copy", async ({
  page,
}) => {
  await page.goto("/battle/decks.html?hero=01001a&deck=new");
  await page.locator("#aspect-close").click();
  const pool = page.locator(".binder-card:not([aria-disabled='true'])");
  // Mockingbird is unique: in, her tile is full (1/1), and a right click still takes her out.
  const first = page.locator(`.binder-card[data-deck-card="${await pool.first().getAttribute("data-deck-card")}"]`);
  await first.click();
  await expect(total(page)).toHaveText("16 cards");
  await first.click({ button: "right", force: true }); // a full tile is aria-disabled for adding
  await expect(total(page)).toHaveText("15 cards");
  // Each is heard: a card put in, a card taken out (Adam, 2026-12-01: "add some sound").
  const heard = () =>
    page.evaluate(() => (window as { __battleSounds?: { name: string }[] }).__battleSounds?.map((s) => s.name) ?? []);
  await expect.poll(heard).toEqual(expect.arrayContaining(["place", "discard"]));
  // A right click on a card that isn't in the deck does nothing.
  await first.click({ button: "right", force: true }); // a full tile is aria-disabled for adding
  await expect(total(page)).toHaveText("15 cards");

  // Enough copies that the deck runs off its window: the last one put in is in sight each time.
  for (let i = 0; i < 12; i++) {
    const card = pool.nth(i % 6);
    const id = await card.getAttribute("data-deck-card");
    if ((await card.getAttribute("aria-disabled")) === "true") continue;
    await card.click();
    const copies = page.locator(`#tray-groups .deck-card[data-deck-card="${id}"]`);
    await expect(copies.last()).toBeInViewport({ ratio: 0.5 });
  }
});

test("Spider-Woman can swap one of her two aspects and keep the other in the binder", async ({ page }) => {
  await page.goto("/battle/decks.html?hero=04031a&deck=starter");
  // The starter deck is view only: Duplicate makes her own copy to change.
  await page.getByRole("button", { name: "Duplicate" }).click();
  await expect(page.locator("#deck-save")).toHaveText("Save");
  await expect(page.locator("#legality")).toContainText("Legal deck");
  await expect(page.locator("#deck-aspect")).toContainText("Aggression + Justice");
  await page.locator("#deck-aspect").click();
  const tiles = page.locator("#aspect-tiles");
  await expect(tiles.getByRole("button", { pressed: true })).toHaveCount(2);
  await tiles.locator('[data-aspect="justice"]').click();
  await tiles.locator('[data-aspect="leadership"]').click();
  await expect(page.locator("#deck-aspect")).toContainText("Aggression + Leadership");
  await expect(page.locator("#pool-filters")).toContainText("Aggression + Leadership");
  await expect(page.locator("#legality")).not.toContainText("Legal deck:");
});

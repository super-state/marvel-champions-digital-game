import { expect, test } from "./battle-test";

/**
 * When the table breaks mid-game it says so and offers a ready-filled report (src/battle-table/report/crash-notice.ts):
 * the notice shows once per fault, Send posts the report once (with the error and the moment), the same fault doesn't
 * bring it back, and an error from outside the table's own scripts brings nothing. `/api/reports` is answered here,
 * so no test ever files a real issue (on the dev server it would).
 */
test("a fault on the table offers one report, sends it once, and doesn't come back for the same fault", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const sent: { text: string; moment: { seed: number; crash?: { kind: string; message: string; stack: string } } }[] =
    [];
  await page.route("**/api/reports", async (route) => {
    sent.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ saved: true }) });
  });
  await page.goto("/battle/?seed=7");
  await expect(page.locator("#dock-title")).toHaveText("Keep your hand?", { timeout: 60_000 });
  const notice = page.locator("#crash-notice");
  await expect(notice).toBeHidden();

  // An error from outside the table's own scripts (as an extension's would be) brings nothing.
  await page.evaluate(() =>
    setTimeout(() => {
      throw new Error("Not the table's");
    }),
  );
  await page.waitForTimeout(1200);
  await expect(notice).toBeHidden();

  // The table's own code throws.
  await page.evaluate(() =>
    (window as unknown as { __battleCrash: (kind: string, message: string) => void }).__battleCrash(
      "error",
      "Crash notice test: boom",
    ),
  );
  await expect(notice).toBeVisible();
  await expect(notice.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  // It didn't take the keyboard from the table.
  await expect(page.locator("#crash-text")).not.toBeFocused();

  // A few words of the player's own; Enter in them stays in the box (the mulligan is still asking).
  await page.locator("#crash-text").fill("It froze");
  await page.locator("#crash-text").press("Enter");
  await expect(page.locator("#dock-title")).toHaveText("Keep your hand?");

  await notice.getByRole("button", { name: "Send a report" }).click();
  await expect(notice.locator(".crash-status")).toHaveText(/that's sent/);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.text).toBe("It froze");
  expect(sent[0]!.moment.seed).toBe(7);
  expect(sent[0]!.moment.crash).toMatchObject({ kind: "error", message: "Crash notice test: boom" });
  // Thrown from the page's own script (the source file on the dev server, the bundle in a build).
  expect(sent[0]!.moment.crash!.stack).toContain(new URL(page.url()).origin);
  await expect(notice.getByRole("button", { name: "Send a report" })).toBeHidden();
  // Sent, the focus is on Back to the game: Enter presses that and nothing on the table (the mulligan still asks).
  await expect(notice.getByRole("button", { name: "Back to the game" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(notice).toBeHidden();
  await expect(page.locator("#dock-title")).toHaveText("Keep your hand?");

  // The same fault again (an error loop): no notice, nothing sent.
  for (let i = 0; i < 3; i++)
    await page.evaluate(() =>
      (window as unknown as { __battleCrash: (kind: string, message: string) => void }).__battleCrash(
        "error",
        "Crash notice test: boom",
      ),
    );
  await page.waitForTimeout(1200);
  await expect(notice).toBeHidden();
  expect(sent).toHaveLength(1);

  // A different fault (a promise turned down) is offered; Keep playing puts it away without sending.
  await page.evaluate(() =>
    (window as unknown as { __battleCrash: (kind: string, message: string) => void }).__battleCrash(
      "rejection",
      "Crash notice test: lost promise",
    ),
  );
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Keep playing" }).click();
  await expect(notice).toBeHidden();
  expect(sent).toHaveLength(1);
  // The game carries on underneath.
  await expect(page.locator("#dock-title")).toHaveText("Keep your hand?");
});

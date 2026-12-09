import { expect, test } from "./battle-test";

interface PlayHook {
  play(label: string): Promise<string>;
  wait(): Promise<string>;
}

test("four signature schemes reset at ten and the first player breaks the tie for the active villain", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const play = (label: string) =>
    page.evaluate((move) => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.play(move), label);
  await page.goto("/battle/?scene=breakoutthresholds&seed=7");
  await page.waitForFunction(() => !!(window as unknown as { __battlePlay?: PlayHook }).__battlePlay);
  await page.evaluate(() => (window as unknown as { __battlePlay: PlayHook }).__battlePlay.wait());
  const schemes = page.locator("#board-labels .scheme-threat").filter({ has: page.locator(".scheme-owner") });
  await expect(schemes).toHaveCount(4);
  await expect(schemes.locator("b")).toHaveText(["9", "9", "9", "9"]);
  await play("End Turn");
  await play("Pick Spider-Tracer");
  await play("Discard 1");
  await expect(schemes.locator("b")).toHaveText(["3", "3", "3", "3"]);
  await expect(page.locator("#dock-title")).toHaveText("Choose the active villain");
  await expect(page.locator("#instruction")).toContainText("tied for the most threat");
  const holder = page.locator('#board-labels .anchor:has(.stat-pill[data-kind="active"])');
  await expect(holder).toHaveAttribute("aria-label", /Wrecker/);
  // Only this handoff needs motion. Record its travel as it starts, even if the browser renders few frames.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const flight = await page.evaluateHandle(() => {
    const seen = { distance: 0, holder: "" };
    const observer = new MutationObserver(() => {
      const pill = document.querySelector<HTMLElement>('#board-labels [data-kind="active"]');
      for (const animation of pill?.getAnimations() ?? []) {
        if (!(animation.effect instanceof KeyframeEffect)) continue;
        const start = animation.effect.getKeyframes()[0]?.transform;
        if (typeof start !== "string") continue;
        const offset = new DOMMatrix(start);
        if (!offset.m41 && !offset.m42) continue;
        seen.distance = Math.hypot(offset.m41, offset.m42);
        seen.holder = pill?.closest(".anchor")?.getAttribute("aria-label") ?? "";
        observer.disconnect();
      }
    });
    observer.observe(document.getElementById("board-labels")!, { childList: true, subtree: true });
    return seen;
  });
  await play("Choose Thunderball");
  const moved = await flight.jsonValue();
  expect(moved.distance).toBeGreaterThan(20);
  expect(moved.holder).toContain("Thunderball");
  await expect(holder).toHaveAttribute("aria-label", /Thunderball/);
});

import { expect, test } from "./battle-test";

type Piece = { id: string; name: string; art: string; reverseArt: string | null };
interface Surface {
  __battlePlay: { wait(): Promise<string>; moves(): { label: string }[]; play(label: string): Promise<string> };
  battleTable: {
    tuckUnder(ids: string[], host: string, hand: Piece[], fromSetAside?: Piece[]): void;
    pieceNow(id: string): { flight: string | null; art: string | null };
  };
  capture?: { id: string; host: string; flight: string | null; art: string | null; hand: string[] };
}

test("the set-aside captive travels facedown to Captured by Hydra without passing through the hand", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await page.goto("/battle/?scene=taskmastercaptive&seed=75");
  await page.waitForFunction(() => Boolean((window as unknown as Surface).__battlePlay));
  await page.evaluate(async () => {
    const w = window as unknown as Surface;
    await w.__battlePlay.wait();
    const tuck = w.battleTable.tuckUnder;
    w.battleTable.tuckUnder = function (ids, host, hand, setAside) {
      tuck.call(this, ids, host, hand, setAside);
      if (setAside?.length) {
        const id = ids[0]!;
        w.capture = { id, host, ...this.pieceNow(id), hand: hand.map((card) => card.id) };
      }
    };
    await w.__battlePlay.play("End Turn");
  });

  // Finish resolving this villain phase so the scheme has landed on its own table anchor.
  const scheme = page.getByRole("button", { name: /Inspect Captured by Hydra/ });
  for (let i = 0; i < 30; i++) {
    if ((await page.evaluate(() => Boolean((window as unknown as Surface).capture))) && (await scheme.count())) break;
    const labels = await page.evaluate(() => (window as unknown as Surface).__battlePlay.moves().map((m) => m.label));
    const move = labels.find((s) => /^(Continue|Pass|Discard \d|Defend)/.test(s)) ?? labels[0];
    expect(move, labels.join(" | ")).toBeDefined();
    await page.evaluate((label) => (window as unknown as Surface).__battlePlay.play(label), move!);
  }
  const capture = await page.evaluate(() => (window as unknown as Surface).capture);
  expect(capture).toBeDefined();
  expect(capture!.art).toMatch(/marvel-player-back/);
  expect(capture!.flight).toBe("stash");
  expect(capture!.hand).not.toContain(capture!.id);
  await expect(scheme.first()).toHaveAttribute("data-card", capture!.host);
});

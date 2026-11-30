#!/usr/bin/env node
/**
 * Measures where the 3D table drops frames: a fixed script played through the frame-time recorder
 * (`packages/client/src/battle-table/perf.ts`, `?perf`), in a visible Edge window drawing on the PC's own graphics card
 * (`PERF_CHANNEL=chrome` for Chrome).
 *
 *   node scripts/table-perf.mjs <base url> [runs=3] [throttle=1,4] [out.json]
 *
 * The base url is a build with the dev hooks (`NODE_ENV=development vite build`, served by `vite preview`, as the
 * release check's test build) or the dev server, e.g. http://localhost:5391. Each run is a fresh browser context, so
 * the first open starts with an empty cache. `throttle` 4 slows the CPU four times (Chrome's own throttling) to stand in
 * for the handheld. Steps:
 *
 *   open      first open to the mulligan question (Rhino, seed 7)
 *   heroTurn  keep the hand, play up to three cards, paying with what the table offers first
 *   rhino     end the turn: Rhino's villain phase, answered passively, to round 2
 *   klaw      Klaw (seed 7): keep, end the turn, his villain phase
 *   ultron    `?scene=ultroncrowd`: Ultron's villain phase with a crowd of Drones
 *   drones    `?scene=ultrondrones`: Ultron with four Drones engaged
 *   room      the room: the title, then the menu to Heroes & Decks, Settings and back
 */
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import path from "node:path";

const require = createRequire(path.resolve(import.meta.dirname, "../packages/client/package.json"));
const { chromium } = require("@playwright/test");

const [base = "http://localhost:5391", runsArg = "3", throttleArg = "1,4", out] = process.argv.slice(2);
const RUNS = Number(runsArg);
const THROTTLES = throttleArg.split(",").map(Number);

const SETTINGS = JSON.stringify({
  version: 1,
  villainAutoAdvance: "on",
  flipEncounterCards: false,
  holdEncounterCards: false,
});

const hookReady = (page) =>
  page.waitForFunction(() => !!window.__battlePlay && !!window.__battlePerf, null, { timeout: 120_000 });
const moves = (page) => page.evaluate(() => window.__battlePlay.moves().map((m) => m.label));
const play = (page, m) => page.evaluate((move) => window.__battlePlay.play(move), m);
const waitHook = (page) => page.evaluate(() => window.__battlePlay.wait());
const look = (page) => page.evaluate(() => window.__battlePlay.look());
const reset = (page) => page.evaluate(() => window.__battlePerf.reset());
const report = (page) => page.evaluate(() => window.__battlePerf.report());

async function keepHand(page) {
  await page.locator("#dock-title").filter({ hasText: "Keep your hand?" }).waitFor({ timeout: 120_000 });
  await play(page, "Keep hand");
  for (let i = 0; i < 10 && !(await moves(page)).includes("End Turn"); i++) await waitHook(page);
}

async function heroTurn(page) {
  for (let played = 0; played < 3; played++) {
    const card = (await moves(page)).find((m) => m.startsWith("Play "));
    if (!card) break;
    await play(page, card);
    for (let i = 0; i < 10; i++) {
      const now = await moves(page);
      if (now.includes("End Turn")) break;
      const pay = now.find((m) => m.startsWith("Pay with "));
      if (now.includes("Play")) await play(page, "Play");
      else if (pay) await play(page, pay);
      else if (now.includes("Cancel") && i > 6) await play(page, "Cancel");
      else if (now.length) await play(page, 1);
      else await waitHook(page);
    }
  }
}

async function villainPhase(page) {
  await play(page, "End Turn");
  for (let i = 0; i < 40; i++) {
    const text = await look(page);
    if (/GAME OVER/.test(text)) break;
    const now = await moves(page);
    // The villain phase is over once the engine has handed back (the recorder counted it) and End Turn is offered.
    const done = (await report(page)).villainPhases.length > 0;
    if (done && now.includes("End Turn")) break;
    if (!now.length) {
      await waitHook(page);
      continue;
    }
    const pick =
      now.find((m) => /^(Pass|Don.t defend|Skip|Keep hand|Continue)/.test(m)) ??
      now.find((m) => /^Discard \d/.test(m)) ??
      now.find((m) => m.startsWith("Pick ")) ??
      now[0];
    await play(page, pick);
  }
}

const room = (page) => page.locator("#shelf");
async function settledAt(page, place) {
  if (place) await page.locator(`#shelf[data-place="${place}"]`).waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.querySelector("#shelf")?.hasAttribute("data-moving"), null, {
    timeout: 60_000,
  });
  await page.waitForTimeout(400);
}
const focused = (page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a?.getAttribute("aria-label") || a?.textContent?.trim() || "";
  });

async function walkRoom(page) {
  for (const target of [/^Heroes & Decks/, /^Settings/, /^Trophies/]) {
    await page.keyboard.press("x");
    await page.getByRole("navigation", { name: "Main menu" }).waitFor({ timeout: 30_000 });
    await page.waitForTimeout(400);
    for (let i = 0; i < 8 && !target.test(await focused(page)); i++) await page.keyboard.press("ArrowDown");
    if (!target.test(await focused(page))) continue;
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.querySelector("#shelf")?.getAttribute("data-place") !== "title", null, {
      timeout: 30_000,
    });
    await settledAt(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    if ((await room(page).getAttribute("data-place")) !== "title") await page.keyboard.press("Escape");
    await settledAt(page, "title");
  }
}

async function context(browser, throttle) {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  await ctx.addInitScript((settings) => {
    try {
      if (!localStorage.getItem("mc-settings")) localStorage.setItem("mc-settings", settings);
      localStorage.setItem("battle-sound", "off");
    } catch {}
  }, SETTINGS);
  const page = await ctx.newPage();
  page.setDefaultTimeout(120_000);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: throttle });
  page.on("console", (m) => {
    if (m.type() === "error") console.error(`  [page] ${m.text().slice(0, 200)}`);
  });
  return { ctx, page };
}

/** Two seconds of nothing: the frame gaps should sit at the display's refresh with none over 33 ms, or the PC is busy. */
async function calibrate(page) {
  await reset(page);
  await page.waitForTimeout(2000);
  const r = await report(page);
  return { p50: r.p50, longest: r.longestFrame, over33: r.over33 };
}

async function timed(page, run) {
  await reset(page);
  const started = Date.now();
  await run();
  const r = await report(page);
  return { ms: Date.now() - started, ...r };
}

async function oneRun(browser, throttle) {
  const result = {};
  {
    const { ctx, page } = await context(browser, throttle);
    const started = Date.now();
    await page.goto(`${base}/battle/?seed=7&villain=rhino&perf`);
    await page.locator("#dock-title").filter({ hasText: "Keep your hand?" }).waitFor({ timeout: 120_000 });
    await hookReady(page);
    const asked = Date.now() - started;
    await waitHook(page);
    await page.waitForTimeout(500);
    result.open = { ms: asked, ...(await report(page)) };
    result.gpu = await page.evaluate(() => {
      const gl = window.battleTable?.renderer?.getContext?.() ?? document.querySelector("canvas")?.getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
    });
    result.artRequests = await page.evaluate(
      () => performance.getEntriesByType("resource").filter((e) => /card-art/.test(e.name)).length,
    );
    result.keep = await timed(page, () => keepHand(page));
    result.heroTurn = await timed(page, () => heroTurn(page));
    result.rhino = await timed(page, () => villainPhase(page));
    await ctx.close();
  }
  for (const [name, url] of [
    ["klaw", "/battle/?seed=7&villain=klaw&perf"],
    ["ultron", "/battle/?scene=ultroncrowd&perf"],
    ["drones", "/battle/?scene=ultrondrones&perf"],
  ]) {
    const { ctx, page } = await context(browser, throttle);
    await page.goto(`${base}${url}`);
    await hookReady(page);
    if (name === "klaw") result.klawKeep = await timed(page, () => keepHand(page));
    else for (let i = 0; i < 10 && !(await moves(page)).includes("End Turn"); i++) await waitHook(page);
    await page.waitForTimeout(1000);
    result[name] = await timed(page, () => villainPhase(page));
    await ctx.close();
  }
  {
    const { ctx, page } = await context(browser, throttle);
    await page.goto(`${base}/battle/?unlock&perf`);
    await page.waitForFunction(() => !!window.__battlePerf, null, { timeout: 120_000 });
    await settledAt(page, "title");
    result.room = await timed(page, () => walkRoom(page));
    await ctx.close();
  }
  {
    // The PC itself, last (a page before the first open would warm the browser's shaders): two quiet seconds on the
    // table at full speed should sit at the display's refresh.
    const { ctx, page } = await context(browser, 1);
    await page.goto(`${base}/battle/?seed=7&villain=rhino&perf`);
    await page.locator("#dock-title").filter({ hasText: "Keep your hand?" }).waitFor({ timeout: 120_000 });
    await hookReady(page);
    await waitHook(page);
    await page.waitForTimeout(1500);
    result.calibration = await calibrate(page);
    await ctx.close();
  }
  return result;
}

// Edge (Chromium, on every Windows PC) in a visible window: Playwright's own headless shell draws WebGL without the GPU.
// A fresh browser, with its own empty profile, for every run: the browser keeps compiled shaders between pages, so
// only a new one starts the way a player's first visit does.
const launch = () =>
  chromium.launch({
    channel: process.env.PERF_CHANNEL ?? "msedge",
    headless: false,
    args: ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--mute-audio"],
  });
const all = [];
for (const throttle of THROTTLES) {
  for (let run = 1; run <= RUNS; run++) {
    process.stdout.write(`throttle ${throttle}x run ${run}... `);
    const browser = await launch();
    try {
      const r = await oneRun(browser, throttle);
      all.push({ throttle, run, ...r });
      console.log(`calibration ${JSON.stringify(r.calibration)}`);
      const line = ["open", "keep", "heroTurn", "rhino", "klaw", "ultron", "drones", "room"]
        .map((k) => `${k} ${r[k]?.longestFrame ?? "-"}ms/${r[k]?.over33 ?? "-"}/${r[k]?.over100 ?? "-"}`)
        .join("  ");
      console.log(line);
    } catch (error) {
      console.log(`failed: ${error.message.split("\n")[0]}`);
      all.push({ throttle, run, error: String(error.message) });
    }
    await browser.close();
  }
}
if (out) writeFileSync(out, JSON.stringify(all, null, 2));
console.log(`GPU: ${all.find((r) => r.gpu)?.gpu}`);

/**
 * The frame-time recorder (dev only, `/battle/?perf`): how long the page's main thread is held up, and by what.
 *
 *   - frames: a requestAnimationFrame ticker measures the gap between frames while recording. The table itself draws
 *     only when something changes; the ticker runs regardless, so a long gap means the page could not have drawn.
 *   - work: every rules-engine call the table makes on the main thread (`model.ts`: creating the game, each move, the
 *     moves of a villain phase, the legal-moves list), the model's picture of the game (`model.snapshot`), the page's
 *     redraw of the bar and panels (`main.render`), and the 3D table's frame (`table.draw`, with `table.render` the
 *     WebGL part, and the shaders compiled and textures uploaded in it).
 *   - worst frames: the longest gaps, each with the work that fell inside it, so a hitch says what caused it.
 *
 * `__battlePerf.reset()` starts a clean recording, `__battlePerf.report()` reads it. A small readout sits in the
 * bottom-left corner. The shipped build has none of it: `import.meta.env.DEV` is false there and the code drops out.
 */

export const perfOn =
  import.meta.env.DEV && typeof location !== "undefined" && new URLSearchParams(location.search).has("perf");

interface Stat {
  n: number;
  total: number;
  max: number;
  over16: number;
  over50: number;
}

interface WorstFrame {
  at: number;
  gap: number;
  work: Record<string, number>;
}

/** Chromium's Long Animation Frame (> 50 ms): how its time split between scripts, style and layout, and the rest. */
interface LongFrame {
  start: number;
  duration: number;
  script: number;
  layout: number;
  scripts: string[];
}

const stats = new Map<string, Stat>();
/** The work done since the last frame tick, by label (ms, or a count for `+programs` and `+textures`). */
let inFrame: Record<string, number> = {};
let gaps: number[] = [];
let worst: WorstFrame[] = [];
let longFrames: LongFrame[] = [];
/** Each shader program compiled while recording: when, and for which material. */
let newPrograms: string[] = [];
let villainPhase = 0;
const villainPhases: number[] = [];
let started = 0;
let last = 0;

/** Times one piece of main-thread work (a plain call unless `?perf`). */
export function perfTime<T>(label: string, run: () => T): T {
  if (!perfOn) return run();
  const t0 = performance.now();
  try {
    return run();
  } finally {
    perfRecord(label, performance.now() - t0);
  }
}

/** Records a duration measured elsewhere. */
export function perfRecord(label: string, ms: number): void {
  if (!perfOn) return;
  const stat = stats.get(label) ?? { n: 0, total: 0, max: 0, over16: 0, over50: 0 };
  stat.n++;
  stat.total += ms;
  stat.max = Math.max(stat.max, ms);
  if (ms > 16) stat.over16++;
  if (ms > 50) stat.over50++;
  stats.set(label, stat);
  inFrame[label] = (inFrame[label] ?? 0) + ms;
}

function count(label: string, n: number): void {
  if (!n) return;
  const stat = stats.get(label) ?? { n: 0, total: 0, max: 0, over16: 0, over50: 0 };
  stat.n++;
  stat.total += n;
  stat.max = Math.max(stat.max, n);
  stats.set(label, stat);
  inFrame[label] = (inFrame[label] ?? 0) + n;
}

/** A villain phase's engine time, summed over its moves until it hands back to the player. */
export function perfVillain(ms: number, ended: boolean): void {
  if (!perfOn) return;
  villainPhase += ms;
  if (ended) {
    villainPhases.push(villainPhase);
    villainPhase = 0;
  }
}

/** The WebGL part of a frame, with the shader programs it compiled and the textures it uploaded. */
export function perfRender(
  renderer: {
    info: { programs?: readonly { name?: string; cacheKey?: string }[] | null; memory: { textures: number } };
  },
  run: () => void,
): void {
  const before = new Set(renderer.info.programs ?? []);
  const textures = renderer.info.memory.textures;
  perfTime("table.render", run);
  const made = (renderer.info.programs ?? []).filter((program) => !before.has(program));
  for (const program of made)
    newPrograms.push(`${round(performance.now() - started)} ${program.name || ""} ${program.cacheKey ?? ""}`);
  count("+programs", made.length);
  count("+textures", renderer.info.memory.textures - textures);
}

const round = (ms: number) => Math.round(ms * 10) / 10;

function report() {
  const sorted = [...gaps].sort((a, b) => a - b);
  const pick = (q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]! : 0);
  return {
    seconds: round((performance.now() - started) / 1000),
    frames: gaps.length,
    longestFrame: round(sorted.at(-1) ?? 0),
    p50: round(pick(0.5)),
    p95: round(pick(0.95)),
    over33: gaps.filter((gap) => gap > 33).length,
    over100: gaps.filter((gap) => gap > 100).length,
    work: Object.fromEntries(
      [...stats].map(([label, s]) => [
        label,
        { n: s.n, total: round(s.total), max: round(s.max), over16: s.over16, over50: s.over50 },
      ]),
    ),
    villainPhases: villainPhases.map(round),
    newPrograms,
    worst: worst.map((f) => ({
      at: round(f.at),
      gap: round(f.gap),
      work: Object.fromEntries(Object.entries(f.work).map(([k, v]) => [k, round(v)])),
      // The long frames that overlap this gap: what the main thread was doing in it, if anything.
      long: longFrames
        .filter((l) => l.start < f.at && l.start + l.duration > f.at - f.gap)
        .map((l) => ({
          ...l,
          start: round(l.start),
          duration: round(l.duration),
          script: round(l.script),
          layout: round(l.layout),
        })),
    })),
  };
}

function reset(): void {
  stats.clear();
  inFrame = {};
  gaps = [];
  worst = [];
  longFrames = [];
  newPrograms = [];
  villainPhase = 0;
  villainPhases.length = 0;
  started = performance.now();
  last = 0;
}

if (perfOn) {
  started = performance.now();
  const tick = (now: number) => {
    if (last) {
      const gap = now - last;
      gaps.push(gap);
      if (gap > 20 && (worst.length < 12 || gap > worst.at(-1)!.gap)) {
        worst.push({ at: now - started, gap, work: inFrame });
        worst.sort((a, b) => b.gap - a.gap);
        worst.length = Math.min(worst.length, 12);
      }
    }
    inFrame = {};
    last = now;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  try {
    type Script = PerformanceEntry & {
      invoker?: string;
      sourceURL?: string;
      sourceFunctionName?: string;
      sourceCharPosition?: number;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        styleAndLayoutStart?: number;
        scripts?: Script[];
      })[]) {
        const scripts = entry.scripts ?? [];
        const end = entry.startTime + entry.duration;
        longFrames.push({
          start: entry.startTime - started,
          duration: entry.duration,
          script: scripts.reduce((sum, each) => sum + each.duration, 0),
          layout: entry.styleAndLayoutStart ? end - entry.styleAndLayoutStart : 0,
          scripts: [...scripts]
            .sort((a, b) => b.duration - a.duration)
            .slice(0, 3)
            .map(
              (each) =>
                `${Math.round(each.duration)}ms ${each.invoker ?? ""} ${each.sourceFunctionName ?? ""} ` +
                `${(each.sourceURL ?? "").replace(/^.*\//, "")}:${each.sourceCharPosition ?? ""}`,
            ),
        });
        if (longFrames.length > 400) longFrames.shift();
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch {
    // Not Chromium: the frame gaps and the timed work still say most of it.
  }
  const readout = document.createElement("div");
  readout.style.cssText =
    "position:fixed;left:4px;bottom:4px;z-index:99999;font:11px/1.3 monospace;color:#9f9;background:#000a;" +
    "padding:2px 5px;border-radius:3px;pointer-events:none";
  const show = () => {
    const r = report();
    readout.textContent = `worst ${r.longestFrame} ms · >33 ms ${r.over33} · >100 ms ${r.over100}`;
  };
  window.setInterval(show, 1000);
  const attach = () => document.body.append(readout);
  if (document.body) attach();
  else addEventListener("DOMContentLoaded", attach);
  Object.assign(globalThis, { __battlePerf: { reset, report } });
}

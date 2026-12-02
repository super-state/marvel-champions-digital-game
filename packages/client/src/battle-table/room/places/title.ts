/**
 * The title: the camera stands in the doorway with the whole room in view, under the game's name and the player's
 * (when the test site knows it). "Press any button" (a key, a click, a tap, any button on a pad) brings up the menu:
 * a real button for each place, laid over the picture. Highlighting a choice (the keys, a pad, a tap, or the pointer
 * resting on it) takes the whole camera to that place (Adam, 2026-11-25: "move the whole camera to the positions of the
 * things that we will actually see"), seen from a close angle of its own, off to one side, with the menu still over it
 * (Adam, 2026-11-28: "a more of a close up off axis angle of the cabinet ... when you click it, it quickly zooms out
 * and you can select from them"). Choosing it pulls the camera out quickly to the place's own view, where its panel
 * opens; Back pushes in to the close angle again, the menu over it. With the mouse off the menu for a few seconds, the
 * camera pans slowly back out to the doorway and nothing is highlighted (Adam, 2026-11-29: "if you aren't hovering
 * over the menu item after a few seconds the camera should pan back out"); the keys and a pad keep their highlight.
 *
 * It gets there in a quick cut, not a drag across the room (Adam, 2026-11-28: the glide was "a little bit too slow ...
 * more of a quick cut", in keeping with the game, not comic-book cheesy): the camera leans in as the picture goes soft
 * and dim, cuts in that softness, and lands on the new place easing the last step in as it comes sharp again. A new
 * highlight mid-cut takes over from however soft the picture is, so going quickly down the menu never queues cuts up;
 * small moves (a place's view swaying with the pointer) just follow. With "reduce motion" it is a plain cut. A place
 * that isn't built yet says "Coming soon".
 */
import * as THREE from "three";
import { camera, copyPose, lerpPose, newPose, QUICK_S, setPose, type Pose } from "../camera.js";
import { root } from "../room.js";
import { fitNarrow, makePanel, type Place, type PlaceId } from "./place.js";

// ---- the cut between the menu's views (seconds unless named): tune here ----
/** The picture going soft and dim, the camera leaning in, before the cut. */
const CUT_OUT_S = 0.14;
/** After the cut: the camera easing its last step in to the new view as the picture comes sharp. */
const CUT_IN_S = 0.34;
/** How soft the picture is at the cut (CSS pixels of blur) and how dark (0 to 1 of the room's own dark). */
export const CUT_BLUR_PX = 9;
export const CUT_DIM = 0.5;
/** How far the camera leans in before the cut, and stands back of the new view as it lands (of its distance). */
const CUT_LEAN = 0.05;
const CUT_LAND = 0.07;
/** A move longer than this (position plus look-at, room units) is a cut; a shorter one just follows. */
const CUT_FROM = 1.2;
/** How quickly the camera follows a view's small moves (the shelf swaying with the pointer). */
const FOLLOW_RATE = 9;
/**
 * Each menu place's close angle, made from the place's own view: `closer` of the way in towards what it looks at,
 * swung `swing` radians round it (positive: from the right), raised by `rise` (room units, of the camera only), with
 * the look moved `aside` of the distance to the camera's left so the thing stands right of the menu, through a lens
 * `lens` times as long (a narrower field of view), the look raised by `lift`.
 */
interface CloseAngle {
  closer: number;
  swing: number;
  rise: number;
  aside: number;
  lens: number;
  /** Raises the look (room units): the thing sits lower in the picture, clear of the game's name. */
  lift?: number;
}
const CLOSE_ANGLES: Partial<Record<PlaceId, CloseAngle>> = {
  campaign: { closer: 0.55, swing: 0.42, rise: -0.6, aside: 0.12, lens: 1.15, lift: 0.6 },
  "free-play": { closer: 0.4, swing: -0.4, rise: -0.6, aside: 0.04, lens: 1.05, lift: 0.6 },
  decks: { closer: 0.45, swing: 0.4, rise: -0.8, aside: 0.12, lens: 1.1, lift: 1.2 },
  trophies: { closer: 0.45, swing: 0.35, rise: -0.3, aside: 0.25, lens: 1.1, lift: 0.4 },
  settings: { closer: 0.3, swing: -0.1, rise: 0, aside: 0.08, lens: 1, lift: 0.3 },
};
// For tuning by eye on the dev table: `__closeAngles.campaign.swing = 0.5` in the console moves it at once.
if (import.meta.env.DEV) (window as unknown as { __closeAngles: typeof CLOSE_ANGLES }).__closeAngles = CLOSE_ANGLES;
const UP = new THREE.Vector3(0, 1, 0);
const reach = new THREE.Vector3();
const side = new THREE.Vector3();

/** The menu's view of `place`: its close angle (or its own view, for a place without one). */
export function menuView(place: Place, out: Pose): Pose {
  place.view(out);
  const angle = CLOSE_ANGLES[place.id];
  if (!angle) return out;
  // Made for a wide screen. Held upright, the menu fills the lower half and nothing beside it: the thing stays in the
  // middle, seen square on (the camera stands far back to fit it across, and swung round from there it would stand
  // outside the room), and the camera comes in less.
  const wide = Math.min(1, Math.max(0, (camera.aspect - 0.6) / 0.9));
  const closer = angle.closer * (0.4 + 0.6 * wide);
  reach.subVectors(out.pos, out.at).applyAxisAngle(UP, angle.swing * wide);
  const distance = reach.length();
  // The camera's left (back towards the camera, crossed with up): the look moves that way, so the thing sits right of
  // middle.
  side.crossVectors(reach, UP).normalize();
  out.at.addScaledVector(side, angle.aside * wide * distance);
  out.at.y += (angle.lift ?? 0) * wide;
  out.pos.copy(out.at).addScaledVector(reach, 1 - closer);
  out.pos.y += angle.rise;
  const tan = Math.tan((out.fov / 2) * (Math.PI / 180)) / angle.lens;
  out.fov = (2 * Math.atan(tan) * 180) / Math.PI;
  // Nearer, so the fog draws in by as much as the camera did.
  const nearer = distance * closer;
  out.fogNear = Math.max(4, out.fogNear - nearer);
  out.fogFar = Math.max(out.fogNear + 10, out.fogFar - nearer);
  return out;
}

/** The mouse off the menu this long, and the camera pans back out to the doorway, taking `RETURN_S` over it. */
const IDLE_RETURN_MS = 3000;
const RETURN_S = 1.6;

/** The pointer rests on a choice this long before the camera goes: brushing across others on the way doesn't swing the room. */
const HOVER_SETTLE_MS = 140;
/** A press that brings up the menu can't also choose from it: the menu waits this long after it appears. */
const MENU_GUARD_MS = 350;

const panel = makePanel(
  "title",
  "room-title",
  `<div class="room-brand">
    <p class="eyebrow">A co-op card game</p>
    <h1 class="room-name">Marvel Champions</h1>
    <p class="room-player" hidden></p>
  </div>
  <button type="button" class="room-press">Press any button</button>
  <nav class="room-menu" aria-label="Main menu" hidden></nav>`,
);
const press = panel.querySelector<HTMLButtonElement>(".room-press")!;
const menu = panel.querySelector<HTMLElement>(".room-menu")!;
const playerLine = panel.querySelector<HTMLElement>(".room-player")!;

interface TitleHooks {
  /** The menu's places, in order. */
  choices(): readonly Place[];
  /** Held back for release: on the menu, "Coming soon", and choosing it goes nowhere (`index.ts`). */
  heldBack(id: PlaceId): boolean;
  /** Go there (the room checks it is ready). */
  go(id: PlaceId): void;
  /** The game kept in this browser, as Continue's line under it; null when there is none to continue. */
  kept?(): string | null;
  /** Continue: pick the kept game up on the table. */
  continueGame?(): void;
}
let hooks: TitleHooks | null = null;
let shownAt = 0;
/** The highlighted choice, whose place's view the camera is at or on its way to; null in the doorway. */
let lean: Place | null = null;
let hoverTimer = 0;
let idleTimer = 0;
/** Whether the mouse was used last (rather than the keys or a pad): only then does the menu pan out when left alone. */
let mouseLast = false;
/**
 * The place whose view the menu's camera is showing, or pushing towards (null: the doorway). Unlike the highlight, it
 * changes only when the picture does: at a cut's softest, or as a push sets off (`menuShows`).
 */
let showing: PlaceId | null = null;
/** The place the camera last came back from: its choice takes the focus. */
let cameFrom: PlaceId | null = null;
let atPress = true;
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

export function configureTitle(next: TitleHooks) {
  hooks = next;
}

/** Who is playing, under the name; null hides the line. */
export function showPlayer(name: string | null) {
  playerLine.textContent = name ? `Playing as ${name}` : "";
  playerLine.hidden = !name;
}

/** Back to "Press any button" (each time the room opens on the title). */
export function resetTitle() {
  atPress = true;
  press.hidden = false;
  menu.hidden = true;
  lean = null;
  clearTimeout(hoverTimer);
  clearTimeout(idleTimer);
  cameFrom = null;
  panel.dataset.stage = "press";
}

/** "Press any button" has been pressed: the menu comes up, its first choice focused. */
export function showMenu() {
  if (!atPress) return;
  atPress = false;
  shownAt = performance.now();
  press.hidden = true;
  paintMenu();
  menu.hidden = false;
  panel.dataset.stage = "menu";
  // Every open place's things are built now, so a cut never lands on bare furniture.
  for (const place of hooks?.choices() ?? [])
    if (place.ready() && !hooks?.heldBack(place.id)) void place.build().catch(() => {});
  focusChoice();
  idleIfAway();
}

/** With the mouse in use and not over the menu, the camera pans back out after a few seconds. */
function idleIfAway() {
  clearTimeout(idleTimer);
  if (mouseLast && !menu.matches(":hover")) idleTimer = window.setTimeout(panOut, IDLE_RETURN_MS);
}

/** Back out to the doorway, slowly, the highlight let go (the room keeps the keys: an arrow lights a choice again). */
function panOut() {
  if (panel.hidden || menu.hidden || !lean) return;
  lean = null;
  root.focus({ preventScroll: true });
  if (lessMotion.matches) return;
  copyPose(pushFrom, shown);
  pushAt = 0;
  pushS = RETURN_S;
  pushFor = null;
  showing = null;
  cutAt = null;
}

menu.addEventListener("pointerenter", () => clearTimeout(idleTimer));
menu.addEventListener("pointerleave", (event) => {
  if (event.pointerType === "mouse") idleIfAway();
});
for (const kind of ["pointermove", "pointerdown"] as const)
  addEventListener(kind, (event) => {
    if (event.pointerType === "mouse") mouseLast = true;
  });
addEventListener(
  "keydown",
  () => {
    mouseLast = false;
    clearTimeout(idleTimer);
  },
  { capture: true },
);

/** Whether the title is still waiting for its first press. */
export const waitingForPress = () => atPress && !panel.hidden;

function paintMenu() {
  menu.replaceChildren();
  // A game left mid-way in this browser comes first: Continue picks it up where it was (`record/in-progress.ts`).
  const kept = hooks?.kept?.() ?? null;
  if (kept) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "room-choice room-continue";
    button.dataset.go = "continue";
    const name = document.createElement("span");
    name.className = "room-choice-name";
    name.textContent = "Continue";
    const line = document.createElement("span");
    line.className = "room-choice-line";
    line.textContent = kept;
    button.append(name, line);
    button.onclick = () => {
      if (performance.now() - shownAt < MENU_GUARD_MS) return;
      hooks?.continueGame?.();
    };
    // The camera stays in the doorway while it is lit: the game is on the table it looks at.
    button.addEventListener("focus", () => {
      clearTimeout(idleTimer);
      lean = null;
    });
    menu.append(button);
  }
  for (const place of hooks?.choices() ?? []) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "room-choice";
    button.dataset.go = place.id;
    const held = hooks?.heldBack(place.id) ?? false;
    const ready = place.ready() && !held;
    if (!ready) button.setAttribute("aria-disabled", "true");
    const name = document.createElement("span");
    name.className = "room-choice-name";
    name.textContent = place.label;
    const line = document.createElement("span");
    line.className = "room-choice-line";
    line.textContent = ready ? place.line : "Coming soon";
    button.append(name, line);
    button.onclick = () => {
      if (performance.now() - shownAt < MENU_GUARD_MS) return;
      hooks?.go(place.id);
    };
    // The highlight is the focus: the keys, a pad and a tap move it at once, and the camera goes with it. The pointer
    // takes the focus once it has rested a moment, so one choice is lit at a time and Enter takes the one pointed at.
    button.addEventListener("focus", () => {
      clearTimeout(idleTimer);
      // A push under way to somewhere else (out to the doorway, say) gives way: the camera cuts to this one instead.
      if (pushAt !== null && pushFor !== place.id) pushAt = null;
      lean = place;
      // Its things are built now, so the camera arrives at them (the bench's deck boxes), not at bare furniture.
      if (ready) void place.build().catch(() => {});
    });
    button.addEventListener("pointerenter", (event) => {
      if (event.pointerType !== "mouse") return;
      clearTimeout(hoverTimer);
      hoverTimer = window.setTimeout(() => button.focus({ preventScroll: true }), HOVER_SETTLE_MS);
    });
    button.addEventListener("pointerleave", () => clearTimeout(hoverTimer));
    menu.append(button);
  }
}

function focusChoice() {
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button")];
  const back = cameFrom ? buttons.find((b) => b.dataset.go === cameFrom) : undefined;
  (back ?? buttons[0])?.focus({ preventScroll: true });
}

/**
 * Up and down move through the menu as Tab does (the room's key guard, `index.ts`, hands them here: it stops every key
 * before it reaches the page). Says whether it used the key.
 */
export function menuKey(event: KeyboardEvent): boolean {
  if (menu.hidden || panel.hidden || (event.key !== "ArrowDown" && event.key !== "ArrowUp")) return false;
  const buttons = [...menu.querySelectorAll<HTMLButtonElement>("button")];
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  const step = event.key === "ArrowDown" ? 1 : -1;
  const next = at < 0 ? buttons[0] : buttons[(at + step + buttons.length) % buttons.length];
  next?.focus({ preventScroll: true });
  event.preventDefault();
  return true;
}
press.onclick = showMenu;

/**
 * The camera in the doorway: the whole room in view, standing further back (and wider) on a narrow screen. In from the
 * right-hand corner and looking across the room (Adam, 2026-12-02, from a picture he liked: "I like the angle"), so the
 * table and the shelves fill the right and the floor in the bottom left leaves room for the menu. A phone held upright
 * still looks straight down the room: from the corner, the table would fill it.
 */
function doorway(out: Pose, aspect: number): Pose {
  const narrow = aspect < 1;
  if (narrow) setPose(out, [0, 8.6, 27], [0, -1.2, -2], 64, [34, 80], 0);
  else setPose(out, [12.5, 5.2, 22], [-3.5, 2.6, -3.5], 56, [44, 110], 0);
  return fitNarrow(out, aspect, 1.6, 0.32);
}

/** Where the menu's camera is, before the cut's lean or landing; `shown` is what it shows, with them. */
const smooth = newPose();
const shown = newPose();
const wanted = newPose();
let settled = false;
/** Seconds into a cut (the cut itself at `CUT_OUT_S`), or null between cuts. */
let cutAt: number | null = null;
/**
 * A glide from `pushFrom`, rather than a cut: in to the close angle, Back from a place, or slowly out to the doorway when
 * the menu is left alone. Seconds into it, or null; it takes `pushS`, and heads for `pushFor`'s view (null: the doorway).
 */
let pushAt: number | null = null;
let pushS = QUICK_S;
let pushFor: PlaceId | null = null;
const pushFrom = newPose();
const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

/** How far apart two poses stand: their positions and what they look at. */
const apart = (a: Pose, b: Pose) => a.pos.distanceTo(b.pos) + a.at.distanceTo(b.at);
const easeIn = (x: number) => x * x;
const easeOut = (x: number) => 1 - (1 - x) * (1 - x);

/** How soft and dim the cut has the picture now: 0 clear, 1 at the cut. */
/** The menu drawn again where it stands (Continue gone, its game dropped), the first choice focused. */
export function refreshMenu() {
  if (atPress || menu.hidden) return;
  paintMenu();
  focusChoice();
}

export function cutVeil(): number {
  if (cutAt === null) return 0;
  if (cutAt < CUT_OUT_S) return easeIn(cutAt / CUT_OUT_S);
  return 1 - easeOut(Math.min(1, (cutAt - CUT_OUT_S) / CUT_IN_S));
}

/** The place the menu's camera shows (or is pushing towards), and how far along that push it is (1: there). */
export const menuShows = (): PlaceId | null => showing;
export const menuMoved = (): number => (pushAt === null ? 1 : easeInOut(pushAt / pushS));

/** Moves `pose` along its line of sight by `k` of its distance (in, or back with a negative `k`). */
function dolly(pose: Pose, k: number) {
  pose.pos.lerp(pose.at, k);
}

/** Moves the menu's camera on by `dt`: following small moves, cutting to a far view (only when `cutting`). */
function stepView(dt: number, cutting: boolean) {
  // A view worked out before the room had a size (no width: an endless pull-back) leaves the camera nowhere, and no
  // move from nowhere ever arrives: start again from where it should be.
  if (!Number.isFinite(apart(smooth, wanted)) || !Number.isFinite(apart(shown, wanted))) {
    copyPose(smooth, wanted);
    copyPose(shown, wanted);
    cutAt = null;
    pushAt = null;
    return;
  }
  if (pushAt !== null && cutAt === null) {
    // Back from a place, pushing in to the close angle the way choosing it pulled out; or panning out, left alone.
    pushAt = Math.min(pushS, pushAt + dt);
    lerpPose(smooth, pushFrom, wanted, easeInOut(pushAt / pushS));
    copyPose(shown, smooth);
    if (pushAt >= pushS) pushAt = null;
    return;
  }
  const far = cutting && apart(smooth, wanted) > CUT_FROM;
  if (far && cutAt !== null && cutAt >= CUT_OUT_S) {
    // A new far view while landing: lean out again from however soft the picture already is.
    cutAt = CUT_OUT_S * Math.sqrt(cutVeil());
  } else if (far && cutAt === null) cutAt = 0;
  if (cutAt === null) {
    showing = lean?.id ?? null;
    lerpPose(smooth, smooth, wanted, 1 - Math.exp(-dt * FOLLOW_RATE));
    copyPose(shown, smooth);
    return;
  }
  const before = cutAt;
  cutAt += dt;
  if (cutAt < CUT_OUT_S) {
    // Leaning in on the view it is leaving, the picture going soft.
    copyPose(shown, smooth);
    dolly(shown, CUT_LEAN * easeIn(cutAt / CUT_OUT_S));
    return;
  }
  // The cut, in the softness: the new view, landing from a step back.
  if (before < CUT_OUT_S) {
    copyPose(smooth, wanted);
    showing = lean?.id ?? null;
  } else lerpPose(smooth, smooth, wanted, 1 - Math.exp(-dt * FOLLOW_RATE));
  const p = Math.min(1, (cutAt - CUT_OUT_S) / CUT_IN_S);
  copyPose(shown, smooth);
  dolly(shown, -CUT_LAND * (1 - easeOut(p)));
  if (p >= 1) cutAt = null;
}

export const titlePlace: Place & { cameFrom(id: PlaceId): void; resumeFrom(pose: Pose): void } = {
  id: "title",
  label: "Marvel Champions",
  line: "",
  panel,
  ready: () => true,
  view(out) {
    if (!settled) {
      doorway(smooth, camera.aspect);
      copyPose(shown, smooth);
      settled = true;
    }
    copyPose(out, shown);
  },
  build: () => Promise.resolve(),
  enter() {
    if (atPress) press.focus({ preventScroll: true });
    else {
      paintMenu();
      focusChoice();
      idleIfAway();
    }
  },
  leave() {
    clearTimeout(hoverTimer);
    clearTimeout(idleTimer);
    pushAt = null;
    // Chosen before the cut (a click, Enter straight after an arrow): the picture clears as the camera pulls out.
    if (
      lean &&
      !panel.hidden &&
      !lessMotion.matches &&
      (cutAt === null ? apart(smooth, wanted) > CUT_FROM : cutAt < CUT_OUT_S)
    )
      cutAt = CUT_OUT_S;
  },
  back() {
    // At "press any button", Back is a press like any other; at the menu there is nowhere further back to go.
    if (atPress) showMenu();
    return true;
  },
  step(dt) {
    // The highlighted choice's place, seen as it is seen once chosen; the doorway before anything is highlighted.
    if (lean) menuView(lean, wanted);
    else doorway(wanted, camera.aspect);
    if (!settled || lessMotion.matches) {
      copyPose(smooth, wanted);
      copyPose(shown, smooth);
      cutAt = null;
      settled = true;
      showing = lean?.id ?? null;
      // Only while the menu is up does a far view cut: away from it, a cut under way just clears.
    } else stepView(dt, !panel.hidden);
    // For checks: which view the menu's camera is at or heading to, and whether it has got there, clear.
    if (!panel.hidden) {
      const view = lean?.id ?? "doorway";
      if (root.dataset.view !== view) root.dataset.view = view;
      const there = cutAt === null && pushAt === null && apart(shown, wanted) < 0.05;
      if (root.hasAttribute("data-view-settled") !== there) root.toggleAttribute("data-view-settled", there);
    }
  },
  resumeFrom(pose) {
    // Coming back from a place: the menu's camera starts where the camera is, not where it was when it left.
    copyPose(smooth, pose);
    copyPose(shown, pose);
    cutAt = null;
    settled = true;
    // Then it pushes in to the close angle of the place it came from (with "reduce motion", it is simply there).
    copyPose(pushFrom, pose);
    pushAt = lessMotion.matches ? null : 0;
    pushS = QUICK_S;
    pushFor = cameFrom;
    showing = cameFrom;
  },
  cameFrom(id) {
    cameFrom = id;
    // Back from a place (one the room opened straight onto, `?room=`, included): the menu, not "press any button".
    if (atPress) {
      atPress = false;
      press.hidden = true;
      menu.hidden = false;
      panel.dataset.stage = "menu";
    }
  },
};

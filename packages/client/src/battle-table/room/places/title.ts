/**
 * The title: the camera stands in the doorway with the whole room in view, under the game's name and the player's
 * (when the test site knows it). "Press any button" (a key, a click, a tap, any button on a pad) brings up the menu:
 * a real button for each place, laid over the picture. Highlighting a choice (the keys, a pad, a tap, or the pointer
 * resting on it) takes the whole camera to that place's own view, the one you get after choosing it, with the menu
 * still over it (Adam, 2026-11-25: "move the whole camera to the positions of the things that we will actually see");
 * choosing it then opens the place's panel without a second move, and Back comes back to the menu at that view.
 *
 * It gets there in a quick cut, not a drag across the room (Adam, 2026-11-28: the glide was "a little bit too slow ...
 * more of a quick cut", in keeping with the game, not comic-book cheesy): the camera leans in as the picture goes soft
 * and dim, cuts in that softness, and lands on the new place easing the last step in as it comes sharp again. A new
 * highlight mid-cut takes over from however soft the picture is, so going quickly down the menu never queues cuts up;
 * small moves (a place's view swaying with the pointer) just follow. With "reduce motion" it is a plain cut. A place
 * that isn't built yet says "Coming soon".
 */
import { camera, copyPose, lerpPose, newPose, setPose, type Pose } from "../camera.js";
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
}
let hooks: TitleHooks | null = null;
let shownAt = 0;
/** The highlighted choice, whose place's view the camera is at or on its way to; null in the doorway. */
let lean: Place | null = null;
let hoverTimer = 0;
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
}

/** Whether the title is still waiting for its first press. */
export const waitingForPress = () => atPress && !panel.hidden;

function paintMenu() {
  menu.replaceChildren();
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

/** The camera in the doorway: the whole room in view, standing further back (and wider) on a narrow screen. */
function doorway(out: Pose, aspect: number): Pose {
  const narrow = aspect < 1;
  setPose(out, [0, 8.6, 27], [0, -1.2, -2], narrow ? 64 : 50, [34, 80], 0);
  return fitNarrow(out, aspect, 1.6, 0.32);
}

/** Where the menu's camera is, before the cut's lean or landing; `shown` is what it shows, with them. */
const smooth = newPose();
const shown = newPose();
const wanted = newPose();
let settled = false;
/** Seconds into a cut (the cut itself at `CUT_OUT_S`), or null between cuts. */
let cutAt: number | null = null;

/** How far apart two poses stand: their positions and what they look at. */
const apart = (a: Pose, b: Pose) => a.pos.distanceTo(b.pos) + a.at.distanceTo(b.at);
const easeIn = (x: number) => x * x;
const easeOut = (x: number) => 1 - (1 - x) * (1 - x);

/** How soft and dim the cut has the picture now: 0 clear, 1 at the cut. */
export function cutVeil(): number {
  if (cutAt === null) return 0;
  if (cutAt < CUT_OUT_S) return easeIn(cutAt / CUT_OUT_S);
  return 1 - easeOut(Math.min(1, (cutAt - CUT_OUT_S) / CUT_IN_S));
}

/** Moves `pose` along its line of sight by `k` of its distance (in, or back with a negative `k`). */
function dolly(pose: Pose, k: number) {
  pose.pos.lerp(pose.at, k);
}

/** Moves the menu's camera on by `dt`: following small moves, cutting to a far view (only when `cutting`). */
function stepView(dt: number, cutting: boolean) {
  const far = cutting && apart(smooth, wanted) > CUT_FROM;
  if (far && cutAt !== null && cutAt >= CUT_OUT_S) {
    // A new far view while landing: lean out again from however soft the picture already is.
    cutAt = CUT_OUT_S * Math.sqrt(cutVeil());
  } else if (far && cutAt === null) cutAt = 0;
  if (cutAt === null) {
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
  if (before < CUT_OUT_S) copyPose(smooth, wanted);
  else lerpPose(smooth, smooth, wanted, 1 - Math.exp(-dt * FOLLOW_RATE));
  const p = Math.min(1, (cutAt - CUT_OUT_S) / CUT_IN_S);
  copyPose(shown, smooth);
  dolly(shown, -CUT_LAND * (1 - easeOut(p)));
  if (p >= 1) cutAt = null;
}

/** Whether the menu's camera is at `id`'s view or cutting to it (choosing it then opens it where it is). */
export const leaningTo = (id: PlaceId) => lean?.id === id;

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
    }
  },
  leave() {
    clearTimeout(hoverTimer);
    // Chosen before the cut (a click, Enter straight after an arrow): cut now, the picture clearing on the place.
    if (
      lean &&
      !panel.hidden &&
      !lessMotion.matches &&
      (cutAt === null ? apart(smooth, wanted) > CUT_FROM : cutAt < CUT_OUT_S)
    ) {
      lean.view(smooth);
      copyPose(shown, smooth);
      cutAt = CUT_OUT_S;
    }
  },
  back() {
    // At "press any button", Back is a press like any other; at the menu there is nowhere further back to go.
    if (atPress) showMenu();
    return true;
  },
  step(dt) {
    // The highlighted choice's place, seen as it is seen once chosen; the doorway before anything is highlighted.
    if (lean) lean.view(wanted);
    else doorway(wanted, camera.aspect);
    if (!settled || lessMotion.matches) {
      copyPose(smooth, wanted);
      copyPose(shown, smooth);
      cutAt = null;
      settled = true;
      // Only while the menu is up does a far view cut: away from it, a cut under way just clears.
    } else stepView(dt, !panel.hidden);
    // For checks: which view the menu's camera is at or heading to, and whether it has got there, clear.
    if (!panel.hidden) {
      const view = lean?.id ?? "doorway";
      if (root.dataset.view !== view) root.dataset.view = view;
      const there = cutAt === null && apart(shown, wanted) < 0.05;
      if (root.hasAttribute("data-view-settled") !== there) root.toggleAttribute("data-view-settled", there);
    }
  },
  resumeFrom(pose) {
    // Coming back from a place: the menu's camera starts where the camera is, not where it was when it left.
    copyPose(smooth, pose);
    copyPose(shown, pose);
    cutAt = null;
    settled = true;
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

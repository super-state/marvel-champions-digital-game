/**
 * The room over the 3D table page, the table's front door. There is no menu screen: every menu choice is a place in
 * one room (`docs/project/room-plan.md`, `docs/project/room-map.svg`), and choosing it takes the camera there.
 *
 *   title       the doorway, the whole room in view: the game's name, "press any button", then the menu
 *   campaign    the villain boxes on the table (Play deals the game and hands over to the table)
 *   settings    the radio on the shelf
 *   free-play   the setup tray on the table          } furniture until their tasks mount them (`places/place.ts`):
 *   decks       the bench on the left wall           } "Coming soon" on the menu
 *   trophies    the cabinet and board on the right   }
 *
 * Back (Escape, B on a pad, a place's Back button) goes one step back towards the doorway. With "reduce motion" the
 * camera fades between places instead of gliding. The room lies over the table page (`main.ts` loads it when the page
 * opens, and again for New game, which starts at the boxes), with its own renderer. The title menu's highlight cuts
 * the camera to each place's view through a moment of soft dark (`places/title.ts`), not a glide. A place's things
 * are built the first time the camera heads there; the boxes, seen from the doorway too, just after the title first
 * shows.
 *
 * For checks and screenshots: `?room=settings` (any place) starts there; `?open=klaw` jumps straight to an opened box,
 * `&play` presses Play, `&at=1.8` freezes the opening and `&hold=2.4` the move onto the table. `#shelf` carries
 * `data-place` (where the camera is, or is heading) and `data-moving` (while it travels).
 *
 * The room itself is `room.ts`, the camera `camera.ts`, and each place has its own file in `places/`.
 */
import type { Fog } from "three";
import { camera, closeTo, currentPose, fadeAmount, headTo, moving, newPose, stepCamera, travelled } from "./camera.js";
import {
  boxesBuilt,
  campaignPictures,
  campaignPlace,
  openFromAddress,
  reset as resetCampaign,
} from "./places/campaign.js";
import { shelfPictures } from "./places/hero-shelf.js";
import { scenarioShelfPictures } from "./places/scenario-shelf.js";
import { prefetchImages } from "./canvas.js";
import { beginPlay, play, stepOutro, type ShelfHost } from "./places/campaign-play.js";
import { decks, fitShelf } from "./places/decks.js";
import { freePlay, mountFreePlay } from "./places/free-play.js";
import type { Place, PlaceId } from "./places/place.js";
import { furnishSettings, offerSettings, settingsPlace } from "./places/settings.js";
import {
  configureTitle,
  CUT_BLUR_PX,
  CUT_DIM,
  cutVeil,
  menuKey,
  menuMoved,
  menuShows,
  menuView,
  refreshMenu,
  resetTitle,
  showMenu,
  showPlayer,
  titlePlace,
  waitingForPress,
} from "./places/title.js";
import { trophies } from "./places/trophies.js";
import { setGo } from "./nav.js";
import { buildRoom, renderFrame, resize, root, say, scene, showLamp } from "./room.js";

export type { RoomGame, ShelfHost } from "./places/campaign-play.js";
export type { RoomSetting } from "./places/settings.js";
export type { PlaceContents, PlaceId } from "./places/place.js";
/** The places still to be filled, for their tasks to `mount` once the room has loaded (`places/place.ts`). */
export { decks, freePlay, trophies };
/** Fills Free Play's tray (once, after the room has loaded). */
export { mountFreePlay };
/** Fills Trophies & Stats (once, after the room has loaded). */
export { mountTrophies, type TrophySource } from "./places/trophy-cabinet.js";
/** Fills the bench: the heroes' deck boxes, their decks, and the deck builder (once, after the room has loaded). */
export { mountBench } from "./places/decks.js";

const places: Record<PlaceId, Place> = {
  title: titlePlace,
  campaign: campaignPlace,
  "free-play": freePlay,
  decks,
  trophies,
  settings: settingsPlace,
};
const allPlaces: readonly Place[] = Object.values(places);
/** The title menu, in order. */
const MENU: readonly PlaceId[] = ["campaign", "free-play", "decks", "trophies", "settings"];
/**
 * Menu choices held back for release (Adam, 2026-11-28: "lock down achievements, heroes index, and free play to just be
 * coming soon ... campaign and settings will be the only things you can click on"). They stay on the menu and the
 * camera still cuts to them when highlighted, but choosing one only says it is coming soon. Only the menu is locked:
 * Campaign still walks to the hero shelf to pick a hero, and `?room=` still opens any place. `?unlock` lifts it (the
 * browser tests of these places use it). Empty this list to open them again.
 */
const HELD_BACK: readonly PlaceId[] = ["free-play", "decks", "trophies"];
const heldBack = (id: PlaceId) => HELD_BACK.includes(id) && !new URLSearchParams(location.search).has("unlock");
const isPlace = (id: string | null): id is PlaceId => !!id && id in places;
const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

/** A spare pose: where the camera is heading. */
const ahead = newPose();
/**
 * The menu's places still to be drawn once, unseen, while the title waits: the first frame from a corner of the room
 * uploads its pictures and builds its shaders, up to a second's stall, which would otherwise land in the menu's cut.
 */
let warmUp: PlaceId[] = [];
/** The longest the title waits behind the loading cover for its shelves (`openShelf`). */
const SHELVES_WAIT_MS = 8000;
/** Where the camera is (or, while `heading` is set, where it was). */
let here: PlaceId = "title";
let heading: PlaceId | null = null;

configureTitle({
  choices: () => MENU.map((id) => places[id]),
  heldBack,
  go: (id) => {
    if (heldBack(id)) say(`${places[id].label} is coming soon.`);
    else void go(id);
  },
  kept: () => play.host?.kept?.()?.line ?? null,
  continueGame: () => {
    const kept = play.host?.kept?.();
    if (!kept || heading || play.outro) return;
    if (beginPlay({ villain: kept.villain, resume: true })) return;
    // It didn't play back the same on this version of the table: it is gone, and the menu goes on without it.
    say(
      "Your last game couldn't be picked up on this version of the table. Start a new one from Campaign or Free Play.",
    );
    refreshMenu();
  },
});
setGo((id) => void go(id));

function showPanel(id: PlaceId | null) {
  for (const place of allPlaces) place.panel.hidden = place.id !== id;
}

/**
 * Glides the camera to a place (or fades, with "reduce motion"), building its things first if this is the first
 * visit. A place that isn't ready yet says so instead, unless `force` (`?room=`). With `now`, it is there at once.
 */
async function go(id: PlaceId, options: { force?: boolean; now?: boolean } = {}) {
  const place = places[id];
  if (heading || play.outro) return;
  if (!place.ready() && !options.force) {
    say(`${place.label} is coming soon.`);
    return;
  }
  if (id === here && !options.now) return;
  const from = places[here];
  from.leave();
  showPanel(null);
  heading = id;
  root.dataset.place = id;
  root.dataset.moving = "";
  try {
    await place.build();
  } catch (error) {
    // Its things couldn't be built (a picture or a font failed to load): stay where the camera is, still usable.
    console.error(error);
    heading = null;
    root.dataset.place = here;
    delete root.dataset.moving;
    showPanel(here);
    places[here].enter();
    say(`${place.label} couldn't be opened. Try again in a moment.`);
    return;
  }
  if (id === "title" && here !== "title") {
    titlePlace.cameFrom(here);
    titlePlace.resumeFrom(currentPose());
  }
  // From the menu's close angle the camera pulls out quickly to the place's own view (and Back, from a place, comes
  // straight back to the menu, which pushes in to its close angle itself).
  place.view(ahead);
  const now = !!options.now || closeTo(ahead);
  headTo((out) => place.view(out), { fade: lessMotion.matches, now, quick: from === titlePlace });
  if (now) arrive();
}

function arrive() {
  if (!heading) return;
  here = heading;
  heading = null;
  delete root.dataset.moving;
  const place = places[here];
  root.setAttribute("aria-label", here === "title" ? "Marvel Champions" : place.label);
  showPanel(here);
  place.enter();
  // The keyboard (and a pad) starts on the place's first button, unless the place chose one.
  if (!place.panel.contains(document.activeElement))
    place.panel.querySelector<HTMLElement>("button:not([hidden])")?.focus({ preventScroll: true });
}

/**
 * The hero shelf, full size while the camera is at the bench or heading there (the menu's view of it included, and Back
 * from the bench to the menu, which comes back to that view), room size otherwise, in step with the camera's move.
 */
function sizeHeroShelf() {
  const to = heading ?? here;
  const full = to === "decks" || (to === "title" && menuShows() === "decks");
  fitShelf(full, heading ? travelled() : here === "title" ? menuMoved() : 1);
}

/** One step back towards the doorway: the place puts something away first if it has something out. */
export function back() {
  if (root.hidden || heading || play.outro) return;
  if (places[here].back()) return;
  if (here !== "title") void go("title");
}

// Keys are the room's while it is up: none reach the table's own (Enter for End Turn, Escape for its menu, Ctrl+Z) on
// the page underneath. Listening on the window in the capture phase runs before every one of those.
addEventListener(
  "keydown",
  (event) => {
    if (root.hidden) return;
    event.stopPropagation();
    if (waitingForPress()) {
      // Any key is "any button". The modifier keys alone, Tab (moving round the page), the F keys and the browser's
      // own shortcuts (Ctrl+R) are not, and still do what they do.
      if (["Shift", "Control", "Alt", "Meta", "Tab"].includes(event.key) || /^F\d+$/.test(event.key)) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      showMenu();
      return;
    }
    if (menuKey(event)) return;
    // A place's own keys (a mounted place's binder, say) come before Escape's step back.
    if (!heading && places[here].key?.(event)) return;
    if (event.key === "Escape") {
      event.preventDefault();
      back();
    }
  },
  { capture: true },
);
// Any button on a pad, at "press any button" (the table's controller then moves the focus and presses the menu's
// buttons, and its B comes here through `main.ts` as Back).
let padHeld = true;
function padPressed(): boolean {
  let any = false;
  for (const pad of navigator.getGamepads?.() ?? []) if (pad?.buttons.some((button) => button.pressed)) any = true;
  const fresh = any && !padHeld;
  padHeld = any;
  return fresh;
}
root.addEventListener("click", (event) => {
  if ((event.target as HTMLElement).closest(".room-back")) back();
});

let last = performance.now();
let looping = false;
function frame(now: number) {
  if (play.stopped) {
    looping = false;
    return;
  }
  // Never backwards: a frame's time can come before `last` when `last` was read from `performance.now()` (a headless
  // browser's frames run seconds behind it), and a negative step flung the boxes off the table.
  const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
  last = now;
  stepOutro(dt);
  if (play.stopped) {
    looping = false;
    return;
  }
  if (padPressed() && waitingForPress()) showMenu();
  const time = now / 1000;
  for (const place of allPlaces) {
    place.step(dt, time);
    place.away?.(place.id !== here && place.id !== heading);
  }
  // The hero shelf stands behind the table: the camera there would look past the lamp (`showLamp`).
  showLamp(here !== "decks" && heading !== "decks");
  // One place's view a frame, drawn and then drawn over by the real frame below (only the last draw is seen).
  const warm = here === "title" && !heading ? warmUp.shift() : undefined;
  // Both the menu's close angle and the place's own view, which choosing it pulls out to.
  if (warm)
    for (const close of [true, false]) {
      if (close) menuView(places[warm], ahead);
      else places[warm].view(ahead);
      camera.position.copy(ahead.pos);
      camera.lookAt(ahead.at);
      camera.fov = ahead.fov;
      camera.updateProjectionMatrix();
      renderFrame(ahead.blur);
    }
  const { blur, arrived } = stepCamera(dt, scene.fog as Fog);
  if (arrived) arrive();
  // The menu's cut: the picture soft and dim for a moment (the menu's words, over it, stay sharp).
  const veil = cutVeil();
  fade.style.opacity = String(Math.max(fadeAmount(), veil * CUT_DIM));
  const soft = veil > 0.01 ? `blur(${(veil * CUT_BLUR_PX).toFixed(1)}px)` : "";
  if (stage.style.filter !== soft) stage.style.filter = soft;
  // While the camera moves, the place it is leaving keeps its own softness (a box picked on the scenario shelf leaves
  // with the cabinet behind it still soft, never sharpening first).
  sizeHeroShelf();
  renderFrame(Math.max(blur, places[here].blur?.() ?? 0));
  requestAnimationFrame(frame);
}
const fade = root.querySelector<HTMLElement>(".room-fade")!;
const stage = root.querySelector<HTMLElement>(".shelf-stage")!;

let built: Promise<void> | null = null;
function buildShell() {
  buildRoom();
  furnishSettings();
  for (const place of [freePlay, decks, trophies]) place.furnish();
}

/** Where the room opens: `?room=`, else `?open=` (the boxes), else what `main.ts` asked for, else the doorway. */
function startingPlace(asked: PlaceId | undefined): PlaceId {
  const params = new URLSearchParams(location.search);
  const room = params.get("room");
  if (isPlace(room)) return room;
  if (params.has("open")) return "campaign";
  return asked ?? "title";
}

/**
 * Puts the room up over the table page, at the doorway's "press any button" (or `start`: New game starts at the
 * boxes). The first time with `?open=rhino` in the address, that box is already open. Resolves once the room is
 * drawn.
 */
export async function openShelf(over: ShelfHost, start?: PlaceId): Promise<void> {
  play.host = over;
  root.hidden = false;
  root.style.opacity = "1";
  // The keyboard starts in the room, not on the table underneath.
  root.focus({ preventScroll: true });
  offerSettings(over.settings?.() ?? []);
  void over.player?.().then(showPlayer, () => showPlayer(null));
  // The shelves seen from the doorway are printed from these: their loads start now, alongside the room's own build.
  prefetchImages([...campaignPictures(), ...scenarioShelfPictures(), ...shelfPictures()]);
  await (built ??= Promise.resolve().then(buildShell));
  resize();
  // Whatever place the room was left at (the boxes, after Play) lets go of the pointer and the keys.
  places[here].leave();
  resetCampaign();
  here = "title";
  heading = null;
  padHeld = true;
  const first = startingPlace(start);
  if (first === "title") {
    // The boxes on the table, the scenario shelf and the hero shelf behind it are all seen from the doorway: the room
    // stays behind the page's dark loading cover until they stand there, so none pops in after the title (Adam,
    // 2026-11-29: "the boxes on the shelf aren't there and then they suddenly appear 5 seconds after"). A slow
    // connection never holds the title past SHELVES_WAIT_MS; what isn't ready by then comes in as before. Until then
    // the room counts as on its way there (`data-moving`, which `go` clears on arrival).
    root.dataset.moving = "";
    await Promise.race([
      Promise.allSettled([boxesBuilt() ? null : campaignPlace.build(), decks.build()]),
      new Promise((done) => setTimeout(done, SHELVES_WAIT_MS)),
    ]);
  }
  // The doorway asks for a button press each time the room opens on it; New game, at the boxes, leaves the menu up.
  if (first === "title") resetTitle();
  await go(first, { force: true, now: true });
  // `?open=klaw` opens a box (and `&play` presses Play) once the camera stands at the boxes: Play's swing round to the
  // table starts from there.
  if (first === "campaign") openFromAddress();
  if (first === "title") {
    // Then each menu place is drawn once, unseen, so the menu's first cut to it doesn't stall.
    setTimeout(() => (warmUp = [...MENU]), 1000);
  }
  const { blur } = stepCamera(0, scene.fog as Fog);
  sizeHeroShelf();
  renderFrame(blur);
  play.stopped = false;
  last = performance.now();
  if (!looping) {
    looping = true;
    requestAnimationFrame(frame);
  }
}

/** A line read out in the room (and shown there a moment). */
export const sayInRoom = say;

/** Whether the room is up over the table. */
export const shelfShown = () => !root.hidden;
/** Whether the camera is on its way between places (for checks). */
export const roomMoving = moving;

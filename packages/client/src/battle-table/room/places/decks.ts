/**
 * Heroes & Decks: the bench on the left wall (room plan steps 0.6.0 and 0.9.0), with the hero shelf on it: a deck box
 * for every hero in the game (`hero-shelf.ts`), in one continuous run. The heroes the table can deal (`HEROES` in
 * `model.ts`, read here rather than named, so a hero task's new entry lights up) are lit; the rest stand among them,
 * faded. There is no menu beside it (Adam, 2026-11-26): the boxes are the choice. Over the shelf, a search box, the
 * sorts (release, A–Z, favourites first, last played first) and "Playable only"; the boxes move to their new places.
 *
 * Picking a box brings it off the shelf and up close, the rest of the shelf dimmed behind it, with a card beside it:
 * who, the deck they play (the starter deck, as it comes out of the box: no deck building here yet, Adam 2026-11-26),
 * Add to favourites (a gold sticker on the box), and for a hero the table deals, Play as: they become the
 * hero Campaign and Free Play deal (`battle-hero`) with their starter deck. Pointing at a box eases it out a little;
 * let go, it snaps straight back, as the table's cards do.
 *
 * Every choice is a real button (mouse, touch, the keyboard's arrows here, and the table's own controller, which moves
 * the focus and presses A and B in the room): a see-through button over each box, as the campaign shelf has.
 * `mountBench` fills the place once the room has loaded (`main.ts`).
 */
import * as THREE from "three";
import { HEROES, type HeroId } from "../../model.js";
import { STARTER, chooseDeck, chosenDeck } from "../../decks/chosen-deck.js";
import type { CoreAspect } from "@mc/content";
import { aspectIcon } from "../../decks/aspect-icon.js";
import {
  ASPECT_NAMES,
  BUILDER_HEROES,
  cardCount,
  legalityOf,
  starterDraft,
  type HeroChoice,
} from "../../decks/deck-model.js";
import { createDeckScreen, type DeckScreen } from "../../decks/deck-screen.js";
import { browserDeckStore, duplicateOf, type SavedDeck } from "../../decks/deck-store.js";
import { TABLE_ASPECTS } from "../../decks/table-pool.js";
import type { FinishedGame } from "../../record/game.js";
import { spatialPick, type FocusDirection } from "../../pad/spatial.js";
import { camera, setPose } from "../camera.js";
import { ROOM, pointer, raycaster, renderer, say } from "../room.js";
import { PULL, closeSpot, pullForward, sway } from "./close-up.js";
import { followHero } from "./free-play.js";
import { SHELF_RELEASES } from "./hero-catalogue.js";
import { CASE, SHELF_LOOK, buildBoxes, buildCase, type ShelfBox } from "./hero-shelf.js";
import { BOARD, SHELF_SORTS, orderHeroes, shelfFrame, shelfOf, spotOf, type ShelfSort } from "./hero-shelf-layout.js";
import { furniturePlace } from "./place.js";
import { sfx } from "../../sound.js";
import { HERO_SEAT, seatPoint, seatPose, unseatPoint } from "./seats.js";
import "./decks.css";

/** The bookcase, built tall enough for every hero, standing on the bench top. */
const frame = shelfFrame(-1.4);

/** The bench top: its middle, how long it runs along the wall (z) and how deep it is (x). The hero shelf stands on it. */
export const BENCH = { x: -ROOM.HALF_WIDTH + 1.7, z: CASE.z, top: frame.bottom, length: CASE.width + 0.9, depth: 3.1 };

/**
 * The hero shelf's size in the room. Drawn at the size where a box reads at the bench, it stands this much smaller while
 * the camera is anywhere else, so from the room a deck box is a deck box beside the radio and the scenario boxes (Adam,
 * 2026-12-02: "one deck is bigger than the radio"), and grows back to its full size as the camera comes to the bench,
 * so the bench looks just as it always has ("perfect when you're looking and picking your hero ... don't change that").
 * It grows and shrinks about the foot of the bookcase in the middle of the wall; the bench under it, along the wall.
 */
const SHELF_SCALE = 0.25;
const PIVOT = new THREE.Vector3(CASE.back, frame.bottom, CASE.z);
/** The size the shelf stands at now (`SHELF_SCALE` to 1), and what grows and shrinks with it. */
let shelfSize = SHELF_SCALE;
const shelves: THREE.Group[] = [];
let benchTop: THREE.Group | null = null;
const caseLights: { light: THREE.PointLight | THREE.SpotLight; intensity: number; distance: number }[] = [];

/** Stands the shelf (and the bench under it) at `size` of its full size. */
function sizeShelf(size: number) {
  shelfSize = size;
  for (const g of shelves) {
    g.scale.setScalar(size);
    g.position.copy(PIVOT).multiplyScalar(1 - size);
  }
  if (benchTop) {
    benchTop.scale.set(1, 1, size);
    benchTop.position.set(0, 0, PIVOT.z * (1 - size));
  }
  // The bookcase's own lights stand nearer as it shrinks: kept as bright on it.
  for (const { light, intensity, distance } of caseLights) {
    light.intensity = intensity * size ** light.decay;
    if (distance) light.distance = distance * size;
  }
}

/**
 * Full size while the camera is at the bench or on its way there, room size otherwise: the shelf grows and shrinks in
 * step with the camera's move (`progress`, 0 as it sets off to 1 on arrival), never on a timer of its own, so it doesn't
 * pop up huge while the camera is still across the room (Adam, 2026-12-02). A cut (the menu's) is a move done at once:
 * the shelf is its new size the moment the picture changes, under the cut's softness.
 */
let fullGoal = false;
let sizeFrom = SHELF_SCALE;
export function fitShelf(full: boolean, progress: number) {
  if (full !== fullGoal) {
    fullGoal = full;
    sizeFrom = shelfSize;
  }
  const goal = full ? 1 : SHELF_SCALE;
  const along = sizeFrom + (goal - sizeFrom) * Math.min(1, Math.max(0, progress));
  // Only ever towards the goal: a move that sets off with the goal unchanged (the bench from the menu's view of it)
  // starts again from 0 without shrinking back what already grew.
  const size = full ? Math.max(shelfSize, along) : Math.min(shelfSize, along);
  if (size !== shelfSize) sizeShelf(size);
  // For checks on the dev table: the shelf's size each frame, and the move it follows.
  if (import.meta.env.DEV) (window as unknown as { __shelfFit?: object }).__shelfFit = { size, full, progress };
}

/** A group for the shelf's things, drawn at full size and stood at the shelf's size now. */
function shelfGroup(parent: THREE.Group): THREE.Group {
  const g = new THREE.Group();
  parent.add(g);
  shelves.push(g);
  sizeShelf(shelfSize);
  return g;
}

/** How far down the shelf the bench has scrolled (room units), easing towards `scrollTo`; how far it can. */
let scroll = 0;
let scrollTo = 0;
let scrollRange = 0;

/** How much of the shelf the camera sees: half the screen's height at the shelf, and where it aims unscrolled. */
let halfSeen = 1;
let aimTop = 0;
/** How many boxes the search and the playable cut leave on the shelf. */
let shownCount = 0;

/** How much lower the shelf sits in the view than flush with its top, in the room's units (`view`). */
const HEADROOM = 0.45;

export const decks = furniturePlace({
  id: "decks",
  // Drawn backed onto the left wall, stood on the back wall behind the games table (`seats.ts`).
  seat: HERO_SEAT,
  backdrop: true,
  label: "Deck Building",
  promise: "a deck box for each hero, and the card binder to build decks with.",
  view(out, aspect) {
    // Square on to the shelf, near enough that it fills the screen's width (clear of the title in the top corner). A
    // shelf taller than the screen starts at its top, and the wheel scrolls down it (`scroll`, in the room's units).
    // Scrolling reaches down to the lowest shelf with a box on it.
    const { top } = frame;
    const bottom = shownCount ? frame.floors[shelfOf(frame, shownCount - 1)]! - BOARD : top - 3;
    // In the shelf's own coordinates (`seats.ts`): x runs out from the wall, so the room's z, less HERO_SEAT.z. The
    // camera never stands back past the far side of the games table: on a screen too narrow to fit the shelf from in
    // front of it, it looks wider instead.
    const at = CASE.back + CASE.depth;
    const nearestLamp = ROOM.TABLE_Z + ROOM.TABLE_DEPTH / 2 - HERO_SEAT.z;
    const across = 0.9;
    const upDown: [number, number] = [-0.92, 0.8];
    const half = (CASE.width + 0.8) / (2 * across);
    const usual = Math.tan((38 / 2) * (Math.PI / 180));
    const distance = Math.min(half / (usual * aspect), nearestLamp - at);
    const tanV = half / distance / aspect;
    const fov = (2 * Math.atan(tanV) * 180) / Math.PI;
    const seen = distance * tanV * (upDown[1] - upDown[0]);
    // HEADROOM: the shelf sits this much lower than its top at the view's top, as the scenario shelf does, so "Pick
    // your hero" over its top-left has room (Adam, 2026-11-28: "the title has more room to breathe").
    scrollRange = Math.max(0, top + 0.4 + HEADROOM - (bottom - 0.4) - seen);
    scroll = Math.min(scrollRange, Math.max(0, scroll));
    // The aim: the shelf's top at the top of the view, less how far down it has scrolled.
    halfSeen = distance * tanV;
    aimTop = top + 0.4 + HEADROOM - upDown[1] * halfSeen;
    const y = aimTop - scroll;
    // High enough to see the shelf over the games table's near edge (its back edge, the room's z = TABLE_Z -
    // TABLE_DEPTH / 2, its top at 0).
    const tableEdge = ROOM.TABLE_Z - ROOM.TABLE_DEPTH / 2 - HERO_SEAT.z;
    const lowest = Math.max(bottom + 0.2, y - distance * tanV);
    const overTable = (0.4 - lowest) / (at - tableEdge);
    const height = Math.max(y + 0.8, lowest + overTable * -distance);
    setPose(out, [at + distance, height, CASE.z], [at, y, CASE.z], fov, [distance + 4, distance + 40], 0);
    seatPose(out, HERO_SEAT);
  },
  furniture(group) {
    const wood = new THREE.MeshStandardMaterial({ color: 0x3a2818, roughness: 0.6 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x24160c, roughness: 0.7 });
    const baize = new THREE.MeshStandardMaterial({ color: 0x1f3b2a, roughness: 0.95 });
    const { x, z, top, length, depth } = BENCH;
    // The bench's top, mat and legs run along the wall with the shelf as it grows and shrinks (`sizeShelf`).
    const top3 = new THREE.Group();
    group.add(top3);
    benchTop = top3;
    const slab = new THREE.Mesh(new THREE.BoxGeometry(depth, 0.35, length), wood);
    slab.position.set(x, top - 0.175, z);
    slab.castShadow = slab.receiveShadow = true;
    // A green baize mat along the front, like a card player's desk.
    const mat = new THREE.Mesh(new THREE.BoxGeometry(depth - CASE.depth - 0.25, 0.04, length - 0.8), baize);
    mat.position.set(x + CASE.depth / 2 + 0.05, top + 0.02, z);
    mat.receiveShadow = true;
    top3.add(slab, mat);
    const legHeight = top - 0.35 - ROOM.FLOOR;
    for (const dz of [-1, 1])
      for (const dx of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.45, legHeight, 0.45), dark);
        leg.position.set(x + dx * (depth / 2 - 0.35), ROOM.FLOOR + legHeight / 2, z + dz * (length / 2 - 0.4));
        top3.add(leg);
      }
    // A low drawer front under the top.
    const drawer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.7, length - 1.4), dark);
    drawer.position.set(x + depth / 2 - 0.05, top - 0.75, z);
    top3.add(drawer);
    // The hero shelf: the bookcase now, its boxes once the bench is filled (`mountBench`).
    const shelf = shelfGroup(group);
    buildCase(shelf, frame);
    shelf.traverse((each) => {
      if (each instanceof THREE.PointLight || each instanceof THREE.SpotLight)
        caseLights.push({ light: each, intensity: each.intensity, distance: each.distance });
    });
    sizeShelf(shelfSize);
  },
});

// ── Who and what ──────────────────────────────────────────────────────────────────────────────────────────────────

interface BenchHero {
  readonly id: HeroId;
  readonly name: string;
  readonly card: HeroChoice;
}

/** The heroes the table can deal, each with their identity and starter deck from the builder's pool. */
function benchHeroes(): BenchHero[] {
  return HEROES.flatMap((hero) => {
    const card = BUILDER_HEROES.find((each) => each.starterDeckId === hero.starterDeckId);
    return card ? [{ id: hero.id, name: hero.name, card }] : [];
  });
}

/** The chosen hero (`battle-hero`, as the deal reads it), or the first. */
function chosenHero(heroes: readonly BenchHero[]): BenchHero {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("battle-hero");
  } catch {
    // A private window: the first hero.
  }
  return heroes.find((hero) => hero.id === saved) ?? heroes[0]!;
}

/** The identity card of the hero Campaign and Free Play deal now (`battle-hero`), for Campaign's table. */
export function chosenIdentity(): string {
  return chosenHero(benchHeroes()).card.identityCardId;
}

function rememberHero(hero: HeroId) {
  try {
    localStorage.setItem("battle-hero", hero);
  } catch {
    // The choice lasts while the page is open.
  }
}

// ── The bench's state ─────────────────────────────────────────────────────────────────────────────────────────────

let heroes: BenchHero[] = [];
let current: BenchHero | null = null;
/** The see-through buttons over the lit boxes, the deck card, the name tag, and the line at the bottom. */
let picks: HTMLElement | null = null;
let card: HTMLElement | null = null;
let tag: HTMLElement | null = null;
let hint: HTMLElement | null = null;
/** A soft shadow under "Pick your hero" and the sort bar, shown once the shelf scrolls (decks.css `.bench-fade`). */
let fade: HTMLElement | null = null;
let tools: HTMLElement | null = null;
/** Back to the shelf, top left while a box is up close: apart from its card, so it is plain to find. */
let backBar: HTMLElement | null = null;
let searchBox: HTMLInputElement | null = null;
/** The camera is here: the boxes answer the pointer. */
let active = false;
/** The box the pointer (or the focus) is on, by its index in `boxes`; -1 for none. */
let hovered = -1;

interface Box extends ShelfBox {
  /** The hero the table deals with it (none for a faded box). */
  readonly id: HeroId | null;
  /** The see-through button over it. */
  readonly button: HTMLButtonElement;
  /** Where it stands on the shelf now; it glides there. */
  readonly home: THREE.Vector3;
  /** Its place in the shelf's order; -1 while the search or the playable cut leaves it off. */
  place: number;
  /** How far out it stands (0 back on its shelf, 1 its card open), and how big (0 off the shelf, 1 on it). */
  out: number;
  size01: number;
  /** It was up close last frame: when it goes back, it is put straight back on its shelf. */
  wasUp: boolean;
  /** How far through its flight up close (0 on the shelf, 1 there). */
  fly: number;
  /** Seconds it has been up close, for its slow turn from side to side. */
  sway: number;
  /** Where it was when it began to come off the shelf (pointed at, it is already part way out). */
  readonly from: THREE.Vector3;
}
const boxes: Box[] = [];
/** The box whose card is open (or was last). */
let opened: Box | null = null;

const cardOpen = () => !!card && !card.hidden && !!opened;

// ── The order: the sort, the search, the playable cut, favourites and last played ─────────────────────────────────

/**
 * Campaign asking for a hero (its play flow's second step): the bench says who for, Play as carries on to the table,
 * and Back at the shelf goes back to the scenario shelf. Null when the bench was walked to from the menu.
 */
export interface HeroRequest {
  /** The scenario the hero is for ("Rhino"). */
  readonly forName: string;
  picked(id: HeroId): void;
  back(): void;
}
let request: HeroRequest | null = null;

/** Campaign's ask (or null to stop asking). */
export function askForHero(ask: HeroRequest | null) {
  request = ask;
  showAsk();
}

/**
 * The place's title, which says what to do while Campaign is asking (Adam, 2026-11-27: "make the title Pick your
 * hero"): "Pick your hero", the scenario over it; otherwise "Heroes & Decks".
 */
let heading: HTMLElement | null = null;
let eyebrow: HTMLElement | null = null;
function showAsk() {
  if (heading) heading.textContent = request ? "Pick your hero" : "Deck Building";
  if (eyebrow) eyebrow.textContent = request ? `Campaign · ${request.forName}` : "Marvel Champions";
  // No "Pick a hero" over the shelf: players know (Adam, 2026-12-01). Only Campaign's question and an empty search say
  // anything here.
  if (hint) hint.textContent = shownCount ? "" : "No heroes match";
}

const PREFS = "mc-hero-shelf";
let sort: ShelfSort = "release";
let playableOnly = false;
let search = "";
const favourites = new Set<string>();
let lastPlayed = new Map<string, number>();
let lit = new Set<string>();
let games: (() => Promise<readonly FinishedGame[] | null>) | null = null;

function loadPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(PREFS) ?? "null") as {
      sort?: unknown;
      playableOnly?: unknown;
      favourites?: unknown;
    } | null;
    if (SHELF_SORTS.some((each) => each.id === saved?.sort)) sort = saved!.sort as ShelfSort;
    playableOnly = saved?.playableOnly === true;
    if (Array.isArray(saved?.favourites))
      for (const code of saved.favourites) if (typeof code === "string") favourites.add(code);
  } catch {
    // Nothing saved, or a private window: release order, every hero.
  }
}

function savePrefs() {
  try {
    localStorage.setItem(PREFS, JSON.stringify({ sort, playableOnly, favourites: [...favourites] }));
  } catch {
    // It lasts while the page is open.
  }
}

/** When each hero was last played, from the record (this browser's, or the test site's). */
async function readPlayed() {
  let finished: readonly FinishedGame[] | null = null;
  try {
    finished = (await games?.()) ?? null;
  } catch {
    return;
  }
  if (!finished) return;
  const byName = new Map(heroes.map((hero) => [hero.name, hero.card.identityCardId]));
  const played = new Map<string, number>();
  for (const game of finished) {
    const code = game.facts?.heroId ?? byName.get(game.hero);
    if (code && game.endedAt > (played.get(code) ?? -1)) played.set(code, game.endedAt);
  }
  const changed = played.size !== lastPlayed.size || [...played].some(([code, at]) => lastPlayed.get(code) !== at);
  lastPlayed = played;
  if (changed && sort === "played") arrange();
}

/** Puts every box in its place for the order now; `jump` stands them there at once (the first time). */
function arrange(jump = false) {
  const order = orderHeroes({ sort, search, playableOnly, lit, favourites, lastPlayed });
  shownCount = order.length;
  const places = new Map(order.map((hero, i) => [hero.code, i]));
  for (const box of boxes) {
    box.place = places.get(box.hero.code) ?? -1;
    if (box.place >= 0) spotOf(frame, box.place, shownCount, CASE.back, box.home);
    box.button.hidden = box.place < 0;
    box.star.visible = favourites.has(box.hero.code);
    if (jump) {
      box.mesh.position.copy(box.home);
      box.size01 = box.place >= 0 ? 1 : 0;
      box.mesh.visible = box.place >= 0;
    }
  }
  // The buttons in the shelf's order, so Tab walks it as the eye reads it.
  const byCode = new Map(boxes.map((box) => [box.hero.code, box]));
  picks?.append(...order.map((hero) => byCode.get(hero.code)!.button));
  if (opened && opened.place < 0) closeCard(false);
  hovered = -1;
  if (!jump) scrollTo = 0;
  showAsk();
  for (const button of tools?.querySelectorAll<HTMLElement>("[data-sort]") ?? [])
    button.setAttribute("aria-pressed", String(button.dataset.sort === sort));
  tools?.querySelector("[data-bench='playable']")?.setAttribute("aria-pressed", String(playableOnly));
}

function toggleFavourite(box: Box) {
  const { code, name } = box.hero;
  if (favourites.has(code)) favourites.delete(code);
  else favourites.add(code);
  savePrefs();
  say(favourites.has(code) ? `${name} is a favourite.` : `${name} is no longer a favourite.`);
  if (sort === "favourites") arrange();
  box.star.visible = favourites.has(code);
}

/** The bar over the shelf: find a hero, the sorts, and the playable cut. */
function makeTools(): HTMLElement {
  const bar = el("div", "bench-tools");
  bar.setAttribute("role", "toolbar");
  bar.setAttribute("aria-label", "Sort and find heroes");
  const input = el("input", "bench-search");
  searchBox = input;
  input.type = "search";
  input.placeholder = "Find a hero";
  input.setAttribute("aria-label", "Find a hero");
  input.dataset.bench = "search";
  input.oninput = () => {
    search = input.value;
    arrange();
  };
  const sorts = el("div", "bench-sorts");
  sorts.setAttribute("role", "group");
  sorts.setAttribute("aria-label", "Sort");
  sorts.append(el("span", "bench-label", "Sort"));
  for (const each of SHELF_SORTS) {
    const button = el("button", "bench-chip", each.label);
    button.type = "button";
    button.dataset.sort = each.id;
    button.dataset.bench = `sort:${each.id}`;
    button.onclick = () => {
      sort = each.id;
      savePrefs();
      arrange();
    };
    sorts.append(button);
  }
  const playable = el("button", "bench-chip bench-toggle", "Playable only");
  playable.type = "button";
  playable.dataset.bench = "playable";
  playable.onclick = () => {
    playableOnly = !playableOnly;
    savePrefs();
    arrange();
  };
  bar.append(input, sorts, playable);
  return bar;
}

// ── The deck boxes ────────────────────────────────────────────────────────────────────────────────────────────────

async function standBoxes(group: THREE.Group) {
  const byCard = new Map(heroes.map((hero) => [hero.card.identityCardId, hero.id]));
  for (const box of await buildBoxes(group, SHELF_LOOK, lit)) {
    const index = boxes.length;
    const id = byCard.get(box.hero.code) ?? null;
    const button = el("button", "bench-hero", box.hero.name);
    button.type = "button";
    button.dataset.bench = id ? `hero:${id}` : `shelf:${box.hero.code}`;
    button.dataset.box = String(index);
    if (!id) button.setAttribute("aria-label", `${box.hero.name}, not on the table yet`);
    button.onclick = () => pick(boxes[index]!);
    button.onfocus = () => {
      hovered = index;
      // The arrows (or the pad) stepping onto a box off the screen bring it into view; the window coming back to the
      // front gives the same button the focus again, and that alone moves nothing.
      const box = boxes[index]!;
      if (box !== revealed && !quietFocus) reveal(box);
      revealed = box;
    };
    button.onblur = () => {
      if (hovered === index) hovered = -1;
    };
    boxes.push({
      ...box,
      id,
      button,
      home: new THREE.Vector3(),
      place: -1,
      out: 0,
      size01: 0,
      wasUp: false,
      fly: 0,
      sway: 0,
      from: new THREE.Vector3(),
    });
  }
}

/** The box last brought into view; set while the bench gives a box the focus without scrolling to it. */
let revealed: Box | null = null;
let quietFocus = false;

/** Scrolls the shelf so the box is in view, below the bar over it. */
function reveal(box: Box) {
  const high = box.home.y + box.size.tall / 2 + 0.25;
  const low = box.home.y - box.size.tall / 2 - 0.25;
  let want = scrollTo;
  if (high > aimTop - want + halfSeen * 0.72) want = aimTop + halfSeen * 0.72 - high;
  if (low < aimTop - want - halfSeen * 0.95) want = aimTop - halfSeen * 0.95 - low;
  scrollTo = Math.min(scrollRange, Math.max(0, want));
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = ""): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function markChosen() {
  for (const box of boxes) if (box.id) box.button.setAttribute("aria-pressed", String(box.id === current?.id));
}

const heroButton = (id: HeroId | undefined) => boxes.find((box) => box.id && box.id === id)?.button ?? null;

/** A box picked: it comes off the shelf and up close, its card beside it. Nothing is chosen until Play as. */
function pick(box: Box) {
  if (box !== opened) deckSearch = "";
  renaming = deleting = null;
  // The shelf's prints are small (`SHELF_PRINT`): up close it wears full-size ones.
  box.sharpen();
  opened = box;
  hovered = -1;
  paint();
}

// ── Up close ──────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The card beside a box up close: who, the deck they play (the starter deck, out of the box: no deck building at the
 * bench yet, Adam 2026-11-26), Play as for a hero the table deals, and Add to favourites under it.
 */
function paint(focusKey?: string) {
  if (!card || !opened) return;
  const box = opened;
  const { hero } = box;
  const bench = box.id ? (heroes.find((each) => each.id === box.id) ?? null) : null;

  const head = el("div", "bench-card-head");
  const words = el("div", "bench-card-words");
  words.append(el("h3", "bench-title", hero.name));
  if (hero.alterEgo !== hero.name) words.append(el("p", "bench-who", hero.alterEgo));
  head.append(words);
  // Favourite: a plain secondary button under Play (Adam, 2026-11-27: a star in the corner read as a close button).
  const on = favourites.has(hero.code);
  const star = el("button", "btn btn-secondary bench-fav", on ? "★ In your favourites" : "☆ Add to favourites");
  star.type = "button";
  star.dataset.bench = "favourite";
  star.setAttribute("aria-pressed", String(on));
  star.setAttribute("aria-label", "Favourite");
  star.onclick = () => {
    toggleFavourite(box);
    paint("favourite");
  };

  const parts: HTMLElement[] = [head];
  // One deck panel for Deck Building and Campaign (Adam, 2026-12-01: "a unified menu"): Campaign picks a deck
  // from the same list and carries on with Continue, or edits it first; no Play as.
  card.classList.toggle("bench-manage", !!bench);
  if (bench) {
    parts.push(...manageDecks(bench));
  } else {
    const release = SHELF_RELEASES.find((each) => each.id === hero.release)?.name;
    parts.push(el("p", "bench-line", `Not on the table yet${release ? `: from ${release}` : ""}.`));
    if (request) parts.push(star);
  }
  card.replaceChildren(...parts);
  card.hidden = false;
  // The boxes behind are out of reach while one is up close: a pad's D-pad stays on the card.
  if (picks) picks.inert = true;
  if (backBar) backBar.hidden = false;
  if (hint) hint.hidden = true;
  focusWanted = focusKey ?? (bench ? (request ? "continue" : "deck:new") : request ? "favourite" : "");
  // The card and Back wait until the box has landed, rather than riding along with it off the shelf (Adam, 2026-11-28).
  showCard(box.fly >= 1);
  if (bench) {
    const idle = (globalThis as { requestIdleCallback?: (run: () => void, o?: { timeout: number }) => void })
      .requestIdleCallback;
    const ahead = () => {
      ensureBuilder();
      builder?.warm(bench.card.identityCardId);
    };
    if (idle) idle(ahead, { timeout: 1500 });
    else setTimeout(ahead, 400);
  }
}

/** The bench button to focus once the card shows. */
let focusWanted = "";
/** The card and Back shown (the box has landed) or still waiting for it; shown, the wanted button takes the focus. */
function showCard(on: boolean) {
  const waiting = !on;
  card?.classList.toggle("bench-waiting", waiting);
  backBar?.classList.toggle("bench-waiting", waiting);
  if (waiting || !card || !focusWanted) return;
  card.querySelector<HTMLElement>(`[data-bench="${CSS.escape(focusWanted)}"]`)?.focus({ preventScroll: true });
  focusWanted = "";
}

/** Play as confirmed: the hero (with the deck chosen for them) for Campaign and Free Play; the box goes back. */
function chooseHero(hero: BenchHero) {
  current = hero;
  rememberHero(hero.id);
  followHero(hero.id);
  markChosen();
  const deck = chosenDeck(hero.id);
  const name = deck === STARTER ? "their starter deck" : (store.get(deck)?.name ?? "their starter deck");
  say(`${hero.name} chosen: Campaign and Free Play deal them with ${name}.`);
  closeCard();
}

// ── Their decks, and the builder ──────────────────────────────────────────────────────────────────────────────────

const store = browserDeckStore();
/** The deck builder, laid over the room while a deck is open (`decks/deck-screen.ts`), made the first time. */
let builder: DeckScreen | null = null;
/** The hero whose deck is open in the builder, to come back to. */
let building: BenchHero | null = null;

/** A hero's decks, the most recently saved first. */
const decksOf = (hero: BenchHero): SavedDeck[] =>
  store.list().filter((deck) => deck.identityCardId === hero.card.identityCardId);

/** Campaign: the deck picked in the list for each hero (table hero id to deck id or STARTER), before Continue. */
const pickedDecks = new Map<string, string>();
function pickedDeck(hero: BenchHero): string {
  const kept = pickedDecks.get(hero.id) ?? chosenDeck(hero.id);
  return kept !== STARTER && store.get(kept)?.identityCardId === hero.card.identityCardId ? kept : STARTER;
}
/** A row pressed: Campaign picks that deck; Deck Building opens it. */
function rowAction(hero: BenchHero, key: string): () => void {
  return () => {
    if (!request) return openDeck(hero, key);
    pickedDecks.set(hero.id, key);
    paint(`deck:${key}`);
  };
}

/** How the saved decks are listed: last edited first (the default), by name, or in the player's own order. */
type DeckOrder = "recent" | "name" | "custom";
let deckOrder: DeckOrder = "recent";
/** The saved deck whose "⋯" menu is open, if any. */
let menuFor: string | null = null;

/** The player's own order of each hero's decks (Custom), deck ids first to last, and the sort, kept in this browser. */
const ORDER_KEY = "mc-table-deck-order-v1";
function loadOrder(): Record<string, string[]> {
  try {
    const saved = JSON.parse(localStorage.getItem(ORDER_KEY) ?? "null") as { sort?: unknown; heroes?: unknown } | null;
    if (saved?.sort === "recent" || saved?.sort === "name" || saved?.sort === "custom") deckOrder = saved.sort;
    if (saved?.heroes && typeof saved.heroes === "object") return saved.heroes as Record<string, string[]>;
  } catch {
    // Nothing kept yet, or a private window.
  }
  return {};
}
const customOrder = loadOrder();
function saveOrder() {
  try {
    localStorage.setItem(ORDER_KEY, JSON.stringify({ sort: deckOrder, heroes: customOrder }));
  } catch {
    // It lasts while the page is open.
  }
}

/** The decks in the order chosen: Custom keeps the player's order, a deck it doesn't know yet at the top. */
function ordered(hero: BenchHero, decks: readonly SavedDeck[]): SavedDeck[] {
  const recent = [...decks].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (deckOrder === "name") return [...decks].sort((a, b) => a.name.localeCompare(b.name));
  if (deckOrder === "recent") return recent;
  const mine = customOrder[hero.card.identityCardId] ?? [];
  return recent
    .map((deck, i) => ({ deck, i, at: mine.indexOf(deck.id) }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map(({ deck }) => deck);
}
/** The words in "Find a deck", while a hero has enough decks to need it. */
let deckSearch = "";
/** The saved deck being renamed, or asked about before it is deleted, if any. */
let renaming: string | null = null;
let deleting: string | null = null;
/** "Find a deck" shows once a hero has this many saved decks. */
const SEARCH_FROM = 6;

/** "Edited just now", "Edited 5 min ago", "Edited 2 h ago", "Edited yesterday", "Edited 3 Dec". */
export function editedLine(updatedAt: string, now = Date.now()): string {
  const at = Date.parse(updatedAt);
  if (Number.isNaN(at)) return "";
  const minutes = Math.round((now - at) / 60_000);
  if (minutes < 1) return "Edited just now";
  if (minutes < 60) return `Edited ${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `Edited ${hours} h ago`;
  if (hours < 48) return "Edited yesterday";
  return `Edited ${new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}`;
}

/** An aspect's mark on its coloured circle (the builder's aspect choice uses the same). */
function aspectMark(aspect: CoreAspect | undefined): HTMLElement {
  const mark = el("span", "bench-aspect");
  mark.dataset.aspect = aspect ?? "basic";
  if (aspect) mark.append(aspectIcon(aspect));
  return mark;
}

/**
 * The hero's decks, to manage (Adam, 2026-12-01; one list, 2026-12-02: "simplifying it a bit"): one Decks list with
 * "+ New deck" always at its top as a dotted row, then the starter deck everyone has (it can't be edited), then every
 * deck made for them, each with its aspect's mark, how many cards, when it was last edited, and a "⋯" menu (Edit,
 * Rename, Duplicate, Delete). The list scrolls inside the panel, so 2 decks or 50 read the same way. In Campaign,
 * Continue is the panel's one main button.
 */
function manageDecks(hero: BenchHero): HTMLElement[] {
  const fresh = el("button", "bench-new-row");
  fresh.type = "button";
  fresh.dataset.bench = "deck:new";
  fresh.append(el("span", "bench-new-plus", "＋"), el("span", "bench-deck-name", "New deck"));
  fresh.setAttribute("aria-label", "New deck");
  fresh.onclick = () => openDeck(hero, "new");

  const starter = starterDraft(hero.card.identityCardId);
  const starterRow = deckRow({
    key: STARTER,
    name: `${hero.name} ${ASPECT_NAMES[hero.card.starterAspect]}`,
    aspect: hero.card.starterAspect,
    line: `${ASPECT_NAMES[hero.card.starterAspect]} · ${cardCount(starter)} cards · as printed`,
    tag: "Can't be edited",
    open: rowAction(hero, STARTER),
    view: () => openDeck(hero, STARTER),
  });

  const saved = decksOf(hero);
  const head = el("div", "bench-decks-bar");
  head.append(el("h4", "bench-decks-head", `Decks · ${saved.length + 1}`));
  if (saved.length > 1) {
    const order = el("div", "bench-decks-order");
    order.setAttribute("role", "group");
    order.setAttribute("aria-label", "Order");
    for (const [id, label] of [
      ["recent", "Recent"],
      ["name", "A–Z"],
      ["custom", "Custom"],
    ] as const) {
      const button = el("button", "bench-chip", label);
      button.type = "button";
      button.dataset.bench = `order:${id}`;
      button.setAttribute("aria-pressed", String(deckOrder === id));
      button.onclick = () => {
        deckOrder = id;
        menuFor = null;
        saveOrder();
        paint(`order:${id}`);
      };
      order.append(button);
    }
    head.append(order);
  }

  const parts: HTMLElement[] = [head];
  const mine = el("div", "bench-decks-mine");
  if (saved.length >= SEARCH_FROM) {
    const find = el("input", "bench-search bench-deck-search");
    find.type = "search";
    find.placeholder = "Find a deck";
    find.setAttribute("aria-label", "Find a deck");
    find.dataset.bench = "deck-search";
    find.value = deckSearch;
    find.oninput = () => {
      deckSearch = find.value;
      fillList(mine, hero, saved);
    };
    parts.push(find);
  }
  const list = el("div", "bench-decks");
  list.setAttribute("role", "group");
  list.setAttribute("aria-label", "Decks");
  fillList(mine, hero, saved);
  list.append(fresh, starterRow, mine);
  parts.push(list);
  if (request) parts.push(campaignActions(hero));
  return parts;
}

/** Campaign's foot of the panel: Continue to the table with the deck picked (editing is in each deck's "⋯"). */
function campaignActions(hero: BenchHero): HTMLElement {
  const picked = pickedDeck(hero);
  const bar = el("div", "bench-pick-actions");
  const go = el("button", "btn btn-primary bench-continue", "Continue");
  go.type = "button";
  go.dataset.bench = "continue";
  go.onclick = () => {
    chooseDeck(hero.id, picked);
    pickedDecks.delete(hero.id);
    chooseHero(hero);
    request?.picked(hero.id);
  };
  bar.append(go);
  return bar;
}

function fillList(list: HTMLElement, hero: BenchHero, saved: readonly SavedDeck[]) {
  const words = deckSearch.trim().toLowerCase();
  const shown = ordered(hero, saved).filter((deck) => !words || deck.name.toLowerCase().includes(words));
  if (!saved.length) {
    list.replaceChildren();
    return;
  }
  if (!shown.length) {
    list.replaceChildren(el("p", "bench-decks-empty", "No deck by that name."));
    return;
  }
  // Dragging a deck by its grip puts it where it is dropped, and the list in Custom order (Adam, 2026-12-01). Not
  // while "Find a deck" hides some of them.
  const canDrag = shown.length > 1 && !words;
  list.replaceChildren(
    ...shown.map((deck) => {
      const legal = legalityOf(deck).legal;
      const aspect = deck.aspects[0];
      const line = [
        deck.aspects.map((each) => ASPECT_NAMES[each]).join(" · ") || "Basic",
        `${cardCount(deck)} cards`,
        editedLine(deck.updatedAt),
      ]
        .filter(Boolean)
        .join(" · ");
      return deckRow({
        key: deck.id,
        name: deck.name,
        aspect,
        line,
        tag: null,
        warn: legal ? null : "Not legal yet",
        open: rowAction(hero, deck.id),
        edit: () => openDeck(hero, deck.id),
        deck,
        drag: canDrag ? { list, hero } : undefined,
      });
    }),
  );
}

/** A grip that drags its row up or down the list; dropped, the order is kept and the list shows Custom. */
function dragGrip(row: HTMLElement, deck: SavedDeck, list: HTMLElement, hero: BenchHero): HTMLElement {
  const grip = el("span", "bench-grip", "⋮⋮");
  grip.setAttribute("aria-hidden", "true");
  grip.title = "Drag to reorder";
  grip.onpointerdown = (down: PointerEvent) => {
    if (down.button !== 0) return;
    down.preventDefault();
    grip.setPointerCapture(down.pointerId);
    row.classList.add("bench-dragging");
    menuFor = null;
    const grabbed = down.clientY - row.getBoundingClientRect().top;
    const move = (event: PointerEvent) => {
      const y = event.clientY;
      const before = [...list.querySelectorAll<HTMLElement>(".bench-deck-row")]
        .filter((each) => each !== row)
        .find((each) => {
          const box = each.getBoundingClientRect();
          return y < box.top + box.height / 2;
        });
      if (before) {
        if (row.nextElementSibling !== before) list.insertBefore(row, before);
      } else if (list.lastElementChild !== row) list.append(row);
      // The row rides under the pointer, offset from the place it now holds in the list.
      row.style.transform = "";
      const top = row.getBoundingClientRect().top;
      row.style.transform = `translateY(${y - grabbed - top}px)`;
    };
    const up = () => {
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", up);
      grip.removeEventListener("pointercancel", up);
      row.style.transform = "";
      row.classList.remove("bench-dragging");
      const ids = [...list.querySelectorAll<HTMLElement>(".bench-deck-row")].map((each) => each.dataset.deck ?? "");
      customOrder[hero.card.identityCardId] = ids.filter(Boolean);
      deckOrder = "custom";
      saveOrder();
      paint(`deck:${deck.id}`);
    };
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", up);
    grip.addEventListener("pointercancel", up);
  };
  return grip;
}

interface RowSpec {
  readonly key: string;
  readonly name: string;
  readonly aspect: CoreAspect | undefined;
  readonly line: string;
  readonly tag: string | null;
  /** A word of warning after the line ("Not legal yet"). */
  readonly warn?: string | null;
  open(): void;
  /** The "⋯" menu's Edit (a saved deck) or View (the starter deck): opens it in the builder. */
  readonly edit?: () => void;
  readonly view?: () => void;
  /** A saved deck: it can be renamed, duplicated and deleted. */
  readonly deck?: SavedDeck;
  /** The list it sits in, when its decks can be dragged into an order. */
  readonly drag?: { readonly list: HTMLElement; readonly hero: BenchHero } | undefined;
}

/**
 * One deck: the row opens it; a saved deck has a "⋯" menu with Rename, Duplicate and Delete (Adam, 2026-12-01), the
 * rename and the delete asked in the row itself, and a grip to drag it into the player's own order.
 */
function deckRow(spec: RowSpec): HTMLElement {
  const row = el("div", "bench-deck-row");
  row.dataset.aspect = spec.aspect ?? "basic";
  const { deck } = spec;
  if (deck) row.dataset.deck = deck.id;
  if (deck && renaming === deck.id) {
    const input = el("input", "bench-rename");
    input.value = deck.name;
    input.maxLength = 40;
    input.setAttribute("aria-label", "Deck name");
    input.dataset.bench = "rename";
    input.dataset.deck = deck.id;
    const save = el("button", "btn btn-primary bench-row-btn", "Save");
    save.type = "button";
    save.dataset.bench = "rename:save";
    save.onclick = () => finishRename(input.value);
    const cancel = el("button", "btn btn-ghost bench-row-btn", "Cancel");
    cancel.type = "button";
    cancel.onclick = () => finishRename(null);
    row.append(aspectMark(spec.aspect), input, save, cancel);
    queueMicrotask(() => {
      input.focus({ preventScroll: true });
      input.select();
    });
    return row;
  }
  if (deck && deleting === deck.id) {
    row.classList.add("bench-deck-asking");
    const words = el("span", "bench-deck-words");
    words.append(
      el("span", "bench-deck-name", `Delete “${deck.name}”?`),
      el("span", "bench-deck-sub", "It can't be undone."),
    );
    const yes = el("button", "btn btn-secondary bench-row-btn bench-danger", "Delete");
    yes.type = "button";
    yes.dataset.bench = "delete:yes";
    yes.onclick = () => {
      store.remove(deck.id);
      say(`${deck.name} deleted.`);
      deleting = null;
      paint("deck:new");
    };
    const no = el("button", "btn btn-ghost bench-row-btn", "Keep");
    no.type = "button";
    no.dataset.bench = "delete:no";
    no.onclick = () => {
      deleting = null;
      paint(`deck:${deck.id}`);
    };
    row.append(aspectMark(spec.aspect), words, yes, no);
    queueMicrotask(() => no.focus({ preventScroll: true }));
    return row;
  }
  const open = el("button", "bench-deck");
  open.type = "button";
  open.dataset.bench = `deck:${spec.key}`;
  const words = el("span", "bench-deck-words");
  const sub = el("span", "bench-deck-sub", spec.line);
  if (spec.warn) sub.append(" · ", el("span", "bench-deck-warn", spec.warn));
  words.append(el("span", "bench-deck-name", spec.name), sub);
  open.append(aspectMark(spec.aspect), words);
  if (spec.tag) open.append(el("span", "bench-deck-tag", spec.tag));
  open.onclick = spec.open;
  if (request && opened?.id) {
    const bench = heroes.find((each) => each.id === opened!.id);
    if (bench && pickedDeck(bench) === spec.key) {
      row.classList.add("bench-deck-picked");
      open.setAttribute("aria-pressed", "true");
    } else open.setAttribute("aria-pressed", "false");
  }
  row.append(open);
  if (spec.view) {
    const key = spec.key;
    const view = spec.view;
    const more = el("button", "btn btn-ghost bench-row-btn bench-more", "⋯");
    more.type = "button";
    more.dataset.bench = `more:${key}`;
    more.setAttribute("aria-label", `More for ${spec.name}`);
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", String(menuFor === key));
    more.onclick = (event) => {
      event.stopPropagation();
      menuFor = menuFor === key ? null : key;
      renaming = deleting = null;
      paint(menuFor ? `menu:view:${key}` : `more:${key}`);
    };
    row.append(more);
    if (menuFor === key) row.append(rowMenu(key, spec.name, [{ key: "view", label: "View", act: view }]));
  }
  if (deck) {
    if (spec.drag) row.prepend(dragGrip(row, deck, spec.drag.list, spec.drag.hero));
    const more = el("button", "btn btn-ghost bench-row-btn bench-more", "⋯");
    more.type = "button";
    more.dataset.bench = `more:${deck.id}`;
    more.setAttribute("aria-label", `More for ${deck.name}`);
    more.setAttribute("aria-haspopup", "menu");
    more.setAttribute("aria-expanded", String(menuFor === deck.id));
    more.onclick = (event) => {
      event.stopPropagation();
      menuFor = menuFor === deck.id ? null : deck.id;
      renaming = deleting = null;
      paint(menuFor ? `menu:${spec.edit ? "edit" : "rename"}:${deck.id}` : `more:${deck.id}`);
    };
    row.append(more);
    if (menuFor === deck.id) row.append(deckMenu(deck, spec.edit));
  }
  return row;
}

interface MenuItem {
  readonly key: string;
  readonly label: string;
  act(): void;
  readonly danger?: boolean;
}

/** The "⋯" menu of a saved deck: Edit, Rename, Duplicate, Delete (Adam, 2026-12-02: "just have edit in the dots"). */
function deckMenu(deck: SavedDeck, edit?: () => void): HTMLElement {
  return rowMenu(deck.id, deck.name, [
    ...(edit ? [{ key: "edit", label: "Edit", act: edit }] : []),
    {
      key: "rename",
      label: "Rename",
      act: () => {
        renaming = deck.id;
        deleting = null;
        paint();
      },
    },
    { key: "duplicate", label: "Duplicate", act: () => duplicateDeck(deck) },
    {
      key: "delete",
      label: "Delete",
      act: () => {
        deleting = deck.id;
        renaming = null;
        paint();
      },
      danger: true,
    },
  ]);
}

/** A row's "⋯" menu. Escape or a click anywhere else closes it. */
function rowMenu(id: string, name: string, items: readonly MenuItem[]): HTMLElement {
  const menu = el("div", "bench-menu");
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", name);
  for (const each of items) {
    const button = el("button", `bench-menu-item${each.danger ? " bench-menu-danger" : ""}`, each.label);
    button.type = "button";
    button.setAttribute("role", "menuitem");
    button.dataset.bench = `menu:${each.key}:${id}`;
    button.onclick = (event) => {
      event.stopPropagation();
      menuFor = null;
      each.act();
    };
    menu.append(button);
  }
  menu.onkeydown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      menuFor = null;
      paint(`more:${id}`);
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      event.stopPropagation();
      const items = [...menu.querySelectorAll<HTMLElement>(".bench-menu-item")];
      const i = items.indexOf(document.activeElement as HTMLElement);
      items[(i + (event.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
    }
  };
  // Laid over everything, under its "⋯" (above it when the window would cut it off), so the list's own scrolling
  // never clips it.
  requestAnimationFrame(() => {
    const more = menu.parentElement?.querySelector<HTMLElement>(".bench-more");
    if (!more) return;
    const at = more.getBoundingClientRect();
    const tall = menu.offsetHeight;
    const below = at.bottom + 6 + tall <= innerHeight - 8;
    menu.style.top = `${below ? at.bottom + 6 : Math.max(8, at.top - 6 - tall)}px`;
    menu.style.left = `${Math.max(8, at.right - menu.offsetWidth)}px`;
    menu.style.visibility = "visible";
  });
  setTimeout(() =>
    document.addEventListener(
      "pointerdown",
      (event) => {
        if (menuFor !== id || menu.contains(event.target as Node)) return;
        menuFor = null;
        paint();
      },
      { once: true, capture: true },
    ),
  );
  return menu;
}

/** A copy of a saved deck under a free name; in Custom order it goes just under the deck it came from. */
function duplicateDeck(deck: SavedDeck) {
  const copy = duplicateOf(
    deck,
    `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    new Date().toISOString(),
    store.list().map((each) => each.name),
  );
  if (!store.put(copy)) {
    say("Couldn't save the copy: this browser's storage is full or switched off.");
    paint(`more:${deck.id}`);
    return;
  }
  const mine = customOrder[deck.identityCardId];
  if (mine) {
    const at = mine.indexOf(deck.id);
    mine.splice(at < 0 ? 0 : at + 1, 0, copy.id);
    saveOrder();
  }
  say(`Saved a copy as ${copy.name}.`);
  paint(`deck:${copy.id}`);
}

/** The rename typed (null: put back as it was). An empty name keeps the old one. */
function finishRename(name: string | null) {
  const id = renaming;
  renaming = null;
  const deck = id ? store.get(id) : undefined;
  const typed = name?.trim();
  if (deck && typed && typed !== deck.name) {
    store.put({ ...deck, name: typed, updatedAt: new Date().toISOString() });
    say(`Renamed to ${typed}.`);
  }
  paint(id ? `deck:${id}` : undefined);
}

/** Opens a deck (or a new one) in the builder, over the room; Back there comes back to the hero's card. */
function openDeck(hero: BenchHero, deck: string) {
  ensureBuilder();
  building = hero;
  builder!.open(hero.card.identityCardId, deck);
}

/**
 * The builder, made the first time it is wanted, or ahead of time once a deck panel is up and the page is idle, so
 * the first New deck doesn't wait for it to be built (Adam, 2026-12-01: "a bit of a stutter between it loading").
 */
function ensureBuilder() {
  if (!builder) {
    const host = el("div");
    document.body.append(host);
    builder = createDeckScreen(host, {
      mode: "room",
      heroes: heroes.map((each) => each.card.identityCardId),
      aspects: TABLE_ASPECTS,
      store,
      backLabel: `‹ ${heading?.textContent ?? "Deck Building"}`,
      picking: () => request !== null,
      onExit: (savedId) => {
        const was = building;
        building = null;
        if (!active || !was) return;
        if (request && savedId) pickedDecks.set(was.id, savedId);
        // Back at the hero's card, its list fresh (a deck saved, duplicated or deleted), the focus on that deck.
        paint();
      },
    });
  }
}

/** Puts the card away and the box back on its shelf; the focus goes back to the box. */
function closeCard(refocus = true) {
  if (!card) return;
  renaming = deleting = menuFor = null;
  card.hidden = true;
  if (picks) picks.inert = false;
  if (backBar) backBar.hidden = true;
  if (hint) hint.hidden = false;
  if (refocus && opened && !opened.button.hidden) opened.button.focus({ preventScroll: true });
}

/** Where a box up close stands, and the veil that dims the shelf behind it. */
const closeAt = new THREE.Vector3();
const eye = new THREE.Vector3();
let veil: THREE.Mesh | null = null;

// ── The pointer ───────────────────────────────────────────────────────────────────────────────────────────────────

function boxAt(x: number, y: number): number {
  pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
  // Only what is drawn answers: a hidden part (a favourite's sticker on a box that isn't one) is no blind spot.
  const hit = raycaster
    .intersectObjects(
      boxes.filter((box) => box.place >= 0).map((box) => box.mesh),
      true,
    )
    .find((each) => each.object.visible && typeof each.object.userData.box === "number");
  return hit ? (hit.object.userData.box as number) : -1;
}

const busy = () => !active;

renderer.domElement.addEventListener("pointermove", (event) => {
  if (busy()) return;
  if (cardOpen()) {
    hovered = -1;
    renderer.domElement.style.cursor = "default";
    return;
  }
  hovered = boxAt(event.clientX, event.clientY);
  renderer.domElement.style.cursor = hovered >= 0 ? "pointer" : "default";
});
renderer.domElement.addEventListener("pointerleave", () => {
  if (active) hovered = -1;
});
renderer.domElement.addEventListener("click", (event) => {
  if (busy()) return;
  const box = boxes[boxAt(event.clientX, event.clientY)];
  // A box up close: a click anywhere off it is a step back, never another box picked from the shelf behind.
  if (cardOpen()) {
    if (box !== opened) closeCard();
  } else if (box) pick(box);
});

renderer.domElement.addEventListener(
  "wheel",
  (event) => {
    if (busy()) return;
    event.preventDefault();
    scrollTo = Math.min(scrollRange, Math.max(0, scrollTo + event.deltaY * 0.012));
  },
  { passive: false },
);

// ── Each frame: the boxes, the buttons over them, the name tag and the card ───────────────────────────────────────

const corner = new THREE.Vector3();
/** The box's outline on the screen, in pixels. */
function screenRect(box: Box) {
  let left = Infinity;
  let right = -Infinity;
  let top = Infinity;
  let bottom = -Infinity;
  const { deep, tall, across } = box.size;
  for (const x of [-deep / 2, deep / 2])
    for (const y of [-tall / 2, tall / 2])
      for (const z of [-across / 2, across / 2]) {
        seatPoint(corner.set(x, y, z).add(box.mesh.position), HERO_SEAT).project(camera);
        const px = ((corner.x + 1) / 2) * innerWidth;
        const py = ((1 - corner.y) / 2) * innerHeight;
        left = Math.min(left, px);
        right = Math.max(right, px);
        top = Math.min(top, py);
        bottom = Math.max(bottom, py);
      }
  return { left, right, top, bottom };
}

function placePicks() {
  for (const box of boxes) {
    if (box.place < 0) continue;
    const { button } = box;
    const r = screenRect(box);
    button.style.left = `${r.left}px`;
    button.style.top = `${r.top}px`;
    button.style.width = `${Math.max(1, r.right - r.left)}px`;
    button.style.height = `${Math.max(1, r.bottom - r.top)}px`;
  }
}

let tagText = "";
function placeTag() {
  if (!tag) return;
  const box = boxes[hovered];
  if (!active || !box || box.place < 0 || (cardOpen() && box === opened)) {
    tag.hidden = true;
    return;
  }
  // The box's front already says who it is (Adam, 2026-11-28: no "Iron Man · Tony Stark" over Iron Man's box), so a
  // box the table plays gets no tag; one it doesn't says only that.
  if (box.id) {
    tag.hidden = true;
    return;
  }
  const text = "Not on the table yet";
  if (text !== tagText || tag.hidden) {
    tag.textContent = tagText = text;
    tag.hidden = false;
  }
  const r = screenRect(box);
  // Scrolled out of view: no tag pinned to the edge for it.
  if (r.bottom < 0 || r.top > innerHeight) {
    tag.hidden = true;
    return;
  }
  const half = tag.offsetWidth / 2 + 8;
  tag.style.left = `${Math.min(innerWidth - half, Math.max(half, (r.left + r.right) / 2))}px`;
  tag.style.top = `${Math.max(tag.offsetHeight + 8, r.top - 8)}px`;
}

/** The card beside the box up close: to its right, or under it where there is no room. Narrow: decks.css pins it. */
/**
 * How far left of the middle a box up close stands: managing decks, the box and its panel together sit in the
 * middle of the screen (Adam, 2026-12-01: "the center column of the screen ... floating a little bit to the left").
 * The box's middle goes left by half the panel and the gap, so the pair's middle is the screen's.
 */
function pairLeft(): number | undefined {
  if (!card?.classList.contains("bench-manage") || innerWidth <= 600) return undefined;
  const panel = card.offsetWidth || Math.min(640, innerWidth - 32);
  return Math.min(0.42, (pairGap() + panel) / innerWidth);
}

/** The space between the box up close and its panel: wider for deck management (Adam, 2026-12-01: "more space"). */
const pairGap = () => (card?.classList.contains("bench-manage") ? 72 : 32);

function placeCard() {
  if (!card || !cardOpen() || innerWidth <= 600) return;
  const box = opened;
  if (!box) return;
  const r = screenRect(box);
  // Managing decks: as tall as the box beside it, so the two read as one even pair (Adam, 2026-12-01: "the height of
  // the box ... rather than this off to the left and this kind of center but small").
  if (card.classList.contains("bench-manage")) {
    // Campaign's Edit / Continue take a row of their own: the panel grows by it, so the list keeps its room.
    const extra = request ? 150 : 0;
    const tall = Math.max(420, Math.min(innerHeight - 88, r.bottom - r.top + extra));
    const want = `${Math.round(tall)}px`;
    if (card.style.height !== want) card.style.height = want;
  } else if (card.style.height) card.style.height = "";
  const width = card.offsetWidth;
  const height = card.offsetHeight;
  const gap = pairGap();
  const right = r.right + gap + width <= innerWidth - 16;
  const left = right
    ? r.right + gap
    : Math.min(innerWidth - width - 16, Math.max(16, (r.left + r.right) / 2 - width / 2));
  const top = right ? (r.top + r.bottom) / 2 - height / 2 : r.bottom + 14;
  const cardTop = Math.min(innerHeight - height - 16, Math.max(72, top));
  card.style.left = `${left}px`;
  card.style.top = `${cardTop}px`;
  // Back bottom left, where the shelf's own Back stands, on both shelves (Adam, 2026-11-29: "it should go back to each
  // shelf, feels weird that we move it centrally").
  if (backBar) {
    backBar.style.left = "24px";
    backBar.style.top = `${innerHeight - backBar.offsetHeight - 22}px`;
  }
}

// ── Keys ──────────────────────────────────────────────────────────────────────────────────────────────────────────

const ARROWS: Record<string, FocusDirection> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

/** The arrows move between the deck card's buttons while it is open, and between the heroes' boxes while it isn't. */
function key(event: KeyboardEvent): boolean {
  // The builder over the room has the keys while it is open.
  if (builder?.isOpen()) return builder.key(event);
  // Renaming a deck: Enter keeps the name, Escape puts it back; the rest is typing.
  const target = event.target as HTMLElement | null;
  if (target instanceof HTMLInputElement && target.dataset.bench === "rename") {
    if (event.key === "Enter") finishRename(target.value);
    else if (event.key === "Escape") finishRename(null);
    else return true;
    event.preventDefault();
    return true;
  }
  if (target instanceof HTMLInputElement && target.dataset.bench === "deck-search") {
    if (event.key === "Escape" && target.value) {
      target.value = deckSearch = "";
      target.dispatchEvent(new Event("input"));
      event.preventDefault();
      return true;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp" && event.key !== "Escape") return true;
  }
  // In the search box: typing is its own; Escape empties it first; Down or Enter goes to the first hero found.
  if (searchBox && event.target === searchBox) {
    if (event.key === "Escape" && searchBox.value) {
      searchBox.value = search = "";
      arrange();
    } else if (event.key === "ArrowDown" || event.key === "Enter") {
      boxes.find((box) => box.place === 0)?.button.focus({ preventScroll: true });
    } else return false;
    event.preventDefault();
    return true;
  }
  const direction = ARROWS[event.key];
  const areas = cardOpen() ? [backBar, card] : [tools, picks];
  if (!direction || !areas.every(Boolean)) return false;
  // Where the boxes are now, not where the last frame left them (a slow frame can still be to come).
  placePicks();
  const buttons = areas
    .flatMap((area) => [...area!.querySelectorAll<HTMLElement>("button, input")])
    .filter((button) => !button.hidden && button.getClientRects().length > 0);
  const active = document.activeElement as HTMLElement | null;
  event.preventDefault();
  if (!active || !buttons.includes(active)) {
    (cardOpen() ? buttons[0] : (picks?.querySelector<HTMLElement>("button:not([hidden])") ?? buttons[0]))?.focus({
      preventScroll: true,
    });
    return true;
  }
  const rect = (node: HTMLElement) => {
    const r = node.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  };
  const others = buttons.filter((button) => button !== active).map((button) => ({ key: button, rect: rect(button) }));
  (spatialPick(others, rect(active), direction) ?? spatialPick(others, rect(active), direction, true))?.focus({
    preventScroll: true,
  });
  return true;
}

// ── Mounting ──────────────────────────────────────────────────────────────────────────────────────────────────────

/** Fills the bench (`main.ts`, once the room has loaded); `source` is the record, for "Last played". */
export function mountBench(source?: { games(): Promise<readonly FinishedGame[] | null> }) {
  games = source ? () => source.games() : null;
  decks.mount({
    line: "Pick a hero, build a deck",
    async build(group, panel) {
      heroes = benchHeroes();
      current = chosenHero(heroes);
      lit = new Set(heroes.map((hero) => hero.card.identityCardId));
      loadPrefs();
      panel.classList.add("bench");
      tools = makeTools();
      picks = el("div", "bench-picks");
      picks.setAttribute("role", "group");
      picks.setAttribute("aria-label", "Heroes");
      card = el("section", "bench-card");
      card.setAttribute("aria-label", "Decks");
      // The deck panel's buttons click like the deck builder's (Adam, 2026-12-01).
      card.addEventListener(
        "click",
        (event) => {
          const button = (event.target as HTMLElement | null)?.closest?.("button");
          if (button && !button.disabled) sfx.play("select");
        },
        { capture: true },
      );
      card.hidden = true;
      tag = el("p", "bench-tag");
      tag.hidden = true;
      hint = el("p", "bench-hint", "");
      const head = panel.closest(".room-panel")?.querySelector(".room-place-head");
      heading = head?.querySelector<HTMLElement>("h2") ?? null;
      eyebrow = head?.querySelector<HTMLElement>(".eyebrow") ?? null;
      showAsk();
      backBar = el("div", "bench-back-bar");
      backBar.hidden = true;
      const back = el("button", "btn btn-secondary bench-back", "Back to the shelf");
      back.type = "button";
      back.dataset.bench = "back";
      back.onclick = () => closeCard();
      backBar.append(back);
      fade = el("div", "bench-fade");
      fade.setAttribute("aria-hidden", "true");
      panel.append(fade, tools, picks, card, tag, hint, backBar);
      await document.fonts.load("900 34px 'Public Sans'");
      const shelf = shelfGroup(group);
      await standBoxes(shelf);
      veil = new THREE.Mesh(
        new THREE.PlaneGeometry(80, 60),
        new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthWrite: false }),
      );
      veil.rotation.y = Math.PI / 2;
      veil.position.set(CASE.back + CASE.depth + 1.6, 0, CASE.z);
      veil.visible = false;
      shelf.add(veil);
      arrange(true);
      markChosen();
      void readPlayed();
    },
    enter() {
      active = true;
      placePicks();
      void readPlayed();
      // A deck saved or deleted elsewhere (Free Play's slot only chooses) and the hero chosen since: drawn fresh.
      if (!heroes.length) return;
      current = chosenHero(heroes);
      markChosen();
      if (cardOpen()) paint();
      else {
        // No scrolling to it: the shelf opens at its top. (In a window not in front, the focus event itself only
        // comes once the window is, so the box is marked as shown here rather than by the event.)
        const id = current.id;
        revealed = boxes.find((box) => box.id === id) ?? null;
        quietFocus = true;
        heroButton(id)?.focus({ preventScroll: true });
        quietFocus = false;
        // Focused for the arrows to start from, not pointed at: it stays on its shelf.
        hovered = -1;
      }
    },
    leave() {
      active = false;
      hovered = -1;
      renderer.domElement.style.cursor = "default";
      if (tag) tag.hidden = true;
    },
    back() {
      if (builder?.isOpen()) return builder.back();
      if (cardOpen()) {
        closeCard();
        return true;
      }
      if (!request) return false;
      request.back();
      return true;
    },
    key,
    step(dt) {
      scroll += (scrollTo - scroll) * Math.min(1, dt * 10);
      // At the shelf's top nothing changes; scrolled down, the shadow under the header eases in so it stays readable.
      if (fade) {
        const shade = Math.min(1, scroll / 0.6).toFixed(2);
        if (fade.style.opacity !== shade) fade.style.opacity = shade;
      }
      const glide = Math.min(1, dt * 8);
      for (const [i, box] of boxes.entries()) {
        // The open card's box stands right out; the one pointed at comes out a little. A box the search leaves off
        // shrinks away; the rest glide to their places.
        const up = box === opened && cardOpen();
        const target = up ? 0 : i === hovered ? 0.4 : 0;
        // The board's way with a card under the pointer (`table.ts`, the hand's lean): a box eases out while pointed
        // at, and snaps straight back the moment it is let go.
        box.out = target > box.out ? box.out + (target - box.out) * Math.min(1, dt * 12) : target;
        box.size01 += ((box.place >= 0 ? 1 : 0) - box.size01) * Math.min(1, dt * 10);
        box.mesh.visible = box.size01 > 0.02;
        box.mesh.scale.setScalar(Math.max(0.001, box.size01));
        if (up) {
          unseatPoint(closeSpot(box.size, closeAt, pairLeft()), HERO_SEAT);
          // Off the shelf the way a scenario box comes (`pullForward`): from wherever it is, towards you, then across
          // to its place, square to you; no swoop over the top, no spin.
          if (box.fly === 0) box.from.copy(box.mesh.position);
          box.fly = Math.min(1, box.fly + dt / PULL);
          unseatPoint(eye.copy(camera.position), HERO_SEAT);
          pullForward(box.mesh.position, box.from, closeAt, eye, box.fly);
          box.mesh.rotation.set(0, 0, 0);
          box.mesh.scale.setScalar(1);
          // Once there, it turns slowly from side to side, so it reads as a box in the hand; its card shows.
          if (box.fly >= 1) {
            box.sway += dt;
            sway(box.mesh, box.sway);
            if (card?.classList.contains("bench-waiting")) showCard(true);
          }
          box.wasUp = true;
        } else if (box.wasUp) {
          // Let go: straight back on its shelf.
          box.mesh.position.copy(box.home);
          box.mesh.rotation.set(0, 0, 0);
          box.mesh.scale.setScalar(1);
          box.fly = 0;
          box.sway = 0;
          box.wasUp = false;
        } else if (box.place >= 0) {
          // A box on its way to a new place comes forward off the shelf first, clear of the boards and the others.
          const at = box.mesh.position;
          const away = Math.min(1, Math.hypot(box.home.y - at.y, box.home.z - at.z));
          const x = box.home.x + box.out * 0.8 + away * 1.4;
          at.set(
            away < 0.01 ? x : at.x + (x - at.x) * glide,
            at.y + (box.home.y - at.y) * glide,
            at.z + (box.home.z - at.z) * glide,
          );
        }
      }
      // The shelf dims behind a box up close (easing in; gone at once when it goes back).
      if (veil) {
        const goal = cardOpen() ? 0.62 : 0;
        const material = veil.material as THREE.MeshBasicMaterial;
        material.opacity =
          goal > material.opacity ? material.opacity + (goal - material.opacity) * Math.min(1, dt * 8) : 0;
        veil.visible = material.opacity > 0.01;
      }
      if (!active) return;
      placePicks();
      placeTag();
      placeCard();
    },
  });
}

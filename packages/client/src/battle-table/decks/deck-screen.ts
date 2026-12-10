/**
 * The deck builder's screen (`battle/decks.html`; room plan step 0.9.0, "Deck building"): the heroes' deck boxes, the
 * deck choice (starter, a saved deck, or new), then the builder with the binder on the left, the deck tray on the
 * right and the engine's verdict along the bottom. Everything it shows comes from `deck-model.ts`; this file only draws
 * it and turns mouse, touch, keyboard and controller input into the model's calls.
 *
 * One input path: every control is a real `<button>` answering `click` (a press and a release on the same control, so
 * the end of a swipe never presses anything), and the keyboard and the pad move the focus and press the same buttons.
 *
 *   Mouse / touch  click a pool card or row: add a copy · a row's copies picker: set the count · click a deck line: take
 *                  one out · 🔍: the card full size
 *   Keyboard       arrows move · Enter adds · Delete / Backspace / - takes out · [ ] kind · Page Up / Down cost ·
 *                  V cards / list · F full size · Q / E more deck / more cards · Ctrl+Z undo
 *   Controller     D-pad moves · A adds · X takes out · LB / RB kind · LT / RT cost · View cards / list ·
 *                  L3 / R3 more deck / more cards · Y full size · B back
 *   Mouse          drag the line between the deck and the card pool to share the screen
 *
 * It lives in two places. On its own page (`decks-page.ts`, `battle/decks.html`) it offers the released card pool,
 * for checking, with its own heroes view and its own controller loop. Laid over the room at the bench
 * (`room/places/decks.ts`, `mode: "room"`) it offers only what the 3D table has been checked with, opens straight
 * into the builder, and Back hands back to the bench; there the room has the keys (it passes them in through `key`)
 * and the table's own controller moves the focus and presses A and B, so this screen's reader takes only X, Y, LB and
 * RB, and B while one of its own dialogs is open (the table's controller leaves dialogs it doesn't know alone).
 *
 * Its cards carry `data-deck-card`, not the table's `data-card`, so the table's controller never takes them for cards
 * on the mat. `?hero=<identity id>&deck=starter|new|<saved id>` opens the page's builder straight away, for checks.
 */
import "./decks.css";
import type { AnyCard, CoreAspect } from "@mc/content";
import { createPadReader, DEFAULT_PAD_SETTINGS } from "../pad/input.js";
import type { PadLayer } from "../pad/buttons.js";
import { GAMEPAD_BUTTON } from "../pad/buttons.js";
import { spatialPick, type FocusDirection } from "../pad/spatial.js";
import { icon } from "../icons.js";
import { sfx } from "../sound.js";
import { aspectIcon } from "./aspect-icon.js";
import rooftop from "../inherited/art/tabletop/rooftop.webp?url";
import { cardArtUrl, PLAYER_BACK_URL } from "./card-art.js";
import {
  ASPECT_NAMES,
  DECK_KINDS,
  KIND_NAMES,
  NO_FILTER,
  costOf,
  resourcesOf,
  traitsOf,
  type BinderCard,
  poolPage,
  deckSplit,
  heroBand,
  BUILDER_ASPECTS,
  BUILDER_HEROES,
  COST_BUCKETS,
  deckChart,
  DECK_MAX_CARDS,
  DECK_MIN_CARDS,
  addCopy,
  cardById,
  cardCount,
  chooseAspect,
  copiesLeft,
  heroOf,
  legalityOf,
  ownCardsDraft,
  quantityOf,
  removeCopy,
  sameDeck,
  starterDraft,
  trayGroups,
  canRemove,
  isOwnCard,
  type CostBucket,
  type DeckKind,
  type PoolFilter,
  type Draft,
} from "./deck-model.js";
import { browserDeckStore, duplicateOf, freeName, type DeckStore, type SavedDeck } from "./deck-store.js";

export interface DeckScreenOptions {
  /** On its own page, or laid over the room at the bench. */
  readonly mode: "page" | "room";
  /** The heroes it offers, by identity card id (all the pool's when absent). */
  readonly heroes?: readonly string[];
  /** The aspects a deck may choose here (all the pool's when absent). */
  readonly aspects?: readonly CoreAspect[];
  /** Where saved decks are kept (this browser's storage when absent). */
  readonly store?: DeckStore;
  /** The builder's Back button's words ("‹ Heroes" on the page). */
  readonly backLabel?: string;
  /** In the room: the builder has been left (Back, or the deck deleted), with the deck it last saved, if any. */
  readonly onExit?: (savedId: string | null) => void;
  /**
   * In the room: true while a deck is being picked for a game (Campaign's deck choice). Save then reads "Save and
   * continue" and hands back to the deck choice with the deck saved (Adam, 2026-12-02); Deck Building keeps Save.
   */
  readonly picking?: () => boolean;
}

export interface DeckScreen {
  /** Opens the builder for a hero (identity card id): their starter deck, just their own cards, or a saved deck. */
  open(identityCardId: string, deck: "starter" | "new" | string): void;
  /** A key, when the room has the keys: true if it was used. */
  key(event: KeyboardEvent): boolean;
  /** Back (Escape, B) from outside: true if something was put away or the builder is being left. */
  back(): boolean;
  /** Whether the builder is open. */
  isOpen(): boolean;
  /** Decodes the pictures a new deck for this hero first shows, ahead of time, so it opens without a hitch. */
  warm(identityCardId: string): void;
}

const TEMPLATE = `
<section class="decks-heroes" id="view-heroes" aria-labelledby="heroes-title">
  <header class="decks-head">
    <h1 id="heroes-title">Deck Building</h1>
  </header>
  <div class="hero-boxes" id="hero-boxes"></div>
  <section class="deck-choice" id="deck-choice" aria-labelledby="deck-choice-title" hidden>
    <h2 id="deck-choice-title"></h2>
    <div class="deck-choice-list" id="deck-choice-list"></div>
  </section>
</section>

<section class="decks-builder" id="view-builder" aria-label="Deck builder" hidden>
  <header class="builder-bar">
    <button type="button" class="btn btn-ghost" id="builder-back" title="Back to the heroes (Esc)">
      ‹ Heroes
    </button>
    <label class="deck-name">
      <span class="visually-hidden">Deck name</span>
      <input id="deck-name" type="text" maxlength="40" autocomplete="off" spellcheck="false" />
    </label>
    <button type="button" class="aspect-badge" id="deck-aspect" title="The deck's aspect: change it"></button>
    <span class="builder-notice" id="builder-notice" role="status" aria-live="polite"></span>
    <!-- Back on the left, going on (Save) at the far right (Adam, 2026-12-01). -->
    <div class="builder-actions">
      <button type="button" class="btn btn-ghost" id="deck-undo" title="Undo the last change (Ctrl+Z)" disabled>
        ↶ Undo
      </button>
      <button type="button" class="btn btn-ghost" id="deck-delete">Delete</button>
      <button type="button" class="btn btn-secondary" id="deck-duplicate">Duplicate</button>
      <button type="button" class="btn btn-primary" id="deck-save">Save</button>
    </div>
  </header>

  <div class="builder-body" id="builder-body" data-split="even">
    <aside class="preview" id="preview" aria-label="The card pointed at" aria-live="polite">
      <div class="preview-card"><img id="preview-img" alt="" /></div>
      <h2 class="preview-name" id="preview-name"></h2>
      <p class="preview-count" id="preview-count"></p>
      <section class="deck-curve" id="deck-curve" aria-label="Deck analysis"></section>
    </aside>

    <aside class="tray" id="tray" aria-label="Your deck">
      <div class="tray-head">
        <h2>Your deck</h2>
        <p class="tray-total" id="tray-total"></p>
        <button type="button" class="deck-hide-hero" id="deck-hide-hero" data-focus="deck-hide-hero"></button>
        <div class="deck-views" role="group" aria-label="How the deck is sorted">
          <button type="button" class="deck-view" id="deck-sort-cost" data-focus="deck-sort:cost">Cost</button>
          <button type="button" class="deck-view" id="deck-sort-name" data-focus="deck-sort:name">A–Z</button>
        </div>
        <div class="deck-views" role="group" aria-label="How the deck is laid out">
          <button type="button" class="deck-view" id="deck-view-all" data-focus="deck-view:all">All</button>
          <button type="button" class="deck-view" id="deck-view-type" data-focus="deck-view:type">By type</button>
        </div>
      </div>
      <div class="split-bar" id="split-bar" aria-hidden="true">
        <i class="split-hero"></i><i class="split-yours"></i><i class="split-range"></i>
      </div>
      <div class="tray-panel" id="tray-deck">
        <div class="tray-scroll">
          <div class="tray-groups" id="tray-groups"></div>
        </div>
      </div>
    </aside>

    <div
      class="col-resize"
      id="col-resize"
      role="separator"
      aria-orientation="vertical"
      aria-valuemin="20"
      aria-valuemax="80"
      tabindex="0"
      aria-label="The line between your deck and the card pool: drag it, or press the left and right arrows"
      title="Drag to share the screen (double-click: half and half)"
    ><i></i></div>

    <section class="binder" id="binder" aria-labelledby="binder-title">
      <h2 class="binder-title" id="binder-title">Card pool</h2>
      <div class="pool-filters" id="pool-filters"></div>
      <div class="pool-bar">
        <div class="view-toggle" role="group" aria-label="Show the cards as">
          <button type="button" id="view-cards" data-focus="view:cards" title="Cards (V)">Cards</button>
          <button type="button" id="view-list" data-focus="view:list" title="List (V)">List</button>
        </div>
        <p class="pool-count" id="pool-count" role="status"></p>
        <button type="button" class="btn btn-ghost pool-clear" id="pool-clear">Clear filters</button>
      </div>
      <div class="binder-cards" id="binder-cards" role="list"></div>
    </section>
  </div>

  <footer class="builder-foot">
    <div class="legality" id="legality" role="status" aria-live="polite"></div>
    <div class="layout-guide" id="layout-guide" role="group" aria-label="Screen layout"></div>
  </footer>
</section>

<aside class="card-panel" id="card-panel" aria-hidden="true" hidden>
  <img id="card-panel-img" alt="" />
</aside>

<dialog class="zoom" id="zoom" aria-labelledby="zoom-name">
  <img id="zoom-img" alt="" />
  <div class="zoom-side">
    <h2 id="zoom-name"></h2>
    <p id="zoom-count"></p>
    <div class="zoom-actions">
      <button type="button" class="btn btn-primary" id="zoom-add">Add a copy</button>
      <button type="button" class="btn btn-secondary" id="zoom-remove">Take one out</button>
      <button type="button" class="btn btn-ghost" id="zoom-close">Close</button>
    </div>
  </div>
</dialog>

<dialog class="aspect-dialog" id="aspect-dialog" aria-labelledby="aspect-dialog-title">
  <!-- Choose your aspect is the whole of it: no Back (it read as back to the heroes) and no Cancel, just a round X
       in the corner, and a press outside closes it too (Adam, 2026-12-01). -->
  <button type="button" class="dialog-x" id="aspect-close" aria-label="Close" title="Close (Esc)">✕</button>
  <h2 id="aspect-dialog-title">Choose your aspect</h2>
  <div class="aspect-tiles" id="aspect-tiles"></div>
</dialog>

<dialog class="confirm" id="confirm" aria-labelledby="confirm-text">
  <div class="confirm-fan" id="confirm-fan" aria-hidden="true"></div>
  <p id="confirm-text"></p>
  <p class="confirm-more" id="confirm-more"></p>
  <div class="confirm-actions">
    <button type="button" class="btn btn-primary" id="confirm-yes"></button>
    <button type="button" class="btn btn-secondary" id="confirm-no">Cancel</button>
  </div>
</dialog>
`;

/** Builds the deck builder into `host` (which becomes the screen's root) and wires it up. */
export function createDeckScreen(host: HTMLElement, options: DeckScreenOptions): DeckScreen {
  host.classList.add("decks");
  host.dataset.view = "heroes";
  host.dataset.mode = options.mode;
  // The night-city rooftop under the table's own mat, blurred behind the builder's panels (Adam, 2026-12-01).
  host.style.setProperty("--backdrop", `url("${rooftop}")`);
  host.innerHTML = TEMPLATE;
  const store = options.store ?? browserDeckStore();
  const inRoom = options.mode === "room";
  const touchScreen = matchMedia("(pointer: coarse)").matches;
  const offeredHeroes = BUILDER_HEROES.filter(
    (hero) => !options.heroes || options.heroes.includes(hero.identityCardId),
  );
  const offeredAspects = BUILDER_ASPECTS.filter((aspect) => !options.aspects || options.aspects.includes(aspect));

  const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
    const el = host.querySelector(`#${id}`);
    if (!el) throw new Error(`#${id} missing from the deck screen`);
    return el as T;
  };

  function h<K extends keyof HTMLElementTagNameMap>(
    tag: K,
    props: Record<string, string | boolean | undefined> = {},
    ...children: (Node | string | null | undefined)[]
  ): HTMLElementTagNameMap[K] {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue;
      if (key === "class") el.className = String(value);
      else if (key === "text") el.textContent = String(value);
      else el.setAttribute(key, value === true ? "" : value);
    }
    for (const child of children) if (child !== null && child !== undefined) el.append(child);
    return el;
  }

  // ── State ─────────────────────────────────────────────────────────────────────────────────────────────────────────

  interface BuilderState {
    draft: Draft;
    /** The deck as last saved (or as opened), to tell whether there are changes to keep. */
    base: Draft;
    /** The saved deck being edited, or null for one not saved yet. */
    savedId: string | null;
    savedName: string;
    /** What the pool shows. */
    filter: PoolFilter;
    /** The pool as big cards to browse, or a list to scan. */
    view: "cards" | "list";
    /** The decks before each change, newest last, for Undo. */
    undo: Draft[];
    /** The starter deck: looked at, not changed (Adam, 2026-12-01); Save is Exit, and Duplicate makes a copy to edit. */
    readOnly: boolean;
  }

  let chosenHero: string | null = null;
  let builder: BuilderState | null = null;

  // ── The layout: how the screen is shared between the deck (left) and the cards to add (right) ─────────────────────
  // Adam, 2026-12-01: the deck must be clearly visible, but a player browsing the pool should be able to give it the
  // room; and the parts not in focus (the hero's own cards, the cost chart) fold away. Kept per browser.

  type Split = "deck" | "even" | "cards";
  const SPLITS: readonly Split[] = ["deck", "even", "cards"];
  const SPLIT_NAMES: Readonly<Record<Split, string>> = {
    deck: "Deck big",
    even: "Half and half",
    cards: "Card pool big",
  };
  /** The deck's share of the room the deck and the card pool split between them, for each of the guide's layouts. */
  const SPLIT_SHARE: Readonly<Record<Split, number>> = { deck: 0.68, even: 0.5, cards: 0.3 };
  const MIN_SHARE = 0.2;
  const MAX_SHARE = 0.8;
  const LAYOUT_KEY = "mc-table.decks.layout";
  type DeckView = "all" | "type";
  type DeckSort = "cost" | "name";
  interface Layout {
    /** The deck's share, dragged to any point between MIN_SHARE and MAX_SHARE or set by the guide. */
    share: number;
    /** The deck laid out as every card at once, the hero's own among them, or the player's cards by type. */
    deckView: DeckView;
    /** The All view without the hero's own cards. */
    hideHero: boolean;
    /** The deck's cards in cost order (then name), or A to Z. */
    deckSort: DeckSort;
  }
  const clampShare = (share: number): number => Math.min(MAX_SHARE, Math.max(MIN_SHARE, share));
  const layout: Layout = (() => {
    const fallback: Layout = { share: SPLIT_SHARE.even, deckView: "all", hideHero: false, deckSort: "cost" };
    try {
      const kept = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null") as
        | (Partial<Layout> & { split?: Split })
        | null;
      if (!kept) return fallback;
      const share =
        typeof kept.share === "number" && Number.isFinite(kept.share)
          ? clampShare(kept.share)
          : (SPLIT_SHARE[kept.split ?? "even"] ?? SPLIT_SHARE.even);
      return {
        share,
        deckView: kept.deckView === "type" ? "type" : "all",
        hideHero: kept.hideHero === true,
        deckSort: kept.deckSort === "name" ? "name" : "cost",
      };
    } catch {
      return fallback;
    }
  })();
  function keepLayout(): void {
    try {
      localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
    } catch {
      // Private window or storage off: the layout lasts for this visit only.
    }
  }

  /** The guide's layout the share sits on, if it sits on one (a drag can leave it between them). */
  const splitOf = (share: number): Split | null =>
    SPLITS.find((split) => Math.abs(SPLIT_SHARE[split] - share) < 0.015) ?? null;

  /** Steps to the guide's next layout: -1 gives the deck more room, +1 the card pool. */
  function stepSplit(step: -1 | 1): void {
    const shares = SPLITS.map((split) => SPLIT_SHARE[split]);
    const next =
      step < 0
        ? shares.filter((n) => n > layout.share + 0.015).sort((a, b) => a - b)[0]
        : shares.filter((n) => n < layout.share - 0.015).sort((a, b) => b - a)[0];
    if (next !== undefined) setShare(next);
  }

  function setShare(share: number, keepIt = true): void {
    if (!builder) return;
    layout.share = clampShare(share);
    applyShare();
    if (keepIt) {
      keepLayout();
      renderLayoutGuide();
    }
  }

  function applyShare(): void {
    const body = $("builder-body");
    body.style.setProperty("--deck-fr", `${layout.share}fr`);
    body.style.setProperty("--pool-fr", `${1 - layout.share}fr`);
    body.dataset.split = splitOf(layout.share) ?? "custom";
    const handle = $("col-resize");
    handle.setAttribute("aria-valuenow", String(Math.round(layout.share * 100)));
  }

  // The line between the deck and the card pool: drag it (Adam, 2026-12-01), or arrow it while it has the focus.
  {
    const handle = $("col-resize");
    let dragging = false;
    const shareAt = (x: number): number => {
      const deck = $("tray").getBoundingClientRect();
      const pool = $("binder").getBoundingClientRect();
      const room = pool.right - deck.left - handle.getBoundingClientRect().width;
      return clampShare((x - deck.left) / Math.max(1, room));
    };
    handle.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      dragging = true;
      handle.setPointerCapture(event.pointerId);
      host.dataset.resizing = "true";
    });
    handle.addEventListener("pointermove", (event) => {
      if (dragging) setShare(shareAt(event.clientX), false);
    });
    const end = (): void => {
      if (!dragging) return;
      dragging = false;
      delete host.dataset.resizing;
      setShare(layout.share);
    };
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
    handle.addEventListener("dblclick", () => setShare(SPLIT_SHARE.even));
    handle.addEventListener("keydown", (event) => {
      const step = event.key === "ArrowLeft" ? -0.05 : event.key === "ArrowRight" ? 0.05 : 0;
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      setShare(layout.share + step);
    });
  }

  /** The button guide at the foot of the screen: the three layouts, with the keys (or pad buttons) that step them. */
  function renderLayoutGuide(): void {
    applyShare();
    const current = splitOf(layout.share);
    // Only the three little screens: no key names on the screen (Adam, 2026-12-01).
    $("layout-guide").replaceChildren(
      h(
        "div",
        { class: "layout-picks" },
        ...SPLITS.map((split) => {
          const button = h(
            "button",
            {
              type: "button",
              class: "layout-pick",
              "data-split": split,
              "data-focus": `layout:${split}`,
              "aria-pressed": String(current === split),
              "aria-label": SPLIT_NAMES[split],
              title: SPLIT_NAMES[split],
            },
            h("i", { class: "layout-deck" }),
            h("i", { class: "layout-cards" }),
          );
          button.addEventListener("click", () => setShare(SPLIT_SHARE[split]));
          return button;
        }),
      ),
    );
  }

  function toggleHideHero(): void {
    if (!builder) return;
    const keep = focusKey();
    layout.hideHero = !layout.hideHero;
    keepLayout();
    renderTray();
    restoreFocus(keep);
  }

  function setDeckSort(sort: DeckSort): void {
    if (!builder || layout.deckSort === sort) return;
    const keep = focusKey();
    layout.deckSort = sort;
    keepLayout();
    renderTray();
    restoreFocus(keep);
  }

  function setDeckView(view: DeckView): void {
    if (!builder || layout.deckView === view) return;
    const keep = focusKey();
    layout.deckView = view;
    keepLayout();
    renderTray();
    restoreFocus(keep);
  }

  const heroName = (identityCardId: string): string => heroOf(identityCardId).name;
  const aspectNames = (aspects: readonly CoreAspect[]) => aspects.map((aspect) => ASPECT_NAMES[aspect]).join(" + ");
  const aspectOfDraft = (draft: Draft): CoreAspect | undefined => draft.aspects[0];
  const nowIso = (): string => new Date().toISOString();
  const newId = (): string =>
    globalThis.crypto?.randomUUID?.() ?? `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  // ── Pictures ──────────────────────────────────────────────────────────────────────────────────────────────────────

  /** One picture element per card and place, kept across redraws so adding a copy never makes the binder flicker. */
  const pictures = new Map<string, HTMLImageElement>();

  /** The heroes whose first pictures have been decoded ahead (`warm`). */
  const warmed = new Set<string>();

  function cardPicture(card: AnyCard, className: string): HTMLImageElement {
    const key = `${className}:${card.id}`;
    const kept = pictures.get(key);
    if (kept) return kept;
    const img = h("img", { class: className, alt: "", decoding: "async", draggable: "false" });
    img.src = cardArtUrl(card) || PLAYER_BACK_URL;
    img.addEventListener("error", () => {
      if (!img.src.endsWith(PLAYER_BACK_URL)) img.src = PLAYER_BACK_URL;
    });
    pictures.set(key, img);
    return img;
  }

  // ── The heroes and the deck choice ────────────────────────────────────────────────────────────────────────────────

  function showView(view: "heroes" | "builder"): void {
    host.dataset.view = view;
    $("view-heroes").hidden = view !== "heroes";
    $("view-builder").hidden = view !== "builder";
    hidePanel();
  }

  function renderHeroes(): void {
    const boxes = $("hero-boxes");
    boxes.replaceChildren(
      ...offeredHeroes.map((hero) => {
        const saved = store.list().filter((d) => d.identityCardId === hero.identityCardId).length;
        const button = h(
          "button",
          {
            type: "button",
            class: "hero-box",
            "data-focus": `hero:${hero.identityCardId}`,
            "data-preview": hero.identityCardId,
            "data-aspect": hero.starterAspect,
            "aria-pressed": String(chosenHero === hero.identityCardId),
          },
          h("span", { class: "hero-box-lid" }, cardPicture(hero.identity, "hero-box-art")),
          h("span", { class: "hero-box-name", text: hero.name }),
          h("span", {
            class: "hero-box-note",
            text: saved === 0 ? aspectNames(hero.starterAspects) : `${saved} saved deck${saved === 1 ? "" : "s"}`,
          }),
        );
        button.addEventListener("click", () => pickHero(hero.identityCardId));
        return button;
      }),
    );
  }

  function pickHero(identityCardId: string): void {
    chosenHero = identityCardId;
    renderHeroes();
    renderDeckChoice();
    const first = $("deck-choice-list").querySelector<HTMLButtonElement>("button");
    first?.focus({ preventScroll: false });
  }

  /** Back from the deck choice to the row of boxes, the focus on the hero who was chosen. */
  function closeDeckChoice(): void {
    const hero = chosenHero;
    chosenHero = null;
    renderHeroes();
    renderDeckChoice();
    (hero ? host.querySelector<HTMLElement>(`[data-focus="hero:${hero}"]`) : null)?.focus();
  }

  function renderDeckChoice(): void {
    const panel = $("deck-choice");
    if (!chosenHero) {
      panel.hidden = true;
      return;
    }
    const hero = heroOf(chosenHero);
    panel.hidden = false;
    $("deck-choice-title").textContent = `${hero.name}: pick a deck`;
    const option = (key: string, title: string, note: string, open: () => void): HTMLButtonElement => {
      const button = h(
        "button",
        { type: "button", class: "deck-option", "data-focus": `deck:${key}` },
        h("strong", { text: title }),
        h("small", { text: note }),
      );
      button.addEventListener("click", open);
      return button;
    };
    const saved = store.list().filter((d) => d.identityCardId === hero.identityCardId);
    $("deck-choice-list").replaceChildren(
      // New deck at the top, then the decks there are (Adam, 2026-12-01).
      option("new", "New deck", `Start from ${hero.name}'s own 15 cards`, () =>
        openBuilder(
          ownCardsDraft(hero.identityCardId),
          null,
          freeName(
            `${hero.name} deck`,
            store.list().map((d) => d.name),
          ),
        ),
      ),
      option("starter", "Starter deck", `${aspectNames(hero.starterAspects)}, as printed`, () =>
        openBuilder(starterDraft(hero.identityCardId), null, `${hero.name} ${aspectNames(hero.starterAspects)}`, true),
      ),
      ...saved.map((deck) => {
        const legal = legalityOf(deck).legal;
        const aspect = deck.aspects[0];
        return option(
          deck.id,
          deck.name,
          `${cardCount(deck)} cards${aspect ? `, ${aspectNames(deck.aspects)}` : ""}${legal ? "" : " · not legal yet"}`,
          () => openSaved(deck),
        );
      }),
    );
  }

  function openSaved(deck: SavedDeck): void {
    openBuilder({ identityCardId: deck.identityCardId, aspects: deck.aspects, cards: deck.cards }, deck.id, deck.name);
  }

  // ── The builder ───────────────────────────────────────────────────────────────────────────────────────────────────

  function openBuilder(draft: Draft, savedId: string | null, name: string, readOnly = false): void {
    previewed = null;
    chosenHero = draft.identityCardId;
    builder = {
      draft,
      base: draft,
      savedId,
      savedName: name,
      filter: NO_FILTER,
      view: builder?.view ?? "cards",
      undo: [],
      readOnly,
    };
    $<HTMLInputElement>("deck-name").value = name;
    notice("");
    syncSavedButtons();
    showView("builder");
    renderBuilder();
    // A new deck chooses its aspect first (deck builder design, 2026-11-30): the pool is that aspect and Basic. Closing
    // the choice puts the focus on the pool (its close handler), without scrolling the page to wherever it was.
    if (!readOnly && !aspectOfDraft(draft) && offeredAspects.length > 0) openAspectChoice();
    else focusFirstCard();
  }

  function renderBuilder(): void {
    if (!builder) return;
    const keep = focusKey();
    const b = builder;
    renderLayoutGuide();
    setPreview(null);
    const aspect = aspectOfDraft(b.draft);
    $("binder").dataset.aspect = aspect ?? "basic";
    const badge = $("deck-aspect");
    badge.dataset.aspect = aspect ?? "basic";
    badge.dataset.focus = "deck-aspect";
    badge.replaceChildren(
      aspect ? h("span", { class: "aspect-mark" }, aspectIcon(aspect)) : h("i", { "aria-hidden": "true" }),
      aspect ? aspectNames(b.draft.aspects) : "Choose an aspect",
      h("em", { text: aspect ? "Change" : "" }),
    );
    badge.setAttribute(
      "aria-label",
      aspect ? `Aspect: ${aspectNames(b.draft.aspects)}. Change it` : "Choose the deck's aspect",
    );

    renderFilters(b);
    const everything = poolPage(b.draft);
    const page = poolPage(b.draft, b.filter);
    const filtered = b.filter.kind !== null || b.filter.cost !== null || b.filter.source !== null;
    $("pool-count").textContent = filtered
      ? `${page.length} of ${everything.length} cards match`
      : `${everything.length} cards for ${heroName(b.draft.identityCardId)}${aspect ? ` · ${aspectNames(b.draft.aspects)}` : ", Basic only until you choose an aspect"}`;
    $("pool-clear").hidden = !filtered;
    $("view-cards").setAttribute("aria-pressed", String(b.view === "cards"));
    $("view-list").setAttribute("aria-pressed", String(b.view === "list"));
    const cards = $("binder-cards");
    cards.dataset.view = b.view;
    cards.replaceChildren(
      ...(page.length === 0 ? [h("p", { class: "pool-empty", text: "No cards match these filters." })] : []),
      ...page.map((entry) => (b.view === "list" ? poolRow(b, entry) : poolCard(b, entry))),
    );

    renderTray();
    renderLegality();
    restoreFocus(keep);
  }

  /** A card in the pool, as a big card: a click adds a copy. */
  function poolCard(b: BuilderState, entry: BinderCard): HTMLElement {
    const limit = entry.inDeck + copiesLeft(b.draft, entry.cardId);
    const label = `${entry.name}, ${entry.inDeck} in the deck${entry.canAdd ? ", add a copy" : ""}`;
    const tile = h(
      "button",
      {
        type: "button",
        class: "binder-card",
        "data-deck-card": entry.cardId,
        "data-focus": `card:${entry.cardId}`,
        "data-full": !entry.canAdd && entry.inDeck > 0,
        "aria-disabled": String(!entry.canAdd),
        "aria-label": label,
      },
      cardPicture(entry.card, "binder-card-art"),
      h("span", {
        class: "binder-count",
        "data-zero": entry.inDeck === 0,
        text: `${entry.inDeck}/${Math.max(limit, entry.inDeck)}`,
      }),
    );
    tile.addEventListener("click", () => add(entry.cardId));
    takeOutOnRightClick(tile, entry.cardId);
    if (entry.canAdd) {
      dragFrom(tile, "pool", entry.cardId);
    }
    const zoom = h("button", {
      type: "button",
      class: "zoom-btn",
      "aria-label": `${entry.name} full size`,
      "data-zoom": entry.cardId,
      tabindex: "-1",
      text: "🔍",
    });
    zoom.addEventListener("click", (event) => {
      event.stopPropagation();
      openZoom(entry.cardId);
    });
    // In the room the table's controller steps through every button on the page, so the magnifier (a touch control) is
    // only there on a touch screen; the mouse has the hover panel, the keys F and the pad Y.
    return h("div", { class: "binder-slot", role: "listitem" }, tile, inRoom && !touchScreen ? null : zoom);
  }

  /**
   * A card in the pool, as a list row to scan: cost, name, kind, aspect, the resources it pays, traits and copies. The
   * row adds a copy like a card does; the copies picker beside it (mouse and touch) sets the count straight.
   */
  function poolRow(b: BuilderState, entry: BinderCard): HTMLElement {
    const limit = Math.max(entry.inDeck + copiesLeft(b.draft, entry.cardId), entry.inDeck);
    const cost = costOf(entry.card);
    const aspect = entry.card.aspect as CoreAspect;
    const main = h(
      "button",
      {
        type: "button",
        class: "pool-row-main",
        "data-deck-card": entry.cardId,
        "data-focus": `card:${entry.cardId}`,
        "data-full": !entry.canAdd && entry.inDeck > 0,
        "aria-disabled": String(!entry.canAdd),
        "aria-label": `${entry.name}, ${entry.inDeck} in the deck${entry.canAdd ? ", add a copy" : ""}`,
      },
      h("span", { class: "row-cost", text: cost >= 0 ? String(cost) : "–" }),
      h("span", { class: "row-name" }, entry.name, entry.card.unique ? h("small", { text: " · unique" }) : null),
      h("span", { class: "row-kind", text: KIND_SINGULAR[entry.card.type as DeckKind] }),
      h("span", { class: "row-aspect", text: ASPECT_NAMES[aspect] ?? "" }),
      h(
        "span",
        { class: "row-res", title: resourcesOf(entry.card).join(", ") },
        ...resourcesOf(entry.card).map((kind) => h("i", { "data-resource": kind })),
      ),
      h("span", { class: "row-traits", text: traitsOf(entry.card) }),
      h("span", { class: "row-count", "data-zero": entry.inDeck === 0, text: `${entry.inDeck}/${limit}` }),
    );
    main.addEventListener("click", () => add(entry.cardId));
    takeOutOnRightClick(main, entry.cardId);
    if (entry.canAdd) {
      dragFrom(main, "pool", entry.cardId);
    }
    const picker = h(
      "span",
      { class: "row-qty", role: "group", "aria-label": `Copies of ${entry.name}` },
      ...Array.from({ length: limit + 1 }, (_, n) => {
        const button = h("button", {
          type: "button",
          tabindex: "-1",
          "aria-pressed": String(n === entry.inDeck),
          "aria-label": `${n} ${n === 1 ? "copy" : "copies"}`,
          text: String(n),
        });
        button.addEventListener("click", () => setCopies(entry.cardId, n));
        return button;
      }),
    );
    return h("div", { class: "pool-row", role: "listitem", "data-aspect": aspect }, main, picker);
  }

  /** The copies picker: takes copies out or puts them in until the deck holds `n` (as far as the engine allows). */
  function setCopies(cardId: string, n: number): void {
    if (!builder || locked()) return;
    let draft = builder.draft;
    while (quantityOf(draft, cardId) > n && canRemove(draft, cardId)) draft = removeCopy(draft, cardId);
    while (quantityOf(draft, cardId) < n && copiesLeft(draft, cardId) > 0) draft = addCopy(draft, cardId);
    if (draft === builder.draft) return;
    sfx.play(quantityOf(draft, cardId) > quantityOf(builder.draft, cardId) ? "place" : "discard");
    change(draft);
    notice("");
    renderBuilder();
  }

  function setView(view: "cards" | "list"): void {
    if (!builder || builder.view === view) return;
    const keep = focusKey();
    builder.view = view;
    renderBuilder();
    if (!keep?.startsWith("card:")) return;
    // The same card keeps the focus in the other view.
    host.querySelector<HTMLElement>(`[data-focus="${CSS.escape(keep)}"]`)?.focus({ preventScroll: false });
  }

  function renderTray(): void {
    if (!builder) return;
    const draft = builder.draft;
    const before = deckRects();
    const split = deckSplit(draft);
    const total = $("tray-total");
    total.textContent = `${split.total} cards`;
    // Coloured by the engine's verdict on size, not by a count of our own.
    const sizeWrong = legalityOf(draft).problems.some((problem) => problem.code === "deck_size");
    total.dataset.range = sizeWrong ? "wrong" : "ok";
    // The bar fills from the hero's cards (which every deck of theirs starts with) and marks the legal size band.
    const scale = Math.max(DECK_MAX_CARDS, split.total);
    const pct = (n: number): string => `${((n / scale) * 100).toFixed(2)}%`;
    const bar = $("split-bar");
    bar.style.setProperty("--hero-w", pct(split.hero));
    bar.style.setProperty("--yours-w", pct(split.yours));
    bar.style.setProperty("--range-from", pct(DECK_MIN_CARDS));
    bar.style.setProperty("--range-w", pct(DECK_MAX_CARDS - DECK_MIN_CARDS));

    // Sorted by cost (then name), or A to Z (Adam, 2026-12-01).
    const order = (a: { cost: number; name: string }, b: { cost: number; name: string }): number =>
      layout.deckSort === "name" ? a.name.localeCompare(b.name) : a.cost - b.cost || a.name.localeCompare(b.name);
    $("deck-sort-cost").setAttribute("aria-pressed", String(layout.deckSort === "cost"));
    $("deck-sort-name").setAttribute("aria-pressed", String(layout.deckSort === "name"));
    renderCurve();
    $("deck-view-all").setAttribute("aria-pressed", String(layout.deckView === "all"));
    $("deck-view-type").setAttribute("aria-pressed", String(layout.deckView === "type"));
    const list = (cards: HTMLElement[]): HTMLElement =>
      h("ul", { class: "deck-cards" }, ...cards.map((card) => h("li", {}, card)));
    const copies = (cardId: string, name: string, quantity: number, own: boolean): HTMLElement[] =>
      Array.from({ length: quantity }, (_, i) => deckCard(cardId, name, quantity, own, i));

    const hideHero = $<HTMLButtonElement>("deck-hide-hero");
    hideHero.hidden = layout.deckView !== "all";
    hideHero.textContent = layout.hideHero ? `Show ${heroName(draft.identityCardId)}'s cards` : "Hide hero cards";
    hideHero.setAttribute("aria-pressed", String(layout.hideHero));

    if (layout.deckView === "all") {
      // Every card in the deck at once, each copy its own card (Adam, 2026-12-01: "all card view, just line them all up
      // in one go. Don't stack on top of each other"). The hero's own cards come first, since they can't change, and
      // can be hidden.
      const lines = [
        ...(layout.hideHero ? [] : [...heroBand(draft).lines].sort(order).map((line) => ({ ...line, own: true }))),
        ...trayGroups(draft)
          .flatMap((group) => group.lines.map((line) => ({ ...line, own: false })))
          .sort(order),
      ];
      $("tray-groups").replaceChildren(
        list(lines.flatMap((line) => copies(line.cardId, line.name, line.quantity, line.own))),
      );
    } else {
      // By type: the cards the player chose, grouped; the hero's own cards are left to the All view.
      const groups = trayGroups(draft);
      $("tray-groups").replaceChildren(
        ...(groups.length === 0
          ? [h("p", { class: "tray-empty", text: "None yet. Pick cards from the card pool to add them." })]
          : []),
        ...groups.map((group) =>
          h(
            "section",
            { class: "tray-group" },
            h("h3", { text: group.name }),
            list([...group.lines].sort(order).flatMap((line) => copies(line.cardId, line.name, line.quantity, false))),
          ),
        ),
      );
    }
    shuffle(before);
  }

  /**
   * The deck's costs and resources, under the preview (Adam, 2026-12-01: back, in the table's style). A bar per cost,
   * the hero's own cards the lower, paler part; then each resource's printed symbol, in its payment colour, and count.
   */
  function renderCurve(): void {
    if (!builder) return;
    const chart = deckChart(builder.draft);
    const top = Math.max(1, ...chart.costs);
    const bars = h(
      "div",
      {
        class: "curve-bars",
        role: "img",
        "aria-label": `Cards by cost: ${chart.costs.map((n, i) => `${n} at ${COST_BUCKETS[i]}`).join(", ")}`,
      },
      ...chart.costs.map((n, i) => {
        const own = chart.heroCosts[i] ?? 0;
        return h(
          "span",
          { class: "curve-bar" },
          h("b", { text: String(n) }),
          h(
            "span",
            { class: "curve-stack", style: `height:${Math.round((n / top) * 100)}%` },
            h("i", { class: "curve-yours", style: `flex-grow:${n - own}` }),
            h("i", { class: "curve-hero", style: `flex-grow:${own}` }),
          ),
          h("small", { text: COST_BUCKETS[i]! }),
        );
      }),
    );
    const resources = h(
      "div",
      { class: "curve-resources" },
      ...(["physical", "mental", "energy", "wild"] as const).map((kind) =>
        h(
          "span",
          { class: "curve-resource", "data-resource": kind },
          icon(kind),
          h("b", { text: String(chart.resources[kind]) }),
          h("small", { text: kind[0]!.toUpperCase() + kind.slice(1) }),
        ),
      ),
    );
    // Deck analysis (Adam, 2026-12-01: "two separate sections really with what they are", a heading above both): what
    // the cards cost, with a key for the two shades, then the resources the cards give when spent, each named.
    const section = (title: string, line: string, ...body: (HTMLElement | null)[]) =>
      h("section", { class: "analysis-part" }, h("h4", {}, title, h("span", { text: line })), ...body);
    const key = h(
      "p",
      { class: "curve-key" },
      h("i", { class: "curve-yours" }),
      "Your picks",
      h("i", { class: "curve-hero" }),
      `${heroName(builder.draft.identityCardId)}'s own`,
    );
    $("deck-curve").replaceChildren(
      h("h3", { text: "Deck analysis" }),
      section("Cost", "cards at each cost", bars, key),
      section("Resources", "what the cards pay when spent", resources),
    );
  }

  /** Where each card of the deck sits now, by its place key, so a redraw can slide them to their new places. */
  function deckRects(): Map<string, DOMRect> {
    const rects = new Map<string, DOMRect>();
    for (const card of host.querySelectorAll<HTMLElement>("#tray-groups .deck-card")) {
      if (card.dataset.focus) rects.set(card.dataset.focus, card.getBoundingClientRect());
    }
    return rects;
  }

  /** The deck's cards slide from where they were to where they are now; a card new to the deck settles in. */
  function shuffle(before: Map<string, DOMRect>): void {
    if (before.size === 0 || reducedMotion()) return;
    for (const card of host.querySelectorAll<HTMLElement>("#tray-groups .deck-card")) {
      const was = before.get(card.dataset.focus ?? "");
      if (!was) {
        if (card.dataset.arriving === undefined) {
          card.animate(
            [
              { opacity: 0, transform: "scale(0.92)" },
              { opacity: 1, transform: "none" },
            ],
            {
              duration: 220,
              easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
            },
          );
        }
        continue;
      }
      const now = card.getBoundingClientRect();
      const dx = was.left - now.left;
      const dy = was.top - now.top;
      if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
      card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], {
        duration: 260,
        easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
      });
    }
  }

  const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /**
   * One copy of a card in the deck, at the card pool's size: two copies are two cards side by side (Adam, 2026-12-01:
   * "see the card copies in the deck rather than ×4", and no stacking). The full card shows in the preview when it is
   * pointed at. A click takes the copy out; the hero's own cards are fixed, so a click on one opens it full size.
   */
  function deckCard(cardId: string, name: string, quantity: number, own: boolean, copy: number): HTMLButtonElement {
    const card = cardById(cardId)!;
    const button = h(
      "button",
      {
        type: "button",
        class: own ? "deck-card own" : "deck-card",
        "data-deck-card": cardId,
        "data-focus": `${own ? "own" : "tray"}:${cardId}:${copy}`,
        "aria-label": own
          ? `${name}, one of ${heroName(builder!.draft.identityCardId)}'s own cards: can't be removed`
          : `${name}, ${quantity} in the deck, take one out`,
        "data-hint": own ? "Can't remove" : undefined,
      },
      // One picture per copy: the pictures are kept per class and card, so each copy needs its own.
      cardPicture(card, `deck-card-art copy-${copy}`),
    );
    // The hero's own cards stay: a press gives a small shake rather than a box with nothing to do in it (Adam,
    // 2026-12-01); the preview already shows the card full size.
    button.addEventListener("click", () => (own ? refuse(button) : remove(cardId)));
    if (!own) dragFrom(button, "deck", cardId);
    return button;
  }

  /** A card that can't do what was asked shakes, and says why under the pointer. */
  function refuse(button: HTMLElement): void {
    button.dataset.refused = "";
    button.addEventListener("animationend", () => delete button.dataset.refused, { once: true });
    notice(`${heroName(builder!.draft.identityCardId)}'s own cards stay in the deck.`);
    sfx.play("error");
  }

  // ── Dragging cards between the deck and the card pool (Adam, 2026-12-01) ─────────────────────────────────────────

  // The card itself is carried under the pointer, an outline left where it was; let go over the deck (from the pool)
  // or the pool (from the deck) and it goes there, the deck shuffling to make room; anywhere else it flies back. A
  // press that hardly moves is a click. Touch scrolls instead.

  interface Held {
    readonly from: "pool" | "deck";
    readonly cardId: string;
    readonly origin: HTMLElement;
    readonly startX: number;
    readonly startY: number;
    ghost: HTMLImageElement | null;
    offX: number;
    offY: number;
  }
  let held: Held | null = null;
  /** A drag ends with a click on what it started on: that click is swallowed. */
  let swallowClick = false;

  function dragFrom(el: HTMLElement, from: "pool" | "deck", cardId: string): void {
    el.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || event.pointerType === "touch" || held) return;
      held = { from, cardId, origin: el, startX: event.clientX, startY: event.clientY, ghost: null, offX: 0, offY: 0 };
    });
  }

  const dropTarget = (from: "pool" | "deck"): HTMLElement => $(from === "pool" ? "tray" : "binder");
  const over = (el: HTMLElement, x: number, y: number): boolean => {
    const r = el.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };

  function liftCard(h0: Held, x: number, y: number): void {
    const card = cardById(h0.cardId);
    if (!card) return;
    sfx.play("draw");
    const rect = (h0.origin.querySelector("img") ?? h0.origin).getBoundingClientRect();
    const width = h0.origin.querySelector("img") ? rect.width : 150;
    const ghost = h("img", { class: "held-card", alt: "", draggable: "false" });
    ghost.src = cardArtUrl(card) || PLAYER_BACK_URL;
    ghost.style.width = `${width}px`;
    h0.offX = h0.origin.querySelector("img") ? h0.startX - rect.left : width / 2;
    h0.offY = h0.origin.querySelector("img") ? h0.startY - rect.top : width * 0.7;
    h0.ghost = ghost;
    host.append(ghost);
    h0.origin.dataset.lifted = "";
    host.dataset.dragging = h0.from;
    moveHeld(h0, x, y);
  }

  function moveHeld(h0: Held, x: number, y: number): void {
    h0.ghost!.style.transform = `translate(${x - h0.offX}px, ${y - h0.offY}px) rotate(-3deg) scale(1.05)`;
    const target = dropTarget(h0.from);
    if (over(target, x, y)) target.dataset.dropOver = "";
    else delete target.dataset.dropOver;
  }

  /** The carried card flies to `to` (or back where it came from) and is gone; `then` runs as it lands. */
  function landHeld(ghost: HTMLImageElement, to: DOMRect | null, then: () => void): void {
    const from = ghost.getBoundingClientRect();
    if (!to || reducedMotion()) {
      ghost.remove();
      then();
      return;
    }
    const flight = ghost.animate(
      [
        { transform: ghost.style.transform, width: `${from.width}px` },
        { transform: `translate(${to.left}px, ${to.top}px) rotate(0deg) scale(1)`, width: `${to.width}px` },
      ],
      { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)", fill: "forwards" },
    );
    flight.onfinish = () => {
      ghost.remove();
      then();
    };
  }

  function endHeld(x: number, y: number, cancelled: boolean): void {
    const h0 = held;
    held = null;
    if (!h0?.ghost) return;
    swallowClick = true;
    setTimeout(() => (swallowClick = false), 0);
    const target = dropTarget(h0.from);
    delete target.dataset.dropOver;
    delete host.dataset.dragging;
    const ghost = h0.ghost;
    const dropped = !cancelled && over(target, x, y);
    const before = builder?.draft;
    if (dropped) {
      if (h0.from === "pool") add(h0.cardId);
      else remove(h0.cardId);
    }
    if (!dropped || builder?.draft === before) {
      // Back where it came from; the outline goes as it lands.
      const home = h0.origin.isConnected ? (h0.origin.querySelector("img") ?? h0.origin).getBoundingClientRect() : null;
      if (!dropped) sfx.play("whoosh");
      landHeld(ghost, home, () => delete h0.origin.dataset.lifted);
      return;
    }
    delete h0.origin.dataset.lifted;
    // Into its new place: the new copy in the deck, or the card in the pool.
    const selector =
      h0.from === "pool"
        ? `#tray-groups .deck-card[data-deck-card="${CSS.escape(h0.cardId)}"]`
        : `#binder-cards [data-deck-card="${CSS.escape(h0.cardId)}"]`;
    const places = host.querySelectorAll<HTMLElement>(selector);
    const place = h0.from === "pool" ? places[places.length - 1] : places[0];
    if (!place) {
      landHeld(ghost, null, () => undefined);
      return;
    }
    place.dataset.arriving = "";
    place.style.visibility = "hidden";
    const art = place.querySelector("img") ?? place;
    landHeld(ghost, art.getBoundingClientRect(), () => {
      place.style.visibility = "";
      delete place.dataset.arriving;
    });
  }

  document.addEventListener("pointermove", (event) => {
    if (!held) return;
    if (!held.ghost) {
      if (Math.hypot(event.clientX - held.startX, event.clientY - held.startY) < 6) return;
      liftCard(held, event.clientX, event.clientY);
      return;
    }
    moveHeld(held, event.clientX, event.clientY);
  });
  document.addEventListener("pointerup", (event) => endHeld(event.clientX, event.clientY, false));
  document.addEventListener("pointercancel", (event) => endHeld(event.clientX, event.clientY, true));
  host.addEventListener(
    "click",
    (event) => {
      if (!swallowClick) return;
      event.stopPropagation();
      event.preventDefault();
    },
    true,
  );

  function renderLegality(): void {
    if (!builder) return;
    $<HTMLButtonElement>("deck-undo").disabled = builder.undo.length === 0;
    const legality = legalityOf(builder.draft);
    const line = $("legality");
    const said = `${legality.legal}|${legality.line}|${legality.more}`;
    if (line.dataset.said === said) return;
    line.dataset.said = said;
    line.dataset.legal = String(legality.legal);
    line.replaceChildren(
      h("span", { class: "legality-mark", "aria-hidden": "true", text: legality.legal ? "✓" : "!" }),
      h("span", { class: "legality-text", text: legality.line }),
      ...(legality.more > 0 ? [h("span", { class: "legality-more", text: `and ${legality.more} more` })] : []),
    );
  }

  const KIND_SINGULAR: Readonly<Record<DeckKind, string>> = {
    ally: "Ally",
    event: "Event",
    support: "Support",
    upgrade: "Upgrade",
    resource: "Resource",
  };

  const KIND_STEPS: readonly (DeckKind | null)[] = [null, ...DECK_KINDS];
  const COST_STEPS: readonly (CostBucket | null)[] = [null, ...COST_BUCKETS];

  /** The pool's quick filters: kind, cost and aspect-or-Basic, each a row of chips that press on and off. */
  function renderFilters(b: BuilderState): void {
    const aspect = aspectOfDraft(b.draft);
    const chip = (
      key: string,
      label: string,
      on: boolean,
      press: () => void,
      extra: Record<string, string | boolean | undefined> = {},
    ): HTMLButtonElement => {
      const button = h("button", {
        type: "button",
        class: "pool-chip",
        "data-focus": key,
        "aria-pressed": String(on),
        text: label,
        ...extra,
      });
      button.addEventListener("click", press);
      return button;
    };
    const group = (label: string, ...chips: HTMLElement[]): HTMLElement =>
      h("div", { class: "pool-group", role: "group", "aria-label": label }, ...chips);
    $("pool-filters").replaceChildren(
      group(
        "Kind",
        ...KIND_STEPS.map((kind) =>
          chip(`kind:${kind ?? "all"}`, kind ? KIND_NAMES[kind] : "All", b.filter.kind === kind, () =>
            setFilter({ kind }),
          ),
        ),
      ),
      group(
        "Cost",
        h("span", { class: "pool-label", "aria-hidden": "true", text: "Cost" }),
        ...COST_BUCKETS.map((cost) =>
          chip(
            `cost:${cost}`,
            cost,
            b.filter.cost === cost,
            () => setFilter({ cost: b.filter.cost === cost ? null : cost }),
            { "aria-label": `Cost ${cost}`, class: "pool-chip pool-chip-num" },
          ),
        ),
      ),
      group(
        "Aspect or Basic",
        ...(aspect
          ? [
              chip(
                "source:aspect",
                aspectNames(b.draft.aspects),
                b.filter.source === "aspect",
                () => setFilter({ source: b.filter.source === "aspect" ? null : "aspect" }),
                { "data-aspect": aspect },
              ),
            ]
          : []),
        chip(
          "source:basic",
          "Basic",
          b.filter.source === "basic",
          () => setFilter({ source: b.filter.source === "basic" ? null : "basic" }),
          { "data-aspect": "basic" },
        ),
      ),
    );
  }

  /** Narrows the pool; the focus stays on the chip pressed, else goes to the first card. */
  function setFilter(change: Partial<PoolFilter>): void {
    if (!builder) return;
    const keep = focusKey();
    builder.filter = { ...builder.filter, ...change };
    renderBuilder();
    if (!keep || !keep.match(/^(kind|cost|source):/)) focusFirstCard();
  }

  /** LB / RB and [ ]: the next kind along (All, Allies ... Resources). */
  function stepKind(by: number): void {
    if (!builder) return;
    const i = KIND_STEPS.indexOf(builder.filter.kind);
    builder.filter = { ...builder.filter, kind: KIND_STEPS[(i + by + KIND_STEPS.length) % KIND_STEPS.length]! };
    renderBuilder();
    focusFirstCard();
  }

  /** LT / RT and Page Up / Down: the next cost along (any, 0 ... 5+). */
  function stepCost(by: number): void {
    if (!builder) return;
    const i = COST_STEPS.indexOf(builder.filter.cost);
    builder.filter = { ...builder.filter, cost: COST_STEPS[(i + by + COST_STEPS.length) % COST_STEPS.length]! };
    renderBuilder();
    focusFirstCard();
  }

  const ASPECT_LINES: Readonly<Partial<Record<CoreAspect, string>>> = {
    aggression: "Hit hard: damage and attacks.",
    justice: "Thwart: take threat off schemes.",
    leadership: "Allies: more of them, and stronger.",
    protection: "Defend: block attacks and prevent damage.",
  };

  /**
   * The aspect choice, kept simple (Adam, 2026-12-01): a tile per aspect with its symbol, its name and the way it
   * plays, the deck's own marked. What a change takes out is said by the warning after a pick, not here.
   */
  function openAspectChoice(): void {
    if (!builder || locked()) return;
    const draft = builder.draft;
    const current = aspectOfDraft(draft);
    const count = heroOf(draft.identityCardId).identity.deckbuilding?.aspectCount ?? 1;
    $("aspect-tiles").replaceChildren(
      ...offeredAspects.map((choice) => {
        // A hero who takes two aspects (Spider-Woman) picks both here: each one chosen is marked, the rest wait.
        const selected = draft.aspects.includes(choice);
        const full = count > 1 && !selected && draft.aspects.length >= count;
        const tile = h(
          "button",
          {
            type: "button",
            class: "aspect-tile",
            "data-aspect": choice,
            "data-focus": `aspect:${choice}`,
            "aria-pressed": String(selected),
            disabled: full,
          },
          h("span", { class: "aspect-mark" }, aspectIcon(choice)),
          h("strong", { text: ASPECT_NAMES[choice] }),
          h("span", { class: "aspect-tile-line", text: ASPECT_LINES[choice] ?? "" }),
          ...(selected ? [h("em", { class: "aspect-tile-now", text: "Current" })] : []),
        );
        tile.addEventListener("click", () => void pickAspect(choice));
        return tile;
      }),
    );
    const dialog = $<HTMLDialogElement>("aspect-dialog");
    if (!dialog.open) dialog.showModal();
    const starter = heroOf(builder.draft.identityCardId).starterAspect;
    const focus =
      host.querySelector<HTMLElement>(`#aspect-tiles [data-focus="aspect:${current ?? starter}"]`) ??
      host.querySelector<HTMLElement>("#aspect-tiles button");
    focus?.focus();
  }

  async function pickAspect(aspect: CoreAspect): Promise<void> {
    if (!builder) return;
    const old = aspectOfDraft(builder.draft);
    const aspectCount = heroOf(builder.draft.identityCardId).identity.deckbuilding?.aspectCount ?? 1;
    const result = chooseAspect(builder.draft, aspect);
    // Changing the aspect takes the old aspect's cards out: ask first (Adam, 2026-12-01). Undo brings them back.
    if (aspectCount === 1 && old && result.removed > 0) {
      // The cards that go, shown as a fanned hand above the question.
      const leaving = builder.draft.cards.flatMap((line) => {
        const after = result.draft.cards.find((kept) => kept.cardId === line.cardId)?.quantity ?? 0;
        const card = cardById(line.cardId as string);
        return card && line.quantity > after ? Array.from({ length: line.quantity - after }, () => card) : [];
      });
      const sure = await confirmBox(`Change to ${ASPECT_NAMES[aspect]}?`, `Change to ${ASPECT_NAMES[aspect]}`, {
        cards: leaving,
        more: `${result.removed} ${ASPECT_NAMES[old]} card${result.removed === 1 ? "" : "s"} leave your deck.`,
        no: `Keep ${ASPECT_NAMES[old]}`,
      });
      if (!sure || !builder) return;
    }
    if (result.draft !== builder.draft) change(result.draft);
    sfx.play("confirm");
    // The old aspect's chip would show nothing now.
    if (builder.filter.source === "aspect") builder.filter = { ...builder.filter, source: null };
    const dialog = $<HTMLDialogElement>("aspect-dialog");
    if (aspectCount > builder.draft.aspects.length) {
      renderBuilder();
      openAspectChoice();
      return;
    }
    if (dialog.open) dialog.close();
    notice(
      result.removed > 0
        ? `${ASPECT_NAMES[aspect]} chosen: took out ${result.removed} card${result.removed === 1 ? "" : "s"} of the old aspect.`
        : `${ASPECT_NAMES[aspect]} chosen.`,
    );
    renderBuilder();
    focusFirstCard();
  }

  /** In the card pool, left click puts a copy in and right click takes one out (Adam, 2026-12-01). */
  function takeOutOnRightClick(target: HTMLElement, cardId: string): void {
    target.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      if (builder && quantityOf(builder.draft, cardId) > 0) remove(cardId);
    });
  }

  /**
   * The copy just put in, scrolled into sight in the deck if it landed below (or above) what the deck shows (Adam,
   * 2026-12-01: "it should automatically scroll the deck window down so you can see"). Straight there, not smoothly,
   * so a dragged card's landing is measured where the card now is.
   */
  function revealInDeck(cardId: string): void {
    const copies = host.querySelectorAll<HTMLElement>(
      `#tray-groups .deck-card[data-deck-card="${CSS.escape(cardId)}"]`,
    );
    const card = copies[copies.length - 1];
    if (!card) return;
    let box: HTMLElement | null = card.parentElement;
    while (box && box !== host) {
      const style = getComputedStyle(box);
      if (/(auto|scroll)/.test(style.overflowY) && box.scrollHeight > box.clientHeight) break;
      box = box.parentElement;
    }
    if (!box || box === host) return;
    const view = box.getBoundingClientRect();
    const at = card.getBoundingClientRect();
    if (at.bottom > view.bottom) box.scrollTop += at.bottom - view.bottom + 12;
    else if (at.top < view.top) box.scrollTop -= view.top - at.top + 12;
  }

  function add(cardId: string): void {
    if (!builder || locked()) return;
    const next = addCopy(builder.draft, cardId);
    if (next === builder.draft) {
      const card = cardById(cardId);
      if (card && isOwnCard(builder.draft, card)) notice("The hero's own cards are fixed.");
      else notice("No more copies of that card can go in.");
      sfx.play("error");
      return;
    }
    change(next);
    sfx.play("place");
    notice("");
    renderBuilder();
    revealInDeck(cardId);
    if (!$("zoom").hasAttribute("open")) return;
    renderZoom(cardId);
  }

  function remove(cardId: string): void {
    if (!builder || locked()) return;
    if (!canRemove(builder.draft, cardId)) {
      const card = cardById(cardId);
      if (card && isOwnCard(builder.draft, card)) notice("The hero's own cards are fixed.");
      sfx.play("error");
      return;
    }
    change(removeCopy(builder.draft, cardId));
    sfx.play("discard");
    notice("");
    renderBuilder();
    if ($("zoom").hasAttribute("open")) renderZoom(cardId);
  }

  /** The starter deck can't be changed: says so, and how to make one that can. */
  function locked(): boolean {
    if (!builder?.readOnly) return false;
    notice("The starter deck can't be edited. Duplicate it to make your own.");
    sfx.play("error");
    return true;
  }

  /** Every change to the cards goes through here, so Undo can step back through them. */
  function change(next: Draft): void {
    if (!builder) return;
    builder.undo.push(builder.draft);
    if (builder.undo.length > 200) builder.undo.shift();
    builder.draft = next;
  }

  function undo(): void {
    if (!builder) return;
    const last = builder.undo.pop();
    if (!last) return;
    builder.draft = last;
    sfx.play("draw");
    notice("Undone.");
    renderBuilder();
  }

  function notice(text: string): void {
    $("builder-notice").textContent = text;
  }

  /**
   * Duplicate copies a saved deck, so it waits until this one has been saved; the starter deck can always be copied.
   * The starter deck shows Exit in Save's place, and no Delete or Undo (Adam, 2026-12-01).
   */
  function syncSavedButtons(): void {
    const readOnly = builder?.readOnly ?? false;
    const duplicateButton = $<HTMLButtonElement>("deck-duplicate");
    duplicateButton.disabled = !readOnly && builder?.savedId === null;
    duplicateButton.title = readOnly
      ? "Save a copy of the starter deck to edit"
      : duplicateButton.disabled
        ? "Save the deck first"
        : "Save a copy under a new name";
    $("deck-save").textContent = readOnly ? "Exit" : options.picking?.() ? "Save and continue" : "Save";
    $("deck-delete").hidden = readOnly;
    $("deck-undo").hidden = readOnly;
    $<HTMLInputElement>("deck-name").readOnly = readOnly;
    host.querySelector<HTMLElement>("#view-builder")?.toggleAttribute("data-readonly", readOnly);
  }

  // ── Saving ────────────────────────────────────────────────────────────────────────────────────────────────────────

  const typedName = (): string => $<HTMLInputElement>("deck-name").value.trim();

  /** Saving a deck that isn't legal yet asks first, saying what is wrong (Adam, 2026-12-01: no standing line for it). */
  async function save(): Promise<void> {
    if (!builder) return;
    if (builder.readOnly) {
      goToHeroes();
      return;
    }
    const legality = legalityOf(builder.draft);
    if (
      !legality.legal &&
      !(await confirmBox("This deck isn't legal yet", "Save anyway", { more: legality.line, no: "Keep building" }))
    )
      return;
    if (!builder) return;
    const others = store
      .list()
      .filter((d) => d.id !== builder!.savedId)
      .map((d) => d.name);
    const name = freeName(typedName() || builder.savedName, others);
    const id = builder.savedId ?? newId();
    const renamed = builder.savedId !== null && name !== builder.savedName;
    if (!store.put({ ...builder.draft, id, name, updatedAt: nowIso() })) {
      notice("Couldn't save: this browser's storage is full or switched off.");
      return;
    }
    builder.savedId = id;
    builder.savedName = name;
    builder.base = builder.draft;
    syncSavedButtons();
    $<HTMLInputElement>("deck-name").value = name;
    const legal = legalityOf(builder.draft).legal;
    notice(`${renamed ? "Renamed and saved" : "Saved"} as “${name}”${legal ? "." : " (not legal yet)."}`);
    sfx.play("confirm");
    // Picking a deck for a game: saved, back to the deck choice with this deck picked.
    if (inRoom && options.picking?.()) goToHeroes();
  }

  function duplicate(): void {
    if (!builder) return;
    const source: SavedDeck = {
      ...builder.draft,
      id: builder.savedId ?? newId(),
      name: typedName() || builder.savedName,
      updatedAt: nowIso(),
    };
    const copy = duplicateOf(
      source,
      newId(),
      nowIso(),
      store.list().map((d) => d.name),
    );
    if (!store.put(copy)) {
      notice("Couldn't save the copy: this browser's storage is full or switched off.");
      return;
    }
    builder.savedId = copy.id;
    builder.savedName = copy.name;
    builder.base = builder.draft;
    builder.readOnly = false;
    syncSavedButtons();
    $<HTMLInputElement>("deck-name").value = copy.name;
    notice(`Saved a copy as “${copy.name}”. You are now editing the copy.`);
  }

  async function deleteDeck(): Promise<void> {
    if (!builder) return;
    if (builder.savedId === null) {
      if (!sameDeck(builder.draft, builder.base) && !(await confirmBox("Throw away this unsaved deck?", "Throw away")))
        return;
      goToHeroes();
      return;
    }
    const name = builder.savedName;
    if (!(await confirmBox(`Delete “${name}”? This can't be undone.`, "Delete"))) return;
    if (!store.remove(builder.savedId)) {
      notice("Couldn't delete it: this browser's storage is switched off.");
      return;
    }
    goToHeroes();
  }

  async function back(): Promise<void> {
    if (!builder) return;
    const unsaved =
      !sameDeck(builder.draft, builder.base) || (builder.savedId !== null && typedName() !== builder.savedName);
    if (unsaved && !(await confirmBox("Leave without saving your changes?", "Leave"))) return;
    goToHeroes();
  }

  /**
   * The builder over the room shows once the pictures in sight have decoded (at most a third of a second), then fades
   * and settles in; a press meanwhile still lands, as the builder is already there underneath.
   */
  async function revealWhenDrawn(): Promise<void> {
    await new Promise((done) => requestAnimationFrame(() => done(null)));
    const view = host.getBoundingClientRect();
    const inSight = [...host.querySelectorAll<HTMLImageElement>("#view-builder img")]
      .filter((img) => {
        const r = img.getBoundingClientRect();
        return r.width > 0 && r.bottom > 0 && r.top < view.bottom;
      })
      .slice(0, 40);
    await Promise.race([
      Promise.allSettled(inSight.map((img) => (img.complete ? Promise.resolve() : img.decode()))),
      new Promise((done) => setTimeout(done, 320)),
    ]);
    delete host.dataset.entering;
  }

  function goToHeroes(): void {
    if (inRoom) {
      // In the room the heroes are the bench's own deck boxes: hand back to it, the builder fading out over them.
      const savedId = builder?.savedId ?? null;
      builder = null;
      hidePanel();
      closeZoom();
      host.dataset.leaving = "";
      options.onExit?.(savedId && store.get(savedId) ? savedId : null);
      setTimeout(() => {
        delete host.dataset.leaving;
        if (!builder) host.hidden = true;
      }, 220);
      return;
    }
    const hero = builder?.draft.identityCardId ?? chosenHero;
    builder = null;
    showView("heroes");
    chosenHero = hero;
    renderHeroes();
    renderDeckChoice();
    const target = hero ? host.querySelector<HTMLElement>(`[data-focus="hero:${hero}"]`) : null;
    (target ?? $("hero-boxes").querySelector<HTMLElement>("button"))?.focus();
  }

  function confirmBox(
    text: string,
    yes: string,
    extra: { cards?: readonly AnyCard[]; more?: string; no?: string } = {},
  ): Promise<boolean> {
    const dialog = $<HTMLDialogElement>("confirm");
    $("confirm-text").textContent = text;
    $("confirm-yes").textContent = yes;
    $("confirm-no").textContent = extra.no ?? "Cancel";
    $("confirm-more").textContent = extra.more ?? "";
    $("confirm-more").hidden = !extra.more;
    // A fanned hand of the cards it is about, the first ones only.
    const fan = (extra.cards ?? []).slice(0, 7);
    $("confirm-fan").hidden = fan.length === 0;
    $("confirm-fan").replaceChildren(
      ...fan.map((card, i) => {
        const img = h("img", { class: "confirm-card", alt: "", draggable: "false" });
        img.src = cardArtUrl(card) || PLAYER_BACK_URL;
        img.style.setProperty("--i", String(i - (fan.length - 1) / 2));
        return img;
      }),
    );
    return new Promise((resolve) => {
      const done = (answer: boolean): void => {
        $("confirm-yes").removeEventListener("click", onYes);
        $("confirm-no").removeEventListener("click", onNo);
        dialog.removeEventListener("close", onClose);
        if (dialog.open) dialog.close();
        resolve(answer);
      };
      const onYes = (): void => done(true);
      const onNo = (): void => done(false);
      const onClose = (): void => done(false);
      $("confirm-yes").addEventListener("click", onYes);
      $("confirm-no").addEventListener("click", onNo);
      dialog.addEventListener("close", onClose);
      dialog.showModal();
      $("confirm-no").focus();
    });
  }

  // ── A card full size ──────────────────────────────────────────────────────────────────────────────────────────────

  /** Hover (or focus) shows the card full size in the card panel, on the side away from what is being looked at. */
  /** The builder's preview: one fixed place, left of the deck, showing the card last pointed at full size. */
  let previewed: string | null = null;
  function setPreview(cardId: string | null): void {
    if (!builder) return;
    const id = cardId ?? previewed ?? builder.draft.identityCardId;
    const card = cardById(id);
    if (!card) return;
    previewed = id;
    const img = $<HTMLImageElement>("preview-img");
    const url = cardArtUrl(card) || PLAYER_BACK_URL;
    if (img.getAttribute("src") !== url) {
      img.src = url;
      img.onerror = () => {
        if (!img.src.endsWith(PLAYER_BACK_URL)) img.src = PLAYER_BACK_URL;
      };
    }
    img.alt = card.name;
    $("preview-name").textContent = card.name;
    const draft = builder.draft;
    let count = "";
    if (card.type === "hero_identity") count = `${heroName(draft.identityCardId)}: the hero this deck is for.`;
    else if (isOwnCard(draft, card))
      count = `${heroName(draft.identityCardId)}'s own card: ${quantityOf(draft, id)} in the deck, always.`;
    else {
      const n = quantityOf(draft, id);
      const most = n + copiesLeft(draft, id);
      count =
        n > 0 ? `${n} of ${most} in your deck` : most > 0 ? `Not in your deck · up to ${most}` : "Not in your deck";
    }
    $("preview-count").textContent = count;
  }

  function showPanel(cardId: string, from: HTMLElement): void {
    // In the builder the card shows in the fixed preview, never floating over the screen (Adam, 2026-12-01).
    if (builder) {
      setPreview(cardId);
      return;
    }
    const card = cardById(cardId);
    if (!card || !window.matchMedia("(min-width: 900px)").matches) return;
    const panel = $("card-panel");
    const img = $<HTMLImageElement>("card-panel-img");
    const url = cardArtUrl(card);
    if (img.getAttribute("src") !== url) img.src = url;
    img.alt = cardById(cardId)?.name ?? "";
    const rect = from.getBoundingClientRect();
    panel.dataset.side = rect.left + rect.width / 2 < window.innerWidth / 2 ? "right" : "left";
    panel.hidden = false;
  }

  function hidePanel(): void {
    $("card-panel").hidden = true;
  }

  let zoomed: string | null = null;
  /** The card shown full size, while the dialog is open (its close handler runs a moment after Escape). */
  const openZoomCard = (): string | null => ($<HTMLDialogElement>("zoom").open ? zoomed : null);
  /** What had the focus when the card opened full size, to hand it back on close. */
  let zoomOpener: string | null = null;

  function openZoom(cardId: string): void {
    zoomOpener = focusKey();
    zoomed = cardId;
    renderZoom(cardId);
    const dialog = $<HTMLDialogElement>("zoom");
    if (!dialog.open) dialog.showModal();
    hidePanel();
    const addButton = $<HTMLButtonElement>("zoom-add");
    (addButton.disabled ? $("zoom-close") : addButton).focus();
  }

  function renderZoom(cardId: string): void {
    const card = cardById(cardId);
    if (!card || !builder) return;
    $<HTMLImageElement>("zoom-img").src = cardArtUrl(card);
    $<HTMLImageElement>("zoom-img").alt = card.name;
    $("zoom-name").textContent = card.name;
    const n = quantityOf(builder.draft, cardId);
    const fixed = isOwnCard(builder.draft, card);
    $("zoom-count").textContent = fixed
      ? `${n} in the deck: one of ${heroName(builder.draft.identityCardId)}'s own cards, always in it.`
      : `${n} in the deck.`;
    // Chromium drops the focus to the page the moment a focused button is disabled, so note who had it first.
    const hadFocus = document.activeElement;
    $<HTMLButtonElement>("zoom-add").disabled = copiesLeft(builder.draft, cardId) <= 0;
    $<HTMLButtonElement>("zoom-remove").disabled = !canRemove(builder.draft, cardId);
    // However the copy went in or out (a click, a key, the pad), a button that has just greyed out under the focus hands
    // it on.
    if ($<HTMLDialogElement>("zoom").open) keepZoomFocus(hadFocus);
  }

  function closeZoom(): void {
    const dialog = $<HTMLDialogElement>("zoom");
    if (dialog.open) dialog.close();
  }

  $("zoom").addEventListener("close", () => {
    const byKey = (key: string | null): HTMLElement | null =>
      key ? host.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`) : null;
    const back =
      byKey(zoomOpener) ??
      byKey(zoomed && `card:${zoomed}`) ??
      byKey(zoomed && `tray:${zoomed}`) ??
      byKey(zoomed && `own:${zoomed}`);
    zoomed = null;
    zoomOpener = null;
    const target = back ?? $("binder-cards").querySelector<HTMLElement>('[data-focus^="card:"]');
    target?.focus();
    // The browser hands the focus back to whatever had it when the dialog opened; when a copy went in or out meanwhile,
    // that card was redrawn and the old one is gone, so the focus can land on the page. Put it on the card again once the
    // browser is done.
    setTimeout(() => {
      if (target?.isConnected && document.activeElement !== target && !host.querySelector("dialog[open]")) {
        target.focus();
      }
    }, 0);
  });
  /** A zoom button that has just greyed itself out hands the focus to one that still works. */
  function keepZoomFocus(hadFocus: Element | null): void {
    const focused = hadFocus as HTMLButtonElement | null;
    if (!focused?.disabled) return;
    const other = [$<HTMLButtonElement>("zoom-add"), $<HTMLButtonElement>("zoom-remove")].find((b) => !b.disabled);
    (other ?? $("zoom-close")).focus();
  }
  $("zoom-add").addEventListener("click", () => zoomed && add(zoomed));
  $("zoom-remove").addEventListener("click", () => zoomed && remove(zoomed));
  $("zoom-close").addEventListener("click", closeZoom);

  // ── Focus ─────────────────────────────────────────────────────────────────────────────────────────────────────────

  const focusKey = (): string | null => (document.activeElement as HTMLElement | null)?.dataset?.focus ?? null;

  function restoreFocus(key: string | null): void {
    if (!key) return;
    const el = host.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`);
    if (el && el !== document.activeElement) el.focus({ preventScroll: true });
    else if (!el && key.startsWith("tray:")) {
      // The last copy left the tray: the focus goes to the card in the binder, else the next tray line.
      const card = host.querySelector<HTMLElement>(`[data-focus="card:${CSS.escape(key.slice(5))}"]`);
      (card ?? host.querySelector<HTMLElement>(".tray-line"))?.focus({ preventScroll: true });
    }
  }

  function focusFirstCard(): void {
    const first =
      $("binder-cards").querySelector<HTMLElement>('[data-focus^="card:"]') ??
      $("pool-filters").querySelector<HTMLElement>(".pool-chip");
    first?.focus({ preventScroll: true });
  }

  /** Every control the arrows and the D-pad can stop on, in the open dialog when there is one. */
  function stops(): HTMLElement[] {
    const scope =
      host.querySelector<HTMLElement>("dialog[open]") ??
      (host.dataset.view === "builder" ? $("view-builder") : $("view-heroes"));
    return [...scope.querySelectorAll<HTMLElement>("button:not([disabled]):not([tabindex='-1']), input")].filter(
      (el) => el.offsetParent !== null || el.getClientRects().length > 0,
    );
  }

  function moveFocus(direction: FocusDirection): void {
    const all = stops();
    const current = document.activeElement as HTMLElement | null;
    if (!current || !all.includes(current)) {
      (all.find((el) => el.dataset.focus?.startsWith("card:")) ?? all[0])?.focus();
      return;
    }
    const rects = all.filter((el) => el !== current).map((el) => ({ key: el, rect: rectOf(el) }));
    const next = spatialPick(rects, rectOf(current), direction) ?? spatialPick(rects, rectOf(current), direction, true);
    if (next) {
      next.focus({ preventScroll: true });
      next.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  const rectOf = (el: HTMLElement): { x: number; y: number; width: number; height: number } => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  };

  /** The card the focus is on (a binder card or a tray line), for take out and full size. */
  const focusedCard = (): string | null => (document.activeElement as HTMLElement | null)?.dataset?.deckCard ?? null;

  // ── Input ─────────────────────────────────────────────────────────────────────────────────────────────────────────

  /** The card a control shows: a binder card or tray line (`data-deck-card`), or a hero box (`data-preview`). */
  const previewOf = (el: HTMLElement): string | undefined => el.dataset.deckCard ?? el.dataset.preview;
  const PREVIEWS = "[data-deck-card], [data-preview]";

  host.addEventListener("pointerover", (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>(PREVIEWS);
    if (!el || event.pointerType !== "mouse") return;
    setInput("mouse");
    showPanel(previewOf(el)!, el);
  });
  host.addEventListener("pointerout", (event) => {
    const el = (event.target as HTMLElement).closest<HTMLElement>(PREVIEWS);
    const to = (event.relatedTarget as HTMLElement | null)?.closest?.(PREVIEWS);
    if (el && !to) {
      const focused = document.activeElement as HTMLElement | null;
      const shown = focused ? previewOf(focused) : undefined;
      if (focused && shown && focusDriven()) showPanel(shown, focused);
      else hidePanel();
    }
  });
  host.addEventListener("focusin", (event) => {
    const el = event.target as HTMLElement;
    const shown = previewOf(el);
    if (shown && (focusDriven() || builder)) showPanel(shown, el);
    else if (!shown) hidePanel();
  });

  /** Mouse, keyboard or pad: hover previews only follow the focus when it was moved by keys or a pad. */
  const setInput = (kind: "mouse" | "keys" | "pad"): void => {
    if (host.dataset.input === kind) return;
    host.dataset.input = kind;
    // The button guide shows the keys or the pad's buttons, whichever is in the player's hands.
    if (builder) renderLayoutGuide();
    // A panel the keys or the pad opened goes when the mouse takes over; hovering opens its own.
    if (kind === "mouse") hidePanel();
    else {
      const focused = document.activeElement as HTMLElement | null;
      const shown = focused ? previewOf(focused) : undefined;
      if (focused && shown) showPanel(shown, focused);
    }
  };
  /** Whether the focus was last moved by the keyboard or a pad (not on page load, not by the mouse). */
  const focusDriven = (): boolean => {
    const input = host.dataset.input;
    return input === "keys" || input === "pad";
  };
  host.addEventListener("pointerdown", () => setInput("mouse"));
  host.addEventListener("mousemove", () => setInput("mouse"), { passive: true });

  /** A key while the screen is up: true if it was used (the room then leaves it alone). */
  function handleKey(event: KeyboardEvent): boolean {
    if (inRoom && !builder) return false;
    if (event.target instanceof HTMLInputElement) {
      if (event.key === "Enter") {
        event.preventDefault();
        void save();
      } else if (event.key === "Escape") {
        event.preventDefault();
        (event.target as HTMLInputElement).blur();
      }
      // Typing stays in the name: nothing else hears it.
      return true;
    }
    if (
      builder &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === "z" &&
      !host.querySelector("dialog[open]")
    ) {
      event.preventDefault();
      undo();
      return true;
    }
    // Leave the browser's own shortcuts alone (Ctrl+minus zooms out, Ctrl+F finds).
    if ((event.ctrlKey || event.metaKey || event.altKey) && !event.getModifierState("AltGraph")) return false;
    setInput("keys");
    const arrows: Record<string, FocusDirection> = {
      ArrowUp: "up",
      ArrowDown: "down",
      ArrowLeft: "left",
      ArrowRight: "right",
    };
    const direction = arrows[event.key];
    if (direction) {
      event.preventDefault();
      moveFocus(direction);
      return true;
    }
    if (event.key === "Escape") {
      // A dialog closes itself on Escape: the key is used, so the room doesn't also step back.
      if (host.querySelector("dialog[open]")) return true;
      event.preventDefault();
      if (builder) void back();
      else if (chosenHero) closeDeckChoice();
      else return false;
      return true;
    }
    if (!builder || host.querySelector("dialog[open]:not(#zoom)")) return false;
    const card = focusedCard() ?? openZoomCard();
    if ((event.key === "Delete" || event.key === "Backspace" || event.key === "-") && card) {
      event.preventDefault();
      remove(card);
      return true;
    }
    if ((event.key === "+" || event.key === "=") && card) {
      event.preventDefault();
      add(card);
      return true;
    }
    if ((event.key === "[" || event.key === "]") && !host.querySelector("dialog[open]")) {
      event.preventDefault();
      stepKind(event.key === "]" ? 1 : -1);
      return true;
    }
    if ((event.key === "PageUp" || event.key === "PageDown") && !host.querySelector("dialog[open]")) {
      event.preventDefault();
      stepCost(event.key === "PageDown" ? 1 : -1);
      return true;
    }
    if (
      (event.key === "q" || event.key === "Q" || event.key === "e" || event.key === "E") &&
      !host.querySelector("dialog[open]")
    ) {
      event.preventDefault();
      stepSplit(event.key.toLowerCase() === "q" ? -1 : 1);
      return true;
    }
    if ((event.key === "v" || event.key === "V") && !host.querySelector("dialog[open]")) {
      event.preventDefault();
      setView(builder.view === "cards" ? "list" : "cards");
      return true;
    }
    if ((event.key === "f" || event.key === "F") && card) {
      event.preventDefault();
      if (openZoomCard()) closeZoom();
      else openZoom(card);
      return true;
    }
    return false;
  }
  if (!inRoom) document.addEventListener("keydown", (event) => void handleKey(event));

  // A soft click for every other button here (filters, sorts, views, dialogs); the cards, the copies picker, Save,
  // Undo and an aspect play their own (Adam, 2026-12-01: "add some sound ... clicking on stuff").
  host.addEventListener(
    "click",
    (event) => {
      const button = (event.target as HTMLElement | null)?.closest?.("button");
      if (!button || button.disabled || button.getAttribute("aria-disabled") === "true") return;
      if (button.closest("[data-deck-card], .row-qty, .aspect-tile, #deck-save, #deck-undo")) return;
      sfx.play("select");
    },
    { capture: true },
  );
  $("builder-back").addEventListener("click", () => void back());
  $("deck-save").addEventListener("click", () => void save());
  $("deck-undo").addEventListener("click", undo);
  $("deck-view-all").addEventListener("click", () => setDeckView("all"));
  $("deck-hide-hero").addEventListener("click", toggleHideHero);
  $("deck-sort-cost").addEventListener("click", () => setDeckSort("cost"));
  $("deck-sort-name").addEventListener("click", () => setDeckSort("name"));
  $("aspect-close").addEventListener("click", () => $<HTMLDialogElement>("aspect-dialog").close());
  // A press outside a dialog's box closes it, as everywhere on the table (Adam, 2026-12-01); for a question, that is
  // the answer No.
  for (const id of ["aspect-dialog", "confirm", "zoom"]) {
    const dialog = host.querySelector<HTMLDialogElement>(`#${id}`);
    dialog?.addEventListener("click", (event) => {
      if (event.target !== dialog || !dialog.open) return;
      const box = dialog.getBoundingClientRect();
      const inside =
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom;
      if (!inside) dialog.close();
    });
  }
  $("deck-view-type").addEventListener("click", () => setDeckView("type"));
  $("deck-duplicate").addEventListener("click", duplicate);
  $("deck-delete").addEventListener("click", () => void deleteDeck());
  $("deck-aspect").addEventListener("click", openAspectChoice);
  $("view-cards").addEventListener("click", () => setView("cards"));
  $("view-list").addEventListener("click", () => setView("list"));
  $("aspect-dialog").addEventListener("close", () => {
    // The browser hands the focus back to what had it before (nothing, for a new deck): the pool's first card instead,
    // once the browser is done.
    setTimeout(() => {
      if (builder && !host.querySelector("dialog[open]") && !host.contains(document.activeElement)) focusFirstCard();
    }, 0);
  });
  $("pool-clear").addEventListener("click", () => {
    if (!builder) return;
    builder.filter = NO_FILTER;
    renderBuilder();
    focusFirstCard();
  });

  // ── Controller ────────────────────────────────────────────────────────────────────────────────────────────────────

  const pads = createPadReader();

  let lastLayer: PadLayer | null = null;

  function padLoop(now: number): void {
    const list = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    // In the room, only while the builder is up (the reader still reads, so a held button isn't a fresh press later).
    const live = !inRoom || (builder !== null && host.isConnected && !host.hidden);
    const frame = pads.read(list, now, DEFAULT_PAD_SETTINGS, live);
    if (live) {
      if (frame.touched) setInput("pad");
      // In the room the table's controller moves the focus and presses A; here, the page's own loop does.
      if (frame.move && !inRoom) moveFocus(frame.move);
      for (const press of frame.presses) padPress(press);
      // LT / RT step the cost filter, once per pull (the triggers are holds to the pad reader, not presses).
      if (frame.layer !== lastLayer && frame.layer && builder && !host.querySelector("dialog[open]")) {
        stepCost(frame.layer === "rt" ? 1 : -1);
      }
    }
    lastLayer = frame.layer;
    requestAnimationFrame(padLoop);
  }

  function padPress(button: number): void {
    const dialog = host.querySelector<HTMLDialogElement>("dialog[open]");
    const focused = document.activeElement as HTMLElement | null;
    switch (button) {
      case GAMEPAD_BUTTON.a:
        if (inRoom) return;
        if (focused instanceof HTMLButtonElement) focused.click();
        else if (focused instanceof HTMLInputElement) void save();
        return;
      case GAMEPAD_BUTTON.b:
        // In the room the table's controller sends B to the room's Back (the bench's `back`), except while a dialog is
        // open, which it leaves alone: then it is this screen's.
        if (inRoom && !dialog) return;
        if (dialog) {
          if (dialog.id === "confirm") $("confirm-no").click();
          else dialog.close();
        } else if (builder) void back();
        else if (chosenHero) closeDeckChoice();
        return;
      case GAMEPAD_BUTTON.x: {
        const card = focusedCard() ?? openZoomCard();
        if (card && builder) remove(card);
        return;
      }
      case GAMEPAD_BUTTON.y: {
        if (dialog?.id === "zoom") closeZoom();
        else {
          const card = focusedCard();
          if (card && builder) openZoom(card);
        }
        return;
      }
      case GAMEPAD_BUTTON.view:
        if (builder && !dialog) setView(builder.view === "cards" ? "list" : "cards");
        return;
      case GAMEPAD_BUTTON.l3:
        if (builder && !dialog) stepSplit(-1);
        return;
      case GAMEPAD_BUTTON.r3:
        if (builder && !dialog) stepSplit(1);
        return;
      case GAMEPAD_BUTTON.l1:
        if (builder && !dialog) stepKind(-1);
        return;
      case GAMEPAD_BUTTON.r1:
        if (builder && !dialog) stepKind(1);
        return;
    }
  }

  function startPage(): void {
    renderHeroes();
    renderDeckChoice();
    const params = new URLSearchParams(location.search);
    const hero = params.get("hero");
    const deck = params.get("deck");
    if (hero && offeredHeroes.some((h) => h.identityCardId === hero)) {
      const name = heroName(hero);
      if (deck === "starter")
        openBuilder(starterDraft(hero), null, `${name} ${aspectNames(heroOf(hero).starterAspects)}`, true);
      else if (deck === "new") openBuilder(ownCardsDraft(hero), null, `${name} deck`);
      else if (deck && store.get(deck)?.identityCardId === hero) openSaved(store.get(deck)!);
      else pickHero(hero);
    } else {
      $("hero-boxes").querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    }
  }

  if (options.backLabel) $("builder-back").textContent = options.backLabel;
  if (inRoom) host.hidden = true;
  else startPage();
  requestAnimationFrame(padLoop);

  return {
    open(identityCardId, deck) {
      const hero = heroOf(identityCardId);
      // Over the room it fades in once its first cards have their pictures, rather than cutting in half drawn
      // (Adam, 2026-12-01: "a bit of a stutter ... a smoother transition ... more premium").
      if (inRoom) host.dataset.entering = "";
      host.hidden = false;
      if (deck === "starter")
        openBuilder(starterDraft(identityCardId), null, `${hero.name} ${aspectNames(hero.starterAspects)}`, true);
      else if (deck === "new")
        openBuilder(
          ownCardsDraft(identityCardId),
          null,
          freeName(
            `${hero.name} deck`,
            store.list().map((d) => d.name),
          ),
        );
      else {
        const saved = store.get(deck);
        if (saved) openSaved(saved);
      }
      if (inRoom) void revealWhenDrawn();
    },
    key: handleKey,
    back() {
      const dialog = host.querySelector<HTMLDialogElement>("dialog[open]");
      if (dialog) {
        if (dialog.id === "confirm") $("confirm-no").click();
        else dialog.close();
        return true;
      }
      if (!builder) return false;
      void back();
      return true;
    },
    isOpen: () => builder !== null,
    warm(identityCardId) {
      if (warmed.has(identityCardId)) return;
      warmed.add(identityCardId);
      const draft = ownCardsDraft(identityCardId);
      const pictures: HTMLImageElement[] = [];
      for (const line of draft.cards) {
        const card = cardById(line.cardId as string);
        if (card)
          for (let copy = 0; copy < line.quantity; copy++)
            pictures.push(cardPicture(card, `deck-card-art copy-${copy}`));
      }
      for (const entry of poolPage(draft)) pictures.push(cardPicture(entry.card, "binder-card-art"));
      // One at a time, so the room keeps its frame rate while they decode.
      void pictures.reduce<Promise<unknown>>(
        (before, img) => before.then(() => img.decode().catch(() => {})),
        Promise.resolve(),
      );
    },
  };
}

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
 *                  V cards / list · T deck / sample hand · R draw again · F full size · Q / E more deck / more cards
 *   Controller     D-pad moves · A adds · X takes out (draws again in the sample hand) · LB / RB kind · LT / RT cost ·
 *                  View cards / list · Menu deck / sample hand · L3 / R3 more deck / more cards · Y full size · B back
 *
 * It lives in two places. On its own page (`decks-page.ts`, `battle/decks.html`) it offers the whole Core Set pool,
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
import { cardArtUrl, PLAYER_BACK_URL } from "./card-art.js";
import {
  ASPECT_NAMES,
  DECK_KINDS,
  KIND_NAMES,
  NO_FILTER,
  costOf,
  handSizesOf,
  openingOdds,
  resourcesOf,
  shuffledDeck,
  traitsOf,
  type BinderCard,
  aspectCardCount,
  copiesLeavingFor,
  poolPage,
  deckSplit,
  heroBand,
  BUILDER_ASPECTS,
  BUILDER_HEROES,
  COST_BUCKETS,
  DECK_MAX_CARDS,
  DECK_MIN_CARDS,
  addCopy,
  cardById,
  cardCount,
  chooseAspect,
  copiesLeft,
  deckChart,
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
}

const TEMPLATE = `
<section class="decks-heroes" id="view-heroes" aria-labelledby="heroes-title">
  <header class="decks-head">
    <h1 id="heroes-title">Heroes &amp; Decks</h1>
    <p class="decks-sub">Pick a hero, then a deck to play or build.</p>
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
    <div class="builder-actions">
      <button type="button" class="btn btn-ghost" id="deck-test-hand" title="Draw a sample opening hand (T)">Test hand</button>
      <button type="button" class="btn btn-primary" id="deck-save">Save</button>
      <button type="button" class="btn btn-secondary" id="deck-duplicate">Duplicate</button>
      <button type="button" class="btn btn-ghost" id="deck-delete">Delete</button>
    </div>
    <span class="builder-notice" id="builder-notice" role="status" aria-live="polite"></span>
  </header>

  <div class="builder-body" id="builder-body" data-split="even">
    <aside class="preview" id="preview" aria-label="The card pointed at" aria-live="polite">
      <div class="preview-card"><img id="preview-img" alt="" /></div>
      <h2 class="preview-name" id="preview-name"></h2>
      <p class="preview-count" id="preview-count"></p>
    </aside>

    <aside class="tray" id="tray" aria-label="Your deck">
      <div class="tray-head">
        <h2>Your deck</h2>
        <p class="tray-total" id="tray-total"></p>
      </div>
      <p class="tray-split" id="tray-split"></p>
      <div class="split-bar" id="split-bar" aria-hidden="true">
        <i class="split-hero"></i><i class="split-yours"></i><i class="split-range"></i>
      </div>
      <div class="tray-tabs" role="tablist" aria-label="Your deck">
        <button type="button" role="tab" id="tray-tab-deck" data-focus="tray-tab:deck">Deck</button>
        <button type="button" role="tab" id="tray-tab-hand" data-focus="tray-tab:hand">Sample hand</button>
      </div>
      <div class="tray-panel" id="tray-deck" role="tabpanel" aria-labelledby="tray-tab-deck">
        <div class="tray-chart" id="tray-chart" aria-label="Costs and resources"></div>
        <div class="tray-scroll">
          <div class="tray-groups" id="tray-groups"></div>
          <section class="hero-band" id="hero-band" aria-labelledby="hero-band-title"></section>
        </div>
      </div>
      <div class="tray-panel hand-panel" id="tray-hand" role="tabpanel" aria-labelledby="tray-tab-hand" hidden></div>
    </aside>

    <section class="binder" id="binder" aria-labelledby="binder-title">
      <h2 class="binder-title" id="binder-title">Cards you can add</h2>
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
  <h2 id="aspect-dialog-title">Choose the deck's aspect</h2>
  <p class="aspect-dialog-sub" id="aspect-dialog-sub"></p>
  <div class="aspect-tiles" id="aspect-tiles"></div>
  <div class="confirm-actions">
    <button type="button" class="btn btn-secondary" id="aspect-cancel">Cancel</button>
  </div>
</dialog>

<dialog class="confirm" id="confirm" aria-labelledby="confirm-text">
  <p id="confirm-text"></p>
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
    /** The deck pane: the deck itself, or a sample opening hand. */
    trayTab: "deck" | "hand";
    /** The sample hand: its shuffle, the form whose hand size it draws, and cards drawn on top of that. */
    hand: { seed: number; form: "hero" | "alterEgo"; extra: number };
  }

  const freshSeed = (): number => Math.floor(Math.random() * 2 ** 31);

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
    cards: "Cards big",
  };
  const LAYOUT_KEY = "mc-table.decks.layout";
  interface Layout {
    split: Split;
    heroFolded: boolean;
    chartFolded: boolean;
  }
  const layout: Layout = (() => {
    const fallback: Layout = { split: "even", heroFolded: false, chartFolded: false };
    try {
      const kept = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? "null") as Partial<Layout> | null;
      if (!kept) return fallback;
      return {
        split: SPLITS.includes(kept.split as Split) ? (kept.split as Split) : "even",
        heroFolded: kept.heroFolded === true,
        chartFolded: kept.chartFolded === true,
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

  /** Steps the split one place: -1 gives the deck more room, +1 the cards to add. */
  function stepSplit(step: -1 | 1): void {
    const next = SPLITS[SPLITS.indexOf(layout.split) + step];
    if (next) setSplit(next);
  }

  function setSplit(split: Split): void {
    if (!builder || layout.split === split) return;
    const keep = focusKey();
    layout.split = split;
    keepLayout();
    renderTray();
    renderLayoutGuide();
    restoreFocus(keep);
  }

  /** The button guide at the foot of the screen: the three layouts, with the keys (or pad buttons) that step them. */
  function renderLayoutGuide(): void {
    $("builder-body").dataset.split = layout.split;
    const pad = host.dataset.input === "pad";
    const key = (keyCap: string, padCap: string, label: string, step: -1 | 1): HTMLButtonElement => {
      const button = h(
        "button",
        {
          type: "button",
          class: "guide-key",
          "data-focus": `guide:${step}`,
          "aria-label": label,
          disabled: SPLITS[SPLITS.indexOf(layout.split) + step] ? undefined : true,
        },
        h("kbd", { text: pad ? padCap : keyCap }),
        h("span", { text: label }),
      );
      button.addEventListener("click", () => stepSplit(step));
      return button;
    };
    $("layout-guide").replaceChildren(
      key("Q", "LS", "More deck", -1),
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
              "aria-pressed": String(layout.split === split),
              "aria-label": SPLIT_NAMES[split],
              title: SPLIT_NAMES[split],
            },
            h("i", { class: "layout-deck" }),
            h("i", { class: "layout-cards" }),
          );
          button.addEventListener("click", () => setSplit(split));
          return button;
        }),
      ),
      key("E", "RS", "More cards", 1),
    );
  }

  function toggleFold(part: "hero" | "chart"): void {
    if (!builder) return;
    const keep = focusKey();
    if (part === "hero") layout.heroFolded = !layout.heroFolded;
    else layout.chartFolded = !layout.chartFolded;
    keepLayout();
    renderTray();
    restoreFocus(keep);
  }

  const heroName = (identityCardId: string): string => heroOf(identityCardId).name;
  const aspectOfDraft = (draft: Draft): CoreAspect | undefined => draft.aspects[0];
  const nowIso = (): string => new Date().toISOString();
  const newId = (): string =>
    globalThis.crypto?.randomUUID?.() ?? `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  // ── Pictures ──────────────────────────────────────────────────────────────────────────────────────────────────────

  /** One picture element per card and place, kept across redraws so adding a copy never makes the binder flicker. */
  const pictures = new Map<string, HTMLImageElement>();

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
            text: saved === 0 ? ASPECT_NAMES[hero.starterAspect] : `${saved} saved deck${saved === 1 ? "" : "s"}`,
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
      option("starter", "Starter deck", `${ASPECT_NAMES[hero.starterAspect]}, as printed`, () =>
        openBuilder(starterDraft(hero.identityCardId), null, `${hero.name} ${ASPECT_NAMES[hero.starterAspect]}`),
      ),
      ...saved.map((deck) => {
        const legal = legalityOf(deck).legal;
        const aspect = deck.aspects[0];
        return option(
          deck.id,
          deck.name,
          `${cardCount(deck)} cards${aspect ? `, ${ASPECT_NAMES[aspect]}` : ""}${legal ? "" : " · not legal yet"}`,
          () => openSaved(deck),
        );
      }),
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
    );
  }

  function openSaved(deck: SavedDeck): void {
    openBuilder({ identityCardId: deck.identityCardId, aspects: deck.aspects, cards: deck.cards }, deck.id, deck.name);
  }

  // ── The builder ───────────────────────────────────────────────────────────────────────────────────────────────────

  function openBuilder(draft: Draft, savedId: string | null, name: string): void {
    previewed = null;
    chosenHero = draft.identityCardId;
    builder = {
      draft,
      base: draft,
      savedId,
      savedName: name,
      filter: NO_FILTER,
      view: builder?.view ?? "cards",
      trayTab: "deck",
      hand: { seed: freshSeed(), form: "hero", extra: 0 },
    };
    $<HTMLInputElement>("deck-name").value = name;
    notice("");
    syncSavedButtons();
    showView("builder");
    renderBuilder();
    // A new deck chooses its aspect first (deck builder design, 2026-11-30): the pool is that aspect and Basic. Closing
    // the choice puts the focus on the pool (its close handler), without scrolling the page to wherever it was.
    if (!aspectOfDraft(draft) && offeredAspects.length > 0) openAspectChoice();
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
      h("i", { "aria-hidden": "true" }),
      aspect ? ASPECT_NAMES[aspect] : "Choose an aspect",
      h("em", { text: aspect ? "Change" : "" }),
    );
    badge.setAttribute(
      "aria-label",
      aspect ? `Aspect: ${ASPECT_NAMES[aspect]}. Change it` : "Choose the deck's aspect",
    );

    renderFilters(b);
    const everything = poolPage(b.draft);
    const page = poolPage(b.draft, b.filter);
    const filtered = b.filter.kind !== null || b.filter.cost !== null || b.filter.source !== null;
    $("pool-count").textContent = filtered
      ? `${page.length} of ${everything.length} cards match`
      : `${everything.length} cards for ${heroName(b.draft.identityCardId)}${aspect ? ` · ${ASPECT_NAMES[aspect]}` : ", Basic only until you choose an aspect"}`;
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
    if (!builder) return;
    let draft = builder.draft;
    while (quantityOf(draft, cardId) > n && canRemove(draft, cardId)) draft = removeCopy(draft, cardId);
    while (quantityOf(draft, cardId) < n && copiesLeft(draft, cardId) > 0) draft = addCopy(draft, cardId);
    if (draft === builder.draft) return;
    builder.draft = draft;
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

  function setTrayTab(tab: "deck" | "hand"): void {
    if (!builder) return;
    builder.trayTab = tab;
    renderTray();
  }

  /** The sample hand: drawn from the deck as it stands, at the hero's hand size (or the alter ego's), plus any extra. */
  function renderHand(): void {
    if (!builder) return;
    const b = builder;
    const sizes = handSizesOf(b.draft.identityCardId);
    const base = b.hand.form === "hero" ? sizes.hero : sizes.alterEgo;
    const drawn = shuffledDeck(b.draft, b.hand.seed).slice(0, base + b.hand.extra);
    const own = drawn.filter((id) => {
      const card = cardById(id);
      return card !== undefined && isOwnCard(b.draft, card);
    }).length;
    const odds = openingOdds(b.draft, base);
    const percent = (p: number): string => `${Math.round(p * 100)}%`;
    const button = (key: string, label: string, press: () => void, pressed?: boolean): HTMLButtonElement => {
      const el = h("button", {
        type: "button",
        class: "pool-chip",
        "data-focus": key,
        "aria-pressed": pressed === undefined ? undefined : String(pressed),
        text: label,
      });
      el.addEventListener("click", press);
      return el;
    };
    const form = (which: "hero" | "alterEgo"): void => {
      b.hand = { ...b.hand, form: which, extra: 0 };
      renderTray();
    };
    $("tray-hand").replaceChildren(
      h(
        "div",
        { class: "hand-controls" },
        button(`hand:form-hero`, `As ${sizes.heroName} · ${sizes.hero}`, () => form("hero"), b.hand.form === "hero"),
        button(
          `hand:form-alter`,
          `As ${sizes.alterEgoName} · ${sizes.alterEgo}`,
          () => form("alterEgo"),
          b.hand.form === "alterEgo",
        ),
        button("hand:again", "Draw again", drawAgain),
        button("hand:more", "+1 card", () => {
          b.hand = { ...b.hand, extra: b.hand.extra + 1 };
          renderTray();
        }),
      ),
      h(
        "div",
        { class: "hand-cards", role: "list", "aria-label": "The hand" },
        ...drawn.map((id, i) => {
          const card = cardById(id)!;
          const mine = isOwnCard(b.draft, card);
          const el = h(
            "button",
            {
              type: "button",
              class: "hand-card",
              role: "listitem",
              "data-deck-card": id,
              "data-focus": `hand:${i}`,
              "data-own": mine,
              "aria-label": `${card.name}${mine ? `, one of ${sizes.heroName}'s own cards` : ""}: full size`,
            },
            cardPicture(card, "hand-card-art"),
            h("span", { class: "hand-card-name", text: card.name }),
          );
          el.addEventListener("click", () => openZoom(id));
          return el;
        }),
      ),
      h(
        "p",
        { class: "hand-stat" },
        `${heroName(b.draft.identityCardId)}'s own cards in this hand: `,
        h("b", { text: `${own} of ${drawn.length}` }),
        " (marked blue).",
      ),
      h(
        "p",
        { class: "hand-stat" },
        `In an opening hand of ${base}: at least one ally `,
        h("b", { text: percent(odds.ally) }),
        `, at least one of ${heroName(b.draft.identityCardId)}'s own cards `,
        h("b", { text: percent(odds.own) }),
        ".",
      ),
    );
  }

  function drawAgain(): void {
    if (!builder) return;
    builder.hand = { ...builder.hand, seed: freshSeed(), extra: 0 };
    renderTray();
  }

  function renderTray(): void {
    if (!builder) return;
    const draft = builder.draft;
    const onHand = builder.trayTab === "hand";
    $("tray-tab-deck").setAttribute("aria-selected", String(!onHand));
    $("tray-tab-hand").setAttribute("aria-selected", String(onHand));
    $("tray-deck").hidden = onHand;
    $("tray-hand").hidden = !onHand;
    if (onHand) {
      const keep = focusKey();
      renderHand();
      restoreFocus(keep);
    }
    const split = deckSplit(draft);
    const total = $("tray-total");
    total.textContent = `${split.total} cards`;
    // Coloured by the engine's verdict on size, not by a count of our own.
    const sizeWrong = legalityOf(draft).problems.some((problem) => problem.code === "deck_size");
    total.dataset.range = sizeWrong ? "wrong" : "ok";
    $("tray-split").textContent =
      `${split.hero} ${heroName(draft.identityCardId)} + ${split.yours} yours · ${DECK_MIN_CARDS} to ${DECK_MAX_CARDS}`;
    // The bar fills from the hero's cards (which every deck of theirs starts with) and marks the legal size band.
    const scale = Math.max(DECK_MAX_CARDS, split.total);
    const pct = (n: number): string => `${((n / scale) * 100).toFixed(2)}%`;
    const bar = $("split-bar");
    bar.style.setProperty("--hero-w", pct(split.hero));
    bar.style.setProperty("--yours-w", pct(split.yours));
    bar.style.setProperty("--range-from", pct(DECK_MIN_CARDS));
    bar.style.setProperty("--range-w", pct(DECK_MAX_CARDS - DECK_MIN_CARDS));

    const chart = deckChart(draft);
    const top = Math.max(1, ...chart.costs);
    const bars = h(
      "div",
      { class: "cost-bars", role: "img", "aria-label": costSummary(chart.costs, chart.heroCosts) },
      ...chart.costs.map((n, i) => {
        const own = chart.heroCosts[i] ?? 0;
        return h(
          "span",
          { class: "cost-bar" },
          h("b", { text: String(n) }),
          h(
            "span",
            { class: "cost-stack", style: `height:${Math.round((n / top) * 100)}%` },
            h("i", { class: "cost-yours", style: `flex-grow:${n - own}` }),
            h("i", { class: "cost-hero", style: `flex-grow:${own}` }),
          ),
          h("small", { text: COST_BUCKETS[i]! }),
        );
      }),
    );
    const resources = h(
      "div",
      { class: "resource-chips" },
      ...(["physical", "mental", "energy", "wild"] as const).map((kind) =>
        h(
          "span",
          { class: "resource-chip", "data-resource": kind, title: `${kind} resources` },
          h("i"),
          h("span", { text: `${chart.resources[kind]}` }),
          h("span", { class: "visually-hidden", text: ` ${kind}` }),
        ),
      ),
    );
    const chartFold = h(
      "button",
      {
        type: "button",
        class: "chart-title fold-head",
        "data-focus": "fold:chart",
        "aria-expanded": String(!layout.chartFolded),
        title: layout.chartFolded ? "Show the costs and resources" : "Fold the costs and resources away",
      },
      h("i", { class: "fold-mark", "aria-hidden": "true" }),
      "Costs ",
      h("span", { class: "chart-key", text: `${heroName(draft.identityCardId)}'s striped` }),
    );
    chartFold.addEventListener("click", () => toggleFold("chart"));
    $("tray-chart").dataset.folded = String(layout.chartFolded);
    $("tray-chart").replaceChildren(chartFold, ...(layout.chartFolded ? [] : [bars, resources]));

    renderHeroBand();

    const groups = trayGroups(draft);
    const deckLine = (line: (typeof groups)[number]["lines"][number]): HTMLElement => {
      const button = deckStrip(line.cardId, line.name, line.cost, line.quantity, false);
      button.addEventListener("click", () => remove(line.cardId));
      return h("li", {}, button);
    };
    $("tray-groups").replaceChildren(
      h("h3", { class: "tray-groups-title" }, "Your cards", h("span", { text: String(split.yours) })),
      ...(groups.length === 0
        ? [h("p", { class: "tray-empty", text: "None yet. Pick cards on the right to add them." })]
        : []),
      ...groups.map((group) =>
        h(
          "section",
          { class: "tray-group" },
          h("h3", {}, group.name, h("span", { text: String(group.count) })),
          h("ul", {}, ...group.lines.map(deckLine)),
        ),
      ),
    );
  }

  /**
   * A card in the deck as one strip, the way Hearthstone and Arena list a deck (Adam, 2026-12-01): a slice of its art,
   * its cost, its name big enough to read and its copies. The full card shows in the preview when it is pointed at.
   */
  function deckStrip(cardId: string, name: string, cost: number, quantity: number, own: boolean): HTMLButtonElement {
    const card = cardById(cardId)!;
    return h(
      "button",
      {
        type: "button",
        class: own ? "tray-line deck-strip own" : "tray-line deck-strip",
        "data-deck-card": cardId,
        "data-focus": own ? `own:${cardId}` : `tray:${cardId}`,
        "aria-label": own
          ? `${name}, ${quantity} in the deck, one of the hero's own cards: full size`
          : `${name}, ${quantity}, take one out`,
      },
      cardPicture(card, "strip-art"),
      h("span", { class: "strip-cost", text: cost >= 0 ? String(cost) : "–" }),
      h("span", { class: "strip-name", text: name }),
      h("span", { class: "tray-qty", text: `${quantity}×` }),
    );
  }

  /** The hero's own cards: shown apart, locked, each opening full size; and what comes with them outside the deck. */
  function renderHeroBand(): void {
    if (!builder) return;
    const band = heroBand(builder.draft);
    const fold = h(
      "button",
      {
        type: "button",
        class: "hero-band-head fold-head",
        id: "hero-band-title",
        "data-focus": "fold:hero",
        "aria-expanded": String(!layout.heroFolded),
        title: layout.heroFolded ? `Show ${band.hero}'s own cards` : `Fold ${band.hero}'s own cards away`,
      },
      h("i", { class: "fold-mark", "aria-hidden": "true" }),
      h("span", { text: `Comes with ${band.hero} · ${band.count}` }),
      h("em", { text: layout.heroFolded ? "Locked · folded" : "Locked" }),
    );
    fold.addEventListener("click", () => toggleFold("hero"));
    $("hero-band").dataset.folded = String(layout.heroFolded);
    if (layout.heroFolded) {
      $("hero-band").replaceChildren(fold);
      return;
    }
    $("hero-band").replaceChildren(
      fold,
      h(
        "ul",
        { class: "hero-band-cards" },
        ...band.lines.map((line) => {
          const button = deckStrip(line.cardId, line.name, line.cost, line.quantity, true);
          button.addEventListener("click", () => openZoom(line.cardId));
          return h("li", {}, button);
        }),
      ),
    );
  }

  const costSummary = (costs: readonly number[], heroCosts: readonly number[]): string =>
    `Cards by cost: ${costs
      .map((n, i) => `${n} at ${COST_BUCKETS[i]}${heroCosts[i] ? ` (${heroCosts[i]} the hero's own)` : ""}`)
      .join(", ")}`;

  function renderLegality(): void {
    if (!builder) return;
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
                ASPECT_NAMES[aspect],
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

  /** The aspect choice: one tile per aspect, each saying what it does and, for a built deck, what it would take out. */
  function openAspectChoice(): void {
    if (!builder) return;
    const draft = builder.draft;
    const current = aspectOfDraft(draft);
    const hero = heroOf(draft.identityCardId);
    $("aspect-dialog-sub").textContent = current
      ? "Changing it takes the old aspect's cards out of the deck; the Basic cards stay."
      : `${hero.name}'s deck takes one aspect's cards, and Basic cards. You can change it later.`;
    $("aspect-tiles").replaceChildren(
      ...offeredAspects.map((choice) => {
        const leaving = current && current !== choice ? copiesLeavingFor(draft, choice) : 0;
        const consequence =
          choice === current
            ? "This deck's aspect"
            : leaving > 0
              ? `Takes out ${leaving} ${ASPECT_NAMES[current!]} card${leaving === 1 ? "" : "s"}`
              : choice === hero.starterAspect
                ? `${hero.name}'s starter aspect`
                : "";
        const tile = h(
          "button",
          {
            type: "button",
            class: "aspect-tile",
            "data-aspect": choice,
            "data-focus": `aspect:${choice}`,
            "aria-pressed": String(choice === current),
          },
          h("strong", {}, h("i", { "aria-hidden": "true" }), ASPECT_NAMES[choice]),
          h("span", { class: "aspect-tile-line", text: ASPECT_LINES[choice] ?? "" }),
          h("small", { text: `${aspectCardCount(choice)} ${ASPECT_NAMES[choice]} cards + Basic` }),
          h("em", { class: "aspect-tile-note", "data-warn": leaving > 0, text: consequence }),
        );
        tile.addEventListener("click", () => pickAspect(choice));
        return tile;
      }),
    );
    const dialog = $<HTMLDialogElement>("aspect-dialog");
    if (!dialog.open) dialog.showModal();
    const focus =
      host.querySelector<HTMLElement>(`#aspect-tiles [data-focus="aspect:${current ?? hero.starterAspect}"]`) ??
      host.querySelector<HTMLElement>("#aspect-tiles button");
    focus?.focus();
  }

  function pickAspect(aspect: CoreAspect): void {
    if (!builder) return;
    const result = chooseAspect(builder.draft, aspect);
    builder.draft = result.draft;
    // The old aspect's chip would show nothing now.
    if (builder.filter.source === "aspect") builder.filter = { ...builder.filter, source: null };
    const dialog = $<HTMLDialogElement>("aspect-dialog");
    if (dialog.open) dialog.close();
    notice(
      result.removed > 0
        ? `${ASPECT_NAMES[aspect]} chosen: took out ${result.removed} card${result.removed === 1 ? "" : "s"} of the old aspect.`
        : `${ASPECT_NAMES[aspect]} chosen.`,
    );
    renderBuilder();
    focusFirstCard();
  }

  function add(cardId: string): void {
    if (!builder) return;
    const next = addCopy(builder.draft, cardId);
    if (next === builder.draft) {
      const card = cardById(cardId);
      if (card && isOwnCard(builder.draft, card)) notice("The hero's own cards are fixed.");
      else notice("No more copies of that card can go in.");
      return;
    }
    builder.draft = next;
    notice("");
    renderBuilder();
    if (!$("zoom").hasAttribute("open")) return;
    renderZoom(cardId);
  }

  function remove(cardId: string): void {
    if (!builder) return;
    if (!canRemove(builder.draft, cardId)) {
      const card = cardById(cardId);
      if (card && isOwnCard(builder.draft, card)) notice("The hero's own cards are fixed.");
      return;
    }
    builder.draft = removeCopy(builder.draft, cardId);
    notice("");
    renderBuilder();
    if ($("zoom").hasAttribute("open")) renderZoom(cardId);
  }

  function notice(text: string): void {
    $("builder-notice").textContent = text;
  }

  /** Duplicate copies a saved deck, so it waits until this one has been saved. */
  function syncSavedButtons(): void {
    const duplicateButton = $<HTMLButtonElement>("deck-duplicate");
    duplicateButton.disabled = builder?.savedId === null;
    duplicateButton.title = duplicateButton.disabled ? "Save the deck first" : "Save a copy under a new name";
  }

  // ── Saving ────────────────────────────────────────────────────────────────────────────────────────────────────────

  const typedName = (): string => $<HTMLInputElement>("deck-name").value.trim();

  function save(): void {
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

  function goToHeroes(): void {
    if (inRoom) {
      // In the room the heroes are the bench's own deck boxes: hand back to it.
      const savedId = builder?.savedId ?? null;
      builder = null;
      hidePanel();
      closeZoom();
      options.onExit?.(savedId && store.get(savedId) ? savedId : null);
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

  function confirmBox(text: string, yes: string): Promise<boolean> {
    const dialog = $<HTMLDialogElement>("confirm");
    $("confirm-text").textContent = text;
    $("confirm-yes").textContent = yes;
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
    $<HTMLButtonElement>("zoom-add").disabled = copiesLeft(builder.draft, cardId) <= 0;
    $<HTMLButtonElement>("zoom-remove").disabled = !canRemove(builder.draft, cardId);
    // However the copy went in or out (a click, a key, the pad), a button that has just greyed out under the focus hands
    // it on.
    if ($<HTMLDialogElement>("zoom").open) keepZoomFocus();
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
  function keepZoomFocus(): void {
    const focused = document.activeElement as HTMLButtonElement | null;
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
        save();
      } else if (event.key === "Escape") {
        event.preventDefault();
        (event.target as HTMLInputElement).blur();
      }
      // Typing stays in the name: nothing else hears it.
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
    if ((event.key === "t" || event.key === "T") && !host.querySelector("dialog[open]")) {
      event.preventDefault();
      setTrayTab(builder.trayTab === "deck" ? "hand" : "deck");
      return true;
    }
    if ((event.key === "r" || event.key === "R") && builder.trayTab === "hand" && !host.querySelector("dialog[open]")) {
      event.preventDefault();
      drawAgain();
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

  $("builder-back").addEventListener("click", () => void back());
  $("deck-save").addEventListener("click", save);
  $("deck-duplicate").addEventListener("click", duplicate);
  $("deck-delete").addEventListener("click", () => void deleteDeck());
  $("deck-aspect").addEventListener("click", openAspectChoice);
  $("deck-test-hand").addEventListener("click", () => {
    setTrayTab("hand");
    $("tray-tab-hand").focus();
  });
  $("tray-tab-deck").addEventListener("click", () => setTrayTab("deck"));
  $("tray-tab-hand").addEventListener("click", () => setTrayTab("hand"));
  $("view-cards").addEventListener("click", () => setView("cards"));
  $("view-list").addEventListener("click", () => setView("list"));
  $("aspect-cancel").addEventListener("click", () => $<HTMLDialogElement>("aspect-dialog").close());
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
        else if (focused instanceof HTMLInputElement) save();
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
        if (builder && !dialog && builder.trayTab === "hand") {
          drawAgain();
          return;
        }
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
      case GAMEPAD_BUTTON.menu:
        if (builder && !dialog) setTrayTab(builder.trayTab === "deck" ? "hand" : "deck");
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
        openBuilder(starterDraft(hero), null, `${name} ${ASPECT_NAMES[heroOf(hero).starterAspect]}`);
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
      host.hidden = false;
      if (deck === "starter")
        openBuilder(starterDraft(identityCardId), null, `${hero.name} ${ASPECT_NAMES[hero.starterAspect]}`);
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
  };
}

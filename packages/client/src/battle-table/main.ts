/**
 * The 3D table's page: it starts everything, in order. The page's code lives in `page/` (one file per area: the dock,
 * the questions, presenting beats, nameplates, the menu...); this file keeps every statement that does something as
 * the page loads (listeners, the controller, the start) in the order it always ran, and the dev-only hooks.
 * Every module the page used is still imported here first, in the same order, so CSS and modules load as before.
 */
import "./inherited/tokens.js";
import "./search-question.js";
import "./question-check.js";
// The game's printed symbols as letters (resource icons in a spend's bar and on the cards picked to pay it).
import "./inherited/fonts/champions-icons.css";
import "./design.css";
import "./cursors.css";
import "./battle.css";
import { startController } from "./pad/controller.js";
import "./dock-spot.js";
import "./beat-order.js";
import "./hand-flow.js";
import "./offer-queue.js";
import "./perf.js";
import "./pick-order.js";
import "./indirect-split.js";
import "./reveal-hold.js";
import "./debug-scenes.js";
import { sfx } from "./sound.js";
import { icon } from "./icons.js";
import "./trait-marker.js";
import { isDifficulty, isHeroId, isModuleId, isVillainId } from "./model.js";
import { answerRemote, createPlayer, type Player, type RemoteChannel } from "./play.js";
import { retryFailedPictures } from "./picture-retry.js";
import "./record/facts.js";
import "./decks/chosen-deck.js";
import "./decks/deal-gate.js";
import "./decks/deck-store.js";
import type { RoomGame } from "./room/index.js";
import "./access.js";
import { playerReady } from "./test-site/player.js";
import "./plate-spread.js";
import { installReport } from "./report/report.js";
import { installCrashWatch } from "./report/crash-notice.js";
import { installPatchNotesButton } from "./patch-notes/patch-notes.js";
import { takeNewVersion } from "./test-site/update-check.js";
import "./record/in-progress.js";
import "./report/capture.js";
import "./spotlight.js";
import "./table.js";
import {
  arena,
  boardViewport,
  decision,
  deckLabel,
  dock,
  dockPrimary,
  element,
  encounterLabel,
  encounterPile,
  endTurnButton,
  gameMenu,
  gameOver,
  gameOverUndo,
  hoverPicture,
  make,
  menuButton,
  pile,
  pinnedCard,
  pinnedPicture,
  preview,
  previewFlip,
  railToggle,
  readReveal,
  restart,
  tryAgain,
  turnCorner,
  undoButton,
} from "./page/dom.js";
import {
  beatsToCome,
  choicePicks,
  discardOpen,
  dismissTarget,
  displayedHand,
  flying,
  menuCard,
  model,
  overMenu,
  panelFlippedFor,
  roomy,
  setDismissTarget,
  setFreePlayHero,
  setMenuCard,
  setOverMenu,
  setPad,
  setPanelFlippedFor,
  state,
} from "./page/state.js";
import { revealFocus } from "./page/reveal-steps.js";
import { presenting } from "./page/present.js";
import { centerDecisionInViewport } from "./page/place-labels.js";
import { zoomCard } from "./page/zoom.js";
import { inspect, inspectedId, setDiscardOpen, showHovered, viewingEncounterDiscard } from "./page/reading.js";
import {
  layoutHand,
  mirrorRevealHover,
  pinCard,
  pinnedId,
  placeDock,
  placeEndTurn,
  placeUndo,
  RAIL_KEY,
  setRailCollapsed,
} from "./page/layout.js";
import {
  FREE_PLAY,
  heroDealt,
  keepGame,
  setEncounterChoice,
  start,
  table,
  undoMove,
  villainDealt,
} from "./page/deal.js";
import { discarding, endTurn, pick, toggle } from "./page/picking.js";
import { dockCards, settled, story } from "./page/dock.js";
import { defenseQuestionDecline, dockView } from "./page/questions.js";
import { powersReady, render, useCardAction } from "./page/render.js";
import { back, captureMoment, paintSound, setSidebarSide } from "./page/menu.js";
import { begin, showShelf } from "./page/shelf.js";
import { studioDemo } from "./page/studio.js";
// Every button answers a click with a squash, a spring back and a ring of light (design.css `.btn[data-pressed]`),
// restarted on each click so quick repeated presses each show.
document.addEventListener(
  "click",
  (event) => {
    const button = (event.target as Element | null)?.closest?.(".btn");
    if (!(button instanceof HTMLElement)) return;
    button.removeAttribute("data-pressed");
    void button.offsetWidth;
    button.setAttribute("data-pressed", "");
    window.setTimeout(() => button.removeAttribute("data-pressed"), 450);
  },
  true,
);
// The phase banner runs right across the window, over the sidebar too, so it lives on the page, not in the table.
document.body.append(element("phase-banner"));
// A card picture that fails to load is asked for again a little later, as the table's own cards are.
for (const image of [preview, hoverPicture, pinnedPicture, element<HTMLImageElement>("game-over-art")])
  retryFailedPictures(image);

// Pile labels and the dock's quiet buttons carry the same symbols as the rest of the table.
deckLabel.prepend(icon("deck", "Your deck"));
encounterLabel.prepend(icon("deck", "Encounter deck"));
pile.prepend(icon("discard"));
encounterPile.prepend(icon("discard"));
undoButton.prepend(icon("undo"));
restart.prepend(icon("mulligan"));
menuButton.append(icon("menu"));
dockCards.setAttribute("role", "group");
dockCards.setAttribute("aria-label", "Cards to choose from");
dockCards.hidden = true;
element("dock-options").before(dockCards);
decision.addEventListener("pointerenter", (event) => {
  if (event.pointerType === "touch") return;
  setOverMenu(true);
  showHovered();
});
decision.addEventListener("pointerleave", () => {
  setOverMenu(false);
  // A frame later, so a pointer going straight back onto the card is seen there first and the picture stays put.
  requestAnimationFrame(() => {
    if (!overMenu) showHovered();
  });
});
// The keyboard's or a controller's focus in the menu keeps the card's picture up the same way.
decision.addEventListener("focusin", () => {
  setOverMenu(true);
  showHovered();
});
decision.addEventListener("focusout", (event) => {
  if (decision.contains(event.relatedTarget as Node | null)) return;
  setOverMenu(false);
  requestAnimationFrame(() => {
    if (!overMenu) showHovered();
  });
});
previewFlip.addEventListener("click", () => {
  setPanelFlippedFor(panelFlippedFor === inspectedId ? null : inspectedId);
  inspect(inspectedId);
});
(() => {
  const params = new URLSearchParams(location.search);
  if (["hero", "difficulty", "modules"].some((key) => params.has(key))) return;
  try {
    const saved = JSON.parse(sessionStorage.getItem(FREE_PLAY) ?? "null") as RoomGame | null;
    if (!saved || !isVillainId(saved.villain) || !isHeroId(saved.hero)) return;
    setFreePlayHero(saved.hero);
    setEncounterChoice({
      ...(isDifficulty(saved.difficulty) ? { difficulty: saved.difficulty } : {}),
      ...(saved.modules?.every(isModuleId) && saved.modules.length ? { modules: saved.modules } : {}),
    });
  } catch {
    // Nothing kept: the campaign's game.
  }
})();
model.onChange = keepGame;
// Dismiss on pointer-down, before the canvas or label handles the new click.
document.addEventListener(
  "pointerdown",
  (event) => {
    setDismissTarget(null);
    if (!menuCard || !(event.target instanceof Element) || decision.contains(event.target)) return;
    if (event.target.closest(".anchor")?.getAttribute("data-card") === menuCard) return;
    if (event.target.closest("#space") && table?.cardAt(event) === menuCard) return;
    setDismissTarget(event.target);
    event.preventDefault();
    event.stopPropagation();
    setMenuCard(null);
    render();
  },
  true,
);
document.addEventListener(
  "click",
  (event) => {
    if (dismissTarget && dismissTarget === event.target) {
      event.preventDefault();
      event.stopPropagation();
    }
    setDismissTarget(null);
  },
  true,
);
undoButton.onclick = () => {
  if (!undoButton.disabled) undoMove();
};
// New game goes back to the campaign shelf, to pick a box (Adam, 2026-11-24); Try Again deals the same villain again.
restart.textContent = "New game";
restart.onclick = () => {
  if (gameMenu.open) gameMenu.close();
  void showShelf("campaign");
};
menuButton.onclick = () => {
  if (!gameMenu.open) gameMenu.showModal();
};
element<HTMLButtonElement>("menu-resume").onclick = () => gameMenu.close();
// Report a bug, in the menu: the player's words and the moment on the table (report/).
installReport({
  menu: gameMenu,
  capture: () => captureMoment(),
});
// When the table breaks mid-game, it says so and offers that report ready-filled (report/crash-notice.ts).
installCrashWatch({
  capture: () => captureMoment(),
  game: () => `${heroDealt}|${villainDealt}|${model.seed}`,
  // Busy playing a move out, but not while a revealed card waits for the player's Continue.
  table: () => ({
    busy: (presenting && readReveal.hidden !== false) || flying || discarding,
    progress: `${presenting}|${flying}|${discarding}|${beatsToCome.length}`,
  }),
});
// What's new, at the foot of the menu beside Report a bug (patch-notes/).
installPatchNotesButton(gameMenu);
for (const button of gameMenu.querySelectorAll<HTMLButtonElement>("[data-side]"))
  button.onclick = () => setSidebarSide(button.dataset.side === "left" ? "left" : "right");
try {
  setSidebarSide(localStorage.getItem("battle-sidebar-side") === "left" ? "left" : "right");
} catch {
  setSidebarSide("right");
}
for (const button of gameMenu.querySelectorAll<HTMLButtonElement>("[data-sound]"))
  button.onclick = () => {
    sfx.enabled = button.dataset.sound === "on";
    paintSound();
    sfx.play("confirm");
  };
paintSound();
for (const type of ["pointerdown", "keydown", "touchend"] as const)
  addEventListener(type, () => sfx.unlock(), { capture: true, passive: true });
// Playing again after a match takes a new version first, if one is out: the page comes back with the same villain dealt
// (test-site/update-check.ts).
tryAgain.onclick = () => {
  void takeNewVersion().then((reloading) => {
    if (!reloading) start();
  });
};
gameOverUndo.onclick = () => undoButton.click();
gameOver.oncancel = (event) => event.preventDefault();
pile.onclick = () => setDiscardOpen(!discardOpen || viewingEncounterDiscard, false);
encounterPile.onclick = () => setDiscardOpen(!discardOpen || !viewingEncounterDiscard, true);
document.addEventListener(
  "click",
  (event) => {
    if (
      !discardOpen ||
      !(event.target instanceof Element) ||
      event.target.closest(
        "#space, #discard-label, #encounter-discard, #discard-fan, #dock, #turn-corner, #undo-corner, #rail-toggle",
      )
    )
      return;
    event.preventDefault();
    event.stopPropagation();
    setDiscardOpen(false);
  },
  true,
);
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || gameMenu.open || gameOver.open) return;
  event.preventDefault();
  back();
});
// ── The turn corner, the card panel and where the bar floats (wider screens) ───────────────────────────────────────
endTurnButton.replaceChildren(icon("next"), make("span", "", "End Turn"));
endTurnButton.onclick = (event) => {
  if (!endTurnButton.disabled && (event.detail === 0 || settled())) endTurn();
};
readReveal.addEventListener("pointermove", mirrorRevealHover);
readReveal.addEventListener("pointerleave", () => mirrorRevealHover());
readReveal.addEventListener("click", () => mirrorRevealHover());
// Ctrl+Space ends the turn: the same as pressing End Turn, so it does nothing whenever the button is greyed out.
// A Mac names its keys by their symbols (⌃ control, ⌘ command), and its players undo with ⌘Z.
const onMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
endTurnButton.title = onMac ? "End Turn (⌃Space)" : "End Turn (Ctrl+Space)";
document.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || !event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
  event.preventDefault();
  if (event.repeat || gameMenu.open || gameOver.open || endTurnButton.disabled) return;
  endTurnButton.click();
});
// Enter presses whichever yellow button is on screen: the bar's (Keep hand, Continue, Confirm...) while it is out,
// else the turn corner's End Turn. A choice the keyboard has moved onto in the bar (Pass, an option) keeps Enter for
// itself, and the menu and game-over dialogs keep their own (Enter there presses the button they focus).
const pressable = (button: HTMLButtonElement) => !button.disabled && !button.hidden && button.offsetParent !== null;
function yellowButton(): HTMLButtonElement | null {
  const barOut = !roomy.matches || !dock.hasAttribute("data-idle");
  if (barOut && pressable(dockPrimary)) return dockPrimary;
  if (pressable(endTurnButton)) return endTurnButton;
  return null;
}
let lastEnter: { button: HTMLButtonElement | null; at: number } = { button: null, at: -Infinity };
document.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return;
  if (gameMenu.open || gameOver.open) return;
  const focus = document.activeElement as HTMLElement | null;
  if (focus?.matches("input, textarea, select")) return;
  if (focus !== dockPrimary && focus?.closest("#dock") && focus.matches("button:not(:disabled)")) return;
  const button = yellowButton();
  if (!button) return;
  event.preventDefault();
  // A quick second Enter must not land on the button that took the place of the one just pressed (Keep hand, then
  // straight on to End Turn).
  const now = performance.now();
  if (event.repeat || (button !== lastEnter.button && now - lastEnter.at < 500)) return;
  lastEnter = { button, at: now };
  button.click();
});
// Ctrl+Z takes the last move back, as Undo does (on the game-over screen, its Undo last move).
undoButton.title = onMac ? "Undo (⌘Z)" : "Undo (Ctrl+Z)";
document.addEventListener("keydown", (event) => {
  if (event.code !== "KeyZ" || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
  if ((document.activeElement as HTMLElement | null)?.matches("input, textarea")) return;
  event.preventDefault();
  if (event.repeat || gameMenu.open) return;
  const undo = gameOver.open ? element<HTMLButtonElement>("game-over-undo") : undoButton;
  if (pressable(undo)) undo.click();
});
placeUndo();
railToggle.onclick = () => setRailCollapsed(!arena.hasAttribute("data-collapsed"));
let railStored: string | null = null;
try {
  railStored = localStorage.getItem(RAIL_KEY);
} catch {
  railStored = null;
}
// Every game starts with the panel folded, the table at full width; hovering a card shows it beside itself (Adam,
// 2026-11-23: "the default load to be with the sidebar collapsed"). Opening it lasts the visit. A touch screen has no
// hover to bring a folded card up, so there it keeps the last choice, open until chosen.
setRailCollapsed(matchMedia("(hover: hover)").matches || (railStored ? railStored === "1" : false), false);

// Right-click a card (on the table, in the hand or by its nameplate) to pin it; right-click the pin to let it go.
document.addEventListener("contextmenu", (event) => {
  if (!roomy.matches || !(event.target instanceof Element) || gameMenu.open || gameOver.open) return;
  if (event.target.closest("#pinned-card")) {
    event.preventDefault();
    pinCard(null);
    return;
  }
  const plate = event.target.closest<HTMLElement>(".anchor[data-card]");
  const onTable = event.target.closest("#space") ? (table?.cardAt(event as PointerEvent) ?? null) : null;
  const id = plate ? (plate.dataset.card ?? null) : onTable;
  if (!id) return;
  event.preventDefault();
  pinCard(id);
});
pinnedCard.querySelector<HTMLButtonElement>(".pinned-close")!.onclick = () => pinCard(null);
roomy.addEventListener("change", () => {
  placeUndo();
  placeEndTurn();
  layoutHand();
});
new ResizeObserver(layoutHand).observe(turnCorner);
new ResizeObserver(layoutHand).observe(boardViewport);
// On a phone the hand sits just above the turn bar, however tall the bar's current question makes it.
new ResizeObserver(() => {
  const bar = dock.getBoundingClientRect();
  const view = boardViewport.getBoundingClientRect();
  if (!roomy.matches) table?.setBottomReserve(Math.max(0, view.bottom - bar.top));
  placeDock();
}).observe(dock);
boardViewport.addEventListener("scroll", centerDecisionInViewport, { passive: true });
new ResizeObserver(centerDecisionInViewport).observe(boardViewport);

// ── Playing with a controller ─────────────────────────────────────────────────────────────────────────────────────
// The pad presses the same buttons the mouse does; `controller.ts` reads the table through these.
const pad = startController({
  table: () => table,
  back,
  settled,
  busy: () => presenting || flying || discarding,
  zoneOf: (id) =>
    discardOpen || displayedHand.some((card) => card.id === id)
      ? "hand"
      : id === state.hero.id || state.inPlay.some((card) => card.id === id)
        ? "player"
        : id === state.villain.id || state.enemyCards.some((card) => card.id === id)
          ? "villain"
          : null,
  // As `pick` decides: the hero, a card with powers or abilities, and an exhausted card (to say so) open a menu.
  opensMenu: (id) =>
    state.turn === "player" &&
    !state.payment &&
    !state.choice &&
    (id === state.hero.id ||
      model.fieldActions(id).length > 0 ||
      state.inPlay.some((card) => card.id === id && card.exhausted)),
  pin: pinCard,
  pinned: () => pinnedId,
  menuCard: () => menuCard,
  heroId: () => state.hero.id,
  heroActions: () => (powersReady() ? state.heroActions : []),
  fieldActions: () =>
    powersReady()
      ? [...state.inPlay, ...state.enemyCards].flatMap((card) =>
          model
            .fieldActions(card.id)
            .map((action) => ({ cardId: card.id, kind: action.kind, label: `${card.name}: ${action.label}` })),
        )
      : [],
  useAction: useCardAction,
  zoom: zoomCard,
});
// The page's areas reach the controller through `page/state.ts`: nothing imports this file.
setPad(pad);
if (import.meta.env.VITE_TABLE_VERSION) void playerReady.then(begin);
else begin();

// ── Playing from a script (dev server only) ─────────────────────────────────────────────────────────────────────────
// `__battlePlay` lets Claude play through the page (`play.ts`): it reads the table in words and presses the same
// buttons and cards a click does. Opened with `?remote`, the page also takes moves from the dev server
// (`vite-battle-play.ts`), so a table shown in Surf's Games bubble can be played from a terminal while Adam watches.
if (import.meta.env.DEV) {
  Object.assign(globalThis, {
    __battlePlay: createPlayer({
      state: () => state,
      dock: dockView,
      busy: () => !table || presenting || flying || discarding,
      settled,
      pick,
      toggle,
      useAction: useCardAction,
      fieldActions: (id) => model.fieldActions(id),
      powersReady,
      defenseAsked: () => !!defenseQuestionDecline(state.choice),
      picked: () => choicePicks,
      cardFacts: (id) => model.cardFacts(id),
      consequentialDamage: (id, power) => model.consequentialDamage(id, power),
      cardName: (id) => model.cardName(id),
      playerFacts: () => model.playerFacts(),
      sourceName: (sourceId, cardId) => model.paymentSourceName(sourceId, cardId),
      history: () => story,
      reading: () => (readReveal.hidden ? null : revealFocus),
      doneReading: () => readReveal.click(),
    }),
  });
  if (import.meta.hot && new URLSearchParams(location.search).has("remote"))
    answerRemote((globalThis as unknown as { __battlePlay: Player }).__battlePlay, import.meta.hot as RemoteChannel);
}

if (import.meta.env.DEV && new URLSearchParams(location.search).has("studio")) {
  document.documentElement.dataset.studio = "";
  Object.assign(globalThis, {
    __battleStudio: { demo: studioDemo, sfx, ready: () => !!table && !presenting && !!state },
  });
}

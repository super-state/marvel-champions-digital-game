/**
 * The game menu: Resume, Restart, the settings (sidebar side, sound), Save & quit, reporting a bug, and Back.
 */
import { sfx } from "../sound.js";
import { moduleName } from "../model.js";
import { momentOf } from "../report/capture.js";
import type { ReportMoment } from "../report/moment.js";
import { arena, dockTitle, element, gameMenu, gameOver, instruction, pile, restart } from "./dom.js";
import { discardOpen, menuCard, model, setMenuCard, state } from "./state.js";
import { presenting } from "./present.js";
import { setDiscardOpen } from "./reading.js";
import { paintRailToggle, pinCard, pinnedId } from "./layout.js";
import { heroDealt, heroName, keepGame, keepingGame, start, villainDealt, villainName } from "./deal.js";
import { callOffPlay, canCallOffPlay, cancel, discarding } from "./picking.js";
import { story } from "./dock.js";
import { render } from "./render.js";
import { room, shelfUp, showShelf } from "./shelf.js";

/** The moment on the table, as Report a bug sends it (and a kept drift, above). */
export function captureMoment(): ReportMoment {
  return momentOf(
    {
      snapshot: model.snapshot(),
      state: model.engineState,
      inGame: !shelfUp,
      hero: heroName(heroDealt),
      villain: villainName(villainDealt),
      difficulty: model.encounter.difficulty,
      modules: model.encounter.modules.map(moduleName),
      seed: model.seed,
      story,
      asking: [dockTitle.textContent, instruction.textContent]
        .map((text) => text?.trim())
        .filter(Boolean)
        .join(" · "),
      version: import.meta.env.VITE_TABLE_VERSION ?? null,
    },
    window,
    document.documentElement.dataset.input ?? "mouse",
  );
}
/**
 * The menu's choices in a game's order (Adam, 2026-12-02): Resume, Restart, Settings, Save & quit.
 *
 * Restart deals the same matchup again from the start, as Try Again does after a match. It asks first, since the game
 * kept in this browser is replaced. Settings is a page of its own (the sidebar side, sound), with Back. Save & quit
 * goes back to the title: the game is kept as it is played (`record/in-progress.ts`), and the title's Continue picks it
 * up where it was. A game that isn't kept (a dev set-up, a remote game) just says Quit. Restart and Save & quit wait
 * while the table is busy (dealing, playing a move out, a card being paid for), as New game did: `restart.disabled`
 * says when, and Save & quit follows it.
 */
export function installPauseMenu() {
  const confirm = element<HTMLElement>("menu-confirm");
  const settings = element<HTMLElement>("menu-settings-panel");
  const settingsButton = element<HTMLButtonElement>("menu-settings");
  const quit = element<HTMLButtonElement>("menu-quit");
  const no = element<HTMLButtonElement>("menu-restart-no");
  /** One of the menu's pages open in place of its choices, or none. */
  const open = (panel: "confirm" | "settings" | null) => {
    if (panel) gameMenu.dataset.panel = panel;
    else delete gameMenu.dataset.panel;
    confirm.hidden = panel !== "confirm";
    settings.hidden = panel !== "settings";
  };
  restart.textContent = "Restart";
  restart.onclick = () => {
    if (restart.disabled) return;
    open("confirm");
    no.focus();
  };
  no.onclick = () => {
    open(null);
    restart.focus();
  };
  element<HTMLButtonElement>("menu-restart-yes").onclick = () => {
    if (restart.disabled) return;
    gameMenu.close();
    start();
  };
  settingsButton.onclick = () => {
    open("settings");
    settings.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
  };
  element<HTMLButtonElement>("menu-settings-back").onclick = () => {
    open(null);
    settingsButton.focus();
  };
  quit.onclick = () => {
    if (quit.disabled) return;
    keepGame();
    gameMenu.close();
    void showShelf("title");
  };
  new MutationObserver(() => (quit.disabled = restart.disabled)).observe(restart, {
    attributes: true,
    attributeFilter: ["disabled"],
  });
  quit.disabled = restart.disabled;
  // Escape on a page of the menu goes back to the menu's choices, not out of the menu.
  gameMenu.addEventListener("cancel", (event) => {
    const panel = gameMenu.dataset.panel;
    if (!panel) return;
    event.preventDefault();
    element<HTMLButtonElement>(panel === "confirm" ? "menu-restart-no" : "menu-settings-back").click();
  });
  // Each opening starts on the menu's own choices, with the right word for leaving.
  gameMenu.addEventListener("close", () => open(null));
  new MutationObserver(() => {
    if (gameMenu.open) quit.textContent = keepingGame() ? "Save & quit" : "Quit";
  }).observe(gameMenu, { attributes: true, attributeFilter: ["open"] });
}
// Which side the card reader and log sit on, remembered on this device.
export function setSidebarSide(side: "left" | "right") {
  arena.setAttribute("data-rail", side);
  paintRailToggle();
  for (const button of gameMenu.querySelectorAll<HTMLButtonElement>("[data-side]"))
    button.setAttribute("aria-pressed", String(button.dataset.side === side));
  try {
    localStorage.setItem("battle-sidebar-side", side);
  } catch {
    // Private windows may refuse storage: the choice just lasts this visit.
  }
}
// Sound on or off, remembered on this device. Browsers keep audio locked until the player first clicks, taps or
// presses a key, so every such input also unlocks it (and wakes it after the tab was hidden).
export function paintSound() {
  for (const button of gameMenu.querySelectorAll<HTMLButtonElement>("[data-sound]"))
    button.setAttribute("aria-pressed", String((button.dataset.sound === "on") === sfx.enabled));
}
/** Escape, or a controller's B: put away the topmost thing. An open dialog handles its own. */
export function back() {
  // Over the room, Back is the room's: one step back towards its doorway.
  if (shelfUp) {
    room?.back();
    return;
  }
  if (gameMenu.open || gameOver.open) return;
  if (pinnedId) {
    pinCard(null);
    return;
  }
  if (menuCard) {
    setMenuCard(null);
    render();
    return;
  }
  if (state?.payment && !discarding) {
    cancel();
    return;
  }
  if (discardOpen) {
    setDiscardOpen(false);
    pile.focus({ preventScroll: true });
    return;
  }
  if (state?.choice?.canCancel && !discarding && !presenting) {
    cancel();
    return;
  }
  if (canCallOffPlay()) {
    callOffPlay();
    return;
  }
  // Nothing else to put away: the menu (the dialog closes itself on a second Escape).
  gameMenu.showModal();
}

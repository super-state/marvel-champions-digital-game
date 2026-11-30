/**
 * The game menu: reporting a bug, the sidebar side, sound, and Back.
 */
import { sfx } from "../sound.js";
import { moduleName } from "../model.js";
import { momentOf } from "../report/capture.js";
import type { ReportMoment } from "../report/moment.js";
import { arena, dockTitle, gameMenu, gameOver, instruction, pile } from "./dom.js";
import { discardOpen, menuCard, model, setMenuCard, state } from "./state.js";
import { presenting } from "./present.js";
import { setDiscardOpen } from "./reading.js";
import { paintRailToggle, pinCard, pinnedId } from "./layout.js";
import { heroDealt, heroName, villainDealt, villainName } from "./deal.js";
import { callOffPlay, canCallOffPlay, cancel, discarding } from "./picking.js";
import { story } from "./dock.js";
import { render } from "./render.js";
import { room, shelfUp } from "./shelf.js";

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

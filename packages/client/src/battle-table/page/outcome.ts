/**
 * The game's end, shakes and confetti, and the check that every shown number matches the game.
 */
import { sfx } from "../sound.js";
import { icon } from "../icons.js";
import { pictureOf } from "../picture-retry.js";
import { gameOnTable } from "../record/facts.js";
import { finishGame } from "../test-site/player.js";
import { noteDrift } from "../report/crash-notice.js";
import {
  element,
  gameMenu,
  gameOver,
  gameOverUndo,
  make,
  reducedMotion,
  type Snapshot,
  stage,
  tryAgain,
} from "./dom.js";
import { discardOpen, engineBefore, labels, model, state, storyFrom } from "./state.js";
import { encounterNote, gameSaved, heroDealt, heroName, villainDealt } from "./deal.js";
import { foesOf } from "../model.js";
import { story } from "./dock.js";
import { captureMoment } from "./menu.js";
import { shelfUp } from "./shelf.js";
import { studioPlaying } from "./studio.js";

export function showOutcome(outcome: Snapshot["outcome"]) {
  if (!outcome) {
    if (gameOver.open) gameOver.close();
    return;
  }
  const won = outcome.result === "win";
  // Several villains (The Wrecking Crew): the panel names them together, never only the last one beaten.
  const foes = state.villainGroup ? foesOf(villainDealt, state.villain.name) : state.villain.name;
  let detail = won ? `You defeated ${foes}.` : "The battle has ended.";
  if (outcome.reason === "mainSchemeCompleted") {
    const scheme = state.enemyCards.find((card) => card.type === "main_scheme");
    detail =
      scheme?.threatTarget != null
        ? `${scheme.name} reached ${scheme.threat} / ${scheme.threatTarget} threat.`
        : "The main scheme reached its threat limit.";
  } else if (outcome.reason === "allPlayersDefeated") {
    detail = `${state.hero.name} was defeated.`;
  }
  // Victory shows the villain stamped out; a loss shows whatever ended the game.
  const scheme = state.enemyCards.find((card) => card.type === "main_scheme");
  const schemeLoss = outcome.reason === "mainSchemeCompleted" && !!scheme;
  const featured = won ? state.villain : schemeLoss ? scheme : state.hero;
  const art = element<HTMLImageElement>("game-over-art");
  const figure = art.closest("figure")!;
  figure.hidden = !featured.art;
  if (featured.art && pictureOf(art.getAttribute("src") ?? "") !== featured.art) art.src = featured.art;
  figure.toggleAttribute("data-landscape", schemeLoss);
  element("game-over-stamp").textContent = won
    ? "Defeated"
    : schemeLoss
      ? "Scheme complete"
      : outcome.reason === "allPlayersDefeated"
        ? "Knocked out"
        : "Defeat";
  // The hero's name, not the face showing ("Captain Marvel vs. Rhino", lost as Carol Danvers or not).
  const note = encounterNote();
  element("game-over-kicker").textContent = `${heroName(heroDealt)} vs. ${foes}${note ? ` · ${note}` : ""}`;
  // The record keeps this ending, once (test-site/player.ts, record/): the hero, deck and facts read from the game.
  if (gameSaved)
    void finishGame(gameSaved, {
      result: outcome.result === "win" ? "win" : "loss",
      reason: outcome.reason,
      rounds: state.round,
      ...gameOnTable(model.game, model.events, gameSaved.undone, model.encounter.modules),
      whole: model.replay ? { v: 1, replay: model.replay, log: story.slice(storyFrom) } : null,
    });
  element("game-over-title").textContent = won ? "Victory" : "Defeat";
  element("game-over-detail").textContent = detail;
  gameOver.toggleAttribute("data-victory", won);
  gameOverUndo.hidden = !model.canUndo;
  tryAgain.replaceChildren(icon("mulligan"), make("span", "", won ? "Play again" : "Try again"));
  // Never over the campaign shelf: the dialog would sit on top of it with the page underneath untouchable.
  if (!gameOver.open && !shelfUp) {
    if (gameMenu.open) gameMenu.close();
    if (won) throwConfetti();
    sfx.play(won ? "win" : "lose");
    gameOver.showModal();
  }
}

export function shakeStage(strength: "light" | "heavy") {
  delete stage.dataset.shake;
  // Restart the animation when two hits land close together.
  void stage.offsetWidth;
  stage.dataset.shake = strength;
  clearTimeout(shakeTimer);
  // Children's animations bubble animationend, so clear on a timer that outlasts the shake and flash.
  shakeTimer = setTimeout(() => delete stage.dataset.shake, 500);
}
let shakeTimer: ReturnType<typeof setTimeout> | undefined;

const CONFETTI = ["#f6c564", "#ff5a4e", "#4fb3ff", "#ffffff", "#7be08f", "#c77dff"];

/**
 * The sounds of cards drawn off the deck: each lifts off 120 ms in, then every 180 ms (`draw`, its marker on the
 * take-off), and lands in the hand about 400 ms later (`draw-land`, its marker on the landing; Adam, 2026-11-24:
 * "a sound where they arrive in the hand").
 */
export function playDrawSounds(count: number) {
  for (let i = 0; i < count; i++) {
    sfx.play("draw", { contactIn: 120 + i * 180 });
    sfx.play("draw-land", { contactIn: DRAW_LANDS_MS + i * 180 });
  }
}
/** When a drawn card settles in the hand, from the start of its flight (table.ts, a 560 ms draw that lands at 0.9). */
const DRAW_LANDS_MS = 505;

function throwConfetti() {
  const host = element("outcome-confetti");
  host.replaceChildren();
  if (reducedMotion()) return;
  for (let i = 0; i < 110; i++) {
    const bit = make("i", "confetti-bit");
    // Shot out from the middle, from behind the panel, in every direction but mostly upward (Adam, 2026-11-23).
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * Math.PI * 1.7;
    const reach = 22 + Math.random() * 34;
    bit.style.setProperty("--bx", Math.cos(angle) * reach * 1.25 + "vmin");
    bit.style.setProperty("--by", Math.sin(angle) * reach + "vmin");
    bit.style.setProperty("--drift", (Math.random() - 0.5) * 160 + "px");
    bit.style.setProperty("--spin", (Math.random() < 0.5 ? -1 : 1) * (360 + Math.random() * 720) + "deg");
    bit.style.setProperty("--delay", (i < 70 ? Math.random() * 0.15 : 0.35 + Math.random() * 0.25) + "s");
    bit.style.setProperty("--fall", 2.4 + Math.random() * 1.4 + "s");
    bit.style.setProperty("--size", 6 + Math.random() * 7 + "px");
    bit.style.background = CONFETTI[i % CONFETTI.length]!;
    if (i % 3 === 0) bit.style.borderRadius = "50%";
    host.append(bit);
  }
}

/**
 * Once a move's beats have all played, every health and threat number on the table must already read what the game
 * says. A number that only comes right when the table redraws afterwards was wrong on screen while the beats played
 * (the Ultron report of 2026-11-25: 8/10 shown, 5/10 real). Logged as "[table drift]", which fails every 3D table
 * browser test (`e2e/battle-test.ts`); a player's table offers a report of it (`report/crash-notice.ts`, 2026-11-30).
 */
export function checkShownNumbers(game: Snapshot = state, when = "as the move ended") {
  if (discardOpen || studioPlaying) return;
  const wrong: string[] = [];
  for (const card of [game.hero, game.villain, ...game.enemyCards, ...game.inPlay]) {
    const label = labels.get(card.id);
    if (!label?.isConnected) continue;
    const pill = label.querySelector<HTMLElement>(".scheme-threat");
    if (pill && card.threat !== null && Number(pill.dataset.count) !== card.threat)
      wrong.push(`${card.name} shows ${pill.dataset.count} threat, the game has ${card.threat}`);
    const hp = card.id === game.hero.id ? game.heroHp : card.id === game.villain.id ? game.villainHp : card.hp;
    if (label.dataset.hp !== undefined && hp !== undefined && Number(label.dataset.hp) !== hp)
      wrong.push(`${card.name} shows ${label.dataset.hp} HP, the game has ${hp}`);
  }
  if (!wrong.length) return;
  const message = `[table drift] ${when}: ${wrong.join("; ")}`;
  console.error(message);
  if (import.meta.env.DEV) keepDrift(message);
  noteDrift(message);
}
const driftsKept = new Set<string>();
/**
 * A drift on Adam's dev table is kept whole on this PC (`.table-drift/`, `vite-battle-report.ts`): the moment as Report a
 * bug reads it, plus the engine's state before the move. A console line alone left nothing to chase when Norman
 * Osborn's Shock Therapy heal went back from 6 to 8 damage as the hero phase began (Adam, 2026-11-28), and it didn't
 * happen again. Each drift is kept once per page load.
 */
function keepDrift(message: string) {
  if (driftsKept.has(message)) return;
  driftsKept.add(message);
  // Whole, not trimmed as a report is (`reportBody`): the dev server takes both engine states, however long the game.
  let body: string;
  try {
    body = JSON.stringify({ text: message, moment: captureMoment(), before: engineBefore });
  } catch {
    return;
  }
  void fetch("/api/table-drift", { method: "POST", headers: { "content-type": "application/json" }, body }).catch(
    () => undefined,
  );
}

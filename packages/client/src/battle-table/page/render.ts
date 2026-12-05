/**
 * Rendering: brings the table, the dock and the labels up to the game's state after each move.
 */
import { statHue } from "../inherited/tokens.js";
import { plainQuestion, tagsQuestion } from "../question-check.js";
import { perfTime } from "../perf.js";
import { holdsEncounter, revealWindowFor } from "../reveal-hold.js";
import { icon } from "../icons.js";
import { spotOf, waitsOnDock, type Spot } from "../spotlight.js";
import {
  type Beat,
  choiceShade,
  decision,
  deckCount,
  discardFan,
  element,
  endTurnButton,
  encounterPile,
  focusBlur,
  make,
  pile,
  pileCount,
  plural,
  reducedMotion,
  restart,
  reticle,
  turnStatus,
  undoButton,
} from "./dom.js";
import {
  actionCard,
  aimTarget,
  choicePicks,
  defenderSelection,
  discardOpen,
  displayedHand,
  dockFocus,
  engineSettled,
  flying,
  heldEncounter,
  heldReveal,
  menuCard,
  model,
  moveViews,
  overMenu,
  parkedViews,
  presented,
  reacting,
  revealWindowHeld,
  setAimTarget,
  setAnsweredHeld,
  setDefenderSelection,
  setDisplayedHand,
  setDockFocus,
  setDroneIds,
  setEngineBefore,
  setEngineSettled,
  setHeldEncounter,
  setMenuCard,
  setOverMenu,
  setPresented,
  setReleaseHeld,
  setRevealWindowHeld,
  setStaged,
  setState,
  setTriggerChoice,
  staged,
  state,
} from "./state.js";
import { handQuestion, leaveEncounter, revealFocus, rowFocus } from "./reveal-steps.js";
import { present, presenting } from "./present.js";
import { aimFrom, placeLabels, setSpot, spendMarks, spot, syncBoostTags } from "./place-labels.js";
import {
  clearFormHint,
  formHint,
  hoveredCard,
  inspect,
  onTable,
  peekOtherSide,
  showHovered,
  viewingEncounterDiscard,
} from "./reading.js";
import { paintReading } from "./layout.js";
import { table } from "./deal.js";
import { act, discarding, spendSources, stagedAttachment } from "./picking.js";
import { resourcePieceId } from "./game-view.js";
import { paintDock, story, tagPlainQuestion } from "./dock.js";
import { defenseQuestionDecline, dockView, offerIndex } from "./questions.js";
import { announceCrises, announceGuards, dropGuardHint, synchronizeLabels, unmarkPicks } from "./nameplates.js";
import { showOutcome } from "./outcome.js";
import { phaseIndicator } from "./present-effects.js";

// ── Rendering ─────────────────────────────────────────────────────────────────────────────────────────────────────
export function letGoOfEncounter(id: string, upcoming: readonly Beat[]) {
  const left = leaveEncounter(id, upcoming);
  table?.holdReveal(false);
  return left;
}

export function render() {
  perfTime("main.render", renderNow);
}

/** The last render was the mulligan or the heroes' setup, before the first turn. */
let wasBeforePlay = false;

function renderNow() {
  if (presenting) return;
  if (model.engineState !== engineSettled) {
    setEngineBefore(engineSettled);
    setEngineSettled(model.engineState);
  }
  setState(model.snapshot());
  if (!formHint.hidden) clearFormHint();
  if (state.payment || state.choice || state.turn !== "player") element("play-refusal").hidden = true;
  if (heldEncounter && !holdsEncounter(state, reacting, heldEncounter)) {
    // Passed on interrupting its reveal: it stays up for its When Revealed to play out first, with the new beats.
    if (revealWindowHeld === heldEncounter && presented !== state.beats && state.beats.length)
      setReleaseHeld(heldEncounter);
    else {
      const answered = presented !== state.beats && state.beats.length > 0;
      // Its question answered, it steps aside to stand by the villain while what was chosen plays out.
      if (letGoOfEncounter(heldEncounter, answered ? state.beats : []) === "parked" && answered)
        setAnsweredHeld(heldEncounter);
    }
    setRevealWindowHeld(null);
    setHeldEncounter(null);
    inspect(hoveredCard);
  } else if (heldEncounter && revealWindowHeld === heldEncounter && !revealWindowFor(state, reacting, heldEncounter)) {
    // Passed, and the card's When Revealed asks its own question: that question shows it; nothing to fire after.
    setRevealWindowHeld(null);
  }
  if (!heldEncounter) choiceShade.style.clipPath = "";
  if (!state.choice?.offers?.length) setTriggerChoice(null);
  if (!state.choice) choicePicks.clear();
  if (defenderSelection !== state.choice) setDefenderSelection(null);
  const defenseQuestion = !!defenseQuestionDecline(state.choice);
  const defending = !!state.choice?.defense && !defenseQuestion;
  // While the answer's beats are still to play, the next question's target waits for them: its attack's own aim beat
  // puts it up, and `present` renders again at the end. Set here, Ultron's "threat or a Drone" put the Drone's coming
  // attack on Spider-Man while the threat was still landing, two seconds before the Drone attacked (Adam, 2026-11-26:
  // "there was a target over Spider-Man but I'm not sure why").
  const beatsToPlay = presented !== state.beats && state.beats.length > 0;
  if (!beatsToPlay) {
    if (state.choice?.defense) setAimTarget(state.choice!.defense!.target);
    else if (!state.choice) setAimTarget(null);
  }
  // Asked to defend, the target is on the hero being attacked; it flies there from the attacker if it wasn't showing.
  const aimWasHidden = reticle.hidden;
  if (!beatsToPlay)
    reticle.hidden =
      !aimTarget || (!state.choice?.defense && !state.choice?.options.some((o) => o.cardId === aimTarget));
  setSpot(null);
  if (presented !== state.beats) {
    setPresented(state.beats);
    for (const beat of presented!) if (beat.text) story.push(beat.text);
    if (presented!.length) {
      // The question is answered: its picks stop glowing now, not once everything it set off has played out.
      unmarkPicks();
      void present(presented!);
      return;
    }
  }
  for (const id of table?.parkedEncounters() ?? [])
    if (state.encounterDiscard.some((c) => c.id === id))
      table?.retireEncounter(
        id,
        state.encounterDiscard.find((c) => c.id === id),
      );
  table?.reconcileEncounters([
    ...state.facedownEncounters,
    ...(state.choiceSource ? [state.choiceSource] : []),
    ...(heldEncounter ? [heldEncounter] : []),
    ...(table?.parkedEncounters() ?? []),
  ]);
  // Paying for a reaction is a move of its own that Undo can come back to: it keeps its card and reaction too.
  if (!flying && (!state.payment || model.payingForReaction) && !state.choice?.canCancel) {
    const reveal = heldEncounter
      ? (state.beats.find((b) => b.reveal?.id === heldEncounter)?.reveal ??
        moveViews.get(state.beats)?.reveal ??
        (heldReveal?.id === heldEncounter ? heldReveal : undefined))
      : undefined;
    moveViews.set(state.beats, {
      staged: staged && !state.hand.some((c) => c.id === staged!.id) ? staged : null,
      reveal,
      aim: aimTarget,
      parked: (table?.parkedEncounters() ?? []).flatMap((id) => {
        const shown = parkedViews.get(id);
        return shown ? [shown] : [];
      }),
      reacting: state.payment ? reacting : null,
    });
  }
  const paymentSubject = state.payment?.subject;
  if (paymentSubject && !staged && state.hand.some((card) => card.id === paymentSubject.id)) {
    setStaged(paymentSubject);
  }
  const abilityCards =
    state.payment?.sources.flatMap((source) => {
      if (source.kind !== "resourceAbility") return [];
      const id = resourcePieceId(source);
      if (id === source.cardId) return [];
      const card = [state.hero, ...state.inPlay, ...state.hand].find((c) => c.id === source.cardId);
      return card ? [{ ...card, id, resourceAbility: true, reverseArt: null }] : [];
    }) ?? [];
  setDisplayedHand([...abilityCards, ...state.hand.filter((card) => card.id !== staged?.id)]);
  setDroneIds(new Set(state.enemyCards.flatMap((card) => (card.drone ? [card.id] : []))));
  const selected =
    state.payment?.sources.filter((item) => item.selected).map(resourcePieceId) ??
    // In the order picked: the table stacks the last one picked in front (`TableCards.selected`).
    (state.choice
      ? [...choicePicks].flatMap((id) => {
          const cardId = state.choice!.options.find((option) => option.id === id)?.cardId;
          return cardId ? [cardId] : [];
        })
      : null) ??
    [];
  if (state.payment || state.choice || discardOpen || state.turn !== "player") setMenuCard(null);
  paintReading();
  const spendLit = state.payment ? null : spendSources();
  table?.setCards({
    handPick: !!(state.choice?.discardFromHand || state.choice?.mulligan),
    defending,
    menuCard,
    hero: state.hero,
    villain: state.villain,
    inPlay: state.inPlay,
    enemyCards: state.enemyCards,
    under: state.under,
    discard: state.discard.filter((c) => c.id !== staged?.id),
    deckCount: state.deckCount,
    encounterCount: state.encounterCount,
    encounterDiscard: state.encounterDiscard,
    viewingEncounterDiscard,
    drawn: state.drawn,
    targets:
      state.choice &&
      !defenseQuestion &&
      // An either-or's spend step too: the boost card asking steps aside so every card that can pay shows.
      (state.choice.max <= 1 || state.choice.eitherOr === "spend") &&
      !state.choice.discardFromHand &&
      !state.choice.mulligan
        ? state.choice.options.flatMap((item) =>
            item.cardId && onTable(item.cardId) && (!spendLit || spendLit.includes(item.cardId)) ? [item.cardId] : [],
          )
        : [],
    // A spend's asking card stays clear of every payer, lit or not (`TableCards.asideFor`).
    ...(spendLit && state.choice
      ? {
          asideFor: state.choice.options.flatMap((item) => (item.cardId && onTable(item.cardId) ? [item.cardId] : [])),
        }
      : {}),
    // An either-or's "Choose one" lifts the hand so what could pay reads before choosing, and puts the asking card
    // where "Spend ..." will, clear of the same payers, so nothing moves between the two steps (issue 217). Nothing is
    // lit or picked: its answers are the bar's two buttons.
    ...(state.choice?.eitherOr === "choose"
      ? { handUp: true, asideFor: (state.choice.payers ?? []).filter((id) => onTable(id)) }
      : {}),
    discardOpen,
    hand: displayedHand,
    // An upgrade being paid for knows its host by now (Inspired on an ally): the table holds it by that card.
    staged:
      staged && state.payment?.subject.id === staged.id
        ? { ...staged, attachedTo: state.payment.subject.attachedTo ?? null }
        : staged,
    stagedOverEnemies: !!staged && staged.id === stagedAttachment,
    paymentSources: state.payment?.sources.filter((s) => s.available).map(resourcePieceId) ?? spendLit,
    spendMarks: spendMarks(),
    selected,
  });
  table?.markActor(state.choiceSource);
  discardFan.hidden = !discardOpen;
  syncBoostTags();
  synchronizeLabels();
  announceGuards();
  announceCrises();
  if (!state.choice?.guard) dropGuardHint();
  element("board-viewport").toggleAttribute("data-paying", !!state.payment);
  pile.disabled = !state.discard.length || flying || discarding || !!state.payment;
  pile.setAttribute("aria-expanded", String(discardOpen && !viewingEncounterDiscard));
  encounterPile.setAttribute("aria-expanded", String(discardOpen && viewingEncounterDiscard));
  encounterPile.hidden = !state.encounterDiscard.length;
  encounterPile.disabled = !state.encounterDiscard.length || flying || discarding || !!state.payment;
  element("encounter-discard-count").textContent = String(state.encounterDiscard.length);
  const count = state.discard.length;
  pile.setAttribute("aria-label", `${discardOpen ? "Stack" : "Inspect"} discard pile, ${plural(count, "card")}`);
  pileCount.textContent = String(state.discard.length);
  element("encounter-count").textContent = String(state.encounterCount);
  deckCount.textContent = String(state.deckCount);
  renderCardMenu();
  // While paying for a reaction (Enhanced Spider-Sense) Undo still goes back to its question; paying for a card from
  // the hand has Cancel for that.
  undoButton.disabled =
    !model.canUndo ||
    flying ||
    discarding ||
    (!!state.payment && !model.payingForReaction) ||
    !!state.choice?.canCancel;
  restart.disabled = discarding || !!state.payment;
  if (state.outcome) {
    turnStatus.textContent = state.outcome.result === "win" ? "Victory" : "Defeat";
    turnStatus.dataset.phase = state.outcome.result === "win" ? "hero" : "villain";
  } else
    phaseIndicator(
      state.choice?.mulligan || state.setup
        ? "setup"
        : state.turn === "enemy"
          ? "villain"
          : state.turn === "ending"
            ? "ending"
            : "hero",
    );
  // End Turn stays out of sight through the mulligan and the heroes' setup, and fades in as the first turn starts
  // (Adam, 2026-12-02). A game resumed mid-turn shows it at once.
  const beforePlay = !state.outcome && !!(state.choice?.mulligan || state.setup);
  if (wasBeforePlay && !beforePlay && !reducedMotion())
    endTurnButton.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: "ease-out" });
  wasBeforePlay = beforePlay;
  endTurnButton.toggleAttribute("data-before-play", beforePlay);
  // A question answered only with the dock's buttons softens the table behind it, so it reads as the game waiting on
  // that answer; the card asking it (or the encounter card held up with it) stays sharp.
  // An either-or's spend step lets the whole table be reached: the hand and the cards in play that can pay.
  const waiting =
    state.choice?.eitherOr !== "spend" && waitsOnDock(state.choice, (id) => onTable(id) && actionCard !== id);
  const keep = heldEncounter ?? state.choiceSource ?? null;
  // An either-or's "Choose one" keeps the whole hand and the cards in play that could pay sharp: the player reads
  // what they could spend before choosing (issue 217).
  const readable =
    state.choice?.eitherOr === "choose"
      ? [...displayedHand.map((card) => card.id), ...(state.choice.payers ?? [])]
      : [];
  setDockFocus(
    waiting && !revealFocus && !rowFocus.length
      ? {
          keep,
          also: [...new Set([...(state.choice?.affects ?? []), ...readable])].filter(
            (id) => id !== keep && onTable(id),
          ),
        }
      : null,
  );
  const blurWasHidden = focusBlur.hidden;
  focusBlur.hidden = !handQuestion() && !revealFocus && !dockFocus && !rowFocus.length;
  if (focusBlur.hidden) delete focusBlur.dataset.ready;
  else if (dockFocus && blurWasHidden) requestAnimationFrame(() => dockFocus && (focusBlur.dataset.ready = ""));
  // Not over an either-or in either step: the hand under it must read (issue 217).
  choiceShade.hidden = !state.choice || !heldEncounter || !!state.choice.offers?.length || !!state.choice.eitherOr;
  const asked = paintDock(dockView());
  if (import.meta.env.DEV) {
    const found = state.choice ? plainQuestion(state, model.game) : null;
    tagPlainQuestion(tagsQuestion(found) ? found : null);
  }
  // A question about the hand sends a ripple through it, so the eye goes where the answer is.
  if (asked && (state.choice?.discardFromHand || state.choice?.mulligan)) table?.waveHand();
  // A question darkens the table around what it is about: the attacker (red), or what an interrupt would change.
  setSpot(
    clearOfShade(
      spotOf(state.choice, state, {
        offerIndex,
        choosingDefender: !defenseQuestionDecline(state.choice),
        heldEncounter,
      }),
    ),
  );
  // That spotlight shades the table itself, the held card cut out with the cards it asks for (`spotOf`).
  if (spot && heldEncounter && spot.cutouts.includes(heldEncounter)) choiceShade.hidden = true;
  if (state.choice?.defense) inspect(state.choice.defense.attackerId);
  if (state.choice?.offers?.length) inspect(state.choice.offers[offerIndex]?.cardId ?? null);
  placeLabels();
  if (state.choice?.defense && aimWasHidden && !reticle.hidden) {
    const projected = table?.anchors();
    aimFrom(
      projected?.find((a) => a.id === state.choice!.defense!.attackerId),
      projected?.find((a) => a.id === aimTarget),
    );
  }
  showOutcome(state.outcome);
}

/**
 * The cards the player can pick right now, on the table or in the hand: the question's cards and, while paying, the
 * resources that can go in.
 */
function selectableCards(): string[] {
  const ids = new Set<string>();
  const hand = new Set(displayedHand.map((card) => card.id));
  const choice = state.choice;
  if (choice && !defenseQuestionDecline(choice))
    for (const option of choice.options)
      if (option.cardId && (onTable(option.cardId) || hand.has(option.cardId))) ids.add(option.cardId);
  for (const source of state.payment?.sources ?? []) if (source.available) ids.add(resourcePieceId(source));
  return [...ids];
}

/**
 * Nothing the player can pick is ever under the shade (Adam, 2026-11-26: the hand cards that could pay Android
 * Efficiency glowed under the dark): each one is cut out of it, its nameplate kept bright. A held encounter card asking
 * about cards in the hand only still gets its shade, the card and its picks cut out of it, rather than the full-screen
 * one that covers the hand.
 */
function clearOfShade(next: Spot | null): Spot | null {
  const picks = selectableCards();
  if (!picks.length) return next;
  if (!next) {
    if (!heldEncounter || state.choice?.offers?.length) return null;
    return { glow: [{ id: heldEncounter, tone: "attack" }], cutouts: [heldEncounter, ...picks], plates: picks };
  }
  return {
    ...next,
    cutouts: [...new Set([...next.cutouts, ...picks])],
    plates: [...new Set([...(next.plates ?? []), ...picks])],
  };
}

/** The hero's or an ally's own menu, opened by clicking the card: its basic powers and abilities. */
function renderCardMenu() {
  decision.replaceChildren();
  decision.hidden = !menuCard || discardOpen;
  decision.toggleAttribute("data-identity", !!menuCard);
  if (!menuCard) {
    // A hidden menu sends no pointerleave: let go of it here, and of the menu card's picture with it.
    if (overMenu) {
      setOverMenu(false);
      showHovered();
    }
    return;
  }
  const id = menuCard;
  const card = [state.hero, ...state.inPlay].find((c) => c.id === id);
  const actions = id === state.hero.id ? state.heroActions : model.fieldActions(id);
  if (!actions.length) decision.append(make("p", "menu-note", card?.exhausted ? "Exhausted" : "No actions available"));
  // A power missing for a reason the hero's own card doesn't show (no scheme's threat can be removed) says why.
  if (id === state.hero.id) for (const note of model.heroNotes()) decision.append(make("p", "menu-note", note));
  for (const action of actions) {
    const button = make("button", "btn btn-secondary menu-action");
    button.type = "button";
    button.dataset.power = action.kind;
    if (action.kind === "basicAttack" || action.kind === "basicThwart" || action.kind === "basicRecover") {
      const stat = action.kind === "basicAttack" ? "atk" : action.kind === "basicThwart" ? "thw" : "rec";
      const value = model.basicPower(id, stat);
      const description = `${action.label} with ${card?.name ?? "card"} (${value} ${stat.toUpperCase()})`;
      button.setAttribute("aria-label", description);
      button.title = description;
      button.classList.add("stat-action");
      button.style.setProperty("--stat-color", statHue[stat].css);
      // Drawn like the printed stat on a card: the value in a coloured starburst over a THW/ATK/REC banner.
      button.replaceChildren(make("b", "stat-value", String(value)), make("span", "stat-ribbon", stat.toUpperCase()));
    } else if (action.kind === "changeForm") {
      button.classList.add("form-action");
      button.replaceChildren(icon("flip"), make("span", "", action.label));
      // Pointing at it shows the side it would flip to, so the player can read it before deciding.
      button.addEventListener("pointerenter", () => peekOtherSide(true));
      button.addEventListener("pointerleave", () => peekOtherSide(false));
      button.addEventListener("focus", () => peekOtherSide(true));
      button.addEventListener("blur", () => peekOtherSide(false));
    } else if ("exhausts" in action && action.exhausts) {
      const description = `${card?.name ?? "Card"}: ${action.label}`;
      button.setAttribute("aria-label", description);
      button.title = description;
      button.classList.add("exhaust-action");
      button.replaceChildren(icon("exhaust"), make("span", "", action.label));
    } else {
      button.replaceChildren(icon("action"), make("span", "", action.label));
    }
    button.onclick = () => useCardAction(id, action.kind);
    decision.append(button);
  }
  // No close button: a click anywhere else, Escape or a controller's B puts the menu away.
}

/** Use one of a card's own actions: a button in its menu, or a controller's LT / RT combo (`controller.ts`). */
export function useCardAction(id: string, kind: string) {
  setMenuCard(null);
  peekOtherSide(false);
  act(() => {
    if (id === state.hero.id) model.heroAction(kind);
    else model.fieldAction(id, kind);
  });
  inspect(id);
}

/** A controller's LT and RT combos use powers only when the menus that hold them could open. */
export function powersReady() {
  return (
    !presenting &&
    !flying &&
    !discarding &&
    !discardOpen &&
    !state.outcome &&
    !state.payment &&
    !state.choice &&
    state.turn === "player"
  );
}

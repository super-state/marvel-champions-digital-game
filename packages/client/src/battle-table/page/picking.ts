/**
 * Picking cards and answering: play, pay, cancel, choose, end the turn.
 */
import { isStoredEvent } from "../hand-flow.js";
import { indirectClick } from "../indirect-split.js";
import { sfx } from "../sound.js";
import type { BattleCard } from "../model.js";
import {
  anchors,
  choiceShade,
  decision,
  dock,
  dockOptions,
  dockPrimary,
  dockSecondary,
  element,
  endTurnButton,
  instruction,
  plural,
  reducedMotion,
  restart,
  sleep,
  undoButton,
} from "./dom.js";
import {
  choicePicks,
  discardOpen,
  flying,
  labels,
  menuCard,
  model,
  preAnimated,
  setActionCard,
  setFlying,
  setGuardHintAt,
  setMenuCard,
  setReacting,
  setSearchPick,
  setStaged,
  setState,
  staged,
  state,
} from "./state.js";
import { presenting } from "./present.js";
import { setSpot } from "./place-labels.js";
import { clearFormHint, inspect, setDiscardOpen, showPlayHint } from "./reading.js";
import { table, undoMove } from "./deal.js";
import { resourcePieceId } from "./game-view.js";
import { say, toast } from "./dock.js";
import { defenseQuestionDecline } from "./questions.js";
import { showCrisisHint, showGuardHint } from "./nameplates.js";
import { render } from "./render.js";

/** A targeted attachment (Spider-Tracer) staged while its host is chosen: it waits over the villain's side. */
export let stagedAttachment: string | null = null;
export let discarding = false;

// ── Picking cards ─────────────────────────────────────────────────────────────────────────────────────────────────
export function pick(id: string) {
  if (flying || discarding || presenting || state.choice?.offers?.length) return;
  if (
    state.choice?.defense &&
    (defenseQuestionDecline(state.choice) || !state.choice.options.some((option) => option.cardId === id))
  )
    return;
  const choosingCard = state.choice?.options.some((option) => option.cardId === id);
  if (!state.payment && !choosingCard && state.encounterDiscard.some((c) => c.id === id)) {
    if (discardOpen) inspect(id);
    else setDiscardOpen(true, true);
    return;
  }
  if (state.discard.some((card) => card.id === id) && !state.payment && (discardOpen || !choosingCard)) {
    if (discardOpen) inspect(id);
    else setDiscardOpen(true, false);
    return;
  }
  if (discardOpen) return;
  inspect(id);
  if (state.payment) {
    const source = state.payment.sources.find((item) => resourcePieceId(item) === id);
    if (source) toggle(source.id);
    return;
  }
  if (state.choice) {
    if (state.choice.max === 0) return;
    if (state.choice.guard?.blocked.includes(id)) {
      sfx.play("error");
      setGuardHintAt(0);
      showGuardHint(id);
      return;
    }
    // Picking a scheme to thwart, and the player clicks the main scheme a crisis icon locks: the side scheme doing it
    // is called out, as a guard minion is when the villain is clicked (player report #320).
    if (
      !state.choice.options.some((option) => option.cardId === id) &&
      state.enemyCards.some((card) => card.id === id && card.crisisFrom?.length)
    ) {
      sfx.play("error");
      showCrisisHint(id);
      return;
    }
    // Dividing indirect damage: each click puts 1 more on the character, or takes its damage back off.
    if (state.choice.indirect) {
      const split = indirectClick(state.choice, choicePicks, id);
      if (split.did === "none") return void sfx.play("error");
      choicePicks.clear();
      for (const each of split.picks) choicePicks.add(each);
      sfx.play(split.did === "add" ? "select" : "cancel");
      render();
      return;
    }
    const targets = state.choice.options.filter((option) => option.cardId === id);
    if (targets.length === 1) {
      sfx.play("select");
      selectChoice(targets[0]!.id);
    } else if (targets.length > 1) {
      setActionCard(id);
      render();
    }
    return;
  }
  if (
    state.turn === "player" &&
    (id === state.hero.id || model.fieldActions(id).length || state.inPlay.some((c) => c.id === id && c.exhausted))
  ) {
    setMenuCard(menuCard === id ? null : id);
    render();
    return;
  }
  setMenuCard(null);
  const card =
    state.hand.find((item) => item.id === id) ?? state.inPlay.find((item) => item.id === id && isStoredEvent(item));
  if (!card) return;
  element("play-refusal").hidden = true;
  if (card.requiresHeroForm) {
    sfx.play("error");
    showPlayHint(state.hero.id, "Hero form required", true);
    return;
  }
  if (!card.playable) {
    sfx.play("error");
    showPlayHint(card.id, card.reason || "This card cannot be played now.");
    return;
  }
  clearFormHint();
  stagedAttachment = model.isTargetedAttachment(card.id) ? card.id : null;
  setStaged(card);
  setFlying(true);
  sfx.play("whoosh", { gain: 0.7 });
  render();
}

export function landed(id: string) {
  if (!flying || staged?.id !== id) return;
  setFlying(false);
  beginPlay(staged);
}

function beginPlay(card: BattleCard) {
  // A card played from the hand on its own answers no moment.
  setReacting(null);
  act(() => {
    if (!model.pick(card.id)) {
      setStaged(null);
      sfx.play("error");
      const refusal = element("play-refusal");
      refusal.getAnimations().forEach((a) => a.cancel());
      refusal.textContent = `${card.name} · ${card.reason || "This card cannot be played now."}`;
      refusal.hidden = false;
      const fade = refusal.animate([{ opacity: 1 }, { opacity: 1, offset: 0.88 }, { opacity: 0 }], { duration: 4200 });
      fade.onfinish = () => {
        refusal.hidden = true;
      };
      return;
    }
    setState(model.snapshot());
    sfx.play("play");
    if (!state.payment && !state.choice) {
      setStaged(null);
      say(`${card.name} played`);
    }
  });
}

export function toggle(id: string) {
  if (!state.payment) return;
  sfx.play("select");
  model.toggle(id);
  render();
}

export function act(work: () => void) {
  try {
    work();
  } catch (error) {
    setStaged(null);
    setFlying(false);
    toast(error instanceof Error ? error.message : "That can’t be done now.");
  } finally {
    render();
  }
}

/** Set by `cancel` for the render it makes: the beats that follow come out of a called-off payment. */
export let paymentCalledOff = false;

export function cancel() {
  const returned = staged?.name;
  // A reaction called off goes with its question: what it was about plays out as if passed.
  setReacting(null);
  paymentCalledOff = !!state.payment;
  // A cost's hand discard called off (Alpha Flight Station): the cards picked for it go back to being just cards.
  choicePicks.clear();
  model.cancel();
  setStaged(null);
  setFlying(false);
  if (returned) say(`${returned} back to hand`);
  // `present` starts inside this render, so the flag lasts only for the beats the cancel itself set off.
  render();
  paymentCalledOff = false;
}

export function pay() {
  const payment = state.payment;
  if (discarding || !payment?.canPay || !table) return;
  const flights = payment.discards;
  if (!model.pay()) return;
  sfx.play("confirm");
  if (flights.length) sfx.play("discard", { delay: 120 });
  // Paid: the bar folds away at once, before the hand settles back down under where it was.
  dock.setAttribute("data-idle", "");
  animateDiscards(flights, "", () => {
    // Keep a resolving event on the mat while the player chooses its target.
    setStaged(!payment.ability && state.choice && payment.subject.type === "event" ? payment.subject : null);
    // An event announces itself when it resolves; a card that stays on the table gets its own line.
    if (payment.subject.type !== "event")
      say(payment.used ?? `${payment.subject.name} ${payment.ability ? "used" : "played"}`);
  });
}

export function closeDecision() {
  decision.hidden = true;
  choiceShade.hidden = true;
  setSpot(null);
}

function animateDiscards(ids: readonly string[], message: string, onComplete: () => void) {
  if (!table) return;
  discarding = true;
  closeDecision();
  restart.disabled = true;
  undoButton.disabled = dockPrimary.disabled = dockSecondary.disabled = endTurnButton.disabled = true;
  anchors.inert = true;
  for (const button of dockOptions.querySelectorAll("button")) button.disabled = true;
  for (const id of ids) {
    preAnimated.add(id);
    const label = labels.get(id);
    if (label) label.hidden = true;
  }
  instruction.textContent = message;
  instruction.hidden = !message;
  table.animateDiscards(ids, () => {
    discarding = false;
    restart.disabled = false;
    anchors.inert = false;
    setState(model.snapshot());
    onComplete();
    render();
  });
}

/** A played event whose target the player is still to pick: the choice waiting now is that event's own. */
export function awaitsTarget(id: string): boolean {
  return (
    !!state.choice &&
    !state.payment &&
    state.choiceSource === id &&
    state.choice.options.some((option) => option.cardId)
  );
}

/**
 * An event already paid for, waiting on the mat for its target (For Justice!'s "Choose a target"), can still be called
 * off: Cancel takes the whole play back, the card and what paid for it to the hand, as Undo would (Adam, 2026-11-28).
 * The engine has it as played by now, so this is that move undone, not the table's own Cancel of a payment.
 */
export function canCallOffPlay(): boolean {
  return (
    staged?.type === "event" &&
    awaitsTarget(staged.id) &&
    !state.choice?.canCancel &&
    model.canUndo &&
    !flying &&
    !discarding &&
    !presenting
  );
}
export function callOffPlay() {
  if (!canCallOffPlay()) return;
  undoMove(`${staged!.name} back to hand`);
}

export function choose(id: string | null) {
  setActionCard(null);
  // An event waiting for its target goes onto the card picked first, then does its work there and leaves.
  const target = id ? state.choice?.options.find((option) => option.id === id)?.cardId : undefined;
  if (staged?.type === "event" && target && awaitsTarget(staged.id) && table && !flying) {
    const event = staged.id;
    setFlying(true);
    // An attack picked onto an enemy (Swinging Web Kick with a minion out) goes onto the hero like any attack, then
    // the hero strikes; it flew onto Rhino and stood there full size (Adam, 2026-11-23).
    const enemy =
      target === state.villain.id ||
      state.enemyCards.some((card) => card.id === target && (card.type === "minion" || card.type === "villain"));
    if (enemy) table.channelEvent(event);
    else table.channelEventTo(event, target);
    void sleep(reducedMotion() ? 0 : 520).then(() => {
      setFlying(false);
      if (staged?.id === event) resolveChoice(id);
    });
    return;
  }
  resolveChoice(id);
}

function resolveChoice(id: string | null) {
  act(() => {
    if (!model.choose(id)) return;
    setState(model.snapshot());
    if (!state.payment && !state.choice) setStaged(null);
  });
}

/**
 * In a spend's second step the table dims as it does while paying for a card, leaving lit only the cards picked, the
 * cards that would pay a symbol still unlit, and the card asking: a card paying only what is already paid goes dark
 * and can't be picked (Adam, 2026-11-26). Null otherwise.
 */
export function spendSources(): string[] | null {
  const choice = state.choice;
  if (!choice?.spending) return null;
  const meter = model.spendMeter([...choicePicks]);
  if (!meter) return null;
  const lit = choice.options.flatMap((option) =>
    option.cardId && (choicePicks.has(option.id) || meter.useful.has(option.id)) ? [option.cardId] : [],
  );
  if (state.choiceSource) lit.push(state.choiceSource);
  return lit;
}

export function selectChoice(id: string) {
  setActionCard(null);
  const choice = state.choice;
  if (discarding || !choice) return;
  // A card from a search is only picked here; the bar's Confirm takes it, so it can be read first (`paintDockCards`).
  const cardId = choice.options.find((option) => option.id === id)?.cardId;
  if (choice.max <= 1 && choice.searched?.some((found) => found.id === cardId)) {
    setSearchPick({ choice: choice.id, option: id });
    render();
    return;
  }
  if (!choice.discardFromHand && !choice.mulligan && choice.max <= 1) {
    choose(id);
    return;
  }
  // A spend takes only a card that pays a symbol still unlit: one more would be spent for nothing (Sonic Boom took six
  // for three; Adam, 2026-11-26).
  const meter = choice.spending ? model.spendMeter([...choicePicks]) : null;
  if (!choicePicks.delete(id) && choicePicks.size < choice.max) {
    if (meter && !meter.useful.has(id)) sfx.play("error");
    else choicePicks.add(id);
  }
  render();
}

export function confirmChoice() {
  const choice = state.choice;
  const picks = [...choicePicks];
  if (discarding || !choice || !model.chooseMany(picks)) return;
  // A spend paid: its colours and glow come off the cards straight away, not when the phase is over.
  if (choice.spending) table?.clearSpendMarks();
  const discarded =
    choice.discardFromHand || choice.mulligan
      ? picks.map((id) => choice.options.find((option) => option.id === id)?.cardId ?? id)
      : [];
  choicePicks.clear();
  animateDiscards(discarded, choice.mulligan ? "Swapping cards…" : "Discarding cards…", () => {
    if (choice.mulligan) say(picks.length ? `Swapped ${plural(picks.length, "card")}` : "Hand kept");
  });
}

export function endTurn() {
  if (!state.canEndTurn) return;
  sfx.play("confirm");
  act(() => {
    model.endTurn();
  });
}

/** Timing windows: ordering, choosing, paying for and resolving triggered abilities. */

import { pushUsingAfterWould } from "./villainous.js";
import { displayNameOf } from "../visibility.js";
import {
  announceResourcesSpent,
  commitPlay,
  handCardsIn,
  handDiscardCandidates,
  playFrameCost,
  inPlayCostCandidates,
  isPriceFault,
  payCost,
  handCardOfOptionId,
  paymentOptions,
  paymentsFromOptionIds,
  payPayment,
  costResourceRequirement,
  planCost,
  asIfInHandCostReduction,
  asIfInHandPlayOf,
  asIfInHandViaBindings,
  playOriginOf,
  playableFromAttachment,
  playCostContributions,
  priceAfterReductions,
  priceOrNull,
  pricePlay,
  resourceVars,
  settleAbilityPaidTypes,
  logAbilityWildTypes,
  upToCounterChoice,
} from "../actions.js";
import { inPlayPicksOf, resourcesChoiceOf } from "../abilities.js";
import { costWithChangeForm } from "../change-form-cost.js";
import type { ChoiceOption } from "../choices.js";
import type { CostChoices, CostSelection } from "../commands.js";
import {
  type Ctx,
  emit,
  findFrame,
  perilBarsTrigger,
  popFrame,
  pushFrames,
  requestChoice,
  setFrame,
  updateFrame,
} from "../ctx.js";
import { candidateDefenseBar, windowDefenseBar } from "../defense-claim.js";

import { EngineInvariantError } from "../errors.js";
import { leaveReplaced } from "../effects.js";
import type { FrameId, InstanceId, PlayerId } from "../ids.js";
import type { AbilityId } from "@mc/content";
import { cardOf, deckDiscardStillThere, getInstance, mustPlayer, playerOrder, printedCostOf } from "../query.js";
import { combineRequirements, requirementTotal, satisfies } from "../resources.js";
import type { TriggerCandidate, WindowTiming } from "../stack.js";
import type { AbilityTriggerSpec, EngineDeps } from "../abilities.js";
import type { GameState } from "../state.js";
import type { TriggerEvent } from "../trigger-events.js";
import { simultaneousOrderer } from "../villain/authority.js";
import { limitReached } from "./ability.js";
import { abilityFrame, base, type Frame } from "./frames.js";
import { pushPlayCardFrame } from "./play-card.js";
import { activeAbilityRefs, cardsInPlay } from "../select.js";
import { keywordAbilityOf } from "../keyword-abilities.js";
import { candidatesFor, hearerKey, hearersOf, stillAnswers, stillOffered, unofferedAbilities } from "./triggers.js";
import { damageConstantsBeforeWouldTake, toughEndsDamageWindow } from "./event.js";
import { holdResponsesForReveal } from "./reveal-hold.js";
import { holdResponsesForSentence } from "./sentence-hold.js";

export function pushWindow(
  ctx: Ctx,
  event: TriggerEvent,
  timing: WindowTiming,
  eventFrameId: FrameId | null,
  /** Other triggering conditions of the same occurrence sharing this window (RRG 1.8 p. 45; `Frame<"window">`). */
  alsoEvents: readonly TriggerEvent[] = [],
  /** Their event frames, by index, when they are still to apply (a shared interrupt window). */
  alsoEventFrameIds: readonly (FrameId | null)[] = [],
  /** Response windows: the occurrence each condition belongs to, `alsoEvents` first (`Frame<"window">.conditionGroups`). */
  conditionGroups?: readonly number[],
): void {
  // A response window triggered while an encounter card is being revealed waits for the end of that reveal (RRG 1.8
  // "Reveal", p. 38; owner decision 2026-10-16, audit finding 18; `reveal-hold.ts`). Interrupts never wait.
  if (timing === "response" && holdResponsesForReveal(ctx, [...alsoEvents, event])) return;
  // One raised while a sentence resolves waits for the whole sentence (FFG rulings 126, Dec 8, 2023 and 137, Jan 11,
  // 2024; `sentence-hold.ts`). A reveal in progress, inner or outer, already holds it until later.
  if (timing === "response" && holdResponsesForSentence(ctx, [...alsoEvents, event], eventFrameId)) return;
  // The abilities that answer but cannot be used yet: said only as the window closes, of those still unusable then
  // (`closeWindow`), as one may become usable while it is open (a forced interrupt giving it a target: `lateCandidates`).
  const unofferedAtOpen = [...alsoEvents, event].flatMap((each) =>
    unofferedAbilities(ctx.state, ctx.deps, each, timing).map((u) => unofferedKey(u.instanceId, u.abilityId)),
  );
  pushFrames(ctx, [
    {
      ...base(ctx),
      kind: "window",
      event,
      ...(alsoEvents.length > 0 ? { alsoEvents } : {}),
      ...(alsoEventFrameIds.some((id) => id !== null) ? { alsoEventFrameIds } : {}),
      ...(timing === "response" && conditionGroups && new Set(conditionGroups).size > 1 ? { conditionGroups } : {}),
      timing,
      eventFrameId,
      tierIndex: 0,
      ...(timing === "interrupt" && [event, ...alsoEvents].some((each) => hasWouldCandidates(ctx, each))
        ? { wouldTier: 0 }
        : {}),
      queue: [],
      askingPlayerIds: [],
      pending: [],
      awaiting: null,
      paying: null,
      ...(unofferedAtOpen.length > 0 ? { unofferedAtOpen } : {}),
    },
  ]);
}

const unofferedKey = (instanceId: InstanceId, abilityId: AbilityId): string => `${instanceId}:${abilityId}`;

/**
 * `unofferedAtOpen` less the abilities among `offered`: one offered while the window is open had its opportunity,
 * whatever its target or cost is by the time the window closes (Codex review of #431).
 */
function stillUnoffered(
  frame: Frame<"window">,
  offered: readonly TriggerCandidate[],
): { readonly unofferedAtOpen?: readonly string[] } {
  if (!frame.unofferedAtOpen) return {};
  const keys = new Set(offered.map((c) => unofferedKey(c.instanceId, c.abilityId)));
  const left = frame.unofferedAtOpen.filter((key) => !keys.has(key));
  return { unofferedAtOpen: left };
}

/**
 * The window has offered everything it will: those of the abilities that could not be used as it opened
 * (`unofferedAtOpen`) that still cannot are said now (`noteUnoffered`). Not for a window a tough status card or a
 * replacement closed early: those abilities never had their opportunity.
 */
function closeWindow(ctx: Ctx, frame: Frame<"window">): void {
  if (frame.unofferedAtOpen) {
    noteUnoffered(ctx, [...(frame.alsoEvents ?? []), frame.event], frame.timing, new Set(frame.unofferedAtOpen));
  }
  popFrame(ctx);
}

/**
 * Says which optional abilities on players' cards answered these conditions but cannot be initiated, and why
 * (`abilityNotOffered`, `unofferedAbilities`; #431): as their window closes (`closeWindow`), or where none opens
 * because nothing could be offered. Once per ability, however many of the conditions it answers.
 */
export function noteUnoffered(
  ctx: Ctx,
  events: readonly TriggerEvent[],
  timing: WindowTiming,
  /** Only these (`unofferedKey`): a window's abilities that could not be used as it opened (`closeWindow`). */
  only?: ReadonlySet<string>,
): void {
  const said = new Set<string>();
  for (const event of events) {
    for (const { instanceId, abilityId, playerId, reason } of unofferedAbilities(ctx.state, ctx.deps, event, timing)) {
      const key = unofferedKey(instanceId, abilityId);
      if (said.has(key) || (only && !only.has(key))) continue;
      said.add(key);
      emit(ctx, { type: "abilityNotOffered", instanceId, abilityId, playerId, timing, reason, event });
    }
  }
}

/** RRG "Ability — Simultaneous Timing Priority": forced abilities before non-forced. */
const TIERS: readonly boolean[] = [true, false];

/**
 * One tier's candidates: those of every condition sharing the window (`alsoEvents`, in the order they resolved), then
 * the window's own event's. RRG 1.8 "Triggering Condition" (p. 45): abilities that refer to any of the conditions one
 * occurrence created "may be used in any order" in its single window, so each tier spans all of them (p. 5).
 */
function windowCandidates(
  ctx: Ctx,
  frame: Frame<"window">,
  forced: boolean,
  would = false,
): readonly TriggerCandidate[] {
  const shared = (frame.alsoEvents ?? []).flatMap((event, index) =>
    candidatesFor(ctx.state, ctx.deps, event, frame.timing, forced).map((candidate): TriggerCandidate => ({
      ...candidate,
      sharedEvent: { index, event },
    })),
  );
  return answeredTogether(
    ctx,
    frame,
    [...shared, ...candidatesFor(ctx.state, ctx.deps, frame.event, frame.timing, forced)].filter(
      (candidate) =>
        isWould(ctx.deps, candidate) === would &&
        stillImminent(ctx, frame, candidate) &&
        (forced || !perilBarred(ctx, candidate)),
    ),
  );
}

/**
 * An optional candidate peril keeps from its player (`perilBarsTrigger`; RRG 1.8 "Peril", p. 32; ruling Jul 9, 2026
 * (3) #5). Read as a window gathers and again as it asks, so one gathered before a peril card went on the stack is not
 * offered while it resolves. Forced ones are triggered by the game, not by a player, and still resolve.
 */
const perilBarred = (ctx: Ctx, candidate: TriggerCandidate): boolean =>
  !candidate.forced &&
  perilBarsTrigger(ctx.state, ctx.deps, candidate.controllerId ?? ctx.state.firstPlayerId, candidate.instanceId);

/**
 * "After you discard cards" (`EventPattern.together`): an ability whose pattern answers the occurrence once is one
 * candidate however many of the window's conditions match it. The first one's candidate stays, carrying every
 * condition it answers (`TriggerCandidate.together`); the others are dropped.
 */
function answeredTogether(
  ctx: Ctx,
  frame: Frame<"window">,
  candidates: readonly TriggerCandidate[],
): readonly TriggerCandidate[] {
  const kept: TriggerCandidate[] = [];
  const at = new Map<string, number>();
  for (const candidate of candidates) {
    const trigger = ctx.deps.abilities[candidate.abilityId]?.trigger;
    const together = (trigger?.kind === "interrupt" || trigger?.kind === "response") && trigger.on.together === true;
    if (!together) {
      kept.push(candidate);
      continue;
    }
    const key = `${candidate.instanceId}:${candidate.abilityId}`;
    const event = answered(ctx, frame, candidate).event;
    const index = at.get(key);
    const first = index === undefined ? undefined : kept[index];
    if (index === undefined || first === undefined) {
      at.set(key, kept.length);
      kept.push({ ...candidate, together: [event] });
    } else kept[index] = { ...first, together: [...(first.together ?? []), event] };
  }
  return kept;
}

/**
 * The optional candidates of an interrupt window that were listening as it opened (`heardAtOpen`), were not offered
 * then or since (`optionalAtOpen`), and can be initiated now: their condition was completed while the window was open.
 * None for a response window, whose occurrence is over, and none until the window has recorded who was listening.
 */
function lateCandidates(ctx: Ctx, frame: Frame<"window">, would: boolean): readonly TriggerCandidate[] {
  if (frame.timing !== "interrupt" || !frame.heardAtOpen || frame.heardAtOpen.length === 0) return [];
  const keyOf = (candidate: TriggerCandidate): string =>
    hearerKey(candidate.instanceId, candidate.abilityId, candidate.sharedEvent?.index);
  const offered = new Set((frame.optionalAtOpen ?? []).map(keyOf));
  const waiting = frame.heardAtOpen.filter((key) => !offered.has(key));
  if (waiting.length === 0) return [];
  const listening = new Set(waiting);
  return windowCandidates(ctx, frame, false, would).filter((candidate) => listening.has(keyOf(candidate)));
}

/** The faceup face of each double-sided card in play: `Frame<"window">.facesAtOpen`. */
function facesInPlay(state: GameState): Readonly<Record<InstanceId, boolean>> {
  const faces: Record<InstanceId, boolean> = {};
  for (const id of cardsInPlay(state)) {
    const card = cardOf(state, id);
    const instance = getInstance(state, id);
    if (card && instance && "flipSide" in card && card.flipSide) faces[id] = instance.flipped;
  }
  return faces;
}

/**
 * The optional interrupts on a face the window's own forced tier turned faceup (`Frame<"window">.facesAtOpen`;
 * docs/phase7-wave9.md §3.8): a double-sided card that was in play as the interrupt window opened and now shows its
 * other face, whose ability was not live at the open (`heardAtOpen`, which has its own rule) and answers the
 * occurrence now. The event has not resolved yet (RRG 1.8 "Interrupt", p. 25), so "Forced Interrupt: When you attack,
 * change to [the other] form" can turn up a face whose "Interrupt: When you attack" is used on that same attack. None
 * in a response window, whose occurrence is over (docs/phase7-wave6.md §3.79), none for a card that entered play or a
 * hand since, and none when the card was turned back to the face it opened with.
 */
function turnedFaceupCandidates(ctx: Ctx, frame: Frame<"window">, would: boolean): readonly TriggerCandidate[] {
  const atOpen = frame.facesAtOpen;
  if (frame.timing !== "interrupt" || !atOpen) return [];
  const turned = new Set<InstanceId>();
  for (const id of cardsInPlay(ctx.state)) {
    const before = atOpen[id];
    if (before !== undefined && getInstance(ctx.state, id)?.flipped !== before) turned.add(id);
  }
  if (turned.size === 0) return [];
  const keyOf = (candidate: TriggerCandidate): string =>
    hearerKey(candidate.instanceId, candidate.abilityId, candidate.sharedEvent?.index);
  const known = new Set([...(frame.heardAtOpen ?? []), ...(frame.optionalAtOpen ?? []).map(keyOf)]);
  return windowCandidates(ctx, frame, false, would).filter(
    (candidate) => !candidate.fromHand && turned.has(candidate.instanceId) && !known.has(keyOf(candidate)),
  );
}

/**
 * Whether the candidate's interrupt belongs to the window's earlier tier: it reads "would" (`trigger.would`, RRG 1.8
 * "'Would'", p. 48), or it is a damage interrupt to damage that "would be dealt" (`trigger.wouldBeDealt`, RRG 1.8
 * "Damage", p. 14, step 1, ahead of tough status cards and "would take" interrupts).
 */
const earlierTier = (trigger: AbilityTriggerSpec | undefined): boolean =>
  trigger?.kind === "interrupt" && (trigger.would === true || trigger.wouldBeDealt === true);
const isWould = (deps: EngineDeps, candidate: TriggerCandidate): boolean =>
  earlierTier(deps.abilities[candidate.abilityId]?.trigger);

/** The event kinds some `would` interrupt in the registry answers, read once per registry. */
const WOULD_KINDS = new WeakMap<EngineDeps, ReadonlySet<string>>();
const wouldKindsOf = (deps: EngineDeps): ReadonlySet<string> => {
  let kinds = WOULD_KINDS.get(deps);
  if (!kinds) {
    const found = new Set<string>();
    for (const definition of Object.values(deps.abilities)) {
      const trigger = definition.trigger;
      if (trigger.kind !== "interrupt" || !earlierTier(trigger)) continue;
      for (const kind of typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on) found.add(kind);
    }
    kinds = found;
    WOULD_KINDS.set(deps, kinds);
  }
  return kinds;
};

/** Whether a `would` interrupt answers this event now, so its window has the earlier tier to run. */
const hasWouldCandidates = (ctx: Ctx, event: TriggerEvent): boolean =>
  wouldKindsOf(ctx.deps).has(event.kind) &&
  [true, false].some((forced) =>
    candidatesFor(ctx.state, ctx.deps, event, "interrupt", forced).some((candidate) => isWould(ctx.deps, candidate)),
  );

/**
 * The condition a candidate answers, and its event frame: for a shared condition, its own frame while it is still to
 * apply (a shared interrupt window, `alsoEventFrameIds`), else none (its frame has finished).
 */
const answeredAtOpen = (frame: Frame<"window">, candidate: TriggerCandidate) =>
  candidate.sharedEvent
    ? {
        event: candidate.sharedEvent.event,
        eventFrameId: frame.alsoEventFrameIds?.[candidate.sharedEvent.index] ?? null,
      }
    : { event: frame.event, eventFrameId: frame.eventFrameId };

/**
 * The condition a candidate answers as it stands now. A window keeps each condition as it was when the window opened,
 * which is what an ability answers, with one exception: damage that would be taken, while its interrupts resolve. An
 * interrupt that resolved first may have changed the amount ("reduce that amount to 3", "prevent 1 of that damage",
 * "increase that amount by 1"), and what the next interrupt answers, and reads as "that damage", is the damage as it
 * is now pending on its event frame. RRG 1.8 "Interrupt" (p. 25): "If an interrupt changes (via a replacement effect)
 * or cancels an imminent triggering condition, further interrupts to the original triggering condition cannot be
 * triggered"; "Replacement Effect" (p. 37): "When an effect is replaced, it is no longer considered imminent and no
 * further interrupts or responses to that effect can be triggered." The original amount is no longer imminent; the
 * new one is. This is the engine's reading of those two entries (the owner's decision of 2026-10-12, question 29 =
 * B), not an FFG ruling on any card.
 */
const answered = (ctx: Ctx, frame: Frame<"window">, candidate: TriggerCandidate) => {
  const atOpen = answeredAtOpen(frame, candidate);
  if (frame.timing !== "interrupt" || atOpen.event.kind !== "dealDamage" || atOpen.eventFrameId === null) return atOpen;
  const pending = findFrame(ctx.state, atOpen.eventFrameId);
  if (pending?.kind !== "event" || pending.event.kind !== "dealDamage") return atOpen;
  return pending.event.amount === atOpen.event.amount ? atOpen : { ...atOpen, event: pending.event };
};

/**
 * Whether a candidate gathered for damage that would be taken still has its triggering condition, now that an earlier
 * interrupt of the same window has changed the pending amount (`answered`). Read again before it is offered, and
 * again before it resolves: "When [she] would take more than 3 damage" is not met by the 3 that the first copy left,
 * so a second copy neither resolves nor is discarded, and nothing answers damage that was reduced to 0 (RRG 1.8
 * "Interrupt", p. 25, and "Replacement Effect", p. 37). True while the amount is the one the window opened with: the
 * condition was met by the occurrence.
 */
const conditionStillMet = (ctx: Ctx, frame: Frame<"window">, candidate: TriggerCandidate): boolean => {
  const now = answered(ctx, frame, candidate);
  if (now.event === answeredAtOpen(frame, candidate).event) return true;
  return stillAnswers(ctx.state, ctx.deps, candidate, now.event, frame.timing);
};

/** Whether the event frame `frameId` names has been cancelled or replaced by an interrupt (RRG "Interrupt"). */
const cancelledFrame = (ctx: Ctx, frameId: FrameId | null): boolean => {
  const found = frameId ? findFrame(ctx.state, frameId) : undefined;
  return found?.kind === "event" && found.cancelled;
};

/**
 * RRG "Interrupt": once an interrupt cancels or replaces the imminent event, no further interrupts to it can be
 * triggered. In an interrupt window several events share (docs/phase7-wave5.md §4.1 Q33), that holds per event: the
 * others' interrupts still resolve.
 */
const stillImminent = (ctx: Ctx, frame: Frame<"window">, candidate: TriggerCandidate): boolean => {
  if (frame.timing !== "interrupt") return true;
  const on = answered(ctx, frame, candidate);
  if (cancelledFrame(ctx, on.eventFrameId)) return false;
  // A leaving a "would … instead" interrupt already sent elsewhere (RRG 1.8 "Replacement Effect", p. 37; "'Would'",
  // p. 48).
  const now = on.eventFrameId ? findFrame(ctx.state, on.eventFrameId) : undefined;
  if (
    now?.kind === "event" &&
    now.event.kind === "cardLeavesPlay" &&
    now.event.leaving &&
    leaveReplaced(now.event.leaving)
  )
    return false;
  // An attachment leaving with its host (§4.1 Q32): not if the host's own event here was cancelled and the host stays.
  // An attachment's attachment asks the same of its host's host, and so on up (§4.1 Q50).
  const events = [frame.event, ...(frame.alsoEvents ?? [])];
  const frames = [frame.eventFrameId, ...(frame.alsoEventFrameIds ?? [])];
  let leaving = on.event.kind === "cardLeavesPlay" ? on.event.leaving : undefined;
  while (leaving?.kind === "withHost") {
    const host = leaving.host;
    const hostAt = events.findIndex((event) => "instanceId" in event && event.instanceId === host);
    if (hostAt < 0) return true;
    if (cancelledFrame(ctx, frames[hostAt] ?? null)) return !cardsInPlay(ctx.state).includes(host);
    const hostEvent = events[hostAt];
    leaving = hostEvent?.kind === "cardLeavesPlay" ? hostEvent.leaving : undefined;
  }
  return true;
};

/**
 * A candidate's option id: `<instanceId>:<abilityId>`, with `@<n>` for the n-th shared condition when the same ability
 * also answers another condition in the window (`among`), so one ability answering two conditions of the same
 * occurrence is two options. An ability answering only a shared condition keeps the plain id ("When you engage a
 * minion" in a minion's enters-play window, `engagingAsItEnters`), so an option reads the same whichever window
 * carries its condition. `among` is the window's whole candidate list, both when asking and when reading the answer.
 */
const optionIdOf = (candidate: TriggerCandidate, among: readonly TriggerCandidate[] = []): string => {
  const plain = `${candidate.instanceId}:${candidate.abilityId}`;
  if (!candidate.sharedEvent) return plain;
  // Another condition, not the same one offered to another player (`triggerableBy` makes a candidate per player).
  const twinned = among.some(
    (other) =>
      other !== candidate &&
      other.instanceId === candidate.instanceId &&
      other.abilityId === candidate.abilityId &&
      other.sharedEvent?.index !== candidate.sharedEvent?.index,
  );
  return twinned ? `${plain}@${candidate.sharedEvent.index}` : plain;
};

export function executeWindowFrame(ctx: Ctx, frame: Frame<"window">): void {
  if (frame.answer) return absorbWindowAnswer(ctx, frame, frame.answer);
  // RRG "Interrupt": once an interrupt cancels or replaces the imminent event,
  // no further interrupts to it can be triggered (in a shared window: once every event it shares is).
  if (
    frame.timing === "interrupt" &&
    cancelledFrame(ctx, frame.eventFrameId) &&
    (frame.alsoEventFrameIds ?? []).every((id) => id === null || cancelledFrame(ctx, id))
  ) {
    popFrame(ctx);
    return;
  }
  if (frame.askingPlayerIds.length > 0) return askNextController(ctx, frame);
  if (frame.queue.length > 0) {
    const [next, ...rest] = frame.queue;
    if (!next) throw new EngineInvariantError("empty trigger queue");
    // Its event was cancelled or replaced by an interrupt that resolved first (a shared window, §4.1 Q33 of wave 5).
    if (!stillImminent(ctx, frame, next)) return setFrame(ctx, { ...frame, queue: rest });
    // The damage it answers was changed by an interrupt that resolved first, and no longer meets its condition.
    if (!conditionStillMet(ctx, frame, next)) {
      emit(ctx, {
        type: "interruptConditionLapsed",
        instanceId: next.instanceId,
        abilityId: next.abilityId,
        event: answered(ctx, frame, next).event,
      });
      return setFrame(ctx, { ...frame, queue: rest });
    }
    // A response to a card's discard from a deck, chosen before an earlier response in the queue moved that card: it
    // has nothing left to act on, and is not initiated (docs/phase7-wave7.md §3.55).
    // One that answers several discards at once (`EventPattern.together`) still has the others to act on.
    const answering = next.together ?? [answered(ctx, frame, next).event];
    if (answering.every((each) => each.kind === "cardDiscardedFromDeck" && !deckDiscardStillThere(ctx.state, each)))
      return setFrame(ctx, { ...frame, queue: rest });
    // Another player defended this attack, or resolved a "(defense)" ability for it, since this one was picked or
    // ordered: it is not initiated and its cost is not paid (RRG 1.8 "Defend, Defense", pp. 14-15).
    if (candidateDefenseBar(ctx.state, ctx.deps, next) !== null) return setFrame(ctx, { ...frame, queue: rest });
    // A response picked alongside this event may have spent the card or resolved its only effect already.
    // Check that the event can still be played before asking for any part of its cost.
    if (next.fromHand && !stillOffered(ctx.state, ctx.deps, next, answered(ctx, frame, next).event))
      return setFrame(ctx, { ...frame, queue: rest });
    if (askCostPick(ctx, frame, next, rest)) return;
    if (askHandDiscard(ctx, frame, next, rest)) return;
    if (askCostCounters(ctx, frame, next, rest)) return;
    if (next.fromHand) return requestWindowPayment(ctx, frame, next, rest);
    return triggerCandidate(ctx, { ...frame, queue: rest }, next);
  }
  // A player picked some of the optional abilities offered and they have resolved: the window is not declined, so the
  // rest are offered again, to every player with one left (`pickedThisRound`). One that can no longer be initiated
  // (its card is gone, its cost or target is) is dropped, as it is after the forced tier.
  if (frame.pickedThisRound) {
    const { pickedThisRound: _resolved, ...settled } = frame;
    const remaining = frame.pending.filter(
      (candidate) =>
        stillImminent(ctx, frame, candidate) &&
        conditionStillMet(ctx, frame, candidate) &&
        stillOffered(ctx.state, ctx.deps, candidate, answered(ctx, frame, candidate).event),
    );
    if (remaining.length === 0) return setFrame(ctx, { ...settled, pending: [] });
    emit(ctx, {
      type: "windowOpened",
      event: frame.event,
      ...(frame.alsoEvents && frame.alsoEvents.length > 0 ? { alsoEvents: frame.alsoEvents } : {}),
      timing: frame.timing,
      ...(frame.wouldTier !== undefined ? { would: true as const } : {}),
      candidates: remaining.map((c) => ({ instanceId: c.instanceId, abilityId: c.abilityId, forced: c.forced })),
    });
    return setFrame(ctx, { ...settled, pending: remaining, askingPlayerIds: controllersToAsk(ctx.state, remaining) });
  }
  // RRG 1.8 "'Would'" (p. 48): the "would" interrupts are a tier of their own, forced then optional, resolved before
  // the window gathers the event's other interrupts. One that replaced or cancelled the event closed the window above.
  const would = frame.wouldTier !== undefined;
  const tierIndex = frame.wouldTier ?? frame.tierIndex;
  const forced = TIERS[tierIndex];
  if (forced === undefined) {
    // An optional interrupt that resolved may have completed the condition of another that was listening as the
    // window opened (`heardAtOpen`): those are offered now, in a further optional round, until none is new.
    // Nothing optional was offered in this window: nothing optional resolved, so no condition was completed since.
    const late = (frame.optionalAtOpen ?? []).length > 0 ? lateCandidates(ctx, frame, would) : [];
    if (late.length > 0) {
      emit(ctx, {
        type: "windowOpened",
        event: frame.event,
        ...(frame.alsoEvents && frame.alsoEvents.length > 0 ? { alsoEvents: frame.alsoEvents } : {}),
        timing: frame.timing,
        ...(would ? { would: true as const } : {}),
        candidates: late.map((c) => ({ instanceId: c.instanceId, abilityId: c.abilityId, forced: c.forced })),
      });
      setFrame(ctx, {
        ...frame,
        ...stillUnoffered(frame, late),
        pending: late,
        optionalAtOpen: [...(frame.optionalAtOpen ?? []), ...late],
        askingPlayerIds: controllersToAsk(ctx.state, late),
      });
      return;
    }
    if (would) {
      // RRG v1.8 "Damage" (p. 14): tough status cards (step 2) come between the "would deal / be dealt" interrupts
      // that were this tier and the "would take" ones still to gather (step 3).
      if (
        frame.timing === "interrupt" &&
        frame.event.kind === "dealDamage" &&
        toughEndsDamageWindow(ctx, frame.eventFrameId)
      ) {
        popFrame(ctx);
        return;
      }
      const {
        wouldTier: _done,
        optionalAtOpen: _wouldOptional,
        heardAtOpen: _wouldHeard,
        facesAtOpen: _wouldFaces,
        ...rest
      } = frame;
      // Step 3's "would take" interrupts answer the damage as the constant modifiers to the damage taken leave it
      // (`damageConstantsBeforeWouldTake`; RRG 1.8 p. 5 and FAQ p. 57, FFG rulings June 6, 2024, Rulings 205 and 206).
      const capped =
        frame.timing === "interrupt" && frame.event.kind === "dealDamage"
          ? damageConstantsBeforeWouldTake(ctx, frame.eventFrameId)
          : null;
      setFrame(ctx, capped ? { ...rest, event: capped } : rest);
      return;
    }
    closeWindow(ctx, frame);
    return;
  }
  // The window's candidates are those whose triggering condition this occurrence met, read once as it opens, forced
  // and optional together (docs/phase7-wave6.md §3.79). An optional one is still dropped if a forced ability left it
  // unable to be initiated (it left play, lost its text, its cost or target is gone: `stillOffered`), but an ability
  // the forced tier switched on is not offered for an occurrence it did not hear. The "would" tiers and the ordinary
  // ones are each read as they open. One exception, in an interrupt window only, whose event is still to resolve: an
  // interrupt on the face of a card in play that the forced tier turned faceup (`turnedFaceupCandidates`).
  // Several triggering condition groups: the optional responses to a group no forced response answers may go first.
  // A basic attack, thwart or recovery past its "would" tier, still standing: "when … uses a basic power" (Villainous's
  // give, Stick 60029, Moondragon 63038) is announced now, and resolves before this window's other tiers
  // (`Frame<"event">.usingAfterWould`; RRG 1.8 "'Would'", p. 48, "Villainous", p. 47).
  if (
    !would &&
    tierIndex === 0 &&
    frame.timing === "interrupt" &&
    frame.eventFrameId !== null &&
    frame.earlyOptional === undefined &&
    pushUsingAfterWould(ctx, frame.eventFrameId)
  )
    return;
  if (!would && tierIndex === 0 && frame.earlyOptional === undefined && offerEarlyOptional(ctx, frame)) return;
  // Read once as it opens: by the early round, when there was one (`earlyOptional`).
  const atOpen =
    tierIndex === 0 && frame.earlyOptional === undefined ? windowCandidates(ctx, frame, false, would) : undefined;
  // Interrupt windows: who was listening as it opened (`heardAtOpen`), so a listener whose condition is completed
  // while the window is open can still be offered.
  const heard =
    tierIndex === 0 && frame.timing === "interrupt"
      ? [
          ...(frame.alsoEvents ?? []).flatMap((event, index) =>
            hearersOf(ctx.state, ctx.deps, event, frame.timing, index),
          ),
          ...hearersOf(ctx.state, ctx.deps, frame.event, frame.timing),
        ]
      : undefined;
  // A listener the forced tier completed the condition of joins the optional tier's first round.
  const late = forced ? [] : lateCandidates(ctx, frame, would);
  // So does an interrupt on a face the forced tier turned faceup (`turnedFaceupCandidates`; interrupt windows only).
  const turnedUp = forced ? [] : turnedFaceupCandidates(ctx, frame, would);
  const candidates = forced
    ? windowCandidates(ctx, frame, true, would)
    : [
        ...(frame.optionalAtOpen ?? windowCandidates(ctx, frame, false, would)).filter(
          (candidate) =>
            stillImminent(ctx, frame, candidate) &&
            conditionStillMet(ctx, frame, candidate) &&
            stillOffered(ctx.state, ctx.deps, candidate, answered(ctx, frame, candidate).event),
        ),
        ...late,
        ...turnedUp,
      ];
  const joined = [...late, ...turnedUp];
  const advanced = {
    ...frame,
    ...(frame.earlyOptional === "offering" ? { earlyOptional: "done" as const } : {}),
    ...stillUnoffered(frame, candidates),
    ...(would ? { wouldTier: tierIndex + 1 } : { tierIndex: tierIndex + 1 }),
    pending: candidates,
    ...(atOpen ? { optionalAtOpen: atOpen } : {}),
    ...(joined.length > 0 ? { optionalAtOpen: [...(frame.optionalAtOpen ?? []), ...joined] } : {}),
    ...(heard ? { heardAtOpen: heard } : {}),
    // Only a forced interrupt resolving in this window can turn a face up before the optional tier is read.
    ...(heard && forced && candidates.length > 0 ? { facesAtOpen: facesInPlay(ctx.state) } : {}),
  };
  if (candidates.length === 0) {
    setFrame(ctx, advanced);
    return;
  }
  emit(ctx, {
    type: "windowOpened",
    event: frame.event,
    ...(frame.alsoEvents && frame.alsoEvents.length > 0 ? { alsoEvents: frame.alsoEvents } : {}),
    timing: frame.timing,
    ...(would ? { would: true as const } : {}),
    candidates: candidates.map((c) => ({ instanceId: c.instanceId, abilityId: c.abilityId, forced: c.forced })),
  });
  if (forced) {
    if (candidates.length === 1 || interchangeable(ctx, candidates)) {
      setFrame(ctx, { ...advanced, queue: candidates, pending: [] });
      return;
    }
    // RRG "Forced"/"Simultaneous Resolution": the first player orders simultaneous effects.
    setFrame(ctx, { ...advanced, awaiting: "order" });
    requestChoice(ctx, {
      playerId: simultaneousOrderer(ctx.state),
      authority: "firstPlayerOrders",
      prompt: { kind: "orderTriggers", event: frame.event, timing: frame.timing },
      options: candidates.map(candidateOption(ctx.state, candidates)),
      minSelections: candidates.length,
      maxSelections: candidates.length,
      frameId: frame.frameId,
      ordered: true,
    });
    return;
  }
  const askingPlayerIds = controllersToAsk(ctx.state, candidates);
  setFrame(ctx, { ...advanced, askingPlayerIds });
}

/** The triggering condition group of a candidate in a window with `conditionGroups`, `alsoEvents` first. */
const groupOf = (groups: readonly number[], candidate: TriggerCandidate): number | undefined =>
  groups[candidate.sharedEvent ? candidate.sharedEvent.index : groups.length - 1];

/** A candidate as one use of its ability for one condition, by one player: what the early round has used. */
const useKey = (candidate: TriggerCandidate): string =>
  `${hearerKey(candidate.instanceId, candidate.abilityId, candidate.sharedEvent?.index)}|${candidate.controllerId ?? ""}`;

/**
 * A response window with several triggering condition groups (`Frame<"window">.conditionGroups`, the one a sentence's
 * held responses open; `sentence-hold.ts`) and forced responses to resolve: first offers the optional responses to the
 * groups no forced response answers. RRG 1.8 p. 5 chart: forced before optional among "abilities with the same
 * triggering condition"; "Forced" (p. 20): "for any given triggering condition"; "Triggering Condition" (p. 45): the
 * abilities of one window "may be used in any order". One picked here resolves before the forced tier and is not
 * offered again; one declined here is offered again after it, with the rest. False, with nothing done, when there is no
 * such round (`earlyOptional` stays absent and the window tiers as any other).
 */
function offerEarlyOptional(ctx: Ctx, frame: Frame<"window">): boolean {
  const groups = frame.conditionGroups;
  if (!groups || frame.timing !== "response") return false;
  // Read here only to know which groups have forced responses. The forced tier itself is read again after this round,
  // on purpose: an optional response picked here may have changed what can be initiated (a forced ability's card left
  // play), as the forced tier of any window is read as it begins.
  const forced = windowCandidates(ctx, frame, true);
  if (forced.length === 0) return false;
  const answered = new Set(forced.map((candidate) => groupOf(groups, candidate)));
  const atOpen = windowCandidates(ctx, frame, false);
  const early = atOpen.filter((candidate) => !answered.has(groupOf(groups, candidate)));
  if (early.length === 0) return false;
  emit(ctx, {
    type: "windowOpened",
    event: frame.event,
    ...(frame.alsoEvents && frame.alsoEvents.length > 0 ? { alsoEvents: frame.alsoEvents } : {}),
    timing: frame.timing,
    candidates: early.map((c) => ({ instanceId: c.instanceId, abilityId: c.abilityId, forced: c.forced })),
  });
  setFrame(ctx, {
    ...frame,
    // Offered here, it had its opportunity, as one offered at a tier (`stillUnoffered`).
    ...stillUnoffered(frame, early),
    earlyOptional: "offering",
    optionalAtOpen: atOpen,
    pending: early,
    askingPlayerIds: controllersToAsk(ctx.state, early),
  });
  return true;
}

/**
 * Simultaneous forced effects whose order cannot matter are not worth asking about (RRG 1.8 "Simultaneous Resolution",
 * p. 45, lets the first player order effects, which is a decision only where the order can change something): the same
 * engine keyword ability (two Temporary upgrades discarded as the round ends) on cards none of which answers leaving
 * play. Each is the same discard of a different card; with no leaves-play ability on any of them, neither can
 * react to the other leaving first, so every order ends in the same state (QA playthrough B, QB-8). Any other mix, or a
 * card with a leaves-play ability of its own, still asks.
 */
function interchangeable(ctx: Ctx, candidates: readonly TriggerCandidate[]): boolean {
  const first = candidates[0];
  if (!first || !keywordAbilityOf(first.abilityId)) return false;
  return candidates.every(
    (candidate) =>
      candidate.abilityId === first.abilityId &&
      !candidate.sharedEvent &&
      !activeAbilityRefs(ctx.state, candidate.instanceId, ctx.deps).some((ref) => {
        const trigger = ctx.deps.abilities[ref.id]?.trigger;
        if (!trigger || (trigger.kind !== "interrupt" && trigger.kind !== "response")) return false;
        const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
        return kinds.some((kind) => LEAVE_PLAY_KINDS.has(kind));
      }),
  );
}

/** The events a card's own ability can answer when it, or another card, leaves play. */
const LEAVE_PLAY_KINDS: ReadonlySet<string> = new Set(["cardLeavesPlay", "defeat", "discardFromPlay"]);

export const candidateOption =
  (state: GameState, among: readonly TriggerCandidate[] = []) =>
  (candidate: TriggerCandidate): ChoiceOption => ({
    optionId: optionIdOf(candidate, among),
    label: displayNameOf(state, candidate.instanceId),
    ref: { kind: "ability", instanceId: candidate.instanceId, abilityId: candidate.abilityId },
  });

/**
 * Optional abilities belong to their controller. Abilities on encounter cards
 * can be triggered by any player (RRG "Ability"); the engine offers them to the
 * first player, which is a simplification worth revisiting for multiplayer.
 */
function controllersToAsk(state: GameState, candidates: readonly TriggerCandidate[]): readonly PlayerId[] {
  const owners = new Set(candidates.map((c) => c.controllerId ?? state.firstPlayerId));
  return playerOrder(state)
    .map((p) => p.playerId)
    .filter((id) => owners.has(id));
}

function askNextController(ctx: Ctx, frame: Frame<"window">): void {
  const [current, ...rest] = frame.askingPlayerIds;
  if (!current) throw new EngineInvariantError("no controller left to ask");
  // A "(defense)" ability an earlier-asked player picked holds this attack's defense for them (`windowDefenseBar`).
  const mine = frame.pending.filter(
    (c) =>
      (c.controllerId ?? ctx.state.firstPlayerId) === current &&
      stillImminent(ctx, frame, c) &&
      conditionStillMet(ctx, frame, c) &&
      windowDefenseBar(ctx.state, ctx.deps, frame.queue, c) === null &&
      !perilBarred(ctx, c),
  );
  if (mine.length === 0) {
    setFrame(ctx, { ...frame, askingPlayerIds: rest });
    return;
  }
  setFrame(ctx, { ...frame, awaiting: "select" });
  requestChoice(ctx, {
    playerId: current,
    prompt: { kind: "chooseTriggers", event: frame.event, timing: frame.timing },
    options: mine.map(candidateOption(ctx.state, frame.pending)),
    minSelections: 0,
    maxSelections: mine.length,
    frameId: frame.frameId,
    ordered: true,
  });
}

/** Resources needed to play an in-hand event inside a window (printed cost less reductions, plus its ability's cost). */
function windowEventCost(ctx: Ctx, frame: Frame<"window">, candidate: TriggerCandidate): number {
  const card = cardOf(ctx.state, candidate.instanceId);
  if (!card || !candidate.controllerId) return 0;
  const printed = printedCostOf(ctx.state, card, candidate.instanceId);
  // A card played straight from hand at its own trigger window (Crosscounter, Knife Leap, …) is priced the same
  // way `ownPlayCost` prices a normally-played card: printed cost, then every in-play/hand-active `CostModifierSpec`
  // constant (`playCostModifier` — this path previously read only `costReductionFor`'s older "reduce the next card"
  // lasting-effect mechanism, so a constant cost reduction like Knife Leap's "reduce the cost to play this card by
  // 1 for each vengeance counter on Drax" silently never applied here), then the older reduction, never below 0.
  // Played as if from hand from the top of the deck or a tuck, less its permission's reduction (`playableTopOfDeck`,
  // docs/phase7-wave8.md §3.49; `playableAsIfInHand`, docs/phase7-wave11.md §3.8).
  const reduced = priceAfterReductions(
    ctx.state,
    ctx.deps,
    candidate.controllerId,
    candidate.instanceId,
    printed,
    playCostContributions(ctx.state, ctx.deps, candidate.controllerId, candidate.instanceId, null).map((e) => e.delta),
    asIfInHandCostReduction(ctx.state, ctx.deps, candidate.controllerId, candidate.instanceId),
  );
  // The ability's own resources, a computed X included (`resourcesEqualTo`), as `planCost` will ask for them.
  const abilityCost = costResourceRequirement(
    ctx.state,
    ctx.deps,
    candidate.instanceId,
    candidate.controllerId,
    ctx.deps.abilities[candidate.abilityId]?.cost,
    answered(ctx, frame, candidate).event,
  ).requirement;
  return requirementTotal(combineRequirements(reduced, abilityCost));
}

const candidateKey = (candidate: TriggerCandidate): string => `${candidate.instanceId}:${candidate.abilityId}`;

/**
 * The player who determines and pays a triggered candidate's cost: its controller, or the first player for an ability
 * with none (an encounter card's forced ability heard from an event no player is a subject of: "When Kang is attacked,
 * discard Temporal Shield →", `toafk` 11014, when an enemy attacks Kang: `enemyAttacksEnemy`, `patternHearsKind`). RRG
 * 1.8 "First Player" (p. 19): "If an encounter card requires a card ability to be resolved … but does not specify which
 * player should act, the first player does so." That a playerless event's forced ability is one the encounter card
 * requires resolved is the engine's reading (authority step 5); no ruling covers it.
 */
const costPayerOf = (ctx: Ctx, candidate: TriggerCandidate): PlayerId =>
  candidate.controllerId ?? ctx.state.firstPlayerId;

/** The cards in play the player has picked for this candidate's cost so far (`Frame<"window">.costPicks`). */
function costChoicesFor(frame: Frame<"window">, candidate: TriggerCandidate): CostChoices {
  return frame.costPicks?.key === candidateKey(candidate) ? frame.costPicks.choices : {};
}

/** The count the player chose for this candidate's "up to N" counter cost, as an action's `costSelection` (§3.53). */
function costSelectionFor(frame: Frame<"window">, candidate: TriggerCandidate): CostSelection {
  const counters = frame.costPicks?.key === candidateKey(candidate) ? frame.costPicks.counters : undefined;
  return counters === undefined ? {} : { counters };
}

/**
 * The chosen count is spent once the candidate is paid for (or the payment is declined): a later use of the same
 * ability in this window is asked again rather than reusing it.
 */
function spendCostCounters(ctx: Ctx, frame: Frame<"window">): void {
  if (frame.costPicks?.counters === undefined) return;
  updateFrame(ctx, frame.frameId, (current) => {
    if (current.kind !== "window" || !current.costPicks) return current;
    const { counters: _spent, ...picks } = current.costPicks;
    return { ...current, costPicks: picks };
  });
}

/**
 * Asks the candidate's controller how many counters its "up to N" counter cost removes (`chooseCostCounters`;
 * docs/phase7-wave6.md §3.53: Throw de Card's "remove up to 3 charge counters from here →"), once its cost cards are
 * picked and before its payment: RRG 1.8 "Initiating Abilities" (p. 24), the cost is determined (step 3) before it is
 * paid (step 5), as an action's `costSelection.counters` is chosen up front. Not asked when there is no choice (one
 * counter at most); a cost that cannot be paid at all is refused by `planCost` when the candidate is triggered.
 *
 * The options run from the most down to 1, so a driver taking the first option removes as many as it can, which is
 * what a window did before it asked.
 */
function askCostCounters(
  ctx: Ctx,
  frame: Frame<"window">,
  candidate: TriggerCandidate,
  rest: readonly TriggerCandidate[],
): boolean {
  const controller = costPayerOf(ctx, candidate);
  const cost = ctx.deps.abilities[candidate.abilityId]?.cost;
  if (!cost) return false;
  if (costSelectionFor(frame, candidate).counters !== undefined) return false;
  const choices = costChoicesFor(frame, candidate);
  const choice = upToCounterChoice(ctx.state, ctx.deps, candidate.instanceId, controller, cost, choices);
  if (!choice || choice.max <= 1) return false;
  setFrame(ctx, {
    ...frame,
    queue: rest,
    awaiting: "costCounters",
    paying: candidate,
    costPicks: { key: candidateKey(candidate), choices },
  });
  const counts = Array.from({ length: choice.max }, (_, i) => choice.max - i);
  requestChoice(ctx, {
    playerId: controller,
    prompt: {
      kind: "chooseCostCounters",
      instanceId: candidate.instanceId,
      abilityId: candidate.abilityId,
      counterType: choice.counterType,
      min: 1,
      max: choice.max,
    },
    options: counts.map((count) => ({
      optionId: String(count),
      label: `Remove ${count} ${choice.counterType} counter${count === 1 ? "" : "s"}`,
      ref: { kind: "none" } as const,
    })),
    minSelections: 1,
    maxSelections: 1,
    frameId: frame.frameId,
  });
  return true;
}

/** The answer to a `chooseCostCounters` choice: record the count and put the candidate back at the head of the queue. */
function absorbCostCounters(ctx: Ctx, frame: Frame<"window">, answer: readonly string[]): void {
  const candidate = frame.paying;
  const cleared = { ...frame, answer: null, awaiting: null, paying: null };
  const count = Number(answer[0]);
  // The choice offered only whole counts from 1 to the most removable (`resolveChoice` refuses any other option id).
  if (!candidate || !Number.isInteger(count) || count < 1) return setFrame(ctx, cleared);
  setFrame(ctx, {
    ...cleared,
    queue: [candidate, ...frame.queue],
    costPicks: { key: candidateKey(candidate), choices: costChoicesFor(frame, candidate), counters: count },
  });
}

/**
 * Asks the candidate's controller for the next cost pick of cards in play that is their choice, if one is left
 * (docs/phase7-wave4.md §3.17: Stand Together's "exhaust an [Avenger] character and a [Guardian] character" played
 * inside an interrupt window). RRG 1.8 "Initiating Abilities" (p. 24): the costs are determined (step 3) before they
 * are paid (step 5), so every pick is made before the payment sheet. A forced pick (exactly `min` candidates) and a pick
 * with too few candidates are not asked; `planCost` pays the one and refuses the other.
 */
function askCostPick(
  ctx: Ctx,
  frame: Frame<"window">,
  candidate: TriggerCandidate,
  rest: readonly TriggerCandidate[],
): boolean {
  const controller = costPayerOf(ctx, candidate);
  const cost = ctx.deps.abilities[candidate.abilityId]?.cost;
  if (!cost) return false;
  const choices = costChoicesFor(frame, candidate);
  const taken = new Set(Object.values(choices).flat());
  for (const { mode, pick } of inPlayPicksOf(cost)) {
    if (choices[pick.slot] !== undefined) continue;
    const candidates = inPlayCostCandidates(ctx.state, ctx.deps, candidate.instanceId, controller, mode, pick).filter(
      (id) => !taken.has(id),
    );
    // An `each` pick takes every matching card (`InPlayCostPick.each`): nothing to ask.
    if (pick.each || candidates.length <= pick.min) continue;
    // "This card and up to N others" (`InPlayCostPick.includesSelf`): the card itself is not a question, only the
    // others are, and picking none of them pays with the card alone (`absorbCostPick` adds it).
    const own = pick.includesSelf ? 1 : 0;
    const offered = pick.includesSelf ? candidates.filter((id) => id !== candidate.instanceId) : candidates;
    setFrame(ctx, {
      ...frame,
      queue: rest,
      awaiting: "costPick",
      paying: candidate,
      costPicks: { key: candidateKey(candidate), choices, asking: pick.slot },
    });
    requestChoice(ctx, {
      playerId: controller,
      prompt: {
        kind: "chooseCostCards",
        instanceId: candidate.instanceId,
        abilityId: candidate.abilityId,
        slot: pick.slot,
        mode,
      },
      options: offered.map((id) => ({
        optionId: id,
        label: displayNameOf(ctx.state, id),
        ref: { kind: "card", instanceId: id },
      })),
      minSelections: 0,
      maxSelections: Math.min(offered.length, (pick.max ?? candidates.length) - own),
      frameId: frame.frameId,
    });
    return true;
  }
  return false;
}

/** `CostChoices` key (and binding slot) of a hand-discard cost's picks (`AbilityCost.discardFromHand`). */
const HAND_DISCARD_SLOT = "discard";

/**
 * Asks the candidate's controller which cards from hand pay its "discard N cards from your hand →" cost
 * (`AbilityCost.discardFromHand`), after its picks of cards in play and before its payment: RRG 1.8 "Initiating
 * Abilities" (p. 24), the cost is determined (step 3) before it is paid (step 5). Asked as a `chooseCostCards` choice
 * with mode `discardFromHand`; selecting fewer than the cost's `min` backs out, as for a pick of cards in play. Asked
 * even when the hand holds exactly `min` candidates, since those cards may also be what the player would pay
 * resources with. Not asked with too few candidates (`planCost` refuses the cost), nor for a cost with no minimum and
 * no `combined` threshold, which pays with no discard as it did before a window asked.
 */
function askHandDiscard(
  ctx: Ctx,
  frame: Frame<"window">,
  candidate: TriggerCandidate,
  rest: readonly TriggerCandidate[],
): boolean {
  const controller = costPayerOf(ctx, candidate);
  // A "change form →" cost's hand discard may be an additional cost to change form (`change-form-cost.ts`).
  const written = ctx.deps.abilities[candidate.abilityId]?.cost;
  const cost = costWithChangeForm(ctx.state, ctx.deps, candidate.instanceId, controller, written);
  const discard = cost?.discardFromHand;
  if (!discard || (discard.min <= 0 && !discard.combined)) return false;
  const choices = costChoicesFor(frame, candidate);
  if (choices[HAND_DISCARD_SLOT] !== undefined) return false;
  const candidates = handDiscardCandidates(ctx.state, ctx.deps, candidate.instanceId, controller, cost);
  if (candidates.length < Math.max(discard.min, 1)) return false;
  setFrame(ctx, {
    ...frame,
    queue: rest,
    awaiting: "costPick",
    paying: candidate,
    costPicks: {
      key: candidateKey(candidate),
      choices,
      asking: HAND_DISCARD_SLOT,
      ...costSelectionFor(frame, candidate),
    },
  });
  requestChoice(ctx, {
    playerId: controller,
    prompt: {
      kind: "chooseCostCards",
      instanceId: candidate.instanceId,
      abilityId: candidate.abilityId,
      slot: HAND_DISCARD_SLOT,
      mode: "discardFromHand",
    },
    options: candidates.map((id) => ({
      optionId: id,
      label: displayNameOf(ctx.state, id),
      ref: { kind: "card", instanceId: id },
    })),
    minSelections: 0,
    maxSelections: Math.min(candidates.length, discard.max ?? candidates.length),
    frameId: frame.frameId,
  });
  return true;
}

/** The payment options left once the cards picked for the candidate's hand-discard cost are kept out of them. */
function withoutHandDiscards(
  frame: Frame<"window">,
  candidate: TriggerCandidate,
  options: readonly ChoiceOption[],
): readonly ChoiceOption[] {
  const picked = new Set(costChoicesFor(frame, candidate)[HAND_DISCARD_SLOT] ?? []);
  if (picked.size === 0) return options;
  return options.filter((option) => {
    const card = handCardOfOptionId(option.optionId);
    return card === null || !picked.has(card);
  });
}

/**
 * The answer to a `chooseCostCards` choice: record the pick and put the candidate back at the head of the queue, so the
 * next pick (or its payment) is asked. Fewer than the pick's `min` backs out of the candidate.
 */
function absorbCostPick(ctx: Ctx, frame: Frame<"window">, answer: readonly string[], slot: string | null): void {
  const candidate = frame.paying;
  const { costPicks: _dropped, ...cleared } = { ...frame, answer: null, awaiting: null, paying: null };
  const written = candidate ? ctx.deps.abilities[candidate.abilityId]?.cost : undefined;
  const cost = candidate
    ? costWithChangeForm(ctx.state, ctx.deps, candidate.instanceId, costPayerOf(ctx, candidate), written)
    : written;
  // A pick of cards in play, or the hand-discard cost's (`askHandDiscard`), which needs at least one card.
  const pick =
    inPlayPicksOf(cost).find((entry) => entry.pick.slot === slot)?.pick ??
    (slot === HAND_DISCARD_SLOT && cost?.discardFromHand
      ? { slot: HAND_DISCARD_SLOT, min: Math.max(cost.discardFromHand.min, 1) }
      : undefined);
  const chosen = answer.map((id) => id as InstanceId);
  // "This card and up to N others" (`InPlayCostPick.includesSelf`): only the others were asked for.
  const picked =
    candidate && pick && "includesSelf" in pick && pick.includesSelf ? [candidate.instanceId, ...chosen] : chosen;
  if (!candidate || !pick || picked.length < pick.min) return setFrame(ctx, cleared);
  setFrame(ctx, {
    ...cleared,
    queue: [candidate, ...frame.queue],
    costPicks: {
      key: candidateKey(candidate),
      choices: { ...costChoicesFor(frame, candidate), [pick.slot]: picked },
      ...costSelectionFor(frame, candidate),
    },
  });
}

/**
 * Resolves the next queued candidate, paying its cost first (RRG "Cost"). A
 * cost that can no longer be paid means the ability doesn't resolve; a cost
 * with resources asks the controller to pay (and they may decline).
 */
function triggerCandidate(ctx: Ctx, frame: Frame<"window">, candidate: TriggerCandidate): void {
  setFrame(ctx, frame);
  // Read now and spent unless a payment is asked for, which reads it again (`payWindowAbility`).
  const selection = costSelectionFor(frame, candidate);
  spendCostCounters(ctx, frame);
  const on = answered(ctx, frame, candidate);
  const definition = ctx.deps.abilities[candidate.abilityId];
  const controller = candidate.controllerId;
  // RRG 1.8 "Limit" (pp. 26–27): an ability at its limit cannot be initiated, so its cost is not paid. Two players may
  // both pick an ability any of them may trigger (`triggerableBy`, docs/phase7-wave6.md §3.11); the second finds the
  // card's limit spent by the first.
  if (
    definition &&
    limitReached(ctx.state, candidate.instanceId, candidate.abilityId, definition, on.event, controller)
  ) {
    return;
  }
  if (!definition?.cost) {
    pushFrames(ctx, [abilityFrame(ctx, candidate, on.event, on.eventFrameId)]);
    return;
  }
  // A forced ability with no controller still pays its cost before its effects resolve (RRG 1.8 "Cost", p. 13); the
  // first player determines and pays all of it, resources included (`costPayerOf`, RRG 1.8 "First Player", p. 19).
  // The ability frame keeps the candidate's null controller: the first player acts for the encounter card, which does
  // not make the ability theirs ("you" in its effects, its limit, its log entry stay the encounter card's).
  const payer = costPayerOf(ctx, candidate);
  const plan = planCost(
    ctx.state,
    ctx.deps,
    candidate.instanceId,
    payer,
    definition.cost,
    costChoicesFor(frame, candidate),
    new Set(),
    selection,
    on.event,
  );
  if (isPriceFault(plan)) return;
  const needed = requirementTotal(plan.requirement);
  // An "X" cost ("spend up to 3 resources", Machine Man) totals 0 fixed resources but is still the player's decision
  // (the same guard `requestWindowPayment` has; docs/phase7-wave4.md §3.36).
  // So is a size the player chooses ("spend up to 3 resources →", `ResourcesChoice`; docs/phase7-wave8.md §3.62): the
  // prompt carries its range, and `resolveChoice` refuses a selection below it (above it, the rest is overpaid).
  const chosenSize = resourcesChoiceOf(plan.cost ?? definition.cost);
  if (needed > 0 || definition.cost.resourcesX !== undefined || chosenSize) {
    const payingFor = plan.payingFor ?? candidate.instanceId;
    const options = withoutHandDiscards(frame, candidate, paymentOptions(ctx, payer, null, payingFor));
    setFrame(ctx, { ...frame, awaiting: "pay", paying: candidate });
    requestChoice(ctx, {
      playerId: payer,
      prompt: {
        kind: "payForAbility",
        instanceId: candidate.instanceId,
        abilityId: candidate.abilityId,
        cost: needed,
        ...(chosenSize ? { chosenResources: { min: chosenSize.min, max: chosenSize.max, payingFor } } : {}),
      },
      options,
      minSelections: 0,
      maxSelections: options.length,
      frameId: frame.frameId,
    });
    return;
  }
  pushFrames(ctx, [abilityFrame(ctx, candidate, on.event, on.eventFrameId, plan.bindings, plan.vars)]);
  payCost(ctx, candidate.instanceId, payer, definition.cost, plan);
}

/** The answer to a `payForAbility` choice: pay and resolve, or decline by under-paying. */
function payWindowAbility(ctx: Ctx, frame: Frame<"window">, answer: readonly string[]): void {
  const candidate = frame.paying;
  setFrame(ctx, { ...frame, answer: null, awaiting: null, paying: null });
  const selection = candidate ? costSelectionFor(frame, candidate) : {};
  spendCostCounters(ctx, frame);
  const definition = candidate ? ctx.deps.abilities[candidate.abilityId] : undefined;
  if (!candidate || !definition) return;
  // The first player pays for an ability with no controller (`costPayerOf`); the ability frame keeps its null one.
  const controller = costPayerOf(ctx, candidate);
  const on = answered(ctx, frame, candidate);
  const payment = paymentsFromOptionIds(answer);
  const plan = planCost(
    ctx.state,
    ctx.deps,
    candidate.instanceId,
    controller,
    definition.cost,
    costChoicesFor(frame, candidate),
    // A hand card spent on the resources cannot also be the card discarded for the cost (RRG 1.8 "Cost", p. 13).
    handCardsIn(payment),
    selection,
    on.event,
  );
  if (isPriceFault(plan)) return;
  // Paid for the ability's card unless its cost picks one, as an action ability's is (`useAbility`).
  const payingFor = plan.payingFor ?? candidate.instanceId;
  const pool = priceOrNull(ctx, controller, payment, null, payingFor);
  if (!pool || !satisfies(pool, plan.requirement)) return;
  // The same checks and vars an action's payment gets: "of the same type" / "of different types", X
  // (docs/phase7-wave3.md §3.43). A payment that fails one is a decline, as an under-payment is.
  const paidVars = resourceVars(pool, plan.cost ?? definition.cost, plan.requirement);
  if (isPriceFault(paidVars)) return;
  // The types the ability reads of this payment (docs/phase7-wave8.md §3.62): a wild whose declaration can change the
  // reading is asked about by the ability's own frame, before it resolves anything.
  const settled = settleAbilityPaidTypes(
    ctx,
    definition,
    payingFor,
    pool,
    { ...plan.vars, ...paidVars },
    plan.requirement,
    plan.cost ?? definition.cost,
  );
  if (isPriceFault(settled)) return;
  const spent = payPayment(ctx, controller, payment, payingFor);
  pushFrames(ctx, [
    abilityFrame(ctx, candidate, on.event, on.eventFrameId, plan.bindings, settled.vars, settled.types?.undeclared),
  ]);
  logAbilityWildTypes(ctx, controller, candidate.instanceId, candidate.abilityId, settled.types);
  payCost(ctx, candidate.instanceId, controller, definition.cost, plan);
  announceResourcesSpent(ctx, controller, spent, candidate.instanceId, "ability");
}

function requestWindowPayment(
  ctx: Ctx,
  frame: Frame<"window">,
  candidate: TriggerCandidate,
  rest: readonly TriggerCandidate[],
): void {
  const controller = candidate.controllerId;
  if (!controller) {
    setFrame(ctx, { ...frame, queue: rest });
    return;
  }
  // RRG 1.8 "Max, Maximum" (p. 28), "Max 1 per [instance]": two copies of a "(Max 1 per attack.)" event picked together
  // for one attack are one play; the second stays in hand, its cost unpaid (docs/phase7-wave7.md §3.69).
  const limited = ctx.deps.abilities[candidate.abilityId];
  if (
    limited &&
    limitReached(
      ctx.state,
      candidate.instanceId,
      candidate.abilityId,
      limited,
      answered(ctx, frame, candidate).event,
      controller,
    )
  ) {
    setFrame(ctx, { ...frame, queue: rest });
    return;
  }
  const cost = windowEventCost(ctx, frame, candidate);
  /**
   * A free card is not a decision. Play it.
   *
   * The player already opted in: `frame.queue` is filled only from what they
   * picked in the `chooseTriggers` choice, so the payment step is a *second*
   * question, and "select nothing to back out" has nothing to select when the
   * cost is zero — it renders as an empty sheet with Confirm/Decline over a
   * card like Great Responsibility. `triggerCandidate` above already
   * short-circuits at zero for an in-play ability; this path simply never did,
   * so the same free ability was silent from one route and prompted from the
   * other. Declining is still possible, at the `chooseTriggers` step where it
   * belongs.
   */
  // `windowEventCost` totals the *fixed* requirement only, so an "X" cost reads
  // as 0 while the player still has a real decision to make about how much to
  // spend (docs/phase2-core-set.md §3: X counts every resource in the payment
  // beyond the fixed cost). Never skip the sheet for one of those.
  const eventCost = ctx.deps.abilities[candidate.abilityId]?.cost;
  const hasXCost = eventCost?.resourcesX !== undefined || resourcesChoiceOf(eventCost) !== null;
  if (cost === 0 && !hasXCost) {
    const playing = { ...frame, queue: rest, paying: candidate };
    setFrame(ctx, playing);
    playWindowEvent(ctx, playing, []);
    return;
  }
  const options = withoutHandDiscards(frame, candidate, paymentOptions(ctx, controller, candidate.instanceId));
  setFrame(ctx, { ...frame, queue: rest, awaiting: "pay", paying: candidate });
  requestChoice(ctx, {
    playerId: controller,
    prompt: {
      kind: "payForCard",
      instanceId: candidate.instanceId,
      abilityId: candidate.abilityId,
      cost,
    },
    options,
    minSelections: 0,
    maxSelections: options.length,
    frameId: frame.frameId,
  });
}

/**
 * RRG "Initiating Abilities": the cost is paid, then the event is played and
 * only the ability that matched this window resolves. Selecting nothing (or too
 * little) is how a player backs out — the card stays in hand (or on its host). `commitPlay` moves a played
 * attached event off its host to resolve, faceup.
 */
function playWindowEvent(ctx: Ctx, frame: Frame<"window">, answer: readonly string[]): void {
  const candidate = frame.paying;
  setFrame(ctx, { ...frame, answer: null, awaiting: null, paying: null });
  const selection = candidate ? costSelectionFor(frame, candidate) : {};
  spendCostCounters(ctx, frame);
  const controller = candidate?.controllerId;
  if (!candidate || !controller) return;
  // Still in hand, still on a host that lets it be played "as if it were in your hand", or still the top card of the
  // deck or a tucked card under a permission (`playableTopOfDeck`, `playableAsIfInHand`) not used since it was
  // offered (`inHandCandidates`).
  const asIfInHand = asIfInHandPlayOf(ctx.state, ctx.deps, controller, candidate.instanceId);
  if (
    !asIfInHand &&
    !mustPlayer(ctx.state, controller).hand.includes(candidate.instanceId) &&
    !playableFromAttachment(ctx.state, ctx.deps, controller, candidate.instanceId)
  )
    return;
  const payment = paymentsFromOptionIds(answer);
  const abilityCost = ctx.deps.abilities[candidate.abilityId]?.cost;
  const priced = pricePlay(
    ctx,
    controller,
    candidate.instanceId,
    abilityCost,
    payment,
    costChoicesFor(frame, candidate),
    null,
    undefined,
    asIfInHand?.costReduction ?? 0,
    selection,
    answered(ctx, frame, candidate).event,
    // The window's payment choice carries no declaration of its wilds: the play's own frame asks for one when a card
    // reads the types that paid and the declaration can matter (docs/phase7-wave8.md §3.62).
    { abilityId: candidate.abilityId },
  );
  if (isPriceFault(priced)) return;
  const spent = commitPlay(ctx, controller, candidate.instanceId, payment, priced, asIfInHand);
  pushPlayCardFrame(
    ctx,
    candidate.instanceId,
    controller,
    null,
    { triggeredAbilityId: candidate.abilityId, ...answered(ctx, frame, candidate) },
    playFrameCost(priced, { ...priced.plan.bindings, ...asIfInHandViaBindings(asIfInHand) }),
    controller,
    undefined,
    playOriginOf(asIfInHand),
  );
  payCost(ctx, candidate.instanceId, controller, abilityCost, priced.plan);
  announceResourcesSpent(ctx, controller, spent, candidate.instanceId, "playCard");
}

function absorbWindowAnswer(ctx: Ctx, frame: Frame<"window">, answer: readonly string[]): void {
  if (frame.awaiting === "costPick") return absorbCostPick(ctx, frame, answer, frame.costPicks?.asking ?? null);
  if (frame.awaiting === "costCounters") return absorbCostCounters(ctx, frame, answer);
  if (frame.awaiting === "pay") {
    return frame.paying?.fromHand === false
      ? payWindowAbility(ctx, frame, answer)
      : playWindowEvent(ctx, frame, answer);
  }
  // A player answering `chooseTriggers` picks among their own offers: an ability several players may trigger
  // (`triggerableBy`, docs/phase7-wave6.md §3.11) is one option id per player offered it.
  const asking = frame.awaiting === "order" ? null : (frame.askingPlayerIds[0] ?? null);
  const answerable = frame.pending.filter(
    (c) => asking === null || (c.controllerId ?? ctx.state.firstPlayerId) === asking,
  );
  const byOption = new Map(answerable.map((c) => [optionIdOf(c, frame.pending), c]));
  const picked = answer.map((optionId) => byOption.get(optionId)).filter((c): c is TriggerCandidate => c !== undefined);
  if (frame.awaiting === "order") {
    setFrame(ctx, { ...frame, answer: null, awaiting: null, queue: picked, pending: [] });
    return;
  }
  const [, ...rest] = frame.askingPlayerIds;
  // Picked in the early round (`offerEarlyOptional`): used, so the optional tier does not offer it again.
  const used = new Set(picked.map(useKey));
  setFrame(ctx, {
    ...frame,
    ...(frame.earlyOptional === "offering" && picked.length > 0
      ? { optionalAtOpen: (frame.optionalAtOpen ?? []).filter((candidate) => !used.has(useKey(candidate))) }
      : {}),
    answer: null,
    awaiting: null,
    queue: [...frame.queue, ...picked],
    // Each may be triggered once per occurrence: a picked one is not offered again.
    pending: frame.pending.filter((candidate) => !picked.includes(candidate)),
    ...(picked.length > 0 ? { pickedThisRound: true as const } : {}),
    askingPlayerIds: rest,
  });
}

/** Event frames (interrupts → apply → responses) and the state change each event kind makes. */

import { declareFriendlyDefender } from "./friendly-attack.js";
import { applyMainSchemeTurnsToB } from "./main-scheme-side.js";
import type { CardId } from "@mc/content";
import { applyStatusBeingGiven, statusGiveNotMade, statusStillToGive } from "./status-being-given.js";
import { resolveTuck } from "./tuck.js";
import { resolveImminentAttach } from "./imminent-attach.js";
import { applyCountersBeingPlaced } from "./counters-being-placed.js";
import { applyWouldDiscard, wouldDiscardNotMade } from "./would-discard.js";
import { resumeBasicPower } from "../actions.js";
import { type Ctx, emit, findFrame, popFrame, pushFrames, setFrame, updateFrame, updateInstance } from "../ctx.js";
import { overkillRecipient } from "../defend-preview.js";
import {
  expireEventLastingEffects,
  healDamage,
  permanentStopsLeaving,
  pierceTough,
  discardStatusCards,
  type StatusDiscarded,
  readyCard,
  removeCounters,
  setForm,
  startFirstAttackEffects,
} from "../effects.js";
import type { FrameId, InstanceId, PlayerId } from "../ids.js";
import { ATTACK_KEYWORDS, attackKeywordsOf, hasKeyword, keywordTotal, statusActive } from "../keywords.js";
import { titlesNaming } from "../titles.js";
import { boostIconsFor } from "../modifiers.js";
import {
  cardBackOf,
  cardOf,
  characterProfile,
  currentName,
  isPlayerCardType,
  titleShowing,
  getInstance,
  getPlayer,
  mustInstance,
  villainOf,
  areaOfCard,
  mainSchemeStateOf,
  turnInProgress,
  isScheme,
} from "../query.js";
import type { EngineDeps } from "../abilities.js";
import {
  cannotBeDealtDamage,
  cannotBeDefeated,
  cannotTakeDamage,
  consideredAboveZero,
  cannotThwart,
  damageTakenAfterConstants,
  damageTakenAllowance,
  damageTakenBreakdown,
  perAttackDamageCap,
  perAttackDamageFloor,
  damageSourceCard,
  type DamageAttackInfo,
  type DamageSourceInfo,
  phaseDamageAllowance,
  excessDamageBonus,
  defeatDestinationRule,
  excessDamageThreatSchemes,
  notDefeatedWithoutThreat,
  patrolledBy,
  cannotReady,
  damagePreventerOf,
  readyCostFor,
  thwartCostFor,
  threatCannotBeRemoved,
  iconsInPlay,
  cannotActivate,
  cardAbilitiesCannotRemove,
  type ConsequentialDamage,
  attackUsesAtk,
  damageUsedStat,
  lostAttackKeywords,
  statUsedInPlaceOf,
  attackExtraDamageAgainst,
} from "../rules.js";
import {
  actingCharacterOf,
  cannotBeDefeatedAgain,
  cardsInPlay,
  categoriesOf,
  characterIgnores,
  controllerOf,
  isProtectedMainScheme,
  resolveValue,
  sourcePlayerOf,
  thwartAmount,
  traitsOf,
} from "../select.js";
import {
  applyLeavingPlay,
  applyNamedEncounterDeal,
  dealUnhandledEncounterCard,
  leavingWithHostFrames,
  namedEncounterDealNotMade,
  openLeavingInterrupts,
  runCarriedHostStep,
} from "./cards.js";
import { defendedActivationFrameId, playFrameOf, type StackFrame, type Vars } from "../stack.js";
import { releaseWaitingAbilities, resumeSuspended } from "./suspend.js";
import { forgetEnteredWhileApplying } from "../entered-since.js";
import { type AttackThisPhase, STATUS_NAMES, type GameState } from "../state.js";
import type { TriggerEvent } from "../trigger-events.js";
import { announceStatusDiscarded } from "./status-discarded.js";
import {
  announceKeywordsIgnored,
  guardsIgnored,
  type KeywordIgnored,
  recordKeywordsIgnored,
  thwartBlockersIgnored,
} from "./keyword-ignored.js";
import {
  ATTACK_DAMAGE_RESULT,
  damageTakenKey,
  eventSubjects,
  EXCESS_AS_DEALT_RESULT,
  EXACTLY_DEFEATED_RESULT,
  spillDefeatedKey,
} from "../trigger-events.js";
import type { AttackKeyword, DefeatFollowUp, DefeatPlacement, EffectSpec, Predicate } from "../spec.js";
import {
  alreadyDefeated,
  applyMainSchemeCompleting,
  atZero,
  checkDefeats,
  checkMainSchemeCompletion,
  defeatVillainStage,
  eliminatePlayer,
  holdAtZero,
  recordIdentityDefeat,
  settleActiveCounter,
} from "./defeat.js";
import { openDefeatedTogetherInterrupts, withDefeatedMember } from "./defeated-together.js";
import {
  applyBoostCardBeingGiven,
  applyEnemyAttacksEnemy,
  dashedStatSkipsActivation,
  pushEnemyAttackFrame,
  pushEnemySchemeFrame,
} from "./enemy-activation.js";
import { applyEnterPlayKeywords, engagingAsItEnters } from "./enter-play.js";
import {
  addFrameSlots,
  addFrameVars,
  base,
  eventFrame,
  type Frame,
  gameAbilityFrames,
  pushEffects,
  defeatedSnapshotOf,
  pushEvent,
  pushEvents,
  pushEventsJoiningResponses,
} from "./frames.js";
import { finishTurn, pushPhaseEndDelayed } from "../flow.js";
import { continueActivation } from "../villain/phase.js";
import { applyEncounterCardBeingDealt, resolveSurge } from "./reveal.js";
import { answeredByNoResponse, candidatesFor, eachTimeEffectsFor, hasCandidates, heard } from "./triggers.js";
import { openHeldSentenceResponses, sentenceHoldsResponses, sentenceWindowConditions } from "./sentence-hold.js";
import { noteUnoffered, pushWindow } from "./window.js";
import { holdingReveal } from "./reveal-hold.js";
import { markPreThenUnresolved } from "./then.js";
import { mainSchemePlayAreaOf } from "../per-player-main-schemes.js";
import {
  attackAwaitsAbility,
  attackPreventingDamage,
  cancelAbilityAttack,
  cancelledWithAbilityAttack,
  skippedWithRetargetedAttack,
  pushAttackedByAbility,
  recordAttackDamagePrevented,
  waitBeneathAbility,
} from "./attack-ability.js";
import { cancelThwartSession, foldThwartInstance, openThwartSession, thwartSessionOf } from "./thwart-session.js";
import { awaitEnclosingAbility, dropHeldResponses, refreshHeldResponses } from "./initiated-activation.js";
import { pushUsingAfterWould, startCharacterBoost } from "./villainous.js";

export function executeEventFrame(ctx: Ctx, frame: Frame<"event">): void {
  switch (frame.stage) {
    case "interrupts": {
      // A standing "If …, discard this card" took the card out of play the moment it was in play (`fromEntering`,
      // `resolve/state-checks.ts`; RRG 1.8 "Ability", p. 4): nothing is offered for its entering play.
      if (
        frame.standingCheckResolved &&
        frame.event.kind === "cardEntersPlay" &&
        !cardsInPlay(ctx.state).includes(frame.event.instanceId)
      ) {
        popFrame(ctx);
        return;
      }
      // A status card its character no longer has room for (an earlier give of the same effect landed first, or the
      // character left play) is not about to be given: no "would gain" window and no give logged, as for a give that
      // places nothing (docs/phase7-wave9.md §3.33; RRG 1.8 "Status Cards", p. 41); its pre-"then" text is unresolved.
      if (frame.event.kind === "statusBeingGiven" && !statusStillToGive(ctx, frame.event)) {
        statusGiveNotMade(ctx, frame.event);
        popFrame(ctx);
        return;
      }
      // "As an additional cost to thwart this scheme, …" (docs/phase7-wave5.md §3.21): paid before the thwart is
      // initiated (RRG 1.8 "Cost", p. 13). A declined resource payment cancels the thwart. A basic thwart paid it with
      // its own costs, before it was initiated (§4.1 Q27, `thwart-cost.ts`), and is not asked again.
      if (frame.event.kind === "thwart" && !frame.thwartCostAsked && !frame.thwartCostPaid && askThwartCost(ctx, frame))
        return;
      if (frame.thwartCostAsked && frame.cancelled) {
        // Its additional cost was declined: never initiated, so no interrupt window.
        setFrame(ctx, { ...frame, stage: "apply" });
        return;
      }
      // A "(thwart)" ability is a single thwart (RRG 1.8 "Thwart", p. 44; `thwart-session.ts`): its first instance of
      // threat removal initiates it, with the one "when you thwart" window. A later instance has no window of its own;
      // it takes what that window added to the thwart ("1 additional threat") or, if the thwart was cancelled, is
      // cancelled with it.
      if (frame.event.kind === "thwart" && frame.event.abilityFrameId) {
        const session = thwartSessionOf(ctx.state, frame.event.abilityFrameId);
        if (session) {
          setFrame(ctx, {
            ...frame,
            stage: "apply",
            ...(session.cancelled ? { cancelled: true, thwartInstanceCancelled: true as const } : {}),
            vars: session.extraThreat > 0 ? { ...frame.vars, extraThreat: session.extraThreat } : frame.vars,
          });
          return;
        }
        openThwartSession(ctx, frame.event);
      }
      // An "(attack)" ability is a single attack (RRG 1.8 "Attack (Player Ability Type)", p. 10): once one of its
      // attack events was cancelled, the ones that follow are cancelled with it, with no window of their own (owner
      // decision, 2026-10-08, row 65; `attack-ability.ts`).
      if (cancelledWithAbilityAttack(ctx.state, frame)) {
        setFrame(ctx, { ...frame, stage: "apply", cancelled: true });
        return;
      }
      // The same single attack, moved as a whole onto one character in the window of another of its events: this
      // event's enemy is no longer attacked (docs/phase7-wave9.md §4.1 Q4 = A; `attack-ability.ts`). Not a cancel:
      // the attack goes on against the character it was moved onto.
      if (skippedWithRetargetedAttack(ctx, frame)) {
        reportResults(ctx, frame, false);
        popFrame(ctx);
        return;
      }
      // Cards leaving play from one step share one interrupt window (docs/phase7-wave5.md §4.1 Q32–Q33), and so do
      // characters defeated by one effect (§4.1 Q49).
      if (openLeavingInterrupts(ctx, frame) || openDefeatedTogetherInterrupts(ctx, frame)) return;
      // An enemy activation by an enemy that "cannot activate" does not begin (docs/phase7-wave6.md §3.34): the villain
      // phase and "X attacks/schemes" effects check before pushing, so this catches quickstrike's attack and any other
      // activation pushed as an event. Cancelled before its interrupt window: no boost card, no responses.
      if (
        (frame.event.kind === "enemyAttack" || frame.event.kind === "enemyScheme") &&
        cannotActivate(ctx.state, ctx.deps, frame.event.enemyInstanceId)
      ) {
        emit(ctx, {
          type: "activationBlocked",
          enemyInstanceId: frame.event.enemyInstanceId,
          activation: frame.event.kind === "enemyAttack" ? "attack" : "scheme",
          playerId: frame.event.kind === "enemyAttack" ? frame.event.attackedPlayerId : frame.event.playerId,
        });
        setFrame(ctx, { ...frame, stage: "apply", cancelled: true });
        return;
      }
      // An attack queued before anything asked about its attacker's status (`Frame<"event">.statusReplaces`): RRG 1.8
      // "Stun, Stunned" (p. 41), "When this character would attack, remove each stunned status card from it instead."
      // Before its interrupt window, as the villain phase's check is before the activation is initiated (FAQ "Norman
      // Osborn (#1A)", p. 58): no boost card, no responses to an attack.
      if (
        frame.statusReplaces &&
        frame.event.kind === "enemyAttack" &&
        statusActive(ctx.state, frame.event.enemyInstanceId, "stunned", ctx.deps)
      ) {
        setFrame(ctx, { ...frame, stage: "apply", cancelled: true });
        announceStatusDiscarded(
          ctx,
          discardStatusCards(ctx, frame.event.enemyInstanceId, "stunned", "cancelledAttack"),
        );
        return;
      }
      // "That attack" as a played card's first attack (FFG ruling 190, May 16, 2024): an attack initiated with that
      // card as its source takes over every effect waiting on its first attack (`startFirstAttackEffects`).
      if (frame.event.kind === "attack" && frame.event.sourceInstanceId)
        startFirstAttackEffects(ctx, frame.event.sourceInstanceId, frame.frameId);
      // "X cannot be dealt damage" (docs/phase7-wave11-scenarios.md §S3.5): RRG 1.8 "Damage" (p. 14) separates dealing
      // from taking, and "Cannot" (p. 11) is absolute, so the damage is never dealt. It goes on as damage of 0, which has
      // no "would" window, uses and pierces no tough card, is neither dealt nor taken and answers no response
      // (`nothingToAnswer`); the attack it belongs to still happened.
      if (frame.event.kind === "dealDamage" && damageCannotBeDealt(ctx, frame.event)) {
        emit(ctx, {
          type: "damageNotDealt",
          targetInstanceId: frame.event.targetInstanceId,
          amount: frame.event.amount,
          sourceInstanceId: frame.event.sourceInstanceId,
        });
        setFrame(ctx, { ...frame, event: { ...frame.event, amount: 0, dealt: 0 } });
        return;
      }
      emit(ctx, { type: "triggerEvent", event: frame.event, phase: "initiated" });
      setFrame(ctx, { ...frame, stage: "apply" });
      // Attachments this event's apply step takes out of play with its card get their "when this leaves play"
      // interrupts in this window, still in play (§4.1 Q32 of wave 5; `leavingWithHostFrames`).
      const companions = leavingWithHostFrames(ctx, frame);
      // A minion entering play engaged with a player: interrupts to that engagement share this window
      // (`engagingAsItEnters`, RRG 1.8 "Engage", p. 18, and "Triggering Condition", p. 45). No frame of its own: its
      // responses are announced after the minion's keywords.
      const engaging = engagingAsItEnters(ctx, frame.event);
      // A basic power's event holding its `basicPowerUsing` announcement (`usingAfterWould`) always opens its window: the
      // announcement is made there, after the "would" tier, and its interrupts (Psi-Energy Control turning a Knife into
      // a Katana) can make this event's own interrupts eligible (Directed Force 41019), read as the next tier opens.
      const interrupts =
        frame.usingAfterWould !== undefined ||
        engaging !== null ||
        hasCandidates(ctx.state, ctx.deps, frame.event, "interrupt") ||
        companions.some((companion) => hasCandidates(ctx.state, ctx.deps, companion.event, "interrupt"));
      // A tough status resolves before "would take damage" interrupts and prevents all the damage, so none of them gets
      // a window (docs/phase7-wave3.md §3.12). "Would deal / be dealt" interrupts come before it (RRG v1.8 p. 14, steps
      // 1-3; owner decision 2026-10-16 (audit finding 17)): when one answers, the window opens with them as its earlier
      // tier, and `toughEndsDamageWindow` closes it after that tier if the tough card still stops what is left.
      if (
        interrupts &&
        frame.event.kind === "dealDamage" &&
        toughResolvesFirst(ctx, frame.event, frame.frameId) &&
        !answeredAsWouldBeDealt(ctx, frame.event)
      ) {
        emit(ctx, { type: "interruptsPreempted", event: frame.event, reason: "tough" });
        return;
      }
      // Piercing discards the tough cards before any "would deal/take damage" interrupt triggers: "keywords have
      // timing priority over triggered abilities" (ruling January 17, 2026 (3) #2, on RRG 1.8 "Piercing", p. 32).
      const pierced =
        interrupts && frame.event.kind === "dealDamage" ? pierceBeforeInterrupts(ctx, frame.event) : frame.event;
      if (pierced !== frame.event) setFrame(ctx, { ...frame, stage: "apply", event: pierced });
      // With no "would deal / be dealt" interrupt to run first, the window opens at step 3 ("would take"): the
      // constant modifiers to the damage taken have applied by then (`damageConstantsBeforeWouldTake`).
      const opened =
        interrupts && pierced.kind === "dealDamage" && !answeredAsWouldBeDealt(ctx, pierced)
          ? (damageConstantsBeforeWouldTake(ctx, frame.frameId) ?? pierced)
          : pierced;
      if (interrupts)
        pushWindow(
          ctx,
          opened,
          "interrupt",
          frame.frameId,
          [...companions.map((companion) => companion.event), ...(engaging ? [engaging] : [])],
          [...companions.map((companion) => companion.frameId), ...(engaging ? [null] : [])],
        );
      // With no window, an interrupt that answered but cannot be used still says why (#431; `pushWindow` says it for a
      // window), unless a tough status card stops the damage first, which no interrupt would have had a say in.
      else if (opened.kind !== "dealDamage" || !toughResolvesFirst(ctx, opened, frame.frameId))
        noteUnoffered(ctx, [opened, ...companions.map((companion) => companion.event)], "interrupt");
      return;
    }
    case "apply": {
      // A keyword's activation initiated while an ability resolves: its steps wait for that ability to finish
      // (`resolve/initiated-activation.ts`; FFG rulings 137 and 194).
      if (frame.stepsAfterAbility !== undefined) {
        const awaited = awaitEnclosingAbility(ctx, frame);
        if (awaited !== true) executeEventFrame(ctx, awaited);
        return;
      }
      if (frame.group) {
        // A simultaneous damage group's member, or one of several characters defeated together (§4.1 Q49 of wave 5):
        // its interrupts are done, and the group applies it with the others.
        const { frameId: groupId, index } = frame.group;
        const event = frame.event;
        if (frame.cancelled) emit(ctx, { type: "triggerEvent", event, phase: "cancelled" });
        updateFrame(ctx, groupId, (group) => {
          if (group.kind === "effects" && event.kind === "characterDefeated")
            return withDefeatedMember(group, index, event, frame.cancelled);
          return group.kind === "damageGroup" && event.kind === "dealDamage"
            ? {
                ...group,
                members: group.members.map((member, i) =>
                  i === index ? { ...member, event, cancelled: frame.cancelled } : member,
                ),
              }
            : group;
        });
        popFrame(ctx);
        return;
      }
      // A friendly character's attack on its own player (Old Rivals): its Declare Defender step (`friendly-attack.ts`).
      // Engine reading (no source on non-enemy attack order): by analogy with RRG 1.8 "Attack (Enemy Activation)" p. 8
      // and FAQ Spider-Man (#1A) p. 57, "when attacks" interrupts resolve before the Declare Defender step; ruling Oct
      // 26, 2023 (102) allows defending.
      if (declareFriendlyDefender(ctx, frame)) return;
      // With nothing to ask, the step may still have recorded itself on the frame (its slot set, a declined answer
      // cleared): go on from the frame as it now is, so the writes below do not restore the old one.
      const declared =
        frame.event.kind === "attack" && frame.event.attackedPlayerId !== undefined
          ? findFrame(ctx.state, frame.frameId)
          : frame;
      if (declared?.kind === "event" && declared !== frame) {
        executeEventFrame(ctx, declared);
        return;
      }
      if (frame.cancelled && frame.thwartInstanceCancelled) {
        // A later instance of a "(thwart)" ability whose thwart was cancelled: the cancellation is already logged.
        reportResults(ctx, frame, false);
        popFrame(ctx);
        return;
      }
      // The first instance's interrupt window cancelled the thwart: the ability's other instances go with it. An
      // instance whose own additional cost was declined (`thwartCostAsked`) cancels only itself.
      if (frame.cancelled && frame.event.kind === "thwart" && !frame.thwartCostAsked) {
        cancelThwartSession(ctx, frame.event);
      }
      // A cancelled attack of an "(attack)" ability: the rest of that attack does not resolve (`attack-ability.ts`).
      if (frame.cancelled) cancelAbilityAttack(ctx, frame);
      if (frame.cancelled) {
        // A cancelled last placement of step one still checks the main schemes the batch's earlier placements
        // reached, once, before their shared responses (docs/phase7-wave5.md §4.1 Q71).
        if (frame.event.kind === "placeThreat" && frame.event.completionCheck === "closing") {
          const { completionCheck: _checked, ...event } = frame.event;
          setFrame(ctx, { ...frame, event });
          checkMainSchemeCompletion(ctx);
          return;
        }
        // An attack that ends before fully resolving was still defended, and the abilities that trigger after that
        // defense still resolve (RRG 1.8 "Defend, Defense", p. 16, and "Attack (Enemy Activation)", p. 9: "If an
        // enemy attack ends before damage is dealt, abilities that trigger after an attack or after a character
        // defends an attack resolve as normal"). So these run even on the cancel path.
        if (stepDeferredResponses(ctx, frame)) return;
        // Earlier conditions of the same occurrence did happen: their shared window still opens (RRG 1.8 p. 45).
        if (openJoinedResponses(ctx, frame)) return;
        // "At the end of this attack" delayed effects created before the attack ended (in its "when [enemy] attacks"
        // window) still resolve when the attack ended early (`endedEarly`), which is their timing point (RRG 1.8
        // "Delayed Effect", p. 16):
        // - the attacker left play (ruling January 11, 2026 - Ruling 1, answer 3: Armored Defense defeating the
        //   attacking minion still gives the tough status card). An effect that names the departed attacker finds
        //   nothing to do.
        // - a cancel effect cancelled the enemy attack ("cancel that attack"; FFG ruling Feb 15, 2024, Ruling 148:
        //   Grasping Tendrils cancelling Rhino's attack still discards Charge). RRG 1.8 "Cancel" (p. 11) does not
        //   contradict it: the cancelled ability "is still regarded as initiated", and "abilities dependent on the
        //   canceled effect cannot trigger" stops new triggers, not a delayed effect an already-resolved interrupt set
        //   up. Nothing else of the attack resolves: no boost card, no damage, no "after … attacks" responses.
        // A replaced attack, or one a stunned status card or "cannot activate" stopped before it began, drops them.
        if (frame.endedEarly && pushEndEffects(ctx, frame)) return;
        if (!frame.endedEarly && resumeSuspendedOnCancel(ctx, frame)) return;
        // RRG "Cancel": the canceled effect is not considered to have occurred, so no responses.
        emit(ctx, { type: "triggerEvent", event: frame.event, phase: "cancelled" });
        // Nor does the later frame that would have announced them (`responsesLater`) follow it.
        if (frame.responsesLater) noLaterResponses(ctx, frame.frameId);
        // A replaced discard from a hand or a deck did not discard its card (docs/phase7-wave9.md §4.1 Q20).
        if (frame.event.kind === "cardBeingDiscarded") wouldDiscardNotMade(ctx, frame.event);
        // A replaced status card was not given: the giving effect did not fully resolve (`statusGiveNotMade`).
        if (frame.event.kind === "statusBeingGiven") statusGiveNotMade(ctx, frame.event);
        // A replaced attack or thwart of a labeled ability: the ability waiting beneath resolves no effect
        // (docs/phase7-wave10.md §3.21). A replaced basic power pushed nothing, so there is nothing to undo.
        if (frame.event.kind === "characterWouldAct" && frame.event.abilityFrameId) {
          updateFrame(ctx, frame.event.abilityFrameId, (f) =>
            f.kind === "ability" ? { ...f, wouldAct: "replaced" as const } : f,
          );
        }
        // A replaced deal of a named card left it where it was (docs/phase7-wave9.md §3.45).
        if (frame.event.kind === "encounterCardBeingDealt" && frame.event.named) {
          namedEncounterDealNotMade(ctx, { ...frame.event, named: frame.event.named });
        }
        reportResults(ctx, frame, false);
        expireEventLastingEffects(ctx, frame.frameId, true);
        // An attachment's leaving that carried its host's change: the change still happens (only this card's leaving
        // was cancelled), run while this frame is still on the stack so it does not wait again (§4.1 Q32 of wave 5).
        let finished = frame;
        if (runCarriedHostStep(ctx, frame)) {
          const now = findFrame(ctx.state, frame.frameId);
          if (now?.kind === "event") finished = now;
          ctx.state = { ...ctx.state, stack: ctx.state.stack.filter((f) => f.frameId !== frame.frameId) };
          emit(ctx, { type: "framePopped", frameId: frame.frameId, frame: frame.kind });
        } else popFrame(ctx);
        // What replaced it is announced after its "cancelled" line (docs/phase7-wave5.md §4.1 Q34).
        announceAfterward(ctx, finished);
        // Tough cards piercing discarded before the interrupt that cancelled this damage were still discarded.
        if (frame.event.kind === "dealDamage") announceStatusDiscarded(ctx, piercedBeforeInterrupts(frame.event));
        return;
      }
      // A basic power's own event (its attack, thwart or recovery) with no interrupt window still holds its power's
      // `basicPowerUsing` announcement (`usingAfterWould`): it is announced now, before the power resolves.
      if (pushUsingAfterWould(ctx, frame.frameId)) return;
      // That event has had its interrupt window: its "would" tier, then the `basicPowerUsing` window (the Villainous
      // give, then "when … uses a basic power" interrupts), then its other tiers ("'Would'" p. 48, "Forced" p. 20,
      // "Interrupt" p. 25). Its user's boost cards flip now, as the power resolves (RRG 1.8 "Villainous", p. 47), and
      // the event waits here, at `apply`, until they have resolved.
      if (startCharacterBoost(ctx, frame.frameId)) return;
      setFrame(ctx, { ...frame, stage: "responses" });
      const beforeApply = ctx.state;
      const happened = applyEvent(ctx, frame) !== false;
      // The event has occurred. A card its own change put into play entered with it, not after it (`entered-since.ts`);
      // a main scheme whose stage the change advanced was replaced, and keeps its mark.
      const advanced = (id: InstanceId): boolean => {
        const was = mainSchemeStateOf(beforeApply, id);
        const now = mainSchemeStateOf(ctx.state, id);
        return was !== undefined && now !== undefined && was.stageIndex !== now.stageIndex;
      };
      updateFrame(ctx, frame.frameId, (f) => forgetEnteredWhileApplying(f, frame.event.enteredPlaySince, advanced));
      if (!happened) {
        // The event found nothing to do (a defeat whose character was healed first):
        // it didn't happen, so nothing responds to it.
        updateFrame(ctx, frame.frameId, (f) => (f.kind === "event" ? { ...f, stage: "done" } : f));
        if (frame.responsesLater) noLaterResponses(ctx, frame.frameId);
      } else if (frame.responsesLater) {
        // Its responses are a later frame's (`responsesLater`): this one ends here. One an "each time" loop holds reads
        // the event as it occurred (`refreshHeldResponses`).
        updateFrame(ctx, frame.frameId, (f) => (f.kind === "event" ? { ...f, stage: "done" } : f));
        const applied = findFrame(ctx.state, frame.frameId);
        if (applied?.kind === "event") refreshHeldResponses(ctx, applied);
      }
      return;
    }
    case "responses": {
      // An "(attack)" ability's attack waits for the rest of its ability before it finishes (RRG 1.8 "Attack (Player
      // Ability Type)", p. 10: the ability is a single attack; owner ruling Q47, `attack-ability.ts`). Its results go
      // to the instruction that made it now, as the ability's next instructions read them.
      if (attackAwaitsAbility(ctx.state, frame)) {
        reportResults(ctx, frame, true);
        waitBeneathAbility(ctx, frame);
        return;
      }
      // The ability has finished: each enemy its attack attacked is named (retaliate), before "after … attacks".
      if (pushAttackedByAbility(ctx, frame)) return;
      // An attack that attacked nobody pushed nothing but had its event stamped so (`attack.attacked` empty): finish
      // from the stamped frame, so its "resolved" line and response window read that it attacked no enemy.
      // It also stopped waiting there (`attackWaiting` cleared): resolve on from the frame as it is now.
      const stamped = findFrame(ctx.state, frame.frameId);
      if (stamped?.kind === "event" && stamped !== frame) return executeEventFrame(ctx, stamped);
      // An instance of a "(thwart)" ability's one thwart: its results join the ability's, whose resolved `thwart` and
      // response window follow the ability's last effect (RRG 1.8 "Thwart", p. 44; `thwart-session.ts`).
      if (foldThwartInstance(ctx, frame)) {
        setFrame(ctx, { ...frame, stage: "done" });
        return;
      }
      // Results are final once everything the event pushed has resolved.
      const event = withResults(resolvedAmount(frame.event, frame.vars), frame.vars);
      emit(ctx, { type: "triggerEvent", event, phase: "resolved" });
      // "…thwarted this phase" (docs/phase7-wave7.md §3.36): a thwart that resolved, which "after you thwart" hears.
      if (event.kind === "thwart") recordActThisPhase(ctx, event.thwarterInstanceId, "thwart");
      // "After a character defends" waits for the attack to end (RRG 1.8 p. 16): hand the response window to the
      // activation frame, which opens it in its own `done` stage. With no activation on the stack (a defense-labeled
      // ability triggered outside an attack) there is nothing to wait for, so the window opens here as before.
      // Never a keyword's attack waiting for its ability (`defendedActivationFrameId`): it has not been defended.
      const activation = defersResponsesToActivation(event) ? defendedActivationFrameId(ctx.state.stack) : null;
      if (activation !== null) {
        setFrame(ctx, { ...frame, event, stage: "done" });
        updateFrame(ctx, activation, (f) =>
          f.kind === "event" ? { ...f, deferredResponses: [...(f.deferredResponses ?? []), event] } : f,
        );
        return;
      }
      // While an encounter card is being revealed, `pushWindow` hands this response window to the reveal, which opens
      // it once every step of the reveal is done (RRG 1.8 "Reveal", p. 38; `reveal-hold.ts`).
      // How many forced responses this event triggers, reported to a `bind` ("If that scheme's 'Forced Response'
      // ability is not triggered this way"). Only recorded when there are some, so other results are unchanged.
      const forcedResponses = candidatesFor(ctx.state, ctx.deps, event, "response", true).length;
      // The conditions earlier frames of the same occurrence handed over share this window (RRG 1.8 p. 45): for an
      // attack, its damage and `characterAttacked` (`pushEventsJoiningResponses`). So do the "after … defends"
      // responses the attack's activation holds (`deferredResponses`): RRG 1.8 "Attack (Enemy Activation)" step 6
      // (p. 9) resolves every forced "after … attacks / is attacked / defends / takes or deals damage" ability before
      // any non-forced one, so they are one window tiered forced first, not a window each.
      // And so, each as a condition group of its own, do the windows the sentence that ended this attack's or
      // thwart's ability held (`sentenceResponses`, `sentence-hold.ts`).
      const {
        joinedResponses: handed = [],
        deferredResponses: held = [],
        sentenceResponses: sentenceHeld = [],
        ...unjoined
      } = frame;
      const joinsLater =
        frame.responsesWith !== undefined && findFrame(ctx.state, frame.responsesWith)?.kind === "event";
      // So do the characters its overkill damaged, each a condition of its own (`overkillSpillConditions`).
      const spills = overkillSpillConditions(frame, event);
      const joined = joinsLater
        ? [...handed, ...spills]
        : [...handed, ...spills, ...held.map((deferred) => withResults(deferred, frame.vars))];
      setFrame(ctx, {
        ...unjoined,
        ...(joinsLater && held.length > 0 ? { deferredResponses: held } : {}),
        event,
        stage: "done",
        ...(forcedResponses > 0 ? { vars: { ...frame.vars, forcedResponses } } : {}),
      });
      if (joinLaterResponses(ctx, frame, event, spills)) {
        // Its responses wait for the later frame's window (`pushEventsSharingResponses`).
        if (sentenceHeld.length > 0) openHeldSentenceResponses(ctx, sentenceHeld);
      } else if (sentenceHeld.length > 0) {
        const window = sentenceWindowConditions(sentenceHeld, [...joined, event]);
        if (window)
          pushWindow(
            ctx,
            event,
            "response",
            frame.frameId,
            window.alsoEvents,
            [],
            window.groups.length > 0 ? window.groups : undefined,
          );
      } else if (
        hasCandidates(ctx.state, ctx.deps, event, "response") ||
        joined.some((other) => hasCandidates(ctx.state, ctx.deps, other, "response"))
      ) {
        pushWindow(ctx, event, "response", frame.frameId, joined);
      } else if (!holdingReveal(ctx.state) && !sentenceHoldsResponses(ctx, frame.frameId)) {
        // No window: a response that answered but cannot be used still says why (#431). Not while a reveal is in
        // progress: what it would answer is judged at the reveal's end (`reveal-hold.ts`), and a condition with nothing
        // offered is not held for it (engine reading, unchanged), so nothing is said rather than something early. The
        // same while a sentence holds its responses (`sentence-hold.ts`), which likewise holds no such condition.
        noteUnoffered(ctx, [event, ...joined], "response");
      }
      // Lasting "each time …" effects resolve before the responses, so they are pushed on top (§3.17).
      for (const effect of [...eachTimeEffectsFor(ctx.state, ctx.deps, event)].reverse()) {
        pushEffects(ctx, { effects: effect.effects, ...effect.scope, event, eventFrameId: frame.frameId });
      }
      // "At the end of this attack" resolves before the attack's step 6 responses, "after … defends" included.
      pushDelayedEndEffects(ctx, frame.frameId, event);
      return;
    }
    case "done": {
      // Step 6 of the attack (RRG 1.8 p. 9 step 6, p. 16): the "after … defends" responses the activation holds
      // normally joined its own response window in the `responses` stage, tiered forced first with the attack's other
      // step 6 triggers. Any still held here (a frame whose responses joined a later frame's) open now, together, and
      // then "at the end of this attack" delayed effects (RRG 1.8 "Delayed Effect", p. 16) below.
      if (stepDeferredResponses(ctx, frame)) return;
      // Handed-over conditions this frame's own response window never gathered (it found nothing to do, or deferred).
      if (openJoinedResponses(ctx, frame)) return;
      // "At the end of this attack": run after the response window, before the event is gone.
      if (pushEndEffects(ctx, frame)) return;
      reportResults(ctx, frame, true);
      expireEventLastingEffects(ctx, frame.frameId);
      popFrame(ctx);
      sweepAllyEnteredAtZero(ctx, frame.event);
      // "After you ignore guard / patrol / the crisis icon" answers after the attack or thwart (§3.8, §4.1 Q6), so it
      // is pushed first and resolves after the moves `announceAfterward` reports.
      announceKeywordsIgnored(ctx, frame);
      announceAfterward(ctx, frame);
      return;
    }
  }
}

/**
 * An ally put into play (not played) with no hit points is defeated once its "enters play" windows have resolved.
 * RRG 1.8 "Hit Points" (p. 22): an ally "with zero or fewer remaining hit points is defeated". An ally printed with 0
 * hit points (Ant-Man 12011, Wasp 13012) gets them from counters its "When [this ally] enters play" interrupt places,
 * so the check waits for that window, as a play's does (`play-card.ts`, its `done` stage). Put into play by Make the
 * Call with nothing overpaid, Ant-Man stayed in play at 0 hit points until something else swept defeats (#335). Waits
 * while another entry of the same moment is still resolving its windows, so one ally's sweep never beats another's
 * counters.
 */
function sweepAllyEnteredAtZero(ctx: Ctx, event: TriggerEvent): void {
  if (event.kind !== "cardEntersPlay" || cardOf(ctx.state, event.instanceId)?.type !== "ally") return;
  const stack = ctx.state.stack;
  if (playFrameOf(stack, event.instanceId)) return;
  if (stack.some((f) => f.kind === "event" && f.event.kind === "cardEntersPlay")) return;
  // Only when this ally is the one at zero: the sweep is global, and a campaign set-up can hold an identity at zero
  // until its own heal resolves (MC21 p. 25, `campaigns/mts.qa.test.ts`) while other cards enter play.
  if (!cardsInPlay(ctx.state).includes(event.instanceId) || !atZero(ctx, event.instanceId)) return;
  checkDefeats(ctx);
}

/**
 * A `responsesLater` event did not occur (cancelled in its interrupt window, or it found nothing to do), so the later
 * frame that would announce its responses is not pushed. Its one user is a boost card's `boostCardTurnedFaceup`
 * (`stepBoostCard`), whose activation frame records it.
 */
function noLaterResponses(ctx: Ctx, eventFrameId: FrameId): void {
  // A minion's entering play or engagement split by an "each time" loop (`resolve/initiated-activation.ts`).
  dropHeldResponses(ctx, eventFrameId);
  for (const f of ctx.state.stack) {
    if (
      (f.kind === "enemyAttack" || f.kind === "enemyScheme" || f.kind === "characterBoost") &&
      f.boost?.turnedFrameId === eventFrameId
    ) {
      setFrame(ctx, { ...f, boost: { ...f.boost, turnedCancelled: true } });
      return;
    }
  }
}

/**
 * Pushes the "at the end of this attack / activation" effects held on `frame` (`endEffects`), first held resolving
 * first, and empties the list; false when none are pushed. The frame stays on the stack beneath them, marked
 * `endEffectsDraining`, and is resolved again afterwards. Called where the event ends: its `done` stage, and the cancel
 * path of an activation that ended before it resolved (`endedEarly`: its enemy left play, or a cancel effect cancelled
 * the enemy attack), never of a replaced one. The abilities suspended behind it (`DeferredEffects.suspended`) resume
 * here, unless they wait for the ability that initiated this activation (`releaseWaitingAbilities`).
 */
function pushEndEffects(ctx: Ctx, frame: Frame<"event">): boolean {
  if (frame.endEffects.length === 0) return false;
  setFrame(ctx, { ...frame, endEffects: [], endEffectsDraining: true });
  const resuming = new Set(
    releaseWaitingAbilities(
      ctx,
      frame,
      frame.endEffects.filter((deferred) => deferred.suspended),
    ),
  );
  const now = frame.endEffects.filter((deferred) => !deferred.suspended || resuming.has(deferred));
  if (now.length === 0) return false;
  const event = withResults(frame.event, frame.vars);
  for (const deferred of [...now].reverse()) {
    if (deferred.suspended) resumeSuspended(ctx, deferred.suspended);
    else pushEffects(ctx, { ...deferred, event, eventFrameId: null });
  }
  return true;
}

/**
 * A replaced or cancelled activation (not one that ended early) drops what it held, except the abilities suspended
 * behind it (`DeferredEffects.suspended`), which resume now (or once the ability that initiated it has finished,
 * `releaseWaitingAbilities`). RRG 1.8 "Activation" (p. 6): a replaced or cancelled activation has finished resolving,
 * so what waited for it goes on; "Cancel" (p. 11) and "Interrupt" (p. 25) stop only abilities not yet triggered;
 * ruling Feb 15, 2024 #148 (Charge is still discarded after Grasping Tendrils cancels Rhino's attack). The resumed
 * ability's own activation can still be stopped (a stunned or confused status card), and then what depends on it does
 * not resolve. False when none resume here.
 */
function resumeSuspendedOnCancel(ctx: Ctx, frame: Frame<"event">): boolean {
  const suspended = frame.endEffects.filter((deferred) => deferred.suspended);
  if (suspended.length === 0) return false;
  setFrame(ctx, { ...frame, endEffects: [] });
  const now = releaseWaitingAbilities(ctx, frame, suspended);
  for (const deferred of [...now].reverse()) resumeSuspended(ctx, deferred.suspended!);
  return now.length > 0;
}

/**
 * Pushes the `delayed` "at the end of this attack" effects held on the activation frame `frameId`, first held
 * resolving first, on top of its step 6 response window, and drops them from its `endEffects`. RRG 1.8 "Delayed
 * Effect" (p. 16): a delayed effect resolves "immediately after" its timing point "and before responses to that point",
 * with the timing priority of a constant effect (p. 5), and the attack's step 6 abilities trigger as it "finishes
 * resolving" (p. 9), "after … defends" ones included (p. 16: they "resolve after that attack ends"). FFG ruling Sep 26,
 * 2024 (post-RRG 1.6 #12) confirms it for the pair it was asked about: Riposte's delayed damage lands before the
 * Electrostatic Armor response's. The engine resolved every held effect after that window until #238. Effects queued
 * behind the activation (not `delayed`) still wait for it (`pushEndEffects`, ruling Feb 28, 2026 (1) answer 2).
 */
function pushDelayedEndEffects(ctx: Ctx, frameId: FrameId, event: TriggerEvent): void {
  const frame = findFrame(ctx.state, frameId);
  if (frame?.kind !== "event") return;
  const delayed = frame.endEffects.filter((deferred) => deferred.delayed);
  if (delayed.length === 0) return;
  setFrame(ctx, { ...frame, endEffects: frame.endEffects.filter((deferred) => !deferred.delayed) });
  for (const deferred of [...delayed].reverse()) pushEffects(ctx, { ...deferred, event, eventFrameId: null });
}

/**
 * Pushes the announcements a finished event frame carries (`announceAfter`: moves made during its own interrupt window,
 * docs/phase7-wave5.md §4.1 Q34), the ones something still listens for, oldest resolving first.
 */
function announceAfterward(ctx: Ctx, frame: Frame<"event">): void {
  const events = (frame.announceAfter ?? []).filter((event) => heard(ctx.state, ctx.deps, event));
  for (const event of [...events].reverse()) pushEvent(ctx, event);
}

/**
 * The step after a defeated card's When Defeated abilities: it leaves play by `leave` (RRG 1.8 "When Defeated
 * Abilities", p. 48: "A defeated card leaves play after its 'When Defeated' ability is resolved, if any"). Only if it is
 * still in play showing the face that was defeated: a When Defeated that moved it ("shuffle this card into the encounter
 * deck") or flipped it into its other face (Secure the Landing Pad → Cosmo; docs/phase7-wave4.md §3.10) has already
 * placed it, and so has one that attached it to another card ("When Defeated: Attach [this minion] to the non-[PSIONIC]
 * ally with the highest cost"; docs/phase7-wave7.md §3.44): it stays in play there, defeated once. Shared by allies,
 * minions and side schemes. `sourceCardId`: the card whose ability defeated it, if any, for the Permanent keyword
 * (`defeatedLeavingSource`, docs/phase7-wave5.md §4.1 Q46).
 */
function leaveAfterWhenDefeated(
  ctx: Ctx,
  id: InstanceId,
  printedId: CardId,
  leave: EffectSpec,
  controllerId: PlayerId | null,
  sourceCardId?: CardId,
): StackFrame {
  const showsDefeatedFace: Predicate = { kind: "refMatches", ref: { kind: "self" }, query: { printedId } };
  // Built as the defeat happens: a card attached to nothing now that is attached by then was put there since.
  const unattached = getInstance(ctx.state, id)?.attachedTo == null;
  return {
    ...base(ctx),
    kind: "effects",
    effects: [
      {
        kind: "if",
        condition: unattached
          ? {
              kind: "and",
              of: [showsDefeatedFace, { kind: "not", of: { kind: "isAttached", of: { kind: "self" } } }],
            }
          : showsDefeatedFace,
        then: [leave],
      },
    ],
    cursor: 0,
    bindings: {},
    vars: {},
    scopedPlayerId: null,
    selfInstanceId: id,
    controllerId,
    event: null,
    eventFrameId: null,
    defeatedLeaving: id,
    ...(sourceCardId !== undefined ? { defeatedLeavingSource: sourceCardId } : {}),
  };
}

/**
 * A defeated side scheme leaves play: to a constant `defeatDestination` (or `defeatedIntoEncounterDeck`) destination if
 * one matches, else its discard pile, marked defeated so Victory X can claim it (docs/phase7-wave3.md §3.4, §3.45).
 */
function schemeDefeatDestination(state: GameState, deps: EngineDeps, schemeId: InstanceId): EffectSpec {
  // Victory X is not a discard, so a destination that replaces the discard does not apply to it.
  const to = hasKeyword(state, schemeId, "victory", deps) ? null : defeatDestinationRule(state, deps, schemeId);
  return to === null
    ? { kind: "discardFromPlay", target: { kind: "self" }, defeated: true }
    : { kind: "moveCards", cards: { kind: "ref", ref: { kind: "self" } }, to };
}

/**
 * A resolved thwart's `amount` is the threat it actually removed (its removal's `threatRemoved`, 0 if a crisis icon,
 * Held Hostage or an empty scheme stopped it), so "after [character] thwarts and removes threat …, remove an equal
 * amount" reads what happened, for a basic thwart as for a "(thwart)" ability (RRG 1.8 "Thwart", p. 44). Before it
 * resolves, `thwartAmount` (`select.ts`) gives the amount it is about to remove.
 */
const resolvedAmount = (event: TriggerEvent, vars: Vars): TriggerEvent =>
  event.kind === "thwart"
    ? { ...event, amount: vars.threatRemoved ?? 0 }
    : event.kind === "dealDamage"
      ? damageDealtAndTaken(event, vars)
      : event;

/**
 * Resolved damage carries what was dealt and what was taken, the two amounts "after X deals damage" and "after X
 * takes damage" read (RRG 1.8 "Prevent", p. 35; owner ruling 2026-10-07, docs/phase7-wave7.md §4.1). Dealt is the
 * event's `dealt` when an interrupt prevented any of it, else its `amount`; taken is the frame's `amount` result, which
 * only damage actually placed on the target writes (`recordDamageTaken`, a `damageGroup` member's vars).
 */
const damageDealtAndTaken = (event: DamageEvent, vars: Vars): DamageEvent => {
  // The constants applied before its "would take" interrupts are added back (`damageConstantsBeforeWouldTake`).
  const { constantsApplied, ...rest } = event;
  const amount = constantsApplied ? Math.max(0, event.amount + constantsApplied.removed) : event.amount;
  return { ...rest, amount, dealt: event.dealt ?? amount, taken: vars.amount ?? 0 };
};

const withResults = (event: TriggerEvent, vars: Vars): TriggerEvent =>
  Object.keys(vars).length === 0 ? event : { ...event, results: vars };

/** The attack frame's slot naming each character an overkill spill of that attack damaged (`recordDamageTaken`). */
const OVERKILL_DAMAGED_SLOT = "overkillDamaged";

/**
 * One condition per character the attack's overkill damaged beyond the characters it attacked, each sharing the
 * attack's response window (RRG 1.8 "Triggering Condition", p. 45). FFG ruling January 11, 2026 (2): "if Jigsaw
 * attacks with overkill and damages both an ally and an identity, his Forced Response triggers twice"; ruling 215
 * (June 20, 2024): Cypher "did 'damage a confused enemy' via overkill". RRG 1.8 "Overkill" (p. 31): the spill "is
 * considered damage from an attack, but does not constitute an attack against that character", so each condition is
 * the attack with that character as its target and its damage alone as the results, heard only by an "attacks and
 * damages" or "attacks and defeats" pattern (`TriggerEvent attack.overkillSpill`, `resolve/triggers.ts`). A defeat by
 * the spill is reported on it as `defeated` (`spillDefeatedKey`): the same ruling's Captain Marvel answer, overkill
 * defeating an ally and an identity, "triggers for both instances".
 */
function overkillSpillConditions(frame: Frame<"event">, event: TriggerEvent): readonly TriggerEvent[] {
  if (event.kind !== "attack" && event.kind !== "enemyAttack") return [];
  const spilled = frame.slots[OVERKILL_DAMAGED_SLOT] ?? [];
  if (spilled.length === 0) return [];
  const attacked = new Set(eventSubjects(event).targets);
  return spilled.flatMap((id): TriggerEvent[] => {
    const taken = frame.vars[damageTakenKey(id)] ?? 0;
    if (attacked.has(id) || taken <= 0) return [];
    const results: Vars = {
      damage: taken,
      damaged: 1,
      [damageTakenKey(id)]: taken,
      ...(frame.vars[spillDefeatedKey(id)] ? { defeated: 1 } : {}),
    };
    if (event.kind === "enemyAttack") return [{ ...event, targetInstanceId: id, overkillSpill: true, results }];
    // The attacked character's snapshot (`targetAsDamaged`) is not this one's: its target is read as it is now.
    const { attacked: _attacked, targetAsDamaged: _snapshot, ...single } = event;
    return [{ ...single, targetInstanceId: id, overkillSpill: true, results }];
  });
}

/**
 * Whether this event's *response* window waits for the activation it belongs to to finish.
 *
 * RRG 1.8 "Defend, Defense" (p. 16): "Abilities that trigger after a character defends an attack resolve after that
 * attack ends." RRG 1.8 "Attack (Enemy Activation)" (p. 9) step 6 places "after [character] defends [and takes no
 * damage]…" in the step the attack triggers as it finishes resolving, alongside retaliate and the attack's own
 * "after [enemy] attacks you" abilities — so a defense declared in step 2 must not resolve its responses until then.
 * The interrupt side is unaffected: "when your hero defends" still fires as the defense initiates (p. 15).
 *
 * `defended` defers, and so does `basicPowerUsed` for the basic **defense** power: "After Groot uses a basic power"
 * (Lashing Vines, `gmw` 16009) and "After you use a basic power" (Super Speed) are, for a defense, abilities that
 * trigger after a character defends (docs/phase7-wave3.md §3.28). The other step 6 triggers the RRG lists
 * (`characterAttacked` for retaliate, `dealDamage`) are already pushed by the attack procedure after damage, so they
 * resolve inside step 6 where they belong.
 */
const defersResponsesToActivation = (event: TriggerEvent): boolean =>
  event.kind === "defended" || (event.kind === "basicPowerUsed" && event.power === "defense");

/**
 * Opens one deferred response window held on an activation frame. The finished activation's own results ride along
 * as the event's `results`, which is what makes "after you defend … and take no damage" expressible: the attack's
 * `damage`/`damaged` results count only damage dealt by the attack itself (FAQ "Unflappable (#20)", p. 60: the
 * defending identity must "take no damage during step 4 of the enemy attack", so damage from a "Boost" ability
 * during the same attack does not count).
 */
function openDeferredResponses(ctx: Ctx, frame: Frame<"event">, deferred: readonly TriggerEvent[]): void {
  const [first, ...rest] = deferred.map((each) => withResults(each, frame.vars));
  // Triggering conditions are checked when the window opens, not when the defense happened.
  if (!first) return;
  if (![first, ...rest].some((event) => hasCandidates(ctx.state, ctx.deps, event, "response"))) {
    noteUnoffered(ctx, [first, ...rest], "response");
    return;
  }
  // One window for all of them, tiered forced first (RRG 1.8 "Attack (Enemy Activation)" step 6, p. 9).
  pushWindow(ctx, first, "response", frame.frameId, rest);
}

/**
 * Takes the deferred responses still held on `frame` (an attack that ended before it resolved, or one whose own window
 * joined a later frame's) and opens them in one window; false when none is left.
 */
function stepDeferredResponses(ctx: Ctx, frame: Frame<"event">): boolean {
  const deferred = frame.deferredResponses ?? [];
  if (deferred.length === 0) return false;
  const { deferredResponses: _opened, ...rest } = frame;
  setFrame(ctx, rest);
  openDeferredResponses(ctx, frame, deferred);
  return true;
}

/**
 * A frame pushed by `pushEventsSharingResponses` hands its resolved event to the later frame whose response window it
 * shares (RRG 1.8 "Triggering Condition", p. 45). False when it shares none, or that frame is no longer on the stack
 * (then it opens its own window, as any event does).
 */
function joinLaterResponses(
  ctx: Ctx,
  frame: Frame<"event">,
  event: TriggerEvent,
  /** Conditions derived from the event that share its window (`overkillSpillConditions`), handed over with it. */
  derived: readonly TriggerEvent[] = [],
): boolean {
  const leader = frame.responsesWith;
  if (leader === undefined || findFrame(ctx.state, leader)?.kind !== "event") return false;
  // Damage of 0 (a 0 ATK attack, one a defense covered) opens no window (`nothingToAnswer`): it is not handed over, so
  // the shared window it would have joined neither lists it nor offers anything for it.
  if (answeredByNoResponse(event)) return true;
  updateFrame(ctx, leader, (f) =>
    f.kind === "event" ? { ...f, joinedResponses: [...(f.joinedResponses ?? []), event, ...derived] } : f,
  );
  return true;
}

/**
 * Opens the shared response window of the conditions handed to `frame` when its own window did not gather them (it was
 * cancelled, found nothing to do, or deferred its responses). False when none is left.
 */
function openJoinedResponses(ctx: Ctx, frame: Frame<"event">): boolean {
  const [first, ...rest] = frame.joinedResponses ?? [];
  if (!first) return false;
  const { joinedResponses: _opened, ...unjoined } = frame;
  setFrame(ctx, unjoined);
  if ([first, ...rest].some((event) => hasCandidates(ctx.state, ctx.deps, event, "response"))) {
    pushWindow(ctx, first, "response", null, rest);
  } else noteUnoffered(ctx, [first, ...rest], "response");
  return true;
}

/** An event frame is finishing: hand its results (and whether it happened) to whoever asked for them. */
function reportResults(ctx: Ctx, frame: Frame<"event">, happened: boolean): void {
  if (!frame.reportTo) return;
  const { frameId, prefix, gatesThen } = frame.reportTo;
  if (!happened && gatesThen) {
    const about = "enemyInstanceId" in frame.event ? (frame.event.enemyInstanceId ?? undefined) : undefined;
    markPreThenUnresolved(ctx, frameId, "activationDidNotHappen", about);
  }
  if (prefix === null) return;
  const delta: Record<string, number> = { [`${prefix}.made`]: happened ? 1 : 0 };
  if (happened) for (const [key, amount] of Object.entries(frame.vars)) delta[`${prefix}.${key}`] = amount;
  addFrameVars(ctx, frameId, delta);
  if (happened) {
    const slots: Record<string, readonly InstanceId[]> = {};
    for (const [key, ids] of Object.entries(frame.slots)) slots[`${prefix}.${key}`] = ids;
    addFrameSlots(ctx, frameId, slots);
  }
}

/** Applies an event's state change; returns false if the event turned out not to happen. */
function applyEvent(ctx: Ctx, frame: Frame<"event">): boolean | void {
  const event = frame.event;
  switch (event.kind) {
    case "dealDamage": {
      // The response window reads the frame's event: it carries the target as it took the damage.
      const stamped = asDamaged(ctx, withUsedStat(ctx.state, event));
      if (stamped !== event)
        updateFrame(ctx, frame.frameId, (f) => (f.kind === "event" ? { ...f, event: stamped } : f));
      stampAttackTarget(ctx, stamped);
      return applyDamage(ctx, stamped, frame.frameId);
    }
    case "healDamage": {
      const before = getInstance(ctx.state, event.targetInstanceId)?.damage ?? 0;
      healDamage(ctx, event.targetInstanceId, event.amount, event.sourceInstanceId ?? null);
      const after = getInstance(ctx.state, event.targetInstanceId)?.damage ?? 0;
      addFrameVars(ctx, frame.frameId, { amount: before - after });
      return;
    }
    case "placeThreat":
      return applyPlaceThreat(ctx, event, frame.frameId);
    case "removeThreat":
      return applyRemoveThreat(ctx, event, frame.frameId);
    case "attack":
      return applyPlayerAttack(ctx, event, frame.frameId);
    case "enemyAttacksEnemy":
      return applyEnemyAttacksEnemy(ctx, event, frame.frameId);
    case "thwart":
      return applyPlayerThwart(ctx, event, frame.frameId);
    case "turnEnding":
      finishTurn(ctx, event.playerId);
      return;
    case "phaseEnding":
      // The phase's (and at the villain phase's end, the round's) delayed effects, between the interrupts and the
      // responses (RRG 1.8 "Delayed Effect", p. 16; docs/phase7-wave3.md §3.2).
      pushPhaseEndDelayed(ctx, event.phase);
      return;
    case "surgeResolving":
      resolveSurge(ctx, event.instanceId, event.playerId);
      return;
    case "boostCardBeingGiven":
      // Its interrupts resolved with the card not yet given; it is given now (docs/phase7-wave11-scenarios.md E23).
      applyBoostCardBeingGiven(ctx, event);
      return;
    case "boostCardTurningFaceup":
      // Its interrupts resolved with the card still facedown; the activation's flip step turns it up (`stepBoostCard`).
      return;
    case "encounterCardBeingRevealed":
      // Its interrupts resolved with the card still facedown; the reveal frame beneath turns it faceup next.
      return;
    case "encounterCardBeingDealt":
      // Its interrupts resolved with the card still on the deck; it is dealt now (docs/phase7-wave9.md §3.45).
      if (event.named) applyNamedEncounterDeal(ctx, { ...event, named: event.named });
      else applyEncounterCardBeingDealt(ctx, event);
      return;
    case "enemyAttack":
    case "enemyScheme": {
      const activation = event.kind === "enemyAttack" ? "attack" : "scheme";
      // RRG 1.8 "Activation" (p. 6): "If an activating minion leaves play, that minion's activation ends immediately"
      // (FAQ "Nova (#12)", p. 59: defeating the attacker in its "initiates an attack" window ends the attack).
      const leftPlay = !cardsInPlay(ctx.state).includes(event.enemyInstanceId);
      if (leftPlay || dashedStatSkipsActivation(ctx.state, ctx.deps, event.enemyInstanceId, activation)) {
        emit(ctx, {
          type: "activationSkipped",
          enemyInstanceId: event.enemyInstanceId,
          activation,
          reason: leftPlay ? "leftPlay" : "dashedStat",
        });
        // The activation does not happen: no boost card, no responses, and a `bind` reports `made` 0. One whose enemy
        // left play began and has ended (`endedEarly`): its "at the end of this attack" effects still resolve.
        setFrame(ctx, {
          ...frame,
          stage: "apply",
          cancelled: true,
          ...(leftPlay ? { endedEarly: true as const } : {}),
        });
        return;
      }
      // `EffectSpec enemyAttack.statBonusTiming`: the bonus is read now, its "when [enemy] activates / attacks /
      // schemes" interrupts resolved and the ATK / SCH about to be used, and added to what the activation already
      // carries. Engine extension of FFG ruling #147, Feb 15 2024 (tier 5, built on its order); RRG 1.8 "Interrupt".
      const deferred = event.deferredBonus;
      const bonusKey = event.kind === "enemyAttack" ? "atkBonus" : "schBonus";
      const deferredSpec = deferred?.[bonusKey];
      if (deferred && deferredSpec) {
        const fixed = deferred.fixed?.[bonusKey];
        const bonus =
          fixed ??
          resolveValue(
            ctx.state,
            deferredSpec,
            {
              selfInstanceId: deferred.selfInstanceId,
              controllerId: deferred.controllerId,
              event,
              bindings: deferred.bindings,
              vars: deferred.vars,
              deps: ctx.deps,
            },
            ctx.deps,
          );
        addFrameVars(ctx, frame.frameId, { [bonusKey]: bonus });
        if (fixed === undefined && deferred.shared !== undefined) fixSharedBonus(ctx, deferred.shared, bonusKey, bonus);
      }
      return event.kind === "enemyAttack"
        ? pushEnemyAttackFrame(ctx, event, frame.frameId)
        : pushEnemySchemeFrame(ctx, event, frame.frameId);
    }
    case "characterAttacked":
      recordAttackThisTurn(ctx, event.attackerInstanceId, event.targetInstanceId);
      recordActThisPhase(ctx, event.attackerInstanceId, "attack");
      recordAttackThisPhase(ctx, event.attackerInstanceId, event.targetInstanceId);
      return applyRetaliate(ctx, event);
    case "characterDefeated":
      return applyDefeat(ctx, event);
    case "schemeDefeated":
      return applySchemeDefeated(ctx, event);
    case "mainSchemeCompleting":
      return applyMainSchemeCompleting(ctx, event);
    case "mainSchemeTurnsToB":
      applyMainSchemeTurnsToB(ctx, event);
      return;
    case "enemyActivating": {
      // A card-made activation hands its report target on to the attack or scheme it initiates; one that does not
      // begin after all (the enemy left play, a status card replaced the kind it turned into) reports that now.
      const began = continueActivation(ctx, event, frame.reportTo);
      if (!event.cardCaused || !frame.reportTo) return;
      if (!began) reportResults(ctx, frame, false);
      updateFrame(ctx, frame.frameId, (f) => (f.kind === "event" ? { ...f, reportTo: null } : f));
      return;
    }
    case "countersRemoved": {
      // Removed already as a cost (`paidAsCost`, wave 6 §3.85): the announcement changes nothing.
      if (event.paidAsCost) {
        addFrameVars(ctx, frame.frameId, { amount: event.amount });
        return true;
      }
      const removed = removeCounters(ctx, event.instanceId, event.counterType, event.amount);
      addFrameVars(ctx, frame.frameId, {
        amount: removed,
        // `EffectSpec removeCounters.bind`: the per-card count, reported as `<bind>.amount.<instanceId>`.
        ...(frame.reportTo?.prefix ? { [`amount.${event.instanceId}`]: removed } : {}),
      });
      return removed > 0;
    }
    case "cardReadying":
      readyAndAnnounce(ctx, event.instanceId, event.sourceInstanceId ?? null);
      return;
    case "cardAttached":
      // An attach still to come: its interrupts resolved with the card where it was, and it is attached now
      // (docs/phase7-wave9.md §3.49). One already made is an announcement with nothing to apply.
      if (event.imminent) resolveImminentAttach(ctx, event, event.hostInstanceId);
      return;
    case "countersPlaced":
      // Counters still to be placed: their interrupts resolved, and they are placed now (docs/phase7-wave9.md §3.55).
      // A placement already made is an announcement with nothing to apply.
      if (event.imminent) return applyCountersBeingPlaced(ctx, event);
      return;
    case "cardBeingTucked":
      // Its interrupts resolved with the card where it was; it goes under its host now (docs/phase7-wave9.md §3.40).
      resolveTuck(ctx, event, event.hostInstanceId);
      return;
    case "cardBeingDiscarded":
      // Its interrupts resolved with the card in the hand or on the deck; it is discarded now (§4.1 Q20).
      return applyWouldDiscard(ctx, event);
    case "statusBeingGiven":
      // Its interrupts resolved with the status card not yet given; it is placed now (docs/phase7-wave9.md §3.33).
      return applyStatusBeingGiven(ctx, event);
    case "formChanging": {
      // Its interrupts resolved with the old face showing; the identity turns now, and `formChanged` is announced.
      const changed = setForm(ctx, event.playerId, event.to, event.voluntary, event.heroFormIndex);
      if (changed) pushFrames(ctx, [eventFrame(ctx, changed)]);
      return;
    }
    case "boostIconsCounting": {
      // An activation's count is made by its boost step (`stepBoostCard`); a card effect's (`countBoostIcons`) here,
      // after its interrupts: the replacing card's icons if one was named, plus this count's adjustments, floored
      // at 0 as the activation's count is. Reported to the counting effect as `<bind>.boostIcons`.
      if (event.enemyInstanceId !== null) return;
      const counted = Math.max(
        0,
        boostIconsFor(ctx.state, ctx.deps, event.countFrom ?? event.cardInstanceId) + (event.countAdjust ?? 0),
      );
      updateFrame(ctx, frame.frameId, (f) => (f.kind === "event" ? { ...f, event: { ...event, counted } } : f));
      addFrameVars(ctx, frame.frameId, { boostIcons: counted });
      emit(ctx, {
        type: "boostIconsCounted",
        cardInstanceId: event.cardInstanceId,
        count: counted,
        ...(event.countFrom ? { countedInstanceId: event.countFrom } : {}),
        ...(event.countAdjust ? { adjusted: true as const } : {}),
        ...(event.byEncounter ? { byEncounter: true as const } : {}),
      });
      return;
    }
    case "basicRecovery":
      // REC as it is now, so an interrupt that changed it first counts (docs/phase7-wave6.md §3.40).
      healRecovery(ctx, event.characterInstanceId);
      return;
    case "characterWouldAct":
      // Nothing replaced the basic power: it is made now (docs/phase7-wave10.md §3.21). A labeled ability resolves
      // from its own frame, beneath this one.
      if (event.basic) resumeBasicPower(ctx, event.basic);
      return;
    case "cardEntersPlay":
      // The keywords that resolve as a card enters play are this event's change, so an "Interrupt: when X enters
      // play" ability runs before them and a Response after (docs/phase7-wave2.md §3.13.10).
      applyEnterPlayKeywords(ctx, event.instanceId);
      return;
    case "cardLeavesPlay":
      // "When X leaves play" resolved with the card still in play; it moves now (docs/phase7-wave5.md §4.1 Q17).
      return applyLeavingPlay(ctx, frame);
    case "encounterCardFromPlayerDeck":
      // Nothing replaced it in the interrupt window: the engine's fallback (docs/phase7-wave5.md §4.1 Q4).
      dealUnhandledEncounterCard(ctx, event);
      return;
    default:
      return;
  }
}

/**
 * RRG "Defeat": an ally or minion with damage equal to its hit points is
 * defeated and discarded (attachments with it). Runs after the defeat's
 * interrupt window, so a "would be defeated … instead" effect that healed it
 * means nothing happens. Overkill excess is dealt only if the defeat happens.
 *
 * RRG 1.8 "When Defeated Abilities" (p. 48): "A defeated card leaves play after its 'When Defeated' ability is resolved,
 * if any." So the defeat happens here (logged, reported to the attack) but the card stays in play while its own When
 * Defeated abilities resolve, then leaves (`leaveAfterWhenDefeated`).
 *
 * Any overkill spill is dealt as soon as the defeat has happened, before those When Defeated abilities (`applyDefeat`,
 * `defeatedTogether`): "Overkill damage is simultaneous with the damage from the attack, so the 'Forced Interrupt' on
 * M.O.D.O.K. resolves first because it uses the word 'would.' Then, the 'When Defeated' ability of the Adaptoid
 * resolves" (MC50 rulebook FAQ, p. 22, on RRG 1.8 "Overkill", p. 31, and "Damage", p. 14: placing damage is step 5,
 * "would be defeated" step 6, When Defeated step 7). The spill is still dealt only "if a minion is defeated by an
 * attack with the overkill keyword" (p. 31), so it waits for this defeat's own interrupt window and no longer; its
 * amount was fixed by the damage that caused the defeat (`applyDamage`). Before 2026-10-10 it was dealt after the
 * defeated card left play.
 * A side scheme already worked this way (ruling, Jan 11, 2026 (1); `applySchemeDefeated`). Before 2026-09-25 an ally
 * or minion was discarded before its When Defeated resolved (docs/phase7-wave3.md §4 Q4).
 *
 * Returns false when the defeat does not happen, true when it did and nothing is left to do (a villain stage, an
 * identity), and for an ally or minion what its When Defeated and leaving steps need, which the caller schedules
 * (`applyDefeat` alone, `defeatedTogether` for several at once).
 */
export function beginDefeat(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "characterDefeated" }>,
): boolean | DefeatFollowUp {
  const begun = beginOneDefeat(ctx, event);
  // One of several villains that fall together (`protectionChecked`), defeated or replaced: after the last of them
  // the active counter moves off a defeated holder, once, among the villains still in play.
  if (event.protectionChecked === true && villainOf(ctx.state, event.instanceId)) {
    settleActiveCounter(ctx, event.instanceId);
  }
  return begun;
}

function beginOneDefeat(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "characterDefeated" }>,
): boolean | DefeatFollowUp {
  const id = event.instanceId;
  const instance = getInstance(ctx.state, id);
  if (!instance || !cardsInPlay(ctx.state).includes(id)) return false;
  // A minion attached to a card "cannot be defeated again, even if she gains hit points or heals damage" (RRG 1.8 FAQ
  // "Malice (#199)", p. 64; `isAttachedMinion`): not at zero hit points, and not by an effect that says "defeat".
  // A minion an environment holds is defeated as any minion (`isHeldMinion`, docs/phase7-wave9.md §3.21).
  if (cannotBeDefeatedAgain(ctx.state, id)) return false;
  // Defeated already and still in play for its When Defeated abilities (RRG 1.8 p. 48): one defeat, not a second.
  if (alreadyDefeated(ctx.state, id)) return false;
  const profile = characterProfile(ctx.state, id, ctx.deps);
  // A defeat by effect ("defeat a minion", docs/phase7-wave3.md §3.9) does not depend on the dial.
  if (!profile || (instance.damage < profile.maxHp && event.byEffect !== true)) return false;
  // "Considered to have at least 1 hit point" (docs/phase7-wave8.md §3.10): not at zero for a defeat by hit points,
  // even one already on the stack. A defeat by effect does not read the dial.
  if (event.byEffect !== true && consideredAboveZero(ctx.state, ctx.deps, id)) {
    holdAtZero(ctx, id);
    return false;
  }
  // RRG 1.8 "'Cannot'" (p. 11): absolute, including a defeat already on the stack (docs/phase7-wave3.md §3.1).
  // `protectionChecked`: villains that fell together in one sweep had their "cannot be defeated while …" read then, before
  // either applied (docs/phase7-wave4.md §3.3).
  if (event.protectionChecked !== true && cannotBeDefeated(ctx.state, ctx.deps, id)) {
    // Still at zero and still in play: watched until the rule ends (docs/phase7-wave7.md §4.1 Q21).
    if (instance.damage >= profile.maxHp) holdAtZero(ctx, id);
    return false;
  }
  // A villain stage (docs/phase7-wave3.md §3.1). Reaching here means no interrupt replaced the defeat: "flip this card
  // instead" turns the villain to an ∞ face and "reset his hit points instead" clears the damage, and either fails the
  // dial check above. Otherwise it falls exactly as the sweep's inline path does (RRG 1.8 "Villain Defeat", p. 47).
  const villain = villainOf(ctx.state, id);
  if (villain) {
    if (villain.defeated) return false;
    const choice = defeatVillainStage(ctx, id, event.ignoreWhenDefeated === true);
    if (choice && !ctx.state.outcome) pushFrames(ctx, [choice]);
    return true;
  }
  // An identity at zero remaining hit points is eliminated, not discarded (RRG 1.8 "Hit Points", p. 22). Reaching
  // here means no interrupt replaced the defeat ("set his hit point dial to 1 instead", Captain America's Helmet).
  const player = ctx.state.players.find((seat) => seat.identity.instanceId === id);
  if (player) {
    recordIdentityDefeat(ctx, id, event.parentFrameId, event.reportFrameId, event.spilledFromFrameId, event);
    eliminatePlayer(ctx, player.playerId);
    return true;
  }
  // Permanent (docs/phase7-wave5.md §4.1 Q46): an effect that says "defeat" is its card's ability; reaching zero hit
  // points is the game's rule, with no source card, whatever dealt the damage.
  // An attack's defeat names the attacker as its source and the ability's card as `viaInstanceId`.
  const sourceId = event.byEffect === true ? (event.viaInstanceId ?? event.sourceInstanceId) : undefined;
  const sourceCardId = sourceId ? getInstance(ctx.state, sourceId)?.cardId : undefined;
  if (permanentStopsLeaving(ctx.state, ctx.deps, id, sourceCardId)) {
    emit(ctx, { type: "leavePlayBlocked", instanceId: id, reason: "permanent" });
    return false;
  }
  // "Card abilities cannot remove this ally from play" (docs/phase7-wave7.md §4.1 Q7): an effect that says "defeat" does
  // nothing to it; a defeat at zero hit points has no source card and goes ahead.
  if (sourceCardId !== undefined && cardAbilitiesCannotRemove(ctx.state, ctx.deps, id)) {
    emit(ctx, { type: "leavePlayBlocked", instanceId: id, reason: "cannotLeavePlay" });
    return false;
  }
  emit(ctx, {
    type: "characterDefeated",
    instanceId: id,
    cardId: instance.cardId,
    ...(instance.facedownAs ? { facedownAs: instance.facedownAs } : {}),
  });
  const actingPlayerId = instance.engagedWith ?? ctx.state.firstPlayerId;
  // Victory X sends a defeated character to the victory display instead (docs/phase7-wave3.md §3.4). Otherwise an
  // interrupt's `setDefeatDestination` ("return it to its owner's hand instead of discarding it", Regroup), else a
  // constant `defeatDestination` rule, replaces the discard (docs/phase7-wave3.md §3.45). Read now, at the defeat.
  const destination = event.destination ?? defeatDestinationRule(ctx.state, ctx.deps, id);
  addFrameVars(ctx, event.parentFrameId, { defeated: 1 });
  if (event.reportFrameId && event.reportFrameId !== event.parentFrameId) {
    addFrameVars(ctx, event.reportFrameId, { defeated: 1 });
  }
  addFrameVars(ctx, event.spilledFromFrameId, { [spillDefeatedKey(id)]: 1 });
  let spill: DefeatFollowUp["spill"];
  if (event.overkill && !ctx.state.outcome && getInstance(ctx.state, event.overkill.toInstanceId)) {
    emit(ctx, {
      type: "overkillSpilled",
      fromInstanceId: id,
      toInstanceId: event.overkill.toInstanceId,
      amount: event.overkill.amount,
    });
    // RRG "Overkill": spilled damage is attack damage but not an attack against that character.
    spill = {
      kind: "dealDamage",
      targetInstanceId: event.overkill.toInstanceId,
      amount: event.overkill.amount,
      sourceInstanceId: event.overkill.sourceInstanceId,
      fromAttack: true,
      ...(event.parentFrameId ? { spilledFromFrameId: event.parentFrameId } : {}),
      ...(event.overkill.viaInstanceId ? { viaInstanceId: event.overkill.viaInstanceId } : {}),
      ...(event.overkill.ranged ? { ranged: true as const } : {}),
      ...(event.overkill.usedStat ? { usedStat: event.overkill.usedStat } : {}),
    };
  }
  return {
    printedId: instance.cardId,
    attached: instance.attachedTo !== null,
    actingPlayerId,
    controllerId: controllerOf(ctx.state, id),
    ...(destination === null ? {} : { insteadTo: destination }),
    ...(sourceCardId !== undefined ? { sourceCardId } : {}),
    ...(spill ? { spill } : {}),
  };
}

/**
 * The defeated ally's or minion's own When Defeated abilities, in card order (RRG 1.8 "When Defeated Abilities", p. 48).
 * None for a defeat that ignores them (`ignoreWhenDefeated`; RRG 1.8 "Ignore", p. 23: an ignored ability is treated
 * "as not being in effect or present"): the card then goes straight to its leaving step.
 */
export function whenDefeatedFrames(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "characterDefeated" }>,
  actingPlayerId: PlayerId | null,
): readonly StackFrame[] {
  if (event.ignoreWhenDefeated === true) return [];
  return gameAbilityFrames(ctx, event.instanceId, ["whenDefeated"], event, undefined, actingPlayerId);
}

/**
 * `EffectSpec setDefeatDestination` from the defeated card's own When Defeated ability (docs/phase7-wave10.md §3.10):
 * the leaving step that waits for that ability takes `to`, whether the card was defeated alone (`leaveAfterWhenDefeated`)
 * or with others (`defeatedTogether`, whose members leave from one step). Nothing changes once the card has left.
 * Returns whether a leaving step was found waiting for it.
 */
export function redirectPendingDefeat(ctx: Ctx, id: InstanceId, to: DefeatPlacement): boolean {
  let found = false;
  const own = (effect: EffectSpec): EffectSpec => {
    if (effect.kind === "discardFromPlay" && effect.defeated === true) {
      found = true;
      return { ...effect, insteadTo: to };
    }
    if (effect.kind === "if") return { ...effect, then: effect.then.map(own) };
    return effect;
  };
  const together = (effect: EffectSpec): EffectSpec =>
    effect.kind === "defeatedTogether"
      ? {
          ...effect,
          members: effect.members.map((member) => {
            if (member.event.instanceId !== id || !member.defeated) return member;
            found = true;
            return { ...member, defeated: { ...member.defeated, insteadTo: to } };
          }),
        }
      : effect;
  for (const frame of [...ctx.state.stack]) {
    if (frame.kind !== "effects") continue;
    if (frame.defeatedLeaving === id) setFrame(ctx, { ...frame, effects: frame.effects.map(own) });
    else if (frame.effects.some((effect) => effect.kind === "defeatedTogether"))
      setFrame(ctx, { ...frame, effects: frame.effects.map(together) });
  }
  return found;
}

/** A defeated ally's or minion's leaving step (`leaveAfterWhenDefeated`), with the destination its defeat read. */
function defeatLeaveSpec(followUp: DefeatFollowUp): EffectSpec {
  return {
    kind: "discardFromPlay",
    target: { kind: "self" },
    defeated: true,
    ...(followUp.insteadTo === undefined ? {} : { insteadTo: followUp.insteadTo }),
  };
}

/**
 * The defeat of one character on its own: it happens (`beginDefeat`), then any overkill spill, the card's When Defeated
 * abilities and its leaving step go on the stack in that order. The spill is a whole damage event, so a defeat it
 * causes (its "would be defeated" interrupts, a villain stage falling, an identity eliminated) resolves before the
 * When Defeated abilities of the card it spilled from (MC50 rulebook FAQ, p. 22; `beginDefeat`). Allies and minions
 * defeated by one effect resolve together instead (`resolve/defeated-together.ts`, docs/phase7-wave5.md §4.1 Q49).
 */
function applyDefeat(ctx: Ctx, event: Extract<TriggerEvent, { kind: "characterDefeated" }>): boolean {
  const begun = beginDefeat(ctx, event);
  if (typeof begun === "boolean") return begun;
  const id = event.instanceId;
  const frames: StackFrame[] = [
    ...(begun.spill ? [eventFrame(ctx, begun.spill)] : []),
    ...whenDefeatedFrames(ctx, event, begun.actingPlayerId),
    leaveAfterWhenDefeated(ctx, id, begun.printedId, defeatLeaveSpec(begun), begun.controllerId, begun.sourceCardId),
  ];
  pushFrames(ctx, frames);
  return true;
}

type DamageEvent = Extract<TriggerEvent, { kind: "dealDamage" }>;

/**
 * Whether this damage is an attack's, dealt to the character it attacks, by an attack with piercing: the attacker's own
 * keyword, or one granted to this attack alone and stamped on the event (`attackKeywordsOf`). Attack damage dealt to a
 * character the attack is not against (`notAttacked`, docs/phase7-wave6.md §3.36, §4.1 Q18) does not pierce, nor does
 * an indirect or divided share dealt to a character that was not attacked (`pierceExempt`, RRG 1.8 pp. 24, 32).
 */
function attackPierces(ctx: Ctx, event: DamageEvent): boolean {
  const source = event.sourceInstanceId;
  return (
    event.fromAttack &&
    event.notAttacked !== true &&
    event.pierceExempt !== true &&
    (event.piercing === true || (source !== null && hasKeyword(ctx.state, source, "piercing", ctx.deps))) &&
    // "Attacks against them lose piercing" (docs/phase7-wave10.md §3.18): read here, where piercing is applied, so
    // the loss holds whatever stamped the keyword on this damage and whenever its rule came into force.
    !attackLost(ctx, event, "piercing")
  );
}

/**
 * Whether this damage's attack does not have `keyword` against its target (`attacksLoseKeywords`, wave 10 §3.18): lost
 * against the target, or lost by the attacker's attacks (the damage's source; wave 11 §S7 E19).
 */
const attackLost = (ctx: Ctx, event: DamageEvent, keyword: AttackKeyword): boolean =>
  lostAttackKeywords(ctx.state, ctx.deps, event.targetInstanceId, event.sourceInstanceId).includes(keyword);

/**
 * RRG 1.8 "Piercing" (p. 32): "Before this attack deals damage to a character, discard each tough status card from that
 * character", unless the attack "would deal no damage to the attacked character". Whether the damage is then *taken*
 * does not matter: ruling January 17, 2026 (3) #1, "Effects that 'prevent damage' prevent damage taken, not dealt. If
 * Rogue plays Bulletproof Belle and gains a Tough status card, an attack with Piercing that still deals damage to her
 * will remove that Tough status card". So this runs ahead of every prevention, "cannot take damage" included: ruling
 * July 11, 2025, an enemy with Tough that "cannot take damage" is still Piercing Strike's target,
 * "resulting in the Tough status card being removed".
 */
function pierceForDamage(ctx: Ctx, event: DamageEvent): readonly StatusDiscarded[] {
  if (event.amount <= 0 || !attackPierces(ctx, event)) return [];
  if (!cardsInPlay(ctx.state).includes(event.targetInstanceId)) return [];
  return pierceTough(ctx, event.targetInstanceId);
}

/**
 * The attack this damage is from, for the rules that read its attacker, its card or its keywords (`DamageAttackInfo`,
 * docs/phase7-wave7.md §3.30); undefined for damage that is not an attack's. The keywords are the ones stamped on the
 * event as the attack pushed it, or the attacker's own, and none for a character the attack is not against.
 */
function damageAttackInfo(ctx: Ctx, event: DamageEvent): DamageAttackInfo | undefined {
  if (!event.fromAttack) return undefined;
  const source = event.sourceInstanceId;
  const keywords =
    event.notAttacked === true
      ? []
      : ATTACK_KEYWORDS.filter(
          (name) =>
            (event[name] === true || (source !== null && hasKeyword(ctx.state, source, name, ctx.deps))) &&
            !attackLost(ctx, event, name),
        );
  // The enemy attack's `undefended` result on the activation frame this damage belongs to (step 5 marks an attack
  // whose defender left play; a late defender withdraws it), for `reduceDamageTaken.onlyUndefended`.
  const parent = event.parentFrameId ? findFrame(ctx.state, event.parentFrameId) : undefined;
  const undefended = parent?.kind === "event" && (parent.vars.undefended ?? 0) > 0;
  return {
    attackerInstanceId: source,
    cardInstanceId: event.viaInstanceId ?? null,
    keywords,
    ...(undefended ? { undefended: true } : {}),
  };
}

/** Whether a "cannot take damage" rule stops this damage, read with its sources and its attack (`cannotTakeDamage`). */
const damageCannotBeTaken = (ctx: Ctx, event: DamageEvent): boolean =>
  cannotTakeDamage(
    ctx.state,
    ctx.deps,
    event.targetInstanceId,
    [event.sourceInstanceId, event.viaInstanceId],
    damageAttackInfo(ctx, event),
  );

/** Whether a "cannot be dealt damage" rule drops this damage before its interrupt window (`cannotBeDealtDamage`). */
const damageCannotBeDealt = (ctx: Ctx, event: DamageEvent): boolean =>
  event.amount > 0 &&
  cannotBeDealtDamage(
    ctx.state,
    ctx.deps,
    event.targetInstanceId,
    [event.sourceInstanceId, event.viaInstanceId],
    damageAttackInfo(ctx, event),
  );

/**
 * Piercing ahead of the damage's interrupt window (ruling January 17, 2026 (3) #2: "keywords have timing priority over
 * triggered abilities. Piercing removes the Tough status card before Aerial Evacuation triggers to prevent damage
 * taken"). The event comes back marked with how many tough cards went, so the damage step neither pierces again (a tough
 * card an interrupt gives afterwards is not one the keyword saw) nor forgets to announce them.
 */
function pierceBeforeInterrupts(ctx: Ctx, event: DamageEvent): DamageEvent {
  if (event.toughPierced !== undefined || event.amount <= 0 || !attackPierces(ctx, event)) return event;
  return { ...event, toughPierced: pierceForDamage(ctx, event).length };
}

/** The `statusDiscarded` announcements `pierceBeforeInterrupts` held back for the damage step (docs/phase7-wave6.md §3.5). */
export function piercedBeforeInterrupts(event: DamageEvent): readonly StatusDiscarded[] {
  return Array.from({ length: event.toughPierced ?? 0 }, () => ({
    kind: "statusDiscarded",
    instanceId: event.targetInstanceId,
    status: "tough",
    cause: "piercing",
  }));
}

/**
 * Whether a tough status card will prevent this damage, so it resolves ahead of every other interrupt (docs/phase7-wave3.md
 * §3.12). RRG 1.8 Appendix III "Simultaneous Timing Priority": "2. Interrupts: a. Status card 'Forced Interrupt'
 * abilities. b. 'Forced Interrupt' abilities. c. 'Interrupt' abilities"; RRG 1.8 "Status Cards" (p. 42): "Status card
 * abilities have timing priority over all conflicting triggered abilities"; General FAQ (RRG 1.8 p. 58): "the tough status
 * card must be discarded to prevent all of the damage before any other abilities could trigger". Tough is a replacement
 * ("remove a tough status card from it instead"), and RRG 1.8 "Would" (p. 48) closes further interrupts to a trigger a
 * replacement changed. The Galaxy's Most Wanted FAQ (MC16 p. 21) applies it to Groot's Flora Colossus.
 *
 * The same order `applyDamage` uses: "cannot take damage", a prevented attack, piercing and constant reductions all come
 * first, and each of them means the tough card is not what stops the damage (FAQ p. 58's two exceptions: a constant that
 * reduces the damage to zero, and a basic defense's DEF, which reduced the amount before this event).
 */
function toughResolvesFirst(ctx: Ctx, event: Extract<TriggerEvent, { kind: "dealDamage" }>, frameId: FrameId): boolean {
  if (event.amount <= 0 || event.ignoreTough === true || event.unpreventable === true) return false;
  const target = getInstance(ctx.state, event.targetInstanceId);
  if (!target || target.statuses.tough <= 0) return false;
  if (damageCannotBeTaken(ctx, event)) return false;
  const consequential = consequentialDamageOf(ctx, event, frameId);
  if (damagePreventerOf(ctx.state, ctx.deps, event.targetInstanceId, consequential) !== null) return false;
  if (event.fromAttack && preventedByAttackFlag(ctx, event)) return false;
  if (attackPierces(ctx, event)) return false;
  return (
    damageTakenAfterConstants(
      ctx.state,
      ctx.deps,
      event.targetInstanceId,
      event.amount,
      event.fromAttack,
      consequential,
      damageSourceInfo(ctx, event),
    ) > 0
  );
}

/** Whether some "would deal / be dealt damage" interrupt (`trigger.wouldBeDealt`; RRG v1.8 p. 14, step 1) answers it. */
function answeredAsWouldBeDealt(ctx: Ctx, event: Extract<TriggerEvent, { kind: "dealDamage" }>): boolean {
  return [true, false].some((forced) =>
    candidatesFor(ctx.state, ctx.deps, event, "interrupt", forced).some((candidate) => {
      const trigger = ctx.deps.abilities[candidate.abilityId]?.trigger;
      return trigger?.kind === "interrupt" && trigger.wouldBeDealt === true;
    }),
  );
}

/**
 * A damage interrupt window whose "would deal / be dealt" tier has resolved (`resolve/window.ts`): RRG v1.8 "Damage"
 * (p. 14) puts tough status cards (step 2) next, before "would take" interrupts (step 3). If the damage is still to be
 * dealt and a tough status card will stop it (`toughResolvesFirst`, read now, on the damage as that tier left it: one
 * that prevented part of it or all of it has had its say), the window ends here, logged as `interruptsPreempted`, and
 * the damage step uses the tough card. Owner decision 2026-10-16 (audit finding 17).
 */
export function toughEndsDamageWindow(ctx: Ctx, eventFrameId: FrameId | null): boolean {
  if (eventFrameId === null) return false;
  const frame = findFrame(ctx.state, eventFrameId);
  if (frame?.kind !== "event" || frame.cancelled || frame.event.kind !== "dealDamage") return false;
  if (!toughResolvesFirst(ctx, frame.event, frame.frameId)) return false;
  emit(ctx, { type: "interruptsPreempted", event: frame.event, reason: "tough" });
  return true;
}

/**
 * RRG 1.8 "Damage" (p. 14), step 3, as its "would take" interrupts are about to be gathered: every constant modifier
 * to the damage taken has applied by then, so the pending amount those interrupts answer, and that "place it here
 * instead" moves, is the modified one. That is the increases and the reductions (lingering ones too), then the
 * per-attack, sustained and per-phase caps, in `damageTakenBreakdown`'s order (a cap last: "cannot" is absolute, RRG
 * 1.8 p. 13). Doubling is the exception noted below. RRG 1.8 "Abilities" (p. 5) and FAQ p. 57: constant abilities
 * have timing priority over status cards, which have it over triggered abilities. FFG rulings June 6, 2024 (post RRG
 * 1.5), Ruling 205: "Constant abilities that reduce damage will be applied before interrupt abilities that reduce
 * damage" (Titanium Exoskeleton reduces the damage to 2, then Magnetic Bubble places 2); Ruling 206: Boarding Party is
 * "a damage-reducing constant ability that is taken into account before any interrupts". Constants on the damage dealt
 * stay in the dealt stage.
 *
 * The event is marked `constantsApplied`, so the damage step does not apply the modifiers again; it re-checks only the
 * caps, which keep the last word over an interrupt that changed the amount since ("increase that damage by 1").
 * `dealt` keeps the amount dealt. The log entries (the reduction as `damagePrevented` "reduced", the sustained and
 * per-phase caps' `damageCapped`) are written here, before the window, when one opens, and otherwise at take time by
 * `applyDamage`, as Piercing's are. Damage brought to 0 answers no interrupt (`nothingToAnswer`). Damage
 * that cannot be taken or is prevented outright is left alone (`applyDamage` stops it first). Returns the event as it
 * now stands on its frame, or null when nothing changed it.
 */
export function damageConstantsBeforeWouldTake(
  ctx: Ctx,
  eventFrameId: FrameId | null,
): Extract<TriggerEvent, { kind: "dealDamage" }> | null {
  if (eventFrameId === null) return null;
  const frame = findFrame(ctx.state, eventFrameId);
  if (frame?.kind !== "event" || frame.cancelled || frame.event.kind !== "dealDamage") return null;
  const event = frame.event;
  if (event.constantsApplied) return null;
  if (event.amount <= 0 || !cardsInPlay(ctx.state).includes(event.targetInstanceId)) return null;
  if (damageCannotBeTaken(ctx, event)) return null;
  const unpreventable = event.unpreventable === true;
  const consequential = consequentialDamageOf(ctx, event, frame.frameId);
  if (!unpreventable && damagePreventerOf(ctx.state, ctx.deps, event.targetInstanceId, consequential) !== null)
    return null;
  if (event.fromAttack && !unpreventable && preventedByAttackFlag(ctx, event)) return null;
  const breakdown = damageTakenBreakdown(
    ctx.state,
    ctx.deps,
    event.targetInstanceId,
    event.amount,
    event.fromAttack,
    consequential,
    damageSourceInfo(ctx, event),
    unpreventable,
  );
  // Not when a doubling rule applies (Dragon's "double the amount of damage this minion takes"): the whole amount is
  // left to the damage step, as before, so an interrupt's "increase that damage by 1" (Wild Wild Mojo) is still added
  // before the doubling: (3 + 1) x 2 = 8 (docs/phase7-wave6.md §4 Q40, `wave6/mojo/fantasy.test.ts`). RRG 1.8
  // "Modifiers" (p. 29: "all additive and subtractive modifiers are calculated before doubling and/or halving") is rank
  // 1 in the authority order and settles it over Ruling 205's constants-before-interrupts order (rank 4), which would
  // double first (3 x 2 + 1 = 7); the two are in tension only here. A deliberate, known limit: with doubling, nothing
  // else applies early either, so a "would take" interrupt sees the amount before the constants (a cap included), and
  // the cap has its last word only at take time (`damage-constants-before-would-take.test.ts`).
  if (breakdown.doubledBy.length > 0) return null;
  const allowance = damageTakenAllowance(ctx.state, ctx.deps, event.targetInstanceId);
  const taken = allowance === null ? breakdown.taken : Math.min(breakdown.taken, allowance);
  if (taken === event.amount) return null;
  // The same entries, in the same order, as `applyDamage` writes for damage that opens no window.
  if (breakdown.taken < event.amount) {
    emit(ctx, {
      type: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: event.amount - breakdown.taken,
      reason: "reduced",
    });
  }
  if (taken < breakdown.taken) {
    emit(ctx, { type: "damageCapped", targetInstanceId: event.targetInstanceId, amount: breakdown.taken - taken });
  }
  const next = {
    ...event,
    amount: taken,
    dealt: event.dealt ?? event.amount,
    constantsApplied: { removed: event.amount - taken },
  };
  setFrame(ctx, { ...frame, event: next });
  return next;
}

/**
 * Where this damage comes from, as the damage-taken rules read it (`DamageSourceInfo`, docs/phase7-wave6.md §3.68): its
 * source card (§4 Q39), the attack it is from (`damageAttackInfo`, docs/phase7-wave7.md §3.30), and for an attack's
 * damage to the character it attacks, that attack's keywords (stamped on the event or the attacker's own).
 */
function damageSourceInfo(ctx: Ctx, event: Extract<TriggerEvent, { kind: "dealDamage" }>): DamageSourceInfo {
  const card = damageSourceCard(event);
  const attack = damageAttackInfo(ctx, event);
  if (!attack) return { card };
  return event.notAttacked === true ? { card, attack } : { card, attackKeywords: attack.keywords, attack };
}

/**
 * An ally's consequential damage as the damage-taken rules read it (`ConsequentialDamageScope`, docs/phase7-wave6.md
 * §3.31): the power it follows, and this damage frame's vars and slots, into which that power has reported its results
 * by now (it resolved first; `pushConsequentialDamage`). Undefined for any other damage.
 */
function consequentialDamageOf(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "dealDamage" }>,
  frameId: FrameId,
): ConsequentialDamage | undefined {
  if (event.consequential !== true || event.consequentialFrom === undefined) return undefined;
  const frame = findFrame(ctx.state, frameId);
  const own = frame?.kind === "event" ? frame : undefined;
  return {
    from: event.consequentialFrom,
    event,
    vars: own?.vars ?? {},
    slots: own?.slots ?? {},
    ...(own?.lingeringDamageRules ? { lingering: own.lingeringDamageRules } : {}),
  };
}

/** Whether the attack this damage belongs to is carrying a "prevent all damage from that attack" flag. */
function preventedByAttackFlag(ctx: Ctx, event: Extract<TriggerEvent, { kind: "dealDamage" }>): boolean {
  return attackPreventingDamage(ctx.state, event) !== undefined;
}

/**
 * Spends the attack's "prevent N damage from this attack" budget (`modifyAttack.preventDamage`, docs/phase7-wave6.md
 * §3.81) on `taken`, the damage this attack's `dealDamage` would have its target take: up to the budget left, logged
 * and announced as prevented by the card that set it. Returns the amount prevented.
 */
function spendAttackPreventBudget(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "dealDamage" }>,
  taken: number,
): number {
  // The budget is the attacked character's: redirected damage (§3.36) does not spend it.
  if (taken <= 0 || event.notAttacked === true) return 0;
  const parent = event.parentFrameId ? findFrame(ctx.state, event.parentFrameId) : undefined;
  if (parent?.kind !== "event") return 0;
  const left = (parent.vars.preventDamage ?? 0) - (parent.vars.preventDamageUsed ?? 0);
  if (left <= 0) return 0;
  // A floor (`minDamageTakenPerAttack`, the Slothful Endurance comment in `applyDamage`) holds over a partial
  // prevention as it does over a prevent interrupt: the budget prevents only down to the floor (never past `taken`,
  // which already had the floor and the cap applied), and is spent only by what it prevented. Prevention of the whole
  // amount, down to 0, escapes the floor.
  const floor = left < taken ? perAttackDamageFloor(ctx.state, ctx.deps, event.targetInstanceId, true) : null;
  const prevented = floor === null ? Math.min(left, taken) : Math.min(left, taken - Math.min(floor, taken));
  if (prevented <= 0) return 0;
  addFrameVars(ctx, parent.frameId, { preventDamageUsed: prevented });
  emit(ctx, { type: "damagePrevented", targetInstanceId: event.targetInstanceId, amount: prevented, reason: "effect" });
  announceDamagePrevented(ctx, {
    kind: "damagePrevented",
    targetInstanceId: event.targetInstanceId,
    amount: prevented,
    preventerInstanceId: parent.slots.damagePreventer?.[0] ?? null,
    fromAttack: true,
    sourceInstanceId: event.sourceInstanceId,
  });
  return prevented;
}

/** `TriggerEvent damagePrevented`, pushed only when an ability listens (docs/phase7-wave4.md §3.20). */
export function announceDamagePrevented(ctx: Ctx, event: Extract<TriggerEvent, { kind: "damagePrevented" }>): void {
  if (event.amount > 0 && heard(ctx.state, ctx.deps, event)) pushEvent(ctx, event);
}

/**
 * The excess damage one `dealDamage` event deals: the damage the target takes beyond its remaining hit points, plus any
 * `excessDamageBonus` ("When your hero's attack deals any amount of excess damage, increase that amount by 1", Follow
 * Through; docs/phase7-wave3.md §3.18), added only when there is some. The same bonus raises the excess of the damage
 * dealt when that has some, independently of this value (`excessAsDealtOf`, owner answer 42B).
 *
 * RRG 1.8 "Overkill" (p. 31, revised in 1.8): "If a card ability counts excess damage dealt, that ability counts the
 * same value of excess damage that is calculated when resolving the overkill keyword", and overkill deals "any damage
 * on that [character] beyond its hit points". So excess is measured on the damage *taken*, after constant reductions,
 * and a tough status, "cannot take damage" or a prevention leaves none. This supersedes rulings Jan 26, 2026 (3) and
 * Feb 8, 2026 (2), which measured it on the damage dealt (user decision 2026-09-25; PLAN.md's Overkill note): Hercules's
 * 6 against Thumbelina (3 HP, takes 1 less) spills 2, and an ability counting excess damage counts 2. The one exception
 * is a card the owner has ruled counts the damage dealt (Prince of Power heals 3 there, owner answer 31B, 2026-10-12),
 * which reads the separate value `excessAsDealtOf` and leaves this one as it is.
 *
 * The same number with or without overkill: an attack without it (Into the Fray, "Murdered You!", Radioactive Buildup's
 * "excess damage dealt by Thunderball") counts what overkill would have spilled. It is measured when the damage lands,
 * whether or not the defeat that follows happens, since the counting abilities read the damage, not the defeat.
 */
export function excessDamageOf(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "dealDamage" }>,
  damageBefore: number,
  taken: number,
  maxHp: number | undefined,
): number {
  if (maxHp === undefined || taken <= 0) return 0;
  const measured = taken - Math.max(0, maxHp - damageBefore);
  if (measured <= 0) return 0;
  const source = event.sourceInstanceId;
  return measured + (event.fromAttack && source !== null ? excessDamageBonus(ctx.state, ctx.deps, source) : 0);
}

/**
 * The excess of the damage one `dealDamage` event **dealt**, where `excessDamageOf` measures the damage **taken**: the
 * amount dealt (`dealDamage.dealt`) beyond the target's remaining hit points. A second value beside `excessDealt`,
 * never a replacement for it: overkill, excess placed as threat, a defeat's `excessDamage` and every ability that
 * counts "excess damage" read the damage taken (RRG 1.8 "Overkill", p. 31; owner decision 2026-09-25). This one is read
 * only by an ability the owner has ruled counts the damage dealt (owner answer 31B, 2026-10-12, docs/phase7-wave10.md
 * §4.0: "heal 1 damage … for each point of excess damage dealt to that enemy by that attack").
 *
 * February 8, 2026 - Ruling 2: 6 dealt to a minion with 3 hit points that takes 1 less from each attack is "excess
 * dealt: 6 - 3 = 3" and "excess taken: 5 - 3 = 2". RRG 1.8 "Excess Damage" (p. 19): "any amount of damage that is
 * dealt to a character beyond that character's remaining hit points". "Damage" (p. 14): "When the amount of damage an
 * effect deals is modified, the amount of damage the character takes is similarly modified. When the amount of damage a
 * character takes is modified (such as by damage being prevented), the amount of damage dealt is not modified."
 *
 * What "dealt" is here is what `dealDamage.dealt` already is for "after X deals damage" (owner ruling 2026-10-07,
 * docs/dealt-vs-taken-audit.md): the amount as it reached the damage-dealing process, after anything that changed what
 * the effect deals (DEF, an ATK modifier, "increase that damage"), before anything that changes what the target takes.
 * The ruling covers only the first line below; the rest follow p. 14's sentence and "Prevent" (p. 35: "the amount of
 * damage that character 'takes' is reduced, but the amount of damage 'dealt' is not reduced"), and ruling January 26,
 * 2026 (3): "Excess damage can be dealt even if the target does not take that damage."
 *
 * - **A constant reduction or a cap on damage taken** ("takes 1 less", "cannot take more than N"): not subtracted.
 * - **A tough status card**: it prevents the damage (RRG 1.8 "Tough", p. 44), so the damage was dealt in full and
 *   its excess is counted, though nothing was taken and nothing spills.
 * - **"Cannot take damage"** and **"prevent all damage"** rules: the same; dealt, not taken.
 * - **A "prevent N of that damage" interrupt, or a "reduce that damage to N" one**: the same (`dealt` keeps the
 *   amount from before the interrupt), down to a full prevention.
 * - **A constant that raises or doubles the damage taken** ("takes +1 damage", "double the damage this minion
 *   takes"): not added either, by the same sentence, so here this value is *lower* than the excess taken.
 * - **Damage of 0 as it would be dealt** (a defense that covers the attack): nothing was dealt, no excess.
 * - **No modifier of damage taken at all**: equal to `excessDamageOf`.
 *
 * `excessDamageBonus` ("When your hero's attack deals any amount of excess damage, increase that amount by 1", Follow
 * Through) answers either excess (owner answer 42B, 2026-10-12; before it, answer A kept it on the excess taken
 * alone). Its condition is "any amount of excess damage", and there are two measures of that amount, so each is
 * raised exactly when it is itself above 0:
 * - this value, whenever the damage dealt has excess, whether or not any was taken (4 dealt to a 3-hit-point minion
 *   that takes 1 less: 1 becomes 2; 6 dealt into a tough status card: 3 becomes 4);
 * - `excessDamageOf`, as before, whenever the damage taken has excess.
 * A measure at 0 is not "any amount" and stays 0: the bonus never makes excess taken out of excess dealt, so with only
 * the damage dealt in excess nothing spills by overkill and no ability counting the excess taken counts anything (RRG
 * 1.8 "Overkill", p. 31: the spill is the "damage on that [character] beyond its hit points"; the card raises an
 * amount of excess, it deals no damage of its own). Nor the reverse: 3 dealt to a minion that takes 1 more is 1
 * excess taken, raised to 2, and still no excess dealt (answer 40A).
 */
export function excessAsDealtOf(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "dealDamage" }>,
  damageBefore: number,
  maxHp: number | undefined,
): number {
  if (maxHp === undefined) return 0;
  const measured = (event.dealt ?? event.amount) - Math.max(0, maxHp - damageBefore);
  if (measured <= 0) return 0;
  const source = event.sourceInstanceId;
  return measured + (event.fromAttack && source !== null ? excessDamageBonus(ctx.state, ctx.deps, source) : 0);
}

/**
 * The damage event carrying its target as it is about to take the damage (`TargetSnapshot`): read by the damage's
 * response window, after a replacement on the defeat it causes may have turned the target to another face. Unchanged
 * for damage that is not dealt (0 as it would be dealt, or a target that has left play).
 */
export function asDamaged(ctx: Ctx, event: DamageEvent): DamageEvent {
  const { state } = ctx;
  // Damage an interrupt prevented in full was still dealt (`dealt`), and its "after X is dealt damage" responses read
  // the target as it was dealt to; damage of 0 as it would be dealt (`amount` 0, no `dealt`) is not.
  const dealt = event.dealt ?? event.amount;
  if (dealt <= 0 || event.targetAsDamaged || !cardsInPlay(state).includes(event.targetInstanceId)) return event;
  const name = currentName(state, event.targetInstanceId);
  const statuses = getInstance(state, event.targetInstanceId)?.statuses;
  const was = defeatedSnapshotOf(ctx, event.targetInstanceId);
  return {
    ...event,
    targetAsDamaged: {
      instanceId: event.targetInstanceId,
      ...(name !== undefined ? { name } : {}),
      titles: titlesNaming(state, event.targetInstanceId),
      ...(statuses !== undefined ? { statuses: { ...statuses } } : {}),
      ...(was !== undefined ? { was } : {}),
    },
  };
}

/**
 * The damage event carrying the stat its attack was made with (`dealDamage.usedStat`, docs/phase7-wave10.md §3.17),
 * as it is applied: a player's attack stamped it already, and damage of an enemy's attack is stamped here, while the
 * attack it belongs to is still on the stack to be read (`damageUsedStat`). Unchanged for any other damage.
 */
export function withUsedStat(state: GameState, event: DamageEvent): DamageEvent {
  if (event.usedStat !== undefined) return event;
  const usedStat = damageUsedStat(state, event);
  return usedStat === null ? event : { ...event, usedStat };
}

/**
 * An attack's damage to the character it attacks hands its target snapshot to the attack's own event
 * (`attack.targetAsDamaged`), so "after [character] attacks and damages a confused enemy" reads the enemy as the
 * attack damaged it. Called with the damage event `asDamaged` stamped, before the damage is applied. An attack deals
 * its target one instance of damage; were one to deal several, the first is kept.
 */
export function stampAttackTarget(ctx: Ctx, event: DamageEvent): void {
  const snapshot = event.targetAsDamaged;
  if (snapshot === undefined || !event.fromAttack || event.notAttacked === true || !event.parentFrameId) return;
  updateFrame(ctx, event.parentFrameId, (frame) =>
    frame.kind === "event" &&
    frame.event.kind === "attack" &&
    frame.event.targetInstanceId === event.targetInstanceId &&
    frame.event.targetAsDamaged === undefined
      ? { ...frame, event: { ...frame.event, targetAsDamaged: snapshot } }
      : frame,
  );
}

/** RRG "Tough": a tough status prevents all damage and is discarded instead. */
/** `sweep` false: a `damageGroup` applies several at once and sweeps for defeats itself afterwards. */
export function applyDamage(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "dealDamage" }>,
  frameId: FrameId,
  sweep = true,
): void {
  // Piercing comes first, before the attack deals its damage and whatever then keeps that damage from being taken
  // (`pierceForDamage`): done already when the damage had an interrupt window (`pierceBeforeInterrupts`), else here.
  // An attack that deals no damage (amount 0: a defense that covered it all) discards nothing, RRG 1.8 p. 32.
  // Each pierced tough card is announced (docs/phase7-wave6.md §3.5); their shared window opens once the damage and any
  // defeat it starts have resolved, since those are pushed above it.
  announceStatusDiscarded(
    ctx,
    event.toughPierced !== undefined ? piercedBeforeInterrupts(event) : pierceForDamage(ctx, event),
  );
  // RRG 1.8 "In Play and Out of Play" (p. 23): abilities "only interact with … cards that are in play". Damage waiting
  // on the stack for a card that has since left play (an ally's consequential damage after Speed Demon's attack
  // defeated it, docs/phase7-wave4.md §4 Q20) is not dealt, rather than left on the discarded card.
  const inPlay = cardsInPlay(ctx.state).includes(event.targetInstanceId);
  // The excess of the damage as dealt (`excessAsDealtOf`), measured before anything below keeps the target from
  // taking it, an interrupt that prevented all of it included (`amount` 0, `dealt` positive).
  const hitPoints = inPlay ? characterProfile(ctx.state, event.targetInstanceId, ctx.deps)?.maxHp : undefined;
  const damageBefore = getInstance(ctx.state, event.targetInstanceId)?.damage ?? 0;
  const excessAsDealt = excessAsDealtOf(ctx, event, damageBefore, hitPoints);
  if (excessAsDealt > 0) {
    addFrameVars(ctx, frameId, { [EXCESS_AS_DEALT_RESULT]: excessAsDealt });
    addFrameVars(ctx, event.parentFrameId, { [EXCESS_AS_DEALT_RESULT]: excessAsDealt });
  }
  // The whole attack's damage dealt, its overkill spill included (`ATTACK_DAMAGE_RESULT`, RRG 1.8 "Overkill", p. 31):
  // recorded before anything below keeps the target from taking it, since a change to the damage taken does not change
  // the damage dealt (RRG 1.8 "Damage", p. 14; a tough status card prevents it, "Tough", p. 44, ruling January 17, 2026
  // (3)). Damage of 0 as it would be dealt (a defense that covered the attack) was never dealt.
  const dealt = event.dealt ?? event.amount;
  if (inPlay && dealt > 0 && event.notAttacked !== true) {
    addFrameVars(ctx, event.parentFrameId ?? event.spilledFromFrameId, { [ATTACK_DAMAGE_RESULT]: dealt });
  }
  if (event.amount <= 0) return;
  if (!inPlay) return;
  const source = event.sourceInstanceId;
  // The attacker's own keyword, or one granted to this attack alone and stamped on the event (`attackKeywordsOf`).
  // It does not apply to attack damage dealt to a character the attack is not against (`notAttacked`, §3.36, §4.1 Q18).
  const attackKeyword = (name: "overkill"): boolean =>
    event.fromAttack &&
    event.notAttacked !== true &&
    (event[name] === true || (source !== null && hasKeyword(ctx.state, source, name, ctx.deps))) &&
    !attackLost(ctx, event, name);

  // RRG "Cannot": "cannot take damage" beats everything, including tough (which then isn't used). RRG 1.8 "Tough"
  // (p. 44) replaces damage the character "would take", and one that cannot take it would take none, so the status
  // card stays and nothing is excess (docs/phase7-wave7.md §3.30). Piercing (above) still discarded its tough cards:
  // the damage is dealt though not taken (ruling July 11, 2025).
  if (damageCannotBeTaken(ctx, event)) {
    emit(ctx, {
      type: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: event.amount,
      reason: "cannotTakeDamage",
    });
    return;
  }
  // "Prevent all damage from that attack" (`modifyAttack.preventAllDamage`, set at attack initiation): the flag lives
  // on the attack's own event frame, so it reaches whatever damage that attack eventually deals, whoever defends.
  // RRG 1.8 "Prevent" (p. 35): the damage is dealt but not taken, so nothing below runs: no tough card is used, the
  // attack records no `damage`/`damaged` result, and there is no excess damage (`excessDamageOf`, RRG 1.8 p. 31).
  // Dealt, so a piercing attack has already discarded the tough cards above (ruling January 17, 2026 (3) #1).
  // "Prevent all damage to Ebony Maw" (`RuleSpec preventAllDamage`, docs/phase7-wave4.md §3.20): dealt and prevented,
  // by that card, which "After Abjuration prevents …" hears.
  // A rule scoped to consequential damage ("prevent all consequential damage each ally would take from attacking",
  // Group Assault; docs/phase7-wave6.md §3.31) reaches only an ally's consequential damage.
  const consequential = consequentialDamageOf(ctx, event, frameId);
  // Unpreventable damage (docs/phase7-wave11-hero-packs.md §H3.3, the MC62 insert: "cannot be reduced or prevented")
  // passes every prevention and reduction below, and every tough status card, which stays; increases still apply.
  // "Cannot take damage" (above) and the caps below are "cannot"s (RRG 1.8 "Cannot", p. 13, absolute; capped damage is
  // neither taken nor prevented, wave 6 §4.1 Q9), so they still hold (`resolve/unpreventable.ts`).
  const unpreventable = event.unpreventable === true;
  const preventer = unpreventable
    ? null
    : damagePreventerOf(ctx.state, ctx.deps, event.targetInstanceId, consequential);
  if (preventer !== null) {
    emit(ctx, {
      type: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: event.amount,
      reason: "effect",
    });
    announceDamagePrevented(ctx, {
      kind: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: event.amount,
      preventerInstanceId: preventer,
      fromAttack: event.fromAttack,
      sourceInstanceId: source,
    });
    return;
  }
  if (event.fromAttack && !unpreventable && preventedByAttackFlag(ctx, event)) {
    emit(ctx, {
      type: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: event.amount,
      reason: "effect",
    });
    // "Deal that much damage to the attacking character" (`modifyAttack.bind`, docs/phase7-wave9.md §3.4).
    recordAttackDamagePrevented(ctx, event);
    return;
  }
  const target = getInstance(ctx.state, event.targetInstanceId);
  if (!target) return;
  // Constant reductions and caps on the damage taken ("Reduce the amount of damage Nebula takes from each attack by 1",
  // "cannot take more than 5 damage from a single attack"): constants come before a tough status, so one that brings it
  // to 0 keeps the tough card (RRG 1.8 FAQ p. 58; docs/phase7-wave3.md §3.15).
  // Already applied as the damage reached its "would take" interrupts (`damageConstantsBeforeWouldTake`): only the
  // per-attack cap is read again (the sustained and per-phase ones are below), over what an interrupt changed since.
  // The constants are frozen at step 3 (FFG ruling June 6, 2024, Ruling 205); only the caps are re-read at take time.
  // Slothful Endurance floor (RRG v1.8 "Cannot" p.11 + "Prevent" p.35): any positive damage taken from an attack is
  // raised to current DEF, also after partial prevention ("cannot" beats the prevent interrupt); damage defended to 0
  // (Attack step 4 p.8, General FAQ p.57) or fully prevented / tough (Prevent p.35, Tough p.44) is not taken and is not
  // raised. Constant-before-interrupt ordering per ruling #205 (Jun 2024) is for caps; a floor can't be undercut.
  // Derived from RRG, no FFG ruling on damage floors.
  // Re-read here with the cap, before it, over what a "prevent N of that damage" interrupt left (`minDamageTakenPerAttack`).
  const reapplyCap = (amount: number): number => {
    const floor =
      amount > 0 ? perAttackDamageFloor(ctx.state, ctx.deps, event.targetInstanceId, event.fromAttack) : null;
    const floored = floor === null ? amount : Math.max(amount, floor);
    const cap = perAttackDamageCap(ctx.state, ctx.deps, event.targetInstanceId, event.fromAttack);
    return cap === null ? floored : Math.min(floored, cap);
  };
  const breakdown = event.constantsApplied
    ? { taken: reapplyCap(event.amount), beforeDoubling: event.amount, doubledBy: [] }
    : damageTakenBreakdown(
        ctx.state,
        ctx.deps,
        event.targetInstanceId,
        event.amount,
        event.fromAttack,
        consequential,
        damageSourceInfo(ctx, event),
        unpreventable,
      );
  const uncapped = breakdown.taken;
  // "Double the amount of damage this minion takes from …" (§3.68), logged before any cap trims it.
  if (breakdown.doubledBy.length > 0) {
    emit(ctx, {
      type: "damageDoubled",
      targetInstanceId: event.targetInstanceId,
      from: breakdown.beforeDoubling,
      to: breakdown.beforeDoubling * 2 ** breakdown.doubledBy.length,
      doubledBy: breakdown.doubledBy,
    });
  }
  if (uncapped <= 0) {
    emit(ctx, {
      type: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: event.amount,
      reason: "reduced",
    });
    return;
  }
  // "Magneto cannot have more than N sustained damage" (`maxSustainedDamage`, docs/phase7-wave6.md §3.3), "Nimrod
  // cannot take more than 3 damage each phase" (§3.4): what is above the cap is dealt but neither taken nor prevented
  // (§4.1 Q9), so it is logged as `damageCapped`, never as a prevention, and a tough status card only replaces the
  // damage that would still be taken (none when at the cap).
  const allowance = damageTakenAllowance(ctx.state, ctx.deps, event.targetInstanceId);
  const taken = allowance === null ? uncapped : Math.min(uncapped, allowance);
  if (taken < uncapped) {
    emit(ctx, { type: "damageCapped", targetInstanceId: event.targetInstanceId, amount: uncapped - taken });
  }
  // "This damage ignores tough status cards" (Lightning Strike, errata RRG 1.8 p. 65): the damage is taken and the
  // status card stays. Piercing is the keyword the RRG defines as discarding it, so "ignores" does not (§3.13).
  if (taken > 0 && target.statuses.tough > 0 && event.ignoreTough !== true && !unpreventable) {
    emit(ctx, {
      type: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: taken,
      reason: "tough",
      ...(event.fromAttack && source ? { attackSourceInstanceId: source } : {}),
    });
    // One tough card is used up (RRG 1.8 "Tough", p. 44), and announced (docs/phase7-wave6.md §3.5).
    const used = discardStatusCards(ctx, event.targetInstanceId, "tough", "preventedDamage", target.statuses.tough - 1);
    announceStatusDiscarded(ctx, used);
    return;
  }
  if (uncapped < event.amount) {
    emit(ctx, {
      type: "damagePrevented",
      targetInstanceId: event.targetInstanceId,
      amount: event.amount - uncapped,
      reason: "reduced",
    });
  }
  // "Prevent 3 damage from this attack" (`modifyAttack.preventDamage`, Brazen Defense; docs/phase7-wave6.md §3.81):
  // a budget on the attack's own event frame, spent here on the damage it would still have the attacked character
  // take. RRG 1.8 "Damage" (p. 14) puts tough status cards (step 2) before abilities that trigger "when [character]
  // would take damage" (step 3), and FAQ p. 58 gives constants priority over status cards and status cards priority
  // over triggered abilities, so this comes after constant reductions, the sustained-damage cap and tough (a tough card
  // that absorbed the damage returned above with the budget unspent). Prevented damage is dealt but not taken (RRG 1.8
  // "Prevent", p. 35): it yields no `damage` result and no excess. An overkill spill carries no `parentFrameId`, so the
  // budget never reaches it.
  const prevented = event.fromAttack && !unpreventable ? spendAttackPreventBudget(ctx, event, taken) : 0;
  const landed = taken - prevented;
  const maxHp = characterProfile(ctx.state, event.targetInstanceId, ctx.deps)?.maxHp;
  // Excess damage is measured on the damage taken, after the sustained-damage cap too, so capped damage yields no excess
  // and no overkill spill (RRG 1.8 "Overkill", p. 31, superseding ruling Jan 26, 2026 (3) and the "seen as dealt" half
  // of docs/phase7-wave6.md §4.1 Q9; `excessDamageOf`).
  if (landed <= 0) return;
  const excessDealt = excessDamageOf(ctx, event, target.damage, landed, maxHp);
  recordDamageTaken(ctx, event, frameId, landed);
  if (excessDealt > 0) {
    addFrameVars(ctx, frameId, { excessDealt });
    addFrameVars(ctx, event.parentFrameId, { excessDealt });
    placeExcessDamageAsThreat(ctx, event, excessDealt);
  }
  if (!sweep) return;

  // Overkill spills the same excess every "excess damage dealt" ability counts (RRG 1.8 "Overkill", p. 31).
  const overkill =
    event.fromAttack && event.notAttacked !== true && (event.overkill === true || attackKeyword("overkill"));
  const excess = overkill ? excessDealt : 0;
  const recipient =
    excess > 0
      ? (overkillRecipient(ctx.state, event.targetInstanceId) ?? playerAttackOverkillRecipient(ctx.state, event))
      : null;
  const villainBefore = villainOf(ctx.state, event.targetInstanceId);

  checkDefeats(ctx, {
    targetId: event.targetInstanceId,
    parentFrameId: event.parentFrameId ?? null,
    fromAttack: event.fromAttack,
    overkill: recipient
      ? {
          amount: excess,
          toInstanceId: recipient,
          sourceInstanceId: source,
          // The spill is damage from this attack, so it keeps the attack's card and ranged (docs/phase7-wave7.md §3.30).
          ...(event.viaInstanceId ? { viaInstanceId: event.viaInstanceId } : {}),
          // Not when the attacker's attacks lose ranged (§S7 E19); a loss against the spill's own recipient is read
          // where that damage is dealt.
          ...((event.ranged === true || (source !== null && hasKeyword(ctx.state, source, "ranged", ctx.deps))) &&
          !lostAttackKeywords(ctx.state, ctx.deps, null, source).includes("ranged")
            ? { ranged: true as const }
            : {}),
          // …and the stat it was made with: overkill damage of an attack that used ATK triggers "uses their ATK to
          // attack and damage" on the character it spills to (rulings January 11, 2026 (1) and (2); wave 10 §3.17).
          ...(damageUsedStat(ctx.state, event) === "atk" ? { usedStat: "atk" as const } : {}),
        }
      : undefined,
    defeatedByPlayerId: sourcePlayerOf(ctx.state, event),
    sourceInstanceId: source,
    reportFrameId: frameId,
    // An overkill spill's defeat is told to its attack (`spillDefeatedKey`), so "attacks and defeats" answers it too.
    ...(!event.parentFrameId && event.spilledFromFrameId ? { spilledFromFrameId: event.spilledFromFrameId } : {}),
    ...(excessDealt > 0 ? { excessDamage: excessDealt } : {}),
    ...(event.consequential === true ? { consequential: true } : {}),
  });

  // Allies and minions report their defeat when the defeat event applies; a villain stage falls now.
  const villainAfter = villainOf(ctx.state, event.targetInstanceId);
  if (
    villainBefore &&
    villainAfter &&
    (villainAfter.stageIndex !== villainBefore.stageIndex || villainAfter.defeated)
  ) {
    addFrameVars(ctx, event.parentFrameId, { defeated: 1 });
    addFrameVars(ctx, frameId, { defeated: 1 });
    if (!event.parentFrameId)
      addFrameVars(ctx, event.spilledFromFrameId, { [spillDefeatedKey(event.targetInstanceId)]: 1 });
  }
}

/** The damage `applyDamage` lets land: the dial or tokens move, the log says so, and the frames remember who took it. */
function recordDamageTaken(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "dealDamage" }>,
  frameId: FrameId,
  taken: number,
): void {
  // Counted toward "cannot take more than 3 damage each phase" only while such a rule applies (docs/phase7-wave6.md
  // §3.4): damage taken, so prevented, reduced and capped damage never reach here (§4.1 Q9).
  const tallied = phaseDamageAllowance(ctx.state, ctx.deps, event.targetInstanceId) !== null;
  updateInstance(ctx, event.targetInstanceId, (i) => ({
    ...i,
    damage: i.damage + taken,
    ...(tallied ? { damageTakenThisPhase: (i.damageTakenThisPhase ?? 0) + taken } : {}),
  }));
  emit(ctx, {
    type: "damageDealt",
    targetInstanceId: event.targetInstanceId,
    amount: taken,
    sourceInstanceId: event.sourceInstanceId,
    ...(event.noPlayer ? { noPlayer: true as const } : {}),
    ...(event.retaliate ? { retaliate: true as const } : {}),
    ...(event.unpreventable ? { unpreventable: true as const } : {}),
    ...(event.consequentialFrom ? { consequentialFrom: event.consequentialFrom } : {}),
  });
  addFrameVars(ctx, frameId, { amount: taken });
  // The character that took it, reported as `<bind>.damaged` ("exhaust each character damaged this way", Bombshell
  // 31031): only damage actually taken gets here, so a prevented instance names nobody (RRG 1.8 "Indirect Damage",
  // p. 24). A `damageGroup` member sets the same slot on its response frame instead (`resolve/damage-group.ts`).
  addFrameSlots(ctx, frameId, { damaged: [event.targetInstanceId] });
  // The attack's `damage`/`damaged` totals count the attacked character's damage ("after an enemy attack damages
  // you"), so damage redirected to another enemy (`notAttacked`, §3.36) reports only its per-character key, as a spill.
  if (event.notAttacked !== true) addFrameVars(ctx, event.parentFrameId, { damage: taken, damaged: 1 });
  // Per-character damage taken (docs/phase7-wave5.md §4.1 Q65): "if your identity takes any amount of damage from that
  // attack" when an indirect attack's damage was divided among several characters, or overkill spilled onto the
  // identity. Only damage actually taken lands here (prevented, reduced to 0 or absorbed by tough returned above).
  addFrameVars(ctx, event.parentFrameId ?? event.spilledFromFrameId, {
    [damageTakenKey(event.targetInstanceId)]: taken,
  });
  if (event.notAttacked !== true) addFrameSlots(ctx, event.parentFrameId, { damaged: [event.targetInstanceId] });
  // An overkill spill's character, so the attack's "attacks and damages" abilities answer it too
  // (`overkillSpillConditions`; ruling January 11, 2026 (2)).
  if (!event.parentFrameId && event.spilledFromFrameId) {
    addFrameSlots(ctx, event.spilledFromFrameId, { [OVERKILL_DAMAGED_SLOT]: [event.targetInstanceId] });
  }
}

/**
 * A constant "Excess damage dealt by [source] is placed as threat on [scheme]" (`RuleSpec excessDamageAsThreat`,
 * Radioactive Buildup 07022): one `placeThreat` event per scheme, sourced by the dealing card and reported to the
 * damage's parent (an attack's `threatPlaced` result), announced by an `excessDamageAsThreat` log entry.
 *
 * - **Measured as overkill measures it** (RRG 1.8 "Overkill", p. 31; `excessDamageOf`): damage taken beyond remaining
 *   hit points, so a tough, "cannot take damage" or prevented hit places no threat. This supersedes the reading of
 *   ruling Jan 26, 2026 (3) the engine followed before 2026-09-25 (excess measured as dealt, before tough).
 * - **Order:** it is pushed as the damage lands and before the defeat sweep, so it resolves after this damage's
 *   defeats (pushed later, on top) and before the damage event's own response window. The RRG gives a constant
 *   conversion no step of its own; the observable difference is only "when defeated" vs. "after threat is placed"
 *   ordering.
 * - **Open, flagged for the user:** whether the excess still spills with overkill. The engine applies both
 *   independently (they now count the same number); "placed as threat" could instead be read as the damage no longer
 *   existing to spill. No card in the pool gives Thunderball overkill.
 */
function placeExcessDamageAsThreat(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "dealDamage" }>,
  excessDealt: number,
): void {
  const source = event.sourceInstanceId;
  if (source === null) return;
  const frames: StackFrame[] = [];
  for (const schemeId of excessDamageThreatSchemes(ctx.state, ctx.deps, source)) {
    emit(ctx, {
      type: "excessDamageAsThreat",
      sourceInstanceId: source,
      targetInstanceId: event.targetInstanceId,
      schemeInstanceId: schemeId,
      amount: excessDealt,
    });
    frames.push(
      eventFrame(ctx, {
        kind: "placeThreat",
        schemeInstanceId: schemeId,
        amount: excessDealt,
        sourceInstanceId: source,
        parentFrameId: event.parentFrameId ?? null,
      }),
    );
  }
  pushFrames(ctx, frames);
}

/**
 * Where overkill carries the excess of a player's attack that defeated a friendly ally (an attack whose target an
 * effect changed, `retargetAttack` with `attack: "player"`; docs/phase7-wave7.md §3.66): RRG 1.8 "Overkill" (p. 31),
 * "If an ally is defeated by an attack with the overkill keyword, deal any damage on that ally beyond its hit points
 * to the identity of the player who controls the ally." The entry names only allies and minions, so an identity the
 * attack was moved onto spills nothing. Null unless this damage is that attack's own, to the ally it is against.
 */
function playerAttackOverkillRecipient(state: GameState, event: DamageEvent): InstanceId | null {
  const target = event.targetInstanceId;
  const parent = event.parentFrameId ? findFrame(state, event.parentFrameId) : undefined;
  if (parent?.kind !== "event" || parent.event.kind !== "attack" || parent.event.targetInstanceId !== target)
    return null;
  if (cardOf(state, target)?.type !== "ally") return null;
  const controller = controllerOf(state, target);
  return controller ? (getPlayer(state, controller)?.identity.instanceId ?? null) : null;
}

/**
 * RRG "Retaliate X": a forced response after the character is attacked; it must
 * still be in play once the attack resolves. RRG "Ranged": an attack with ranged
 * ignores retaliate entirely.
 */
function applyRetaliate(ctx: Ctx, event: Extract<TriggerEvent, { kind: "characterAttacked" }>): void {
  // Ranged printed on the attacker, or granted to this attack alone ("each of your [Arrow] attacks gain ranged").
  // …unless attacks lose ranged against the attacked character (`attacksLoseKeywords`, docs/phase7-wave10.md §3.18).
  if (
    (event.ranged === true || hasKeyword(ctx.state, event.attackerInstanceId, "ranged", ctx.deps)) &&
    !lostAttackKeywords(ctx.state, ctx.deps, event.targetInstanceId, event.attackerInstanceId).includes("ranged")
  ) {
    // Ranged is read here, as retaliate resolves, so an attack that gained it partway through (a boost card attaching
    // Red Skull's Luger, "Red Skull's attacks gain ... ranged") ignores retaliate too (RRG 1.8 "Ranged", p. 36;
    // FFG ruling 134, January 11, 2024: a boost card's attachment affects the attack it boosts; issue #623).
    const shown = cardsInPlay(ctx.state);
    const ignored = keywordTotal(ctx.state, event.targetInstanceId, "retaliate", ctx.deps);
    if (ignored > 0 && shown.includes(event.targetInstanceId) && shown.includes(event.attackerInstanceId)) {
      emit(ctx, {
        type: "retaliateIgnoredByRanged",
        attackerInstanceId: event.attackerInstanceId,
        targetInstanceId: event.targetInstanceId,
        amount: ignored,
      });
    }
    return;
  }
  const inPlay = cardsInPlay(ctx.state);
  if (!inPlay.includes(event.targetInstanceId) || !inPlay.includes(event.attackerInstanceId)) return;
  const amount = keywordTotal(ctx.state, event.targetInstanceId, "retaliate", ctx.deps);
  if (amount <= 0) return;
  // "Ignores the retaliate keyword while attacking a non-[AERIAL] character" (`characterIgnores` with `"retaliate"` and
  // `against`, docs/phase7-wave7.md §3.30; RRG 1.8 "Ignore", p. 23: the keyword is treated as not being in effect).
  // Read last, so it is announced only when this retaliate would otherwise have dealt its damage (wave 6 §4.1 Q6).
  if (characterIgnores(ctx.state, ctx.deps, event.attackerInstanceId, "retaliate", false, event.targetInstanceId)) {
    const ignored: KeywordIgnored = {
      kind: "keywordIgnored",
      characterInstanceId: event.attackerInstanceId,
      playerId: controllerOf(ctx.state, event.attackerInstanceId),
      ignored: "retaliate",
      cardInstanceId: event.targetInstanceId,
    };
    if (heard(ctx.state, ctx.deps, ignored)) pushEvent(ctx, ignored);
    return;
  }
  pushEvent(ctx, {
    kind: "dealDamage",
    targetInstanceId: event.attackerInstanceId,
    amount,
    sourceInstanceId: event.targetInstanceId,
    fromAttack: false,
    retaliate: true,
  });
}

/**
 * Remembers that `attackerId` attacked `targetId` this turn, under the title it is showing now (`GameState.
 * attackedThisTurn`; docs/phase7-wave2.md §11.3, §14). Every attack passes through the `characterAttacked` event,
 * player-made and enemy-made alike, so this is the one place it has to be written. Outside a player's turn there is
 * no "this turn" to record into. The list is a set in attack order, so the same attacker attacking twice under one
 * title is recorded once and a replay produces the same array.
 */
function recordAttackThisTurn(ctx: Ctx, attackerId: InstanceId, targetId: InstanceId): void {
  if (!turnInProgress(ctx.state)) return;
  // Every attack, repeats included ("the first attack this turn", docs/phase7-wave5.md §3.12).
  ctx.state = {
    ...ctx.state,
    attacksThisTurn: [
      ...(ctx.state.attacksThisTurn ?? []),
      { attackerInstanceId: attackerId, targetInstanceId: targetId },
    ],
  };
  const attackerTitle = titleShowing(ctx.state, attackerId) ?? "";
  const already = ctx.state.attackedThisTurn[targetId] ?? [];
  if (already.some((r) => r.attackerInstanceId === attackerId && r.attackerTitle === attackerTitle)) return;
  const record = { attackerInstanceId: attackerId, attackerTitle };
  ctx.state = { ...ctx.state, attackedThisTurn: { ...ctx.state.attackedThisTurn, [targetId]: [...already, record] } };
}

/**
 * Remembers that `attackerId` attacked `targetId` this phase, with the attacker's categories and traits as they are now
 * (`GameState.attacksThisPhase`, which says why). A set: the same attacker attacking the same target again as the same
 * thing changes nothing, and a replay builds the same array.
 */
function recordAttackThisPhase(ctx: Ctx, attackerId: InstanceId, targetId: InstanceId): void {
  const record: AttackThisPhase = {
    attackerInstanceId: attackerId,
    targetInstanceId: targetId,
    attackerCategories: categoriesOf(ctx.state, attackerId),
    attackerTraits: traitsOf(ctx.state, attackerId, ctx.deps),
  };
  const attacks = ctx.state.attacksThisPhase ?? [];
  const same = (a: AttackThisPhase) =>
    a.attackerInstanceId === record.attackerInstanceId &&
    a.targetInstanceId === record.targetInstanceId &&
    a.attackerCategories.join() === record.attackerCategories.join() &&
    a.attackerTraits.join() === record.attackerTraits.join();
  if (attacks.some(same)) return;
  ctx.state = { ...ctx.state, attacksThisPhase: [...attacks, record] };
}

/**
 * Remembers that `characterId` attacked or thwarted this phase (`GameState.characterActsThisPhase`, which says where
 * each is written and why; docs/phase7-wave7.md §3.36). In any phase, unlike `attacksThisTurn`: "this phase" has a
 * villain phase too. A set, so a second attack by the same character changes nothing and a replay builds the same
 * array.
 */
function recordActThisPhase(ctx: Ctx, characterId: InstanceId, did: "attack" | "thwart"): void {
  const acts = ctx.state.characterActsThisPhase ?? [];
  if (acts.some((act) => act.characterInstanceId === characterId && act.did === did)) return;
  ctx.state = { ...ctx.state, characterActsThisPhase: [...acts, { characterInstanceId: characterId, did }] };
}

/**
 * Why this player may not thwart `schemeId` at all right now, whether or not the thwart removes threat, or null: the
 * part of `threatRemovalBlocked` that is about thwarting rather than about removing threat.
 *
 * - RRG 1.8 "Patrol" (p. 32): a thwart, basic or a "(thwart)" ability, by a player a patrol minion is engaged with
 *   cannot be aimed at the main scheme; other removal ("remove 2 threat from the main scheme") still can
 *   (docs/phase7-wave3.md §3.5).
 * - "The engaged player cannot thwart side schemes" (`RuleSpec cannotThwart`, with or without `schemes`): the judge of
 *   a "(thwart)" target's validity, and the backstop for a thwart whose player became unable to thwart this scheme
 *   after it began.
 *
 * A crisis icon and a `threatCannotBeRemoved` rule are not read here: they stop threat being removed (RRG 1.8 "Crisis
 * Icon", p. 14: "threat cannot be removed from the main scheme by player cards"), so they stop a thwart only through
 * the removal it makes, and a thwart that removes none (`thwart.reducesThreatPlaced`, Emergency) is not stopped by them.
 */
export function thwartForbiddenOn(
  state: GameState,
  deps: EngineDeps,
  thwart: {
    readonly thwarterInstanceId: InstanceId | null;
    readonly playerId: PlayerId;
    readonly ignorePatrol?: boolean | undefined;
    readonly basic?: boolean | undefined;
  },
  schemeId: InstanceId,
): "patrol" | "rule" | null {
  if (
    thwart.ignorePatrol !== true &&
    isProtectedMainScheme(state, deps, schemeId) &&
    // RRG 1.8 "Patrol" (p. 32): "The engaged player cannot thwart the main scheme", a constant on a minion in that
    // player's play area, so with a main scheme per player it is their own (MC60 p. 13; docs/phase7-wave11-scenarios.md
    // §S3.1): they may still thwart another player's.
    (mainSchemePlayAreaOf(state, schemeId) ?? thwart.playerId) === thwart.playerId &&
    patrolledBy(state, deps, thwart.playerId) &&
    !characterIgnores(state, deps, thwart.thwarterInstanceId, "patrol", thwart.basic === true)
  )
    return "patrol";
  return cannotThwart(state, deps, thwart.playerId, schemeId, thwart.thwarterInstanceId) ? "rule" : null;
}

/** Why threat cannot be removed from this scheme right now, or null. Shared by removal and `moveThreat`. */
export function threatRemovalBlocked(
  state: GameState,
  deps: EngineDeps,
  schemeId: InstanceId,
  sourceInstanceId: InstanceId | null,
  byThwart = false,
  ignoreCrisis = false,
  thwartingPlayerId: PlayerId | null = null,
  /** The thwart's own character, for a removal made by a thwart (`characterIgnores`, docs/phase7-wave4.md §3.24). */
  thwarterInstanceId: InstanceId | null = null,
  /** "…, ignoring the patrol keyword" on the thwart itself (docs/phase7-wave4.md §3.32). */
  ignorePatrol = false,
  /** The removal is a basic thwart's (`characterIgnores.basicOnly`, docs/phase7-wave5.md §3.22). */
  basicThwart = false,
  /**
   * The player removing the threat (`TriggerEvent removeThreat.playerId`): the player using the ability, an encounter
   * card's own action included. Null when unknown or when no player removes it (an encounter card's forced ability).
   */
  removingPlayerId: PlayerId | null = null,
  /** No player removes it although a player controls its source (`removeThreat.noPlayer`): no player-scoped rule applies. */
  noPlayer = false,
): "crisis" | "patrol" | "rule" | null {
  // Threat on a card that is not a scheme is only tokens (docs/phase7-wave9.md §3.7 (a)): RRG 1.8 "Crisis Icon"
  // (p. 14) and "Patrol" (p. 32) speak of the main scheme, and a "threat cannot be removed" rule of schemes.
  if (!isScheme(state, schemeId)) return null;
  const acting = thwarterInstanceId ?? sourceInstanceId;
  // RRG 1.8 "Crisis Icon" (p. 14): "While at least one crisis icon is in play, threat cannot be removed from the main
  // scheme by player cards. … Abilities on encounter cards are not affected by the crisis icon." So a player using an
  // encounter card's own action is not stopped (owner decision Q66 = B, 2026-10-02, following the RRG). One effect may
  // step over that check ("ignoring any crisis icons in play"), but never over a `threatCannotBeRemoved` rule.
  // A player card nobody controls is still a player card: a campaign's player side scheme the scenario put into play
  // (docs/phase7-wave7.md §4.1 Q24; MC40 rulebook p. 3: "All rules that apply to player cards apply to player side
  // schemes"). Its other face, an environment, is an encounter card.
  // Control is read here, not the card's "you" (`uncontrolledYouOf`): an obligation speaks to the player holding it,
  // but it is an encounter card, so its abilities are not affected by the crisis icon whoever uses them.
  const source = sourceInstanceId === null ? undefined : cardOf(state, sourceInstanceId);
  const byPlayer =
    sourceInstanceId === null ||
    controllerOf(state, sourceInstanceId) !== null ||
    (source !== undefined && isPlayerCardType(source) && cardBackOf(source) === "player");
  // With separate game areas, only the icons in the scheme's own area count (docs/phase7-wave2.md §3.1).
  if (
    !ignoreCrisis &&
    isProtectedMainScheme(state, deps, schemeId) &&
    byPlayer &&
    iconsInPlay(state, deps, "crisis", areaOfCard(state, schemeId)) > 0 &&
    !characterIgnores(state, deps, acting, "crisis", basicThwart)
  )
    return "crisis";
  if (byThwart && thwartingPlayerId) {
    const forbidden = thwartForbiddenOn(
      state,
      deps,
      { thwarterInstanceId, playerId: thwartingPlayerId, ignorePatrol, basic: basicThwart },
      schemeId,
    );
    if (forbidden) return forbidden;
  }
  // The removing player, for a `threatCannotBeRemoved` rule scoped with `player` (docs/phase7-wave3.md §3.26): the
  // thwart's player when this is a thwart, else the player using the ability (an encounter card's action included:
  // a rule on what a player may do binds that player whichever card they use), else the removing card's controller — the same reading `defeatingPlayerOf` (below) uses for
  // "the player who defeated this scheme".
  const removerId =
    thwartingPlayerId ?? removingPlayerId ?? (noPlayer ? null : sourcePlayerOf(state, { sourceInstanceId }));
  // The removing character, for a rule scoped with `exceptBy` (docs/phase7-wave7.md §3.51): the thwart's character
  // (the identity for a "(thwart)"-labeled ability, RRG 1.8 "Labeled Ability", p. 26), else the character the removing
  // card acts for (RRG 1.8 "You, Your", p. 49); none for a removal no player makes.
  const characterId =
    thwarterInstanceId ?? (noPlayer || sourceInstanceId === null ? null : actingCharacterOf(state, sourceInstanceId));
  // The removing card, for a rule scoped with `exceptFromSource` (docs/phase7-wave11.md §3.5): for a thwart, only its
  // thwarting character (a "(thwart)"-labeled ability is "a thwart made by that player's identity", RRG 1.8 "Labeled
  // Ability", p. 26, whichever card the label is on), else the card whose effect removes the threat; none for a
  // removal no player makes.
  const removing = noPlayer ? null : byThwart ? thwarterInstanceId : sourceInstanceId;
  const removingCards = removing === null ? [] : [removing];
  return threatCannotBeRemoved(state, deps, schemeId, byThwart, removerId, characterId, removingCards) ? "rule" : null;
}

/**
 * Why this thwart cannot remove threat from `schemeId` right now (a crisis icon, an engaged patrol minion, a
 * `cannotThwart` or `threatCannotBeRemoved` rule), or null: the arguments `applyRemoveThreat` passes for the removal a
 * thwart makes. A scheme a player cannot thwart is not thwarted at all (RRG 1.8 "Patrol", p. 32: "that player cannot
 * … thwart the main scheme"; "Target", p. 43), so no `thwart` event is raised for it and nothing answers "after you
 * thwart" (owner decision, 2026-10-03: a zero-amount thwart is never raised for a blocked scheme).
 */
export function thwartBlockedOn(
  state: GameState,
  deps: EngineDeps,
  thwart: Pick<
    Extract<TriggerEvent, { kind: "thwart" }>,
    "thwarterInstanceId" | "playerId" | "ignoreCrisis" | "ignorePatrol" | "basic"
  >,
  schemeId: InstanceId,
): "crisis" | "patrol" | "rule" | null {
  return threatRemovalBlocked(
    state,
    deps,
    schemeId,
    thwart.thwarterInstanceId,
    true,
    thwart.ignoreCrisis === true,
    thwart.playerId,
    thwart.thwarterInstanceId,
    thwart.ignorePatrol === true,
    thwart.basic === true,
    thwart.playerId,
  );
}

function applyPlaceThreat(ctx: Ctx, event: Extract<TriggerEvent, { kind: "placeThreat" }>, frameId: FrameId): void {
  // The last of step one's placements checks every main scheme, whatever its own amount (docs/phase7-wave5.md §4.1 Q71).
  const closing = event.completionCheck === "closing";
  if (event.amount <= 0 || !getInstance(ctx.state, event.schemeInstanceId)) {
    if (closing) checkMainSchemeCompletion(ctx);
    return;
  }
  updateInstance(ctx, event.schemeInstanceId, (i) => ({ ...i, threat: i.threat + event.amount }));
  emit(ctx, {
    type: "threatPlaced",
    schemeInstanceId: event.schemeInstanceId,
    ...(event.movedFromSchemeId ? { movedFromSchemeId: event.movedFromSchemeId } : {}),
    amount: event.amount,
    sourceInstanceId: event.sourceInstanceId,
    ...(event.entering ? { entering: true as const } : {}),
  });
  addFrameVars(ctx, frameId, { amount: event.amount });
  addFrameVars(ctx, event.parentFrameId, { threatPlaced: event.amount });
  if (event.completionCheck === "deferred") return;
  if (closing || mainSchemeStateOf(ctx.state, event.schemeInstanceId)) checkMainSchemeCompletion(ctx);
}

/**
 * Who "the player who defeated this scheme" is: the player whose thwart this removal belongs to, else the player who
 * removed the threat (`removeThreat.playerId`: the player using the ability, a scheme's own Hero Action included), else
 * the controller of whatever removed it (an ally's or an event's own effect). Null for a removal no player made (an
 * encounter card's effect, or a player card's `noPlayer` removal).
 */
function defeatingPlayerOf(state: GameState, event: Extract<TriggerEvent, { kind: "removeThreat" }>): PlayerId | null {
  const parent = event.parentFrameId ? findFrame(state, event.parentFrameId) : undefined;
  if (parent?.kind === "event" && parent.event.kind === "thwart") return parent.event.playerId;
  if (event.playerId) return event.playerId;
  return sourcePlayerOf(state, event);
}

/** The thwart a threat removal belongs to (its parent event frame's), or null for a removal that is no thwart's. */
function thwartOfRemoval(
  state: GameState,
  event: Extract<TriggerEvent, { kind: "removeThreat" }>,
): Extract<TriggerEvent, { kind: "thwart" }> | null {
  const parent = event.parentFrameId ? findFrame(state, event.parentFrameId) : undefined;
  return parent?.kind === "event" && parent.event.kind === "thwart" ? parent.event : null;
}

/**
 * Why this pending removal would remove nothing as it applies (a crisis icon, a patrol minion, a `threatCannotBeRemoved`
 * or `cannotThwart` rule), or null: the check `applyRemoveThreat` makes, readable before it applies, so an interrupt to
 * the removal of a scheme's last threat (`EventPattern.removesLastThreat`) does not hear a removal that will be stopped.
 */
export function removalBlockedOf(
  state: GameState,
  deps: EngineDeps,
  event: Extract<TriggerEvent, { kind: "removeThreat" }>,
): "crisis" | "patrol" | "rule" | null {
  // "Threat cannot be removed from attached scheme by thwarting" (Held Hostage) looks at the thwart this removal belongs to.
  const thwart = thwartOfRemoval(state, event);
  return threatRemovalBlocked(
    state,
    deps,
    event.schemeInstanceId,
    event.sourceInstanceId,
    thwart !== null,
    event.ignoreCrisis === true,
    thwart?.playerId ?? null,
    thwart?.thwarterInstanceId ?? null,
    thwart?.ignorePatrol === true,
    thwart?.basic === true,
    event.playerId ?? null,
    event.noPlayer === true,
  );
}

function applyRemoveThreat(ctx: Ctx, event: Extract<TriggerEvent, { kind: "removeThreat" }>, frameId: FrameId): void {
  const scheme = getInstance(ctx.state, event.schemeInstanceId);
  if (!scheme) return;
  const thwart = thwartOfRemoval(ctx.state, event);
  const blocked = removalBlockedOf(ctx.state, ctx.deps, event);
  if (blocked) {
    emit(ctx, { type: "threatRemovalBlocked", schemeInstanceId: event.schemeInstanceId, reason: blocked });
    return;
  }
  const removed = Math.min(event.amount, scheme.threat);
  if (removed <= 0) return;
  // What this removal attempted beyond the threat that was there: 0 when it took exactly the last threat. A defeat
  // reports it (`schemeDefeated.excessThreat`) for "exactly defeat" (MC60 p. 4: "defeated by a thwart that did not
  // attempt to remove more threat than was necessary"; docs/phase7-wave11.md §3.7). Each removal instruction is its own
  // attempt (engine reading, §3.7), so a second "Remove 1 threat" of the same thwart is measured on its own.
  const excessThreat = Math.max(0, event.amount - scheme.threat);
  // The crisis icons and patrol minions this thwart got past (docs/phase7-wave6.md §3.8), read before the removal
  // changes anything: a removal that was stopped anyway, or removed nothing, ignored nothing (§4.1 Q6).
  if (thwart && event.parentFrameId) {
    const ignoreCrisis = event.ignoreCrisis === true;
    const ignored = thwartBlockersIgnored(ctx.state, ctx.deps, {
      thwart,
      schemeInstanceId: event.schemeInstanceId,
      ignoreCrisis,
    });
    recordKeywordsIgnored(ctx, event.parentFrameId, ignored);
  }
  updateInstance(ctx, event.schemeInstanceId, (i) => ({ ...i, threat: i.threat - removed }));
  emit(ctx, {
    type: "threatRemoved",
    schemeInstanceId: event.schemeInstanceId,
    amount: removed,
    sourceInstanceId: event.sourceInstanceId,
    ...(event.noPlayer ? { noPlayer: true as const } : {}),
  });
  // `byThwart`: this removal is a thwart's ("After your hero thwarts and removes all threat", Turn the Tide 15015),
  // not a plain "remove threat" effect of a card or an identity (RRG 1.8 "Thwart", p. 44).
  addFrameVars(ctx, frameId, { amount: removed, ...(thwart ? { byThwart: 1 } : {}) });
  const after = mustInstance(ctx.state, event.schemeInstanceId);
  // A thwart's frame also reports `amount`, the key a plain removal reports, so a `bind` on a "(thwart)" ability's
  // `removeThreat` reads `<bind>.amount` whether or not the label made it a thwart. `removedLastThreat`: this removal
  // took the scheme from some threat to none, kept on the parent frame (a thwart's, an activation's) so "If this
  // removes the last threat …" (Clear the Area 04049) reads `<bind>.removedLastThreat` after the removal's own
  // responses have run, even one that put threat back (The Search for Spiral; ruling October 10, 2025). A plain
  // `removeThreat` has no parent frame: its own bind reads the same fact as `<bind>.lastThreatRemoved` (below).
  addFrameVars(ctx, event.parentFrameId, {
    threatRemoved: removed,
    ...(thwart ? { amount: removed } : {}),
    ...(removed > 0 && after.threat === 0 ? { removedLastThreat: 1 } : {}),
  });
  // "After the last threat is removed from this scheme" (docs/phase7-wave7.md §3.34): this removal took the scheme, main
  // or side, from some threat to none. A result of the removal itself, so `requireResults: { lastThreatRemoved: 1 }`
  // answers it once, whether or not the scheme is defeated for it.
  if (after.threat === 0) addFrameVars(ctx, frameId, { lastThreatRemoved: 1 });
  const card = cardOf(ctx.state, event.schemeInstanceId);
  const isSideScheme = card?.type === "side_scheme" || card?.type === "player_side_scheme";
  // RRG 1.8 "Permanent" (p. 32): "A card with the permanent keyword cannot be defeated, leave play, or have any part of
  // its text box blanked, except by card abilities in the same set". Reaching no threat is the game's rule (RRG 1.8
  // "Defeat", p. 15), not a card ability, so it has no source card whatever removed the threat (docs/phase7-wave5.md
  // §4.1 Q46) and a permanent side scheme is not defeated by it: nothing is announced, no When Defeated resolves,
  // nothing answers "after you defeat a side scheme", and the scheme stays in play with no threat (owner ruling
  // 2026-10-05, docs/phase7-wave7.md §4.1). `lastThreatRemoved` above is how its own text answers. A non-permanent
  // scheme whose text says the same of itself carries a `notDefeatedWithoutThreat` rule.
  const defeatedAtNoThreat =
    isSideScheme &&
    after.threat === 0 &&
    !permanentStopsLeaving(ctx.state, ctx.deps, event.schemeInstanceId, undefined) &&
    !notDefeatedWithoutThreat(ctx.state, ctx.deps, event.schemeInstanceId);
  if (defeatedAtNoThreat) {
    emit(ctx, { type: "schemeDefeated", instanceId: event.schemeInstanceId, cardId: after.cardId });
    // "When the defeat is initiated" interrupts (Chance Encounter, "When attached side scheme is defeated") answer
    // while the scheme and its attachments are still in play; the scheme's When Defeated and its leaving play are the
    // event's apply step (`applySchemeDefeated`), and "after … is defeated" responds after both (docs/phase7-wave4.md
    // §3.37).
    // "When Defeated: … the player who defeated this scheme" (Crossbones' Assault): the defeat event is handed to the
    // When Defeated abilities too — a minion's already got its `characterDefeated` event — so `defeatingPlayer`
    // resolves inside them. No Core or wave 1 When Defeated script reads an event-scoped ref, so nothing changes.
    const defeated: TriggerEvent = {
      kind: "schemeDefeated",
      instanceId: event.schemeInstanceId,
      defeatedByPlayerId: defeatingPlayerOf(ctx.state, event),
      // What removed the last threat. A thwart's own removal is already sourced to the thwarting character
      // (`applyPlayerThwart`), so this needs no thwart special case of its own, unlike the defeating *player* above.
      sourceInstanceId: event.sourceInstanceId,
      excessThreat,
      ...(thwart ? { byThwart: true as const } : {}),
      ...(thwart && event.parentFrameId ? { thwartFrameId: event.parentFrameId } : {}),
    };
    pushFrames(ctx, [eventFrame(ctx, defeated)]);
  } else if (
    isSideScheme &&
    after.threat === 0 &&
    !permanentStopsLeaving(ctx.state, ctx.deps, event.schemeInstanceId, undefined)
  ) {
    // Left in play at no threat by a rule that may end (docs/phase7-wave8.md §3.40): watched, so that it is defeated
    // the moment the rule stops covering it (`checkSchemeProtectionEnded`).
    const held = ctx.state.heldAtNoThreat ?? [];
    if (!held.includes(event.schemeInstanceId))
      ctx.state = { ...ctx.state, heldAtNoThreat: [...held, event.schemeInstanceId] };
  }
}

/**
 * A side scheme's defeat, after its interrupt window (docs/phase7-wave4.md §3.37): its "When Defeated" resolves first,
 * then it leaves play (so tucked cards it returns aren't discarded first). A scheme an interrupt already removed from
 * play has nothing left to do.
 */
function applySchemeDefeated(ctx: Ctx, event: Extract<TriggerEvent, { kind: "schemeDefeated" }>): void {
  const schemeId = event.instanceId;
  const scheme = getInstance(ctx.state, schemeId);
  if (!scheme || !cardsInPlay(ctx.state).includes(schemeId)) return;
  // "If that thwart defeats attached scheme" (docs/phase7-wave11-hero-packs.md H3.12): the thwart's `defeated` result,
  // read by an `atEndOfThwart` effect or the thwart's responses. Recorded here, past the defeat's interrupt window, so
  // a defeat an interrupt cancelled (or a scheme it removed first) is not one.
  // …and `exactlyDefeated` when that thwart attempted no more threat than the scheme had (MC60 p. 4; FFG ruling
  // August 3, 2026 (6) for the enemy half). Recorded on the thwart itself, so an ally's consequential damage, which the
  // thwart reports into (`pushConsequentialDamage`, prefix `thwart.`), reads it: "Each Martial Artist ally you control
  // takes -2 consequential damage after they exactly defeat an enemy or side scheme" (Sensei, `iron_fist` 64032).
  if (event.thwartFrameId) {
    addFrameVars(ctx, event.thwartFrameId, {
      defeated: 1,
      ...(event.excessThreat === 0 ? { [EXACTLY_DEFEATED_RESULT]: 1 } : {}),
    });
  }
  // "Shuffle it into the encounter deck instead of discarding it." (Time Portal; `defeatedIntoEncounterDeck`, §3.11;
  // the general `defeatDestination`, docs/phase7-wave3.md §3.45).
  const effectsFrame = leaveAfterWhenDefeated(
    ctx,
    schemeId,
    scheme.cardId,
    schemeDefeatDestination(ctx.state, ctx.deps, schemeId),
    null,
  );
  pushFrames(ctx, [
    ...gameAbilityFrames(ctx, schemeId, ["whenDefeated"], event, undefined, ctx.state.firstPlayerId),
    effectsFrame,
  ]);
}

/**
 * A player's attack, after its interrupt window. An attack whose attacker has left play by now ends: no damage, and none
 * of its other results (`characterAttacked`, which retaliate and "after … attacks" hang off). This mirrors RRG 1.8
 * "Activation" (p. 6), which ends an enemy's attack when the enemy leaves play; RRG 1.8 "Attack (Player Ability Type)"
 * (p. 10) is silent, and the reading is the user's decision (docs/phase7-wave4.md §4 Q20, 2026-09-25; community
 * pointer: BoardGameGeek ruling thread, Mar 23 2023 — not an FFG ruling). A villain whose stage is defeated and
 * advances mid-attack is the same character still in play, so its attack is unaffected (`enemy-activation.ts`).
 */
function applyPlayerAttack(
  ctx: Ctx,
  attack: Extract<TriggerEvent, { kind: "attack" }>,
  frameId: FrameId,
): boolean | void {
  const target = attack.targetInstanceId;
  if (!cardsInPlay(ctx.state).includes(attack.attackerInstanceId)) {
    // A label-only attack that began before any enemy was named (`beginLabelAttack`) has no target to log an end
    // against; its attacker is an identity, whose leaving play is the player's elimination and is logged as that.
    if (target !== null) {
      emit(ctx, {
        type: "playerAttackEnded",
        attackerInstanceId: attack.attackerInstanceId,
        targetInstanceId: target,
        reason: "attackerLeftPlay",
      });
    }
    return;
  }
  // The attack of an "(attack)" ability with no attack effect (owner ruling Q48, `attack-ability.ts`): it deals no
  // damage of its own and does not use the attacker's ATK. It waits for its ability, whose damage instructions are
  // its damage and name the enemies it attacks.
  if (attack.labeled || target === null) return;
  // An attack that began with its ability, before the `attack` instruction that deals its damage (RRG 1.8 "Labeled
  // Ability", p. 26; owner decision, 2026-10-08, row 73): it deals nothing as it begins. That instruction puts this
  // frame back at its apply step with its target and amount (`resumeBegunAttack`), and the damage is dealt then.
  const begunFrame = findFrame(ctx.state, frameId);
  if (begunFrame?.kind === "event" && begunFrame.attackBegun) return;
  // Only an attack that began before an enemy could be named has no target, so from here the attack has one.
  const event = { ...attack, targetInstanceId: target };
  const profile = characterProfile(ctx.state, event.attackerInstanceId, ctx.deps);
  if (!getInstance(ctx.state, event.targetInstanceId)) return;
  // RRG 1.8 "Consequential Damage" (p. 13), with its Iron Fist example: the target of a basic attack that left play in
  // the attack's interrupt window aborts the attack. The attacker still exhausted, but it is not considered to have
  // attacked (no damage, no `characterAttacked`, no response window) and an ally takes no consequential damage.
  if (event.basic === true && !cardsInPlay(ctx.state).includes(event.targetInstanceId)) {
    emit(ctx, {
      type: "playerAttackEnded",
      attackerInstanceId: event.attackerInstanceId,
      targetInstanceId: event.targetInstanceId,
      reason: "targetLeftPlay",
    });
    abortForLeftTarget(ctx, frameId, event.attackerInstanceId, "attack");
    return false;
  }
  if (profile?.missing.includes("atk")) return;
  // The attacked character, reported as `<bind>.target` and to the attacker's consequential damage as slot
  // `attack.target` whether or not the attack damages it ("each ally takes -1 consequential damage when attacking
  // attached minion", Coordinated Attack 33016; docs/phase7-wave6.md §3.31). `attack.damaged` names only a character
  // that took damage.
  addFrameSlots(ctx, frameId, { target: [event.targetInstanceId] });
  // The attacked character as the attack is made (owner ruling Q38 = A, docs/phase7-wave8.md §4.1; FFG ruling
  // February 8, 2026 (1), designer intent): what was attached to it (`targetAttachments`) and the status cards it held
  // (`targetStatus.<status>`), reported beside `target`. An ally's consequential damage reads them as last known
  // information when the attack defeated the character and its status cards and attachments left with it ("takes 1
  // less consequential damage after attacking a confused enemy / an enemy with Frostbite attached";
  // `lastKnownFromAttack`, `rules.ts`). Recorded only when there is something to record.
  const attackedAs = mustInstance(ctx.state, event.targetInstanceId);
  if (attackedAs.attachments.length > 0) addFrameSlots(ctx, frameId, { targetAttachments: attackedAs.attachments });
  const heldStatuses = Object.fromEntries(
    STATUS_NAMES.filter((status) => attackedAs.statuses[status] > 0).map((status) => [
      `targetStatus.${status}`,
      attackedAs.statuses[status],
    ]),
  );
  if (Object.keys(heldStatuses).length > 0) addFrameVars(ctx, frameId, heldStatuses);
  // "That attack gains overkill" (Hulk Smash) / "this attack gains piercing" (Piercing Strike): every way of granting
  // an attack keyword is folded in here, once, and stamped on the events the attack pushes. An interrupt's
  // `modifyAttack` records its grant as a var on this attack's own event frame, the same var an enemy attack reads
  // when it deals its damage (`enemy-activation.ts`).
  const attackFrame = findFrame(ctx.state, frameId);
  // "Uses their THW instead of their ATK" (Befuddle; `modifyBasicPower.useStat`, docs/phase7-wave6.md §3.32): a basic
  // attack dealing the attacker's THW with its THW modifiers, no ATK modifier (§4.1 Q22). A divided basic attack's
  // share (Wasp) was already split from ATK as the power was used, and is left as it is: no ruling covers Befuddle on
  // one share (open question, wave 6 §3.32).
  const useThw =
    event.basic === true &&
    (event.amount ?? null) === null &&
    attackFrame?.kind === "event" &&
    (attackFrame.vars.useThw ?? 0) > 0;
  // "Havok gets +1 ATK for this attack" (Havok, `storm` 36014): `modifyAttack.atkBonus` on this attack's own frame,
  // part of ATK, so it counts only when the attack deals the attacker's ATK (not an effect's fixed amount, not THW).
  // An attacker using another stat in place of its ATK (`RuleSpec statInPlaceOf`, "Use your DEF in place of your THW and
  // ATK. (Ignore any modifiers to your THW and ATK.)", docs/phase7-wave11.md §3.10) ignores it: it is an ATK modifier.
  const atkBonus =
    attackFrame?.kind === "event" &&
    statUsedInPlaceOf(ctx.state, ctx.deps, event.attackerInstanceId, "atk") === undefined
      ? (attackFrame.vars.atkBonus ?? 0)
      : 0;
  const computed = useThw
    ? profile?.thw
    : (event.amount ?? (profile === undefined ? undefined : Math.max(0, profile.atk + atkBonus)));
  if (computed === undefined) return;
  // "This attack deals 3 additional damage" (`modifyAttack.extraDamage`, docs/phase7-wave6.md §3.29): added after the
  // amount is computed (ATK, or the effect's amount with its `cardEffectBonus`), to this attack only. "Attacks against
  // attached minion deal 2 additional damage" (`attacksDealExtraDamage`, docs/phase7-wave11-hero-packs.md §H3.15) is
  // added the same way, for this target.
  const extra =
    (attackFrame?.kind === "event" ? (attackFrame.vars.extraDamage ?? 0) : 0) +
    attackExtraDamageAgainst(ctx.state, ctx.deps, event.attackerInstanceId, event.targetInstanceId);
  // A hero's basic defense against a friendly character's attack (Old Rivals, `friendly-attack.ts`): its DEF comes off
  // the attack's total, as step 4 of an enemy attack takes it off (RRG 1.8 "Attack (Enemy Activation)", p. 9).
  const defense =
    event.basicDefense === true ? (characterProfile(ctx.state, event.targetInstanceId, ctx.deps)?.def ?? 0) : 0;
  const amount = Math.max(0, computed + extra - defense);
  // "Uses their ATK to attack and damage" (docs/phase7-wave10.md §3.17): the attack in progress records the stat its
  // damage is dealt with, and that damage carries it (ruling December 17, 2025 (2) #3).
  const usedStat = useThw ? "thw" : attackUsesAtk(event, undefined) ? "atk" : undefined;
  if (usedStat !== undefined && usedStat !== event.usedStat) {
    updateFrame(ctx, frameId, (f) =>
      f.kind === "event" && f.event.kind === "attack" ? { ...f, event: { ...f.event, usedStat } } : f,
    );
  }
  const keywords = attackKeywordsOf(ctx.state, ctx.deps, {
    attackerInstanceId: event.attackerInstanceId,
    viaInstanceId: event.sourceInstanceId ?? null,
    basic: event.basic === true,
    ...(event.keywords ? { keywords: event.keywords } : {}),
    ...(attackFrame?.kind === "event" ? { vars: attackFrame.vars } : {}),
    targetInstanceId: event.targetInstanceId,
  });
  // The guard minions this attack got past (docs/phase7-wave6.md §3.8, §4.1 Q6), announced once the attack finishes.
  recordKeywordsIgnored(
    ctx,
    frameId,
    guardsIgnored(
      ctx.state,
      ctx.deps,
      event.attackerInstanceId,
      event.targetInstanceId,
      event.playerId,
      event.ignoresGuard === true,
    ),
  );
  const damage: DamageEvent = {
    kind: "dealDamage",
    targetInstanceId: event.targetInstanceId,
    amount,
    sourceInstanceId: event.attackerInstanceId,
    fromAttack: true,
    parentFrameId: frameId,
    overkill:
      keywords.includes("overkill") ||
      (event.overkill === true &&
        !lostAttackKeywords(ctx.state, ctx.deps, event.targetInstanceId, event.attackerInstanceId).includes(
          "overkill",
        )),
    viaInstanceId: event.sourceInstanceId ?? null,
    // Only set when true, so an attack with no granted keyword logs exactly as it always has.
    ...(keywords.includes("piercing") ? { piercing: true } : {}),
    ...(keywords.includes("ranged") ? { ranged: true as const } : {}),
    ...(usedStat === "atk" ? { usedStat } : {}),
  };
  const attacked: Extract<TriggerEvent, { kind: "characterAttacked" }> = {
    kind: "characterAttacked",
    attackerInstanceId: event.attackerInstanceId,
    targetInstanceId: event.targetInstanceId,
    playerId: event.playerId,
    ...(keywords.includes("ranged") ? { ranged: true } : {}),
    ...(attackedAs.engagedWith !== null ? { targetEngagedWith: attackedAs.engagedWith } : {}),
  };
  // An "(attack)" ability's attack is not over with this damage (RRG 1.8 "Attack (Player Ability Type)", p. 10; owner
  // ruling Q47, `attack-ability.ts`): its target is named as attacked once the whole ability has resolved, with every
  // other enemy the ability dealt damage to.
  if (attackFrame?.kind === "event" && attackAwaitsAbility(ctx.state, attackFrame)) {
    // Read from the stack as it is now, not `attackFrame` (read above): the guard minions recorded as ignored since
    // (`recordKeywordsIgnored`) would otherwise be dropped, and "after you ignore guard" never answer the attack.
    updateFrame(ctx, frameId, (f) => (f.kind === "event" ? { ...f, attacked: [...(f.attacked ?? []), attacked] } : f));
    pushEvents(ctx, [damage]);
    return;
  }
  // Both join the attack's own response window: items 7–8 of RRG 1.8 "Attack (Player Ability Type)" (p. 9) resolve
  // every forced "after … attacks / is attacked" ability (retaliate first, in `characterAttacked`'s apply step) before
  // any non-forced one, "after … deals/takes damage" included (`pushEventsJoiningResponses`).
  pushEventsJoiningResponses(ctx, [damage, attacked], frameId);
}

/**
 * The target of a basic attack or thwart left play before the power resolved (RRG 1.8 "Consequential Damage", p. 13).
 * The power reports now that it was not made (`<prefix>.made` 0), and reports nothing more when its frame finishes.
 * The character's waiting consequential damage (`pushConsequentialDamage`, pushed beneath the power) is taken off the
 * stack before its interrupt window, unless another share of the same divided power (Wasp, FAQ "Wasp (#1C)") is still
 * to resolve or was made: that ally did attack or thwart another target.
 */
function abortForLeftTarget(ctx: Ctx, frameId: FrameId, characterId: InstanceId, kind: "attack" | "thwart"): void {
  const frame = findFrame(ctx.state, frameId);
  if (frame?.kind !== "event") return;
  reportResults(ctx, frame, false);
  updateFrame(ctx, frameId, (f) => (f.kind === "event" ? { ...f, reportTo: null } : f));
  const stack = ctx.state.stack;
  const at = stack.findIndex((f) => f.frameId === frameId);
  const powerOfCharacter = (f: StackFrame): boolean =>
    f.kind === "event" &&
    !f.cancelled &&
    ((kind === "attack" && f.event.kind === "attack" && f.event.attackerInstanceId === characterId) ||
      (kind === "thwart" && f.event.kind === "thwart" && f.event.thwarterInstanceId === characterId));
  const offset = stack
    .slice(at + 1)
    .findIndex(
      (f) =>
        f.kind === "event" &&
        f.stage === "interrupts" &&
        f.event.kind === "dealDamage" &&
        f.event.consequential === true &&
        f.event.consequentialFrom === kind &&
        f.event.targetInstanceId === characterId,
    );
  if (offset < 0) return;
  const index = at + 1 + offset;
  const pending = stack[index]!;
  if (stack.slice(at + 1, index).some(powerOfCharacter)) return;
  if (pending.kind === "event" && (pending.vars[`${kind}.made`] ?? 0) > 0) return;
  ctx.state = { ...ctx.state, stack: stack.filter((f) => f.frameId !== pending.frameId) };
  emit(ctx, { type: "framePopped", frameId: pending.frameId, frame: pending.kind });
}

/** A basic recovery's healing: the identity heals damage equal to its current REC (RRG 1.8 "Recover", p. 36). */
export function healRecovery(ctx: Ctx, identityId: InstanceId): void {
  const rec = characterProfile(ctx.state, identityId, ctx.deps)?.rec ?? 0;
  healDamage(ctx, identityId, rec, identityId);
}

/**
 * Readies a card, through a `cardReadying` event when an ability could replace it ("When attached character would
 * ready, discard this card instead", Frozen in Time; docs/phase7-wave2.md §3.11), else at once as before.
 */
export function readyOrAnnounce(
  ctx: Ctx,
  id: InstanceId,
  how: {
    /** The player readying it: the controller at the end-of-phase ready, the resolving player for an effect. */
    readonly readierId?: PlayerId | null;
    /** The card whose ability readies it; absent for the end-of-phase ready. */
    readonly sourceInstanceId?: InstanceId | null;
    /** The additional cost to ready was just paid (`EffectSpec ready.readyCostPaid`). */
    readonly costPaid?: boolean;
  } = {},
): void {
  const instance = getInstance(ctx.state, id);
  if (!instance?.exhausted) return;
  const source = how.sourceInstanceId ?? null;
  if (cannotReady(ctx.state, ctx.deps, id, source)) return;
  // RRG 1.8 "Ready" (p. 36): "If there is an additional cost for a player to ready a card, that player can choose not
  // to pay that cost. If they do not pay the cost, the card does not ready." (`RuleSpec readyCost`; §3.19.) The
  // question is an effects frame the player answers with a payment; paying readies the card through this same path.
  const readier = how.readierId ?? controllerOf(ctx.state, id);
  const cost = !how.costPaid && readier ? readyCostFor(ctx.state, ctx.deps, id, readier) : null;
  if (cost && readier) {
    emit(ctx, { type: "readyCostAsked", instanceId: id, playerId: readier });
    pushEffects(ctx, {
      effects: [
        { kind: "spendResources", player: { kind: "controller" }, resources: cost, bind: "readyCost" },
        {
          kind: "if",
          condition: { kind: "varAtLeast", name: "readyCost.made", amount: 1 },
          then: [{ kind: "ready", target: { kind: "slot", slot: "readyTarget" }, readyCostPaid: true }],
        },
      ],
      selfInstanceId: source,
      controllerId: readier,
      bindings: { readyTarget: [id] },
    });
    return;
  }
  const event: TriggerEvent = { kind: "cardReadying", instanceId: id, ...(source ? { sourceInstanceId: source } : {}) };
  if (heard(ctx.state, ctx.deps, event)) pushEvent(ctx, event);
  else readyAndAnnounce(ctx, id, source);
}

/**
 * Readies a card and announces `cardReadied` if the ready actually happened: "Hero Response: After you ready
 * Quicksilver, ready this card." (Friction Resistance; docs/phase7-wave2.md §21.)
 *
 * The announcement is guarded on the card actually changing from exhausted to ready, so it is not made for a card
 * that was already ready (an interrupt readied it first) nor for one RRG 1.8 "'Cannot'" (p. 11) stopped — "after you
 * ready X" is a fact about a ready that happened. Like every other optional announcement it goes on the stack only
 * when an ability could react, so the end-of-phase ready of a whole table resolves exactly as it did before.
 */
function readyAndAnnounce(ctx: Ctx, id: InstanceId, sourceInstanceId: InstanceId | null = null): void {
  if (!getInstance(ctx.state, id)?.exhausted) return;
  readyCard(ctx, id, sourceInstanceId);
  if (getInstance(ctx.state, id)?.exhausted !== false) return;
  const readied: TriggerEvent = { kind: "cardReadied", instanceId: id };
  if (heard(ctx.state, ctx.deps, readied)) pushEvent(ctx, readied);
}

/**
 * Asks the thwarting player for the scheme's additional thwart cost, if it has one (`RuleSpec additionalThwartCost`,
 * docs/phase7-wave5.md §3.21): an effects frame above the thwart that spends the resources — declining cancels the
 * thwart, so its indirect damage is not taken either — and then deals the indirect damage to that player. The thwart
 * frame waits in its interrupt stage, marked as asked, and carries on when the cost frame is done. Returns true when
 * it pushed the cost frame.
 */
function askThwartCost(ctx: Ctx, frame: Frame<"event">): boolean {
  const event = frame.event;
  if (event.kind !== "thwart") return false;
  const cost = thwartCostFor(ctx.state, ctx.deps, event.schemeInstanceId, event.playerId);
  if (!cost) return false;
  setFrame(ctx, { ...frame, thwartCostAsked: true });
  // docs/phase7-wave5.md §4.1 Q30 (RRG 1.8 "Cost", p. 13: a "take damage" cost "is not considered paid unless all of
  // that damage was taken"): damage prevented or left unassigned cancels the thwart. This resolution-time question is
  // the fallback for a thwart effect, whose own cost was paid at play (`thwart-cost.ts`).
  const damage: EffectSpec[] =
    cost.indirectDamage > 0
      ? [
          {
            kind: "dealIndirectDamage",
            to: { kind: "controller" },
            amount: { kind: "const", value: cost.indirectDamage },
            bind: "thwartCostDamage",
          },
          {
            kind: "if",
            condition: {
              kind: "not",
              of: { kind: "varAtLeast", name: "thwartCostDamage.amount", amount: cost.indirectDamage },
            },
            then: [{ kind: "cancelTriggeringEvent" }],
          },
        ]
      : [];
  const effects: EffectSpec[] = cost.resources
    ? [
        { kind: "spendResources", player: { kind: "controller" }, resources: cost.resources, bind: "thwartCost" },
        {
          kind: "if",
          condition: { kind: "varAtLeast", name: "thwartCost.made", amount: 1 },
          then: damage,
          otherwise: [{ kind: "cancelTriggeringEvent" }],
        },
      ]
    : damage;
  emit(ctx, { type: "thwartCostAsked", schemeInstanceId: event.schemeInstanceId, playerId: event.playerId });
  pushEffects(ctx, {
    effects,
    selfInstanceId: event.schemeInstanceId,
    controllerId: event.playerId,
    event,
    eventFrameId: frame.frameId,
  });
  return true;
}

function applyPlayerThwart(
  ctx: Ctx,
  event: Extract<TriggerEvent, { kind: "thwart" }>,
  frameId: FrameId,
): boolean | void {
  // "Interrupt (thwart): When the villain schemes, reduce the amount of threat placed on the scheme by 1" (Emergency):
  // a thwart by the player's identity (RRG 1.8 "Labeled Ability", p. 26; owner decision, 2026-10-03) that removes no
  // threat. Its effect is the reduction, applied to the scheme activation it interrupts; "that thwart removes 1
  // additional threat" adds nothing to it (RRG 1.8 FAQ, p. 59: "Because Emergency only prevents threat and does not
  // remove any, Shrink will have no effect"). Patrol and `cannotThwart` stop it (it is a thwart of that scheme); a
  // crisis icon does not (no threat is removed; RRG 1.8 "Crisis Icon", p. 14).
  if (event.reducesThreatPlaced) {
    const forbidden = thwartForbiddenOn(ctx.state, ctx.deps, event, event.schemeInstanceId);
    if (forbidden) {
      emit(ctx, { type: "threatRemovalBlocked", schemeInstanceId: event.schemeInstanceId, reason: forbidden });
      return false;
    }
    addFrameSlots(ctx, frameId, { target: [event.schemeInstanceId] });
    addFrameVars(ctx, event.reducesThreatPlaced.activationFrameId, { threatBonus: -event.reducesThreatPlaced.amount });
    return;
  }
  // RRG 1.8 "Consequential Damage" (p. 13): the scheme of a basic thwart that left play in the thwart's interrupt
  // window aborts the thwart, as a basic attack's target leaving aborts the attack (`applyPlayerAttack`): no threat
  // removed, not considered to have thwarted, and no consequential damage.
  if (event.basic === true && !cardsInPlay(ctx.state).includes(event.schemeInstanceId)) {
    emit(ctx, {
      type: "playerThwartEnded",
      thwarterInstanceId: event.thwarterInstanceId,
      schemeInstanceId: event.schemeInstanceId,
      reason: "targetLeftPlay",
    });
    abortForLeftTarget(ctx, frameId, event.thwarterInstanceId, "thwart");
    return false;
  }
  const computed = thwartAmount(ctx.state, ctx.deps, event);
  if (computed === undefined) return;
  // The backstop for a scheme that became unthwartable after the thwart began (a patrol minion engaging during its
  // interrupt window): the thwart did not happen, so it has no "resolved" line and no response window.
  const blocked = thwartBlockedOn(ctx.state, ctx.deps, event, event.schemeInstanceId);
  if (blocked && getInstance(ctx.state, event.schemeInstanceId)) {
    emit(ctx, { type: "threatRemovalBlocked", schemeInstanceId: event.schemeInstanceId, reason: blocked });
    return false;
  }
  // The thwarted scheme, reported as `<bind>.target` and to the thwarter's consequential damage as slot `thwart.target`
  // (the attack's `attack.target`, `applyPlayerAttack`): "takes -1 consequential damage after thwarting a side scheme"
  // (Uncanny X-Force 40022). Set once the thwart is known to happen, whether or not it removes any threat; a scheme
  // the player cannot thwart was not thwarted and is not named. A thwart divided across schemes is one event
  // per scheme reporting into the same frame, so the slot names every scheme (`addFrameSlots` merges).
  addFrameSlots(ctx, frameId, { target: [event.schemeInstanceId] });
  // "That thwart removes 1 additional threat" (`modifyThwart`, docs/phase7-wave6.md §3.55): added after the amount is
  // computed, to this thwart's one removal, so its checks and its responses see the total.
  const thwartFrame = findFrame(ctx.state, frameId);
  const extra = thwartFrame?.kind === "event" ? (thwartFrame.vars.extraThreat ?? 0) : 0;
  pushEvent(ctx, {
    kind: "removeThreat",
    schemeInstanceId: event.schemeInstanceId,
    amount: computed + extra,
    sourceInstanceId: event.thwarterInstanceId,
    playerId: event.playerId,
    parentFrameId: frameId,
    ...(event.ignoreCrisis ? { ignoreCrisis: true } : {}),
  });
}

/**
 * The same attack resolved against several players (`DeferredActivationBonus.shared`): the value its first resolution
 * read is fixed on the resolutions still queued, so each one uses it rather than reading the board again.
 */
function fixSharedBonus(ctx: Ctx, shared: string, key: "atkBonus" | "schBonus", bonus: number): void {
  for (const queued of ctx.state.stack) {
    if (queued.kind !== "event") continue;
    const pending = queued.event;
    if (pending.kind !== "enemyAttack" && pending.kind !== "enemyScheme") continue;
    if (pending.deferredBonus?.shared !== shared) continue;
    const deferredBonus = { ...pending.deferredBonus, fixed: { ...pending.deferredBonus.fixed, [key]: bonus } };
    updateFrame(ctx, queued.frameId, (f) =>
      f.kind === "event" && f.event.kind === pending.kind ? { ...f, event: { ...pending, deferredBonus } } : f,
    );
  }
}

import type { CardId, VillainSideLetter } from "@mc/content";
import { shownCardId } from "./hidden-reverse.js";
import { announceDeckTops } from "./deck-top.js";
import type { EngineDeps } from "./abilities.js";
import { ALL_PURPOSE_COUNTER, ANY_COUNTER, anyCounterTake, definedCounterTypeOrNull } from "./counter-types.js";
import { counterRoom } from "./counter-limit.js";
import type { EncounterDeckId, FrameId, InstanceId, PlayerId } from "./ids.js";
import {
  emit,
  moveCard,
  relocateCard,
  setStep,
  settlePlayerDecks,
  updateFrame,
  updateInstance,
  updatePlayer,
  type Ctx,
} from "./ctx.js";
import { canTakeStatus, hasKeyword, isPermanent, usesKeyword, vulnerableTo } from "./keywords.js";
import {
  activeEncounterDeckId,
  encounterDeckDiscardAt,
  discardZoneFor,
  encounterDeckOf,
  getInstance,
  heroFacesOf,
  isPlayerCardType,
  isHostOnlyCard,
  isLooseVillainCard,
  isSeatlessIdentity,
  locateCard,
  mainSchemeStateOf,
  mainSchemeStates,
  mustCard,
  mustCardOf,
  mustInstance,
  modeOnlyFlipped,
  mustPlayer,
  mustVillain,
  isOwnedEncounterCard,
  playerCardOwnerOf,
  villainOf,
} from "./query.js";
import { hasPerPlayerMainSchemes } from "./per-player-main-schemes.js";
import type { GameEvent, StatusDiscardCause } from "./events.js";
import {
  type EncounterDealSource,
  hearsEncounterDeckDiscard,
  type HostStep,
  type LeaveCauseSide,
  type LeavePatch,
  type LeaveRequest,
  type ReplaceableLeave,
  type TriggerEvent,
  type TuckHostKind,
} from "./trigger-events.js";
import { nextInt, shuffle } from "./rng.js";
import {
  accelerationTokenRedirect,
  cannotLeavePlay,
  leavingPlayLoses,
  cannotBeHealed,
  cannotReady,
  discardRedirectArea,
  lingeringConsequentialRules,
  mainSchemeForRedirect,
  staysInHand,
} from "./rules.js";
import { addFrameSlots, eventFrame, pushEvent } from "./resolve/frames.js";
import { permanentRehostFor, rehostPermanentAttachment, waitsForVillainHost } from "./resolve/attach.js";
import { moveCardsTo } from "./resolve/cards.js";
import { boostCardGivenTo } from "./resolve/enemy-activation.js";
import { staysInGameForScenarioDeck } from "./resolve/scenario-deck-top.js";
import { flipSeparatedCard, separatedFlipWaits } from "./separated-identity.js";
import { describeFrame, type StackFrame } from "./stack.js";
import { releaseTreatedBy } from "./treat-as.js";
import {
  activeAbilityRefs,
  cardsInPlay,
  controllerOf,
  deckDiscardsSlot,
  gliderMainSchemeId,
  handCountTowardHandSize,
  isFacedownAttachment,
  matchesQuery,
  ofPermanentCardsSet,
  traitsOf,
  uncontrolledYouOf,
  type EffectContext,
} from "./select.js";
import { hasCandidates, heard } from "./resolve/triggers.js";
import { landedInSeparateDeck, separateDeckWithHost } from "./resolve/leave-to-separate-deck.js";
import { tuckLeavingCard } from "./resolve/tuck.js";
import type { CardDestination, DefeatPlacement, StatusName } from "./spec.js";
import type { DeckDiscard, GameOutcome, GameState, MainSchemeState, TuckedDiscard, ZoneId } from "./state.js";
import type { AttachmentBound, LastingDuration, LastingEffect, LastingEffectBody } from "./lasting.js";
import { noteLeftPlayInLastingEffects } from "./lasting.js";

/**
 * Low-level state mutators. Nothing in this file opens a timing window or
 * pushes a stack frame — everything that abilities can react to lives in
 * `resolve/` so the ordering rules stay in one place.
 */

/**
 * Flips a player's identity. `voluntary` is the once-per-round player action;
 * a card effect doesn't use it up (RRG "Form, Change Form"). Damage, statuses,
 * attachments and ready state all stay (a separated identity's ready state
 * follows its physical card: `flipSeparatedCard`, docs/phase7-wave5.md §3.24).
 */
export function setForm(
  ctx: Ctx,
  playerId: PlayerId,
  to: "hero" | "alterEgo",
  voluntary: boolean,
  heroFormIndex = 0,
): TriggerEvent | null {
  const player = mustPlayer(ctx.state, playerId);
  const nextIndex = to === "hero" ? heroFormIndex : null;
  const fromIndex = player.identity.heroFormIndex;
  if (player.identity.form === to && fromIndex === nextIndex) return null;
  // A separated identity's other card discards what the identity cannot take: their "when this leaves play" interrupts
  // resolve first, before either card flips, and the change then runs from the stack (`runHostStep`, which pushes this
  // announcement), so a caller gets null now (docs/phase7-wave5.md §4.1 Q50).
  const step = { kind: "setForm", playerId, to, voluntary, heroFormIndex } as const;
  if (player.identity.form !== to && separatedFlipWaits(ctx, playerId, to, nextIndex, step)) return null;
  // The traits of the face being left, read before it turns (docs/phase7-wave6.md §3.56).
  const fromTraits = traitsOf(ctx.state, player.identity.instanceId, ctx.deps);
  updatePlayer(ctx, playerId, (p) => ({
    ...p,
    identity: {
      ...p.identity,
      form: to,
      heroFormIndex: nextIndex,
      changedFormThisRound: p.identity.changedFormThisRound || voluntary,
    },
  }));
  // A separated identity flips its other card too (docs/phase7-wave5.md §3.24).
  if (player.identity.form !== to) flipSeparatedCard(ctx, playerId, to);
  // A three-sided identity (docs/phase7-wave2.md §3.2) logs which hero face; every other identity logs as before.
  const card = mustCard(ctx.state, player.identity.cardId);
  const faces = card.type === "hero_identity" ? heroFacesOf(card).length : 1;
  const face = faces > 1 ? { fromHeroFormIndex: fromIndex, heroFormIndex: nextIndex } : {};
  emit(ctx, { type: "formChanged", playerId, to, ...(voluntary ? {} : { byEffect: true }), ...face });
  return {
    kind: "formChanged",
    playerId,
    to,
    change: "identity",
    identityInstanceId: player.identity.instanceId,
    ...(faces > 1 ? { fromHeroForm: fromIndex, toHeroForm: nextIndex } : {}),
    fromTraits,
  };
}

/**
 * Changes a player's identity form, through a `formChanging` event when an interrupt listens for the change ("Interrupt:
 * When you change to hero form, …" on the face being left), else at once (`setForm`). Returns the event for the caller
 * to push: the `formChanging` whose apply step will make the change, or the `formChanged` announcement of a change
 * already made; null when the player is already in that form. Any additional cost is the caller's to pay first.
 */
export function changeIdentityForm(
  ctx: Ctx,
  playerId: PlayerId,
  to: "hero" | "alterEgo",
  voluntary: boolean,
  heroFormIndex = 0,
): TriggerEvent | null {
  const identity = mustPlayer(ctx.state, playerId).identity;
  if (identity.form === to && identity.heroFormIndex === (to === "hero" ? heroFormIndex : null)) return null;
  const would: TriggerEvent = {
    kind: "formChanging",
    playerId,
    to,
    change: "identity",
    identityInstanceId: identity.instanceId,
    voluntary,
    heroFormIndex,
  };
  if (hasCandidates(ctx.state, ctx.deps, would, "interrupt")) return would;
  return setForm(ctx, playerId, to, voluntary, heroFormIndex);
}

/**
 * Swaps a progressing identity for its next version (`EffectSpec swapIdentity`, docs/phase7-wave5.md §3.23): the
 * identity instance and the set-aside instance of the next version trade card ids, so the identity keeps its damage,
 * counters, statuses, attachments, exhaustion and form (RRG 1.8 "Swap", p. 42: the dial "remains at the same value")
 * and the old version sits set aside in the new one's place. Returns false when there is no next version set aside.
 */
export function swapIdentity(ctx: Ctx, playerId: PlayerId): boolean {
  const player = mustPlayer(ctx.state, playerId);
  const fromCardId = player.identity.cardId;
  const card = mustCard(ctx.state, fromCardId);
  if (card.type !== "hero_identity" || !card.progressingIdentity) return false;
  const versions = card.progressingIdentity.versions;
  const toCardId = versions[versions.indexOf(fromCardId) + 1];
  if (!toCardId) return false;
  const setAsideId = player.setAside.find((id) => mustInstance(ctx.state, id).cardId === toCardId);
  if (!setAsideId) return false;
  const identityId = player.identity.instanceId;
  updateInstance(ctx, identityId, (i) => ({ ...i, cardId: toCardId }));
  updateInstance(ctx, setAsideId, (i) => ({ ...i, cardId: fromCardId }));
  updatePlayer(ctx, playerId, (p) => ({ ...p, identity: { ...p.identity, cardId: toCardId } }));
  emit(ctx, { type: "identitySwapped", playerId, instanceId: identityId, fromCardId, toCardId });
  return true;
}

export function endGame(ctx: Ctx, outcome: GameOutcome): void {
  if (ctx.state.outcome) return;
  ctx.state = { ...ctx.state, outcome, pendingChoice: null, stack: [] };
  setStep(ctx, { phase: "gameOver", kind: "gameOver" });
  emit(ctx, { type: "gameEnded", outcome });
}

export function shuffleZone(ctx: Ctx, zone: ZoneId, ids: readonly InstanceId[]): readonly InstanceId[] {
  const [order, rng] = shuffle(ids, ctx.state.rng);
  ctx.state = { ...ctx.state, rng };
  emit(ctx, { type: "deckShuffled", zone, order });
  return order;
}

/**
 * Exhausts a card. `sourceInstanceId` is the card whose effect exhausts it (Sonic Boom's "exhaust each character you
 * control"), absent for a cost, an attack, a thwart or a defense the player chose: the log tells an exhaust the player
 * did not choose, since a card exhausted in the villain phase stays exhausted through the next player phase (RRG 1.8
 * "End of Player Phase", p. 18: cards ready at the end of the player phase, not the start).
 */
export function exhaustCard(ctx: Ctx, id: InstanceId, sourceInstanceId: InstanceId | null = null): void {
  updateInstance(ctx, id, (i) => ({ ...i, exhausted: true }));
  emit(ctx, { type: "cardExhausted", instanceId: id, ...(sourceInstanceId ? { sourceInstanceId } : {}) });
}

/**
 * A card placed exhausted as it enters play ("It enters play exhausted", docs/phase7-wave6.md §3.57; "Your allies …
 * enter play exhausted", docs/phase7-wave7.md §3.36). RRG 1.8 "Ready" (p. 36): "Cards enter play in a ready state";
 * the card's text replaces that state, so the card was never ready and nothing exhausted it. Logged as a
 * `cardExhausted` and announced as nothing. Two such instructions on one entry place it exhausted once (RRG 1.8
 * "Exhausted", p. 19: "An exhausted card cannot be exhausted again until it is ready").
 */
export function placeExhausted(ctx: Ctx, id: InstanceId): void {
  if (mustInstance(ctx.state, id).exhausted) return;
  updateInstance(ctx, id, (i) => ({ ...i, exhausted: true }));
  emit(ctx, { type: "cardExhausted", instanceId: id });
}

export function readyCard(ctx: Ctx, id: InstanceId, sourceInstanceId: InstanceId | null = null): void {
  const instance = mustInstance(ctx.state, id);
  if (!instance.exhausted) return;
  // "… cannot ready" (All Tied Up): RRG 1.8 "'Cannot'" (p. 11) is absolute. "… by player card effects" (Unnatural
  // Storm) reads what readies it.
  if (cannotReady(ctx.state, ctx.deps, id, sourceInstanceId)) return;
  updateInstance(ctx, id, (i) => ({ ...i, exhausted: false }));
  emit(ctx, { type: "cardReadied", instanceId: id });
}

/**
 * Heals up to `amount` damage from `targetId`. `sourceInstanceId` is the card whose ability, cost or basic power heals
 * it (null when no card does), read by "cannot be healed (by player card effects)" (`RuleSpec cannotBeHealed`,
 * docs/phase7-wave6.md §3.12): a blocked heal heals nothing and logs `healBlocked`. Returns the damage healed.
 */
export function healDamage(
  ctx: Ctx,
  targetId: InstanceId,
  amount: number,
  sourceInstanceId: InstanceId | null = null,
): number {
  const target = mustInstance(ctx.state, targetId);
  const healed = Math.min(amount, target.damage);
  if (healed <= 0) return 0;
  // RRG 1.8 "'Cannot'" (p. 11) is absolute.
  if (cannotBeHealed(ctx.state, ctx.deps, targetId, sourceInstanceId)) {
    emit(ctx, { type: "healBlocked", targetInstanceId: targetId, sourceInstanceId, amount: healed });
    return 0;
  }
  updateInstance(ctx, targetId, (i) => ({ ...i, damage: i.damage - healed }));
  emit(ctx, { type: "damageHealed", targetInstanceId: targetId, amount: healed });
  return healed;
}

/**
 * What placed a status card (`TriggerEvent statusPlaced`): the card whose ability, cost, keyword or constant did, and
 * the player whose ability it was ("you"), null where there is none.
 */
export interface StatusGiver {
  readonly sourceInstanceId: InstanceId | null;
  readonly playerId: PlayerId | null;
  /**
   * The card replaces another status card (`EffectSpec giveStatus.replacing`): it lands like any other, but a
   * replacement is not a placement, so it is not announced as `statusPlaced` (ruling May 10, 2024, post-RRG 1.5 #181:
   * Vapors of Valtorr replacing a status card on Mister Sinister does not trigger his "After a status card is placed"
   * Forced Response; other "status placed" triggers follow it by analogy, an engine interpretation).
   */
  readonly replacing?: true;
}

const LISTENS_FOR_STATUS_PLACED = new WeakMap<EngineDeps, boolean>();

/** Whether any ability in the registry triggers on `statusPlaced` (docs/phase7-wave7.md §3.27); cached per registry. */
function listensForStatusPlaced(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_STATUS_PLACED.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    if (!("on" in trigger) || !trigger.on) return false;
    const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
    return kinds.includes("statusPlaced");
  });
  LISTENS_FOR_STATUS_PLACED.set(deps, listens);
  return listens;
}

/**
 * RRG "Status Cards": one of each type, two for steady, none for stalwart. Returns whether a card was given — a
 * character already at capacity gets nothing ("if no tough status card was given this way", docs/phase7-wave4.md
 * §3.60).
 *
 * The only place a status card is put on a card, so the only place one is recorded for its `statusPlaced` announcement
 * (docs/phase7-wave7.md §3.27; `GameState.pendingStatusPlaced`, announced between frames by `announceStatusPlaced`):
 * one per card that lands, none for a give that placed nothing, and none for a card that replaces another
 * (`StatusGiver.replacing`; ruling May 10, 2024, post-RRG 1.5 #181).
 */
export function giveStatus(
  ctx: Ctx,
  id: InstanceId,
  status: StatusName,
  by: StatusGiver,
  reason?: "constant",
): boolean {
  const instance = mustInstance(ctx.state, id);
  if (!canTakeStatus(ctx.state, id, status, ctx.deps, by.sourceInstanceId)) return false;
  const held = instance.statuses[status] + 1;
  updateInstance(ctx, id, (i) => ({ ...i, statuses: { ...i.statuses, [status]: held } }));
  emit(ctx, { type: "statusGiven", instanceId: id, status, ...(reason ? { reason } : {}) });
  if (!by.replacing && listensForStatusPlaced(ctx.deps)) {
    const placed = { instanceId: id, status, sourceInstanceId: by.sourceInstanceId, playerId: by.playerId };
    ctx.state = { ...ctx.state, pendingStatusPlaced: [...(ctx.state.pendingStatusPlaced ?? []), placed] };
  }
  if (status !== "tough" && vulnerableTo(ctx.state, id, status, ctx.deps)) discardAsVulnerable(ctx, id, status);
  return true;
}

/**
 * RRG 1.8 "Vulnerable" (p. 48; MC50 rulebook p. 3): the character that just became stunned or confused "is
 * immediately discarded (without being defeated)". An ordinary discard from play (`discardFromPlay`): its owner's
 * discard pile, its attachments with it, "leaves play" announced as usual. It is not a defeat, so there is no
 * `characterDefeated`, no When Defeated, no victory display (the victory keyword reads a defeat, p. 46) and no
 * defeating player. The keyword is the game's rule, with no source card, so a permanent character or one that
 * "cannot leave play" stays and keeps the status card (RRG 1.8 "'Cannot'", p. 11; `leavePlayBlocked` is logged by
 * `leavePlay`). Logged before the move so the log reads cause first.
 */
function discardAsVulnerable(ctx: Ctx, id: InstanceId, status: "stunned" | "confused"): void {
  const stays =
    permanentStopsLeaving(ctx.state, ctx.deps, id, undefined) ||
    cannotLeavePlay(ctx.state, ctx.deps, id, undefined, true);
  if (!stays) {
    emit(ctx, { type: "vulnerableDiscarded", instanceId: id, cardId: mustInstance(ctx.state, id).cardId, status });
  }
  discardFromPlay(ctx, id);
}

/**
 * RRG 1.8 "Toughness" (p. 45): "When a character with the toughness keyword enters play, place a tough status card on
 * it." The character's own keyword places it, so it is the source and no player is "you".
 */
export function applyToughness(ctx: Ctx, id: InstanceId): boolean {
  if (!hasKeyword(ctx.state, id, "toughness", ctx.deps)) return false;
  return giveStatus(ctx, id, "tough", { sourceInstanceId: id, playerId: null });
}

export type StatusDiscarded = Extract<TriggerEvent, { kind: "statusDiscarded" }>;

/**
 * Discards `status` cards from `id` until it holds `keep`, logged as one `statusRemoved`. Returns one `statusDiscarded`
 * announcement per card discarded (docs/phase7-wave6.md §3.5, §4.1 Q5) for the caller to hand to
 * `announceStatusDiscarded` with the rest of its step's discards, so they share one response window; none when the
 * card held no more than `keep`.
 */
export function discardStatusCards(
  ctx: Ctx,
  id: InstanceId,
  status: StatusName,
  cause: StatusDiscardCause,
  keep = 0,
): readonly StatusDiscarded[] {
  const held = getInstance(ctx.state, id)?.statuses[status] ?? 0;
  if (held <= keep) return [];
  updateInstance(ctx, id, (i) => ({ ...i, statuses: { ...i.statuses, [status]: keep } }));
  emit(ctx, { type: "statusRemoved", instanceId: id, status, reason: cause });
  return Array.from({ length: held - keep }, () => ({ kind: "statusDiscarded", instanceId: id, status, cause }));
}

/** Discards `id`'s `status` cards as an effect: at most `count` of them when given, else every one. */
export function removeStatus(ctx: Ctx, id: InstanceId, status: StatusName, count?: number): readonly StatusDiscarded[] {
  const held = mustInstance(ctx.state, id).statuses[status];
  return discardStatusCards(ctx, id, status, "effect", count === undefined ? 0 : Math.max(0, held - count));
}

/** RRG "Piercing": tough is discarded before the attack deals damage, so it prevents nothing. */
export function pierceTough(ctx: Ctx, id: InstanceId): readonly StatusDiscarded[] {
  mustInstance(ctx.state, id);
  return discardStatusCards(ctx, id, "tough", "piercing");
}

/**
 * Places `amount` counters of `counterType` on a card, up to the maximum the card may hold (`RuleSpec counterLimit`,
 * docs/phase7-wave9.md §3.61): the counters past it are not placed and are logged as such (`countersNotPlaced`).
 * Returns the number really placed, which is what a caller announces.
 */
export function addCounters(ctx: Ctx, id: InstanceId, counterType: string, amount: number): number {
  if (amount <= 0) return 0;
  const placed = Math.min(amount, counterRoom(ctx.state, ctx.deps, id, counterType));
  if (placed < amount)
    emit(ctx, { type: "countersNotPlaced", instanceId: id, counterType, amount: amount - placed, reason: "limit" });
  if (placed <= 0) return 0;
  updateInstance(ctx, id, (i) => ({
    ...i,
    counters: { ...i.counters, [counterType]: (i.counters[counterType] ?? 0) + placed },
  }));
  emit(ctx, { type: "counterAdded", instanceId: id, counterType, amount: placed });
  return placed;
}

/** What one type's worth of a move did: `amount` counters of `fromCounterType` arrived on `to` as `counterType`. */
export interface MovedCounters {
  readonly counterType: string;
  readonly fromCounterType: string;
  readonly amount: number;
}

/**
 * `EffectSpec moveCounters` for one card (docs/phase7-wave5.md §3.3): every counter of the type(s) goes to `to`, or
 * `options.amount` of them (docs/phase7-wave9.md §3.6). Returns the counters (not acceleration tokens, which have
 * `accelerationTokenPlaced`) it moved, per type, for the `countersPlaced` announcement (docs/phase7-wave6.md §3.2).
 *
 * `counterType` `ANY_COUNTER`: `amount` counters in all, across the card's types (`anyCounterTake`; `options.pick` is
 * the player's choice where there was one to make). Counters are stored on `to` under the type it defines (RRG 1.8
 * "All-Purpose Counter", p. 6); see `EffectSpec moveCounters` for a destination that defines none. Nothing is discarded
 * here: a uses card the move emptied is the caller's to discard (`discardEmptiedUsesCard`), since a flip that carries
 * its counters across (`separated-identity.ts`) is not an effect that empties a card.
 */
export function moveCounters(
  ctx: Ctx,
  from: InstanceId,
  to: InstanceId,
  counterType?: string,
  options: { readonly amount?: number; readonly pick?: Readonly<Record<string, number>> } = {},
): readonly MovedCounters[] {
  if (from === to) return [];
  const moved: MovedCounters[] = [];
  const most = options.amount === undefined ? Number.POSITIVE_INFINITY : Math.max(0, options.amount);
  // Acceleration tokens (docs/phase7-wave5.md §3.4): a main scheme's are its `accelerationTokens`, any other card's its
  // `acceleration` counter; "Move … each acceleration token from here to the main scheme" moves them either way.
  if (counterType === undefined || counterType === ACCELERATION_COUNTER) {
    const fromScheme = mainSchemeStates(ctx.state).find((s) => s.instanceId === from);
    const toScheme = mainSchemeStates(ctx.state).find((s) => s.instanceId === to);
    const heldTokens = fromScheme
      ? fromScheme.accelerationTokens
      : (mustInstance(ctx.state, from).counters[ACCELERATION_COUNTER] ?? 0);
    const tokens = Math.min(heldTokens, most);
    if (tokens > 0 && (fromScheme || toScheme)) {
      if (fromScheme)
        updateMainSchemeState(ctx, from, (s) => ({ ...s, accelerationTokens: s.accelerationTokens - tokens }));
      else
        updateInstance(ctx, from, (i) => {
          const { [ACCELERATION_COUNTER]: _moved, ...rest } = i.counters;
          return {
            ...i,
            counters: tokens < heldTokens ? { ...rest, [ACCELERATION_COUNTER]: heldTokens - tokens } : rest,
          };
        });
      if (toScheme)
        updateMainSchemeState(ctx, to, (s) => ({ ...s, accelerationTokens: s.accelerationTokens + tokens }));
      else
        updateInstance(ctx, to, (i) => ({
          ...i,
          counters: { ...i.counters, [ACCELERATION_COUNTER]: (i.counters[ACCELERATION_COUNTER] ?? 0) + tokens },
        }));
      emit(ctx, { type: "countersMoved", from, to, counterType: ACCELERATION_COUNTER, amount: tokens });
    }
  }
  const held = mustInstance(ctx.state, from).counters;
  const going: readonly (readonly [string, number])[] =
    counterType === ANY_COUNTER
      ? anyCounterTake(ctx.state, from, options.amount, options.pick, ctx.deps).byType
      : Object.entries(held)
          .filter(([type]) => counterType === undefined || type === counterType)
          .map(([type, amount]) => [type, Math.min(amount, most)] as const);
  // The type the destination defines, read once: the counters arriving do not change it.
  const defined = definedCounterTypeOrNull(ctx.state, to, ctx.deps);
  for (const [type, wanted] of going) {
    if (wanted <= 0) continue;
    const arrivesAs =
      type === ACCELERATION_COUNTER ? type : (defined ?? (counterType === ANY_COUNTER ? ALL_PURPOSE_COUNTER : type));
    // A maximum on the destination (`RuleSpec counterLimit`, docs/phase7-wave9.md §3.61): only the counters it has room
    // for move. The rest have no valid destination, so they are not moved and stay on this card (RRG 1.8 "Move", p. 30).
    const amount = Math.min(wanted, counterRoom(ctx.state, ctx.deps, to, arrivesAs));
    if (amount < wanted)
      emit(ctx, {
        type: "countersNotPlaced",
        instanceId: to,
        counterType: arrivesAs,
        amount: wanted - amount,
        reason: "limit",
        fromInstanceId: from,
      });
    if (amount <= 0) continue;
    updateInstance(ctx, from, (i) => {
      const { [type]: had = 0, ...rest } = i.counters;
      return { ...i, counters: amount < had ? { ...rest, [type]: had - amount } : rest };
    });
    updateInstance(ctx, to, (i) => ({
      ...i,
      counters: { ...i.counters, [arrivesAs]: (i.counters[arrivesAs] ?? 0) + amount },
    }));
    emit(ctx, {
      type: "countersMoved",
      from,
      to,
      counterType: type,
      amount,
      ...(arrivesAs !== type ? { toCounterType: arrivesAs } : {}),
    });
    if (type !== ACCELERATION_COUNTER) moved.push({ counterType: arrivesAs, fromCounterType: type, amount });
  }
  return moved;
}

/**
 * RRG 1.8 "Uses (X 'type')" (p. 46): the keyword "is equivalent to the following constant ability: 'This card enters
 * play with X all-purpose counters. These are "type counters." If there are no all-purpose counters on this card,
 * discard this card.'" So a uses card whose last counter was moved to another card is discarded as one whose last
 * counter was removed is (`removeCounters`), or added to the victory display with Victory X (p. 46). Called once a
 * move has finished, for a card it took counters of the keyword's type from. docs/phase7-wave9.md §3.6.
 */
export function discardEmptiedUsesCard(ctx: Ctx, id: InstanceId): boolean {
  const uses = usesKeyword(ctx.state, id, ctx.deps);
  if (!uses || (mustInstance(ctx.state, id).counters[uses.counterType] ?? 0) > 0) return false;
  if (!cardsInPlay(ctx.state).includes(id)) return false;
  if (hasKeyword(ctx.state, id, "victory", ctx.deps)) leavePlay(ctx, id, { kind: "victoryDisplay" });
  else discardFromPlay(ctx, id);
  return true;
}

export function removeCounters(ctx: Ctx, id: InstanceId, counterType: string, amount: number): number {
  const instance = mustInstance(ctx.state, id);
  const removed = Math.min(amount, instance.counters[counterType] ?? 0);
  if (removed <= 0) return 0;
  updateInstance(ctx, id, (i) => ({
    ...i,
    counters: { ...i.counters, [counterType]: (i.counters[counterType] ?? 0) - removed },
  }));
  emit(ctx, { type: "counterRemoved", instanceId: id, counterType, amount: removed });
  // RRG "Uses (X 'type')": when the last counter is removed from the card, discard it — or, with Victory X, "add this
  // card to the victory display instead of discarding it" (RRG 1.8 "Victory X", p. 46; docs/phase7-wave3.md §3.4).
  const uses = usesKeyword(ctx.state, id, ctx.deps);
  if (uses && uses.counterType === counterType) {
    const left = mustInstance(ctx.state, id).counters[counterType] ?? 0;
    if (left <= 0) {
      if (hasKeyword(ctx.state, id, "victory", ctx.deps)) leavePlay(ctx, id, { kind: "victoryDisplay" });
      else discardFromPlay(ctx, id);
    }
  }
  return removed;
}

const LISTENS_FOR_DECK_RUN_OUT = new WeakMap<EngineDeps, boolean>();

/** Whether any ability in the registry triggers on `deckRanOut` (docs/phase7-wave6.md §3.60); cached per registry. */
function listensForDeckRunOut(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_DECK_RUN_OUT.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    if (!("on" in trigger) || !trigger.on) return false;
    const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
    return kinds.includes("deckRanOut");
  });
  LISTENS_FOR_DECK_RUN_OUT.set(deps, listens);
  return listens;
}

/**
 * Resets encounter deck `deckId` if it is empty and its discard pile is not (docs/phase7-wave6.md §3.60, §4.1 Q38);
 * emptied with no discard pile, the players lose instead (`loseIfEncounterCardsExhausted`).
 * RRG 1.8 "Encounter Deck" (p. 17): "If the encounter deck is empty, the encounter discard pile is immediately shuffled
 * to create a new encounter deck. When this occurs, place an acceleration token next to the main scheme deck."
 * `settlePlayerDecks` (`ctx.ts`) runs this after every move out of an encounter deck or into an encounter discard pile,
 * so the reset comes at the move that empties the deck — before the card being dealt, revealed or given as a boost card
 * is later discarded (ruling, Apr 30, 2026 (3) answer 7: "The deck is reshuffled before the currently resolving card
 * enters the discard pile"), which is why that card is not in the new deck.
 *
 * The Wrecking Crew insert, "Multiple Villains and Encounter Decks": "When a villain's encounter deck is empty,
 * shuffle its discard pile back into its encounter deck and place an acceleration token" — only that deck resets.
 *
 * "After the encounter deck resets" (Wheel of Genres) is `TriggerEvent deckRanOut { deck: "encounter", deckId }`,
 * announced between frames by the flow; recorded only when an ability in the registry listens, so a game without one
 * keeps its state. An effect or step that takes several encounter cards pauses after the card whose move reset the
 * deck, so the response resolves before the rest of it (`eachEncounterCard`, `resolve/cards.ts`; owner decision,
 * 2026-10-03, §4.1 Q58).
 */
export function resetEncounterDeckIfEmpty(ctx: Ctx, deckId: EncounterDeckId): boolean {
  // A game that has ended resets nothing (the loss below, then the rest of the move that caused it).
  if (ctx.state.outcome) return false;
  const piles = ctx.state.encounterDecks[deckId];
  if (!piles || piles.deck.length > 0 || piles.discard.length === 0) return false;
  const order = shuffleZone(ctx, { kind: "encounterDeck", deckId }, piles.discard);
  ctx.state = {
    ...ctx.state,
    encounterDecks: { ...ctx.state.encounterDecks, [deckId]: { deck: order, discard: [] } },
  };
  // The new deck's top card shows at once when the deck is kept faceup (docs/phase7-wave9.md §3.42).
  announceDeckTops(ctx);
  addAccelerationToken(ctx);
  if (listensForDeckRunOut(ctx.deps)) {
    ctx.state = {
      ...ctx.state,
      pendingDeckRunOuts: [...(ctx.state.pendingDeckRunOuts ?? []), { deck: "encounter", deckId }],
    };
  }
  return true;
}

/**
 * The players lose when a move out of encounter deck `deckId` left both it and its discard pile empty (owner decision,
 * 2026-10-03; docs/phase7-wave6.md §4.1 Q57). RRG 1.8 "Encounter Deck" (p. 17): "If there are no cards in both the
 * encounter deck and the encounter discard pile simultaneously (such as all cards from the encounter deck being in
 * play), an infinite loop occurs with an infinite number of acceleration tokens being placed next to the main scheme
 * deck. If this happens, the players lose."
 *
 * Exactly which state is checked: `settlePlayerDecks` (`ctx.ts`) calls this right after a card has left an encounter
 * deck and been placed where it was going, when that deck was not reset. So:
 * - a discard from the deck that empties it never loses: the card is in the discard pile when the check runs, and the
 *   deck resets with it;
 * - the last card dealt facedown, revealed, given as a boost card, put into play or moved to any other zone loses if
 *   the discard pile is empty at that moment, before anything else of the effect that moved it;
 * - a card moved within the deck (to its top or bottom) leaves it non-empty, and loses nothing.
 *
 * Only a move out of the deck is checked. Setup is not (Appendix II builds the deck and takes its setup cards out of it
 * before the game begins), nor is a deck that was already empty with no discard pile and is merely read — a state a
 * real game cannot be in without having passed through the move above. Separate scenario decks (`scenarioDeck` zones:
 * the show deck, the Weather deck, the Future Past deck) are other zones with their own rules and never come here.
 * With one encounter deck per villain (The Wrecking Crew), the deck that ran dry with no discard pile of its own loses.
 */
export function loseIfEncounterCardsExhausted(ctx: Ctx, deckId: EncounterDeckId): boolean {
  if (ctx.state.outcome || ctx.state.step.phase === "setup") return false;
  const piles = ctx.state.encounterDecks[deckId];
  if (!piles || piles.deck.length > 0 || piles.discard.length > 0) return false;
  endGame(ctx, { result: "loss", reason: "encounterDeckExhausted" });
  return true;
}

/**
 * The top card of an encounter deck (the active villain's unless named), or null when the deck and its discard pile
 * are both empty, or the game has ended. A deck is reset the moment it empties (`resetEncounterDeckIfEmpty`), so the
 * reset here only catches a state built another way (an older save, a test fixture).
 */
export function drawEncounterCard(
  ctx: Ctx,
  deckId: EncounterDeckId = activeEncounterDeckId(ctx.state),
): InstanceId | null {
  if (ctx.state.outcome) return null;
  resetEncounterDeckIfEmpty(ctx, deckId);
  return encounterDeckOf(ctx.state, deckId).deck[0] ?? null;
}

/**
 * Turns a villain to its other face on the same stage. Everything on the villain instance stays — damage, statuses,
 * attachments, boost cards, counters (Green Goblin insert, Risky Business "New Rules": "all attachment cards, status
 * cards, boost cards, damage, and other game elements associated with the villain remain as they are"; RRG 1.8
 * "Flip", p. 20).
 *
 * **Except the damage, when either face prints ∞ hit points** (docs/phase7-wave3.md §3.1): the dial is set to the new
 * face's hit points. RRG 1.8 "Flip" is silent on the dial, and the two products that print ∞ both reset it:
 * - The Mad Titan's Shadow rulebook, Hela (MC21 p. 20): "Flipping Hela from her Mystic side to her Wounded side and
 *   vice versa is resolved just like advancing to the next villain stage: her hit points are reset and any status
 *   cards attached to Hela remain attached."
 * - The Collector's ∞ face (`gmw` 16080b): "flip this card, then set Collector's hit point dial to his printed hit
 *   points." Resetting on the flip makes that second clause a no-op rather than leaving a window, between the two
 *   effects, in which the defeat sweep would see the old damage against the front face's hit points.
 * Onto an ∞ face the kept damage could never matter (the remaining hit points are ∞ whatever it is), so clearing it
 * there only keeps a stale number from resurfacing on the next flip.
 */
export function flipVillain(ctx: Ctx, id: InstanceId, to: VillainSideLetter): void {
  const villain = mustVillain(ctx.state, id);
  if (villain.side === to) return;
  const infinite = (side: VillainSideLetter): boolean => {
    const card = ctx.state.cardPool[villain.cardId];
    const face = card?.type === "villain" ? card.sides.find((s) => s.side === side) : undefined;
    return face?.stages[villain.stageIndex]?.infiniteHp === true;
  };
  const reset = infinite(villain.side) || infinite(to);
  ctx.state = { ...ctx.state, villains: ctx.state.villains.map((v) => (v.instanceId === id ? { ...v, side: to } : v)) };
  if (reset) updateInstance(ctx, id, (instance) => ({ ...instance, damage: 0 }));
  emit(ctx, {
    type: "villainFlipped",
    instanceId: id,
    from: villain.side,
    to,
    ...(reset ? { hitPointsReset: true } : {}),
  });
}

/**
 * Puts a villain on face `to` as the face it entered play on (`EffectSpec setVillainSide`,
 * docs/phase7-wave11-scenarios.md §S3.4). Not a flip, so nothing is revealed and no `cardFlipped` is raised; the face's
 * toughness gives a tough status card as entering play would (RRG 1.8 "Toughness", p. 45). Logged as `villainSideSet`
 * even when `to` is already up, so the log shows the draw.
 *
 * Known gap (engine call): a tough status card the previous face's toughness gave at setup step 10 is kept when the new
 * face has no toughness, although the villain is taken as having entered on the new face. No card reaches it yet
 * (Typhoid Mary's starting face, Bloody Mary, has no toughness on either stage).
 */
export function setVillainSide(ctx: Ctx, id: InstanceId, to: VillainSideLetter, random: boolean): void {
  const villain = mustVillain(ctx.state, id);
  ctx.state = { ...ctx.state, villains: ctx.state.villains.map((v) => (v.instanceId === id ? { ...v, side: to } : v)) };
  emit(ctx, { type: "villainSideSet", instanceId: id, from: villain.side, to, random });
  if (villain.side !== to) applyToughness(ctx, id);
}

/**
 * Moves the active counter (The Wrecking Crew insert, "The Active Villain"). Only an undefeated villain can hold it.
 * `reason` says why it moved in the log: an ability, or the rule that replaces a defeated active villain.
 */
export function setActiveVillain(
  ctx: Ctx,
  to: InstanceId,
  reason: "effect" | "activeVillainDefeated" | "focusedScheme" | "activationOrder" | "noActiveVillain" | "nextInRow",
): void {
  const from = ctx.state.activeVillainId;
  if (from === to) return;
  const next = mustVillain(ctx.state, to);
  if (next.defeated) return;
  const previousDeck = villainOf(ctx.state, from)?.encounterDeckId;
  ctx.state = { ...ctx.state, activeVillainId: to };
  const pile = previousDeck !== next.encounterDeckId ? encounterDeckOf(ctx.state, next.encounterDeckId) : null;
  emit(ctx, {
    type: "activeVillainChanged",
    from,
    to,
    reason,
    ...(pile ? { encounterPile: { count: pile.deck.length, discard: pile.discard } } : {}),
  });
}

/** Rewrites a main scheme's state wherever it lives: the central one, or a separate game area's (§3.1). */
export function updateMainSchemeState(
  ctx: Ctx,
  id: InstanceId,
  update: (scheme: MainSchemeState) => MainSchemeState,
): void {
  if (ctx.state.mainScheme.instanceId === id) {
    ctx.state = { ...ctx.state, mainScheme: update(ctx.state.mainScheme) };
    return;
  }
  if (ctx.state.extraMainSchemes?.some((scheme) => scheme.instanceId === id)) {
    ctx.state = {
      ...ctx.state,
      extraMainSchemes: ctx.state.extraMainSchemes.map((scheme) =>
        scheme.instanceId === id ? update(scheme) : scheme,
      ),
    };
    return;
  }
  ctx.state = {
    ...ctx.state,
    gameAreas: ctx.state.gameAreas.map((area) =>
      area.mainScheme?.instanceId === id ? { ...area, mainScheme: update(area.mainScheme) } : area,
    ),
  };
}

/**
 * Places one acceleration token, on the central main scheme unless a card names another stage
 * (`EffectSpec addAccelerationToken.target`). A constant `accelerationTokenDestination` rule may redirect it before
 * it lands ("place it here instead", The Master of Time 2B; docs/phase7-wave2.md §10.3) — read here so the
 * placement stays synchronous and the encounter-deck reset keeps its current ordering.
 *
 * A main scheme stage keeps its tokens in `MainSchemeState.accelerationTokens`; any other card in play holds them as its
 * `acceleration` counter (Tracking Prey, "place 1 acceleration token here"; RRG 1.8 "Acceleration Token", p. 5:
 * "Acceleration tokens placed on cards other than the main scheme still add threat to the main scheme during step one"
 * and "are removed from play when the card they are placed on leaves play"; docs/phase7-wave5.md §3.4). A target out of
 * play is left alone. `schemeInstanceId` is logged only when the token did not go to the central stage, so every
 * existing log line is byte-identical. "After an acceleration token is placed on this scheme" (Hapless Pedestrians 1B)
 * hears `accelerationTokenPlaced`, pushed only when an ability listens.
 */
export function addAccelerationToken(ctx: Ctx, requested?: InstanceId): void {
  // "When an acceleration token would be placed on 'the main scheme,' place it on the scheme with the glider counter"
  // (MC27 p. 17; FAQ, RRG 1.8 p. 62, for a player card's too; docs/phase7-wave5.md §3.3).
  const target =
    perPlayerTokenHolder(ctx, requested) ??
    requested ??
    gliderMainSchemeId(ctx.state, ctx.deps) ??
    ctx.state.mainScheme.instanceId;
  const redirected = accelerationTokenRedirect(ctx.state, ctx.deps, target);
  const to = redirected ?? target;
  if (redirected !== null) emit(ctx, { type: "accelerationTokenRedirected", from: target, to });
  let total: number | null = null;
  updateMainSchemeState(ctx, to, (scheme) => {
    total = scheme.accelerationTokens + 1;
    return { ...scheme, accelerationTokens: total };
  });
  if (total === null) {
    if (!cardsInPlay(ctx.state).includes(to)) return;
    addCounters(ctx, to, ACCELERATION_COUNTER, 1);
  } else {
    const central = to === ctx.state.mainScheme.instanceId;
    emit(ctx, { type: "accelerationTokenAdded", total, ...(central ? {} : { schemeInstanceId: to }) });
  }
  const placed: TriggerEvent = { kind: "accelerationTokenPlaced", instanceId: to };
  if (heard(ctx.state, ctx.deps, placed)) pushEvent(ctx, placed);
}

/**
 * With a main scheme per player, a token headed for "the main scheme" (the default, or any main scheme named) goes
 * near the villain instead, as the active villain's `acceleration` counter (MC60 p. 13: "When an acceleration token
 * would be placed on the main scheme, such as when the encounter deck is reset, place that acceleration token near the
 * villain"; docs/phase7-wave11-scenarios.md §S3.1). Null in any other game, or with no villain in play.
 */
function perPlayerTokenHolder(ctx: Ctx, requested: InstanceId | undefined): InstanceId | null {
  if (!hasPerPlayerMainSchemes(ctx.state)) return null;
  if (requested !== undefined && mainSchemeStateOf(ctx.state, requested) === undefined) return null;
  const villain = villainOf(ctx.state, ctx.state.activeVillainId);
  return villain && !villain.defeated ? villain.instanceId : null;
}

/** The counter an acceleration token is on a card that is not a main scheme (docs/phase7-wave5.md §3.4). */
export const ACCELERATION_COUNTER = "acceleration";

/**
 * Removes one acceleration token from `from`, a card in play holding one: a main scheme stage's
 * `MainSchemeState.accelerationTokens` (the central stage, one beside it, or a separate game area's), or any other
 * card's `acceleration` counter. `from` absent is the central main scheme. Nothing when the card holds none or is out
 * of play.
 *
 * RRG 1.8 "Acceleration Token" (p. 5): "Acceleration tokens on the main scheme cannot be removed from play." Only a card
 * ability that says to remove one overrides that, by the Golden Rules (p. 4: card text takes precedence over the rules
 * reference) and "Cannot" (p. 11) read with them. Which token is the effect's choice: a card's "remove an acceleration
 * token from play" binds the holder with `chooseTarget` over `{ hasAccelerationToken: true }` first (docs/phase7-wave11.md
 * §8.2 task 13). The main scheme's count is logged as `accelerationTokenAdded` with the lowered total (as the
 * encounter-deck reset logs it raised), with `schemeInstanceId` off the central stage; a counter as `counterRemoved`.
 */
export function removeAccelerationToken(ctx: Ctx, from?: InstanceId): void {
  const id = from ?? ctx.state.mainScheme.instanceId;
  const scheme = mainSchemeStates(ctx.state).find((candidate) => candidate.instanceId === id);
  if (scheme) {
    if (scheme.accelerationTokens <= 0) return;
    const total = scheme.accelerationTokens - 1;
    updateMainSchemeState(ctx, id, (state) => ({ ...state, accelerationTokens: total }));
    const central = id === ctx.state.mainScheme.instanceId;
    emit(ctx, { type: "accelerationTokenAdded", total, ...(central ? {} : { schemeInstanceId: id }) });
    return;
  }
  if (!cardsInPlay(ctx.state).includes(id)) return;
  removeCounters(ctx, id, ACCELERATION_COUNTER, 1);
}

const LISTENS_FOR_ENCOUNTER_DEALT = new WeakMap<EngineDeps, boolean>();

/**
 * Whether any ability in the registry triggers on `encounterCardDealt` (docs/phase7-wave9.md §3.12); cached per
 * registry. Encounter cards are dealt every round of every game, so nothing is recorded, announced or logged for a
 * registry with no such ability: its games keep their state and their log.
 */
function listensForEncounterDealt(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_ENCOUNTER_DEALT.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    if (!("on" in trigger) || !trigger.on) return false;
    const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
    return kinds.includes("encounterCardDealt");
  });
  LISTENS_FOR_ENCOUNTER_DEALT.set(deps, listens);
  return listens;
}

/**
 * Marks `id`, just dealt to a player as a facedown encounter card, as "first dealt to the player": revealed later it
 * counts as revealed from the encounter deck (`CardInstance.dealtFromEncounterDeck`), whatever it was dealt from. Owner
 * answer Q35 A, 2026-10-20; ruling September 14, 2026 - Ruling 1 ("first dealt to the player"); the Adam Warlock ruling
 * (docs/rulings/rrg-1-0-to-1-4/36-adam-warlock.md; owner dates it June 2, 2022). Called by every deal, not by a reveal
 * that parks a card.
 */
export function markDealtFromEncounterDeck(ctx: Ctx, id: InstanceId): void {
  updateInstance(ctx, id, (i) => (i.dealtFromEncounterDeck === true ? i : { ...i, dealtFromEncounterDeck: true }));
}

/**
 * The log's `encounterCardDealt` for `id` dealt to `playerId`, passed to the deal's `moveCard` so it follows the
 * `cardMoved` before any reset or loss the move sets off. Every path that deals one logs it, listener or not.
 */
export const encounterCardDealtEvent = (
  playerId: PlayerId,
  id: InstanceId,
  source: EncounterDealSource,
): GameEvent => ({ type: "encounterCardDealt", playerId, instanceId: id, source });

/**
 * Records that `playerId` was dealt the facedown encounter card `id`, for the flow to announce between frames
 * (`TriggerEvent encounterCardDealt`, `announceEncounterCardsDealt`), when an ability listens. Called by every path
 * that deals one: `dealEncounterCardTo` with a source, and a card's "deal [this card] to a player as a facedown
 * encounter card" (`dealAsEncounterCards`, and `leaveNow` for one dealt from play). Returns whether it was recorded.
 */
export function recordEncounterCardDealt(
  ctx: Ctx,
  playerId: PlayerId,
  id: InstanceId,
  source: EncounterDealSource,
): boolean {
  if (!listensForEncounterDealt(ctx.deps)) return false;
  ctx.state = {
    ...ctx.state,
    pendingEncounterDealt: [...(ctx.state.pendingEncounterDealt ?? []), { playerId, instanceId: id, source }],
  };
  return true;
}

/**
 * Takes the top card of the encounter deck and puts it facedown in front of `playerId` (RRG 1.8 "Deal, Deal an
 * Encounter Card", p. 15). `source`: what dealt it, announced as `encounterCardDealt` when an ability listens
 * (`recordEncounterCardDealt`). `null`: the rules have the player reveal another card, with no deal, and the caller
 * reveals it at once: "reveal an additional encounter card" for an obligation that cannot be given (RRG 1.8
 * "Obligation", p. 30). The surge keyword's card is a deal (`surge`; RRG 1.8 "Surge", p. 42; docs/phase7-wave9.md
 * §4.1 Q19), and so is the card that replaces one the unique rule turned away (`uniqueRule`; "Unique Icon", p. 46;
 * §4.1 Q38).
 */
export function dealEncounterCardTo(
  ctx: Ctx,
  playerId: PlayerId,
  source: EncounterDealSource | null,
): InstanceId | null {
  const id = drawEncounterCard(ctx);
  if (!id) return null;
  updateInstance(ctx, id, (i) => ({ ...i, faceup: false }));
  const logged = source !== null ? encounterCardDealtEvent(playerId, id, source) : undefined;
  moveCard(ctx, id, { kind: "dealtEncounter", playerId }, "bottom", logged);
  if (source !== null) {
    markDealtFromEncounterDeck(ctx, id);
    recordEncounterCardDealt(ctx, playerId, id, source);
  }
  return id;
}

const LISTENS_FOR_ENCOUNTER_BEING_DEALT = new WeakMap<EngineDeps, boolean>();

/**
 * Whether any ability in the registry triggers on `encounterCardBeingDealt` (docs/phase7-wave9.md §3.45); cached per
 * registry. Encounter cards are dealt every round of every game, so nothing is read or announced for a registry with
 * no such ability.
 */
function listensForEncounterBeingDealt(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_ENCOUNTER_BEING_DEALT.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    if (!("on" in trigger) || !trigger.on) return false;
    const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
    return kinds.includes("encounterCardBeingDealt");
  });
  LISTENS_FOR_ENCOUNTER_BEING_DEALT.set(deps, listens);
  return listens;
}

type EncounterCardBeingDealt = Extract<TriggerEvent, { kind: "encounterCardBeingDealt" }>;

/**
 * The "would be dealt an encounter card" event of a deal about to be made (`TriggerEvent encounterCardBeingDealt`,
 * docs/phase7-wave9.md §3.45; RRG 1.8 "'Would'", p. 48), when an ability could react to it (`heard`); else null, and
 * the caller deals at once. Like every other optional announcement, a game no ability of which can answer keeps its
 * log, its state and its replay.
 */
export function encounterDealAwaitingInterrupt(
  ctx: Ctx,
  playerId: PlayerId,
  source: EncounterDealSource,
  sourceInstanceId: InstanceId | null,
  /** The deal of a named card (`EffectSpec dealAsEncounterCard`) rather than of the deck's top card. */
  named?: EncounterCardBeingDealt["named"],
): EncounterCardBeingDealt | null {
  if (!listensForEncounterBeingDealt(ctx.deps)) return null;
  const event: EncounterCardBeingDealt = {
    kind: "encounterCardBeingDealt",
    playerId,
    source,
    sourceInstanceId,
    ...(named ? { named } : {}),
  };
  return heard(ctx.state, ctx.deps, event) ? event : null;
}

/**
 * Deals `playerId` the top card of the encounter deck (`dealEncounterCardTo`), through its "would be dealt" interrupt
 * window when an ability could react (`encounterDealAwaitingInterrupt`): the event goes on the stack, its apply step
 * makes the deal, and this returns true, for a caller that deals several cards to stop and deal the rest once that
 * frame has left the stack. Each card has its own window (RRG 1.8 "Triggering Condition", p. 45), read against the
 * game as the card before it left it. Returns false when the card was dealt at once (or there was none to deal).
 *
 * For the callers that own what is on top of the stack (a step, an effect being applied). A deal made in the middle
 * of another move (`resetPlayerDeck`) is queued instead (`GameState.pendingEncounterDeals`).
 */
export function dealEncounterCardOrAnnounce(
  ctx: Ctx,
  playerId: PlayerId,
  source: EncounterDealSource,
  sourceInstanceId: InstanceId | null,
): boolean {
  const event = encounterDealAwaitingInterrupt(ctx, playerId, source, sourceInstanceId);
  if (!event) {
    dealEncounterCardTo(ctx, playerId, source);
    return false;
  }
  pushEvent(ctx, event);
  return true;
}

/** RRG "Player Deck": an emptied deck reshuffles and costs that player a facedown encounter card. */
function resetPlayerDeck(ctx: Ctx, playerId: PlayerId): boolean {
  const player = mustPlayer(ctx.state, playerId);
  if (player.discard.length === 0) return false;
  const order = shuffleZone(ctx, { kind: "deck", playerId }, player.discard);
  updatePlayer(ctx, playerId, (p) => ({ ...p, deck: order, discard: [] }));
  emit(ctx, { type: "playerDeckReset", playerId });
  // The new deck's top card shows before the encounter card is dealt (docs/phase7-wave8.md §3.48).
  announceDeckTops(ctx);
  // Announced between frames by the flow (`TriggerEvent deckRanOut`, docs/phase7-wave4.md §3.11).
  ctx.state = {
    ...ctx.state,
    pendingDeckRunOuts: [...(ctx.state.pendingDeckRunOuts ?? []), { deck: "player", playerId }],
  };
  // "When a player would be dealt an encounter card" (docs/phase7-wave9.md §3.45): this runs in the middle of the move
  // that emptied the deck, so a deal an ability could interrupt waits for the flow to put it on the stack
  // (`announceEncounterDealsWaiting`), above the deck's own "after your deck runs out" announcement: the deal is part
  // of the deck running out (RRG 1.8 "Player Deck", p. 33).
  const waiting = encounterDealAwaitingInterrupt(ctx, playerId, "deckReset", null);
  if (waiting) {
    const { kind: _, ...deal } = waiting;
    ctx.state = { ...ctx.state, pendingEncounterDeals: [...(ctx.state.pendingEncounterDeals ?? []), deal] };
  } else dealEncounterCardTo(ctx, playerId, "deckReset");
  return true;
}

/**
 * Resets `playerId`'s deck if it is empty and their discard pile is not (`settlePlayerDecks`, `ctx.ts`, runs it after
 * every move that could make that true). An eliminated player's zones are leaving the game, so never theirs.
 */
export function resetPlayerDeckIfEmpty(ctx: Ctx, playerId: PlayerId): boolean {
  const player = ctx.state.players.find((p) => p.playerId === playerId);
  if (!player || player.eliminated || player.deck.length > 0) return false;
  return resetPlayerDeck(ctx, playerId);
}

/**
 * How many times `playerId`'s deck has been reset so far in this command. A discard from the deck compares it before
 * and after each card: "If the player's deck empties while the player was discarding cards from their deck, no further
 * cards are discarded from the newly shuffled deck" (RRG 1.8 "Player Deck", p. 33).
 */
export const playerDeckResets = (ctx: Ctx, playerId: PlayerId): number =>
  ctx.events.filter((event) => event.type === "playerDeckReset" && event.playerId === playerId).length;

/**
 * The top card of a player's deck. A deck is reset the moment it empties (`settlePlayerDecks`), so it is only found
 * empty here when the discard pile was empty too, or in a state built before that rule (a save, a test's surgery): it
 * is reset here then. Null if deck and discard are both empty.
 */
export function takeTopOfDeck(ctx: Ctx, playerId: PlayerId): InstanceId | null {
  if (mustPlayer(ctx.state, playerId).deck.length === 0 && !resetPlayerDeck(ctx, playerId)) return null;
  return mustPlayer(ctx.state, playerId).deck[0] ?? null;
}

/**
 * What discarded a card from a player's deck (`TriggerEvent cardDiscardedFromDeck`, docs/phase7-wave7.md §3.55): the
 * card whose effect or cost did, and the bound set the discarding ability keeps of the cards "discarded this way", if
 * it keeps one (`DeckDiscard.boundOn`).
 */
export interface DeckDiscarder {
  readonly sourceInstanceId: InstanceId | null;
  readonly boundOn?: DeckDiscard["boundOn"];
}

const LISTENS_FOR_TUCKED_DISCARD = new WeakMap<EngineDeps, boolean>();

/**
 * Whether any ability in the registry triggers on `tuckedCardDiscarded` (docs/phase7-wave9.md §3.40 (b)); cached per
 * registry. Nothing is read, recorded or announced for a registry with no such ability: its games keep their state
 * and their log.
 */
export function listensForTuckedDiscard(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_TUCKED_DISCARD.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    if (!("on" in trigger) || !trigger.on) return false;
    const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
    return kinds.includes("tuckedCardDiscarded");
  });
  LISTENS_FOR_TUCKED_DISCARD.set(deps, listens);
  return listens;
}

/** What a host of tucked cards is (`TuckHostKind`): an identity card, hero or alter-ego side up, or any other card. */
export function tuckHostKind(state: GameState, hostId: InstanceId): TuckHostKind {
  const host = getInstance(state, hostId);
  // A hero in play as a minion is no player's identity (docs/phase7-wave9.md §3.30).
  return host && state.cardPool[host.cardId]?.type === "hero_identity" && !isSeatlessIdentity(state, hostId)
    ? "identity"
    : "other";
}

/**
 * The player a host of tucked cards speaks to: its controller, or the "you" the rules give an uncontrolled card (an
 * obligation, an attachment on a player card: `uncontrolledYouOf`). Null for any other card (a scheme, an enemy).
 */
export const tuckHostPlayer = (state: GameState, hostId: InstanceId): PlayerId | null =>
  controllerOf(state, hostId) ?? uncontrolledYouOf(state, hostId);

/**
 * The card `id` is tucked under, when an ability in the registry hears a tucked card's discard
 * (`listensForTuckedDiscard`); else null, unread. Called before a move that may discard it, for `recordTuckedDiscard`.
 */
export function tuckedHostToRecord(ctx: Ctx, id: InstanceId): InstanceId | null {
  if (!listensForTuckedDiscard(ctx.deps)) return null;
  const zone = locateCard(ctx.state, id);
  return zone?.kind === "tucked" ? zone.hostInstanceId : null;
}

/**
 * The one place a tucked card's discard is recorded for its `tuckedCardDiscarded` announcement
 * (docs/phase7-wave9.md §3.40 (b); `GameState.pendingTuckedDiscards`, announced between frames by
 * `announceTuckedDiscards`). Called right after the move by every path that discards a tucked card, with the host it
 * was under (`tuckedHostToRecord`, read before the move): `moveCardsTo` to a discard pile (an effect's `moveCards` and
 * the `discardTucked` cost alike, so both are heard with one notion of the cause), and the game's own discards of the
 * cards under a card that leaves play (`leaveNow`, `removeDefeatedVillain`) or flips to another type
 * (`flipToOtherFace`).
 *
 * `sourceCardId` and `asCost` are what the move's caller already passes for `leaveCauseSide`. The side recorded is the
 * source card's, for a cost too (`TriggerEvent tuckedCardDiscarded.by`; §4.1 Q7), with `how` saying which it was. A
 * card that did not reach a discard pile (a scenario deck with none sends its card home) was not discarded, and
 * nothing is recorded.
 */
export function recordTuckedDiscard(
  ctx: Ctx,
  id: InstanceId,
  hostId: InstanceId | null,
  cause: {
    readonly sourceInstanceId?: InstanceId | null;
    readonly sourceCardId?: CardId;
    readonly asCost?: boolean;
  } = {},
): void {
  if (hostId === null || !listensForTuckedDiscard(ctx.deps)) return;
  const at = locateCard(ctx.state, id)?.kind;
  if (at !== "discard" && at !== "encounterDiscard" && at !== "separateDiscard" && at !== "scenarioDiscard") return;
  const by = leaveCauseSide(ctx.state, cause.sourceCardId);
  const discard: TuckedDiscard = {
    instanceId: id,
    hostInstanceId: hostId,
    sourceInstanceId: cause.sourceInstanceId ?? null,
    playerId: tuckHostPlayer(ctx.state, hostId),
    under: tuckHostKind(ctx.state, hostId),
    ...(by ? { by } : {}),
    how: cause.sourceCardId === undefined ? "rule" : cause.asCost ? "cost" : "effect",
  };
  ctx.state = { ...ctx.state, pendingTuckedDiscards: [...(ctx.state.pendingTuckedDiscards ?? []), discard] };
}

const LISTENS_FOR_DECK_DISCARD = new WeakMap<EngineDeps, boolean>();

/**
 * Whether any ability in the registry triggers on `cardDiscardedFromDeck` (docs/phase7-wave7.md §3.55); cached per
 * registry. Cards are milled from player decks in most games, so nothing is recorded, logged or announced for a
 * registry with no such ability: its games keep their state and their log.
 */
export function listensForDeckDiscard(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_DECK_DISCARD.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    if (!("on" in trigger) || !trigger.on) return false;
    const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
    return kinds.includes("cardDiscardedFromDeck");
  });
  LISTENS_FOR_DECK_DISCARD.set(deps, listens);
  return listens;
}

/**
 * The one place a discard from a player's deck is recorded for its `cardDiscardedFromDeck` announcement
 * (docs/phase7-wave7.md §3.55; `GameState.pendingDeckDiscards`, announced between frames by `announceDeckDiscards`).
 * Every path that discards from a player deck calls it right after the move, with the card that was in `playerId`'s
 * deck and was sent to that player's discard pile: `discardFromDeckAsCost`, `EffectSpec discardDeckUntil` and
 * `moveCardsTo` (a `moveCards` to the discard pile, from a player card or an encounter card alike; owner decision,
 * 2026-10-05, §4.1 Q31).
 *
 * Where the card is now says what the discard did: in the discard pile, or, when it was the deck's last card, in the
 * new deck the reset made at that move (`settlePlayerDecks`; `at: "deck"`, §4.1 Q33). Anywhere else (a separate deck's
 * card sent home, `noDiscardPileDeckFor`) it was not discarded to that pile, and nothing is recorded. The announcement
 * is recorded only in a game with an ability that hears one (`listensForDeckDiscard`).
 */
export function recordDeckDiscard(ctx: Ctx, playerId: PlayerId, id: InstanceId, by: DeckDiscarder): void {
  const player = ctx.state.players.find((p) => p.playerId === playerId);
  if (!player) return;
  const at = player.discard.includes(id) ? "discard" : player.deck.includes(id) ? "deck" : null;
  if (at === null) return;
  // The frame that keeps a set of these cards also keeps whose deck each came from (`deckDiscardsSlot`), which a
  // count of their icons reads (`countedResourcesOf`, docs/phase7-wave7.md §3.56).
  if (by.boundOn) addFrameSlots(ctx, by.boundOn.frameId, { [deckDiscardsSlot(playerId)]: [id] });
  if (!listensForDeckDiscard(ctx.deps)) return;
  emit(ctx, { type: "cardDiscardedFromDeck", playerId, instanceId: id, by: by.sourceInstanceId, at });
  const discard: DeckDiscard = {
    playerId,
    instanceId: id,
    sourceInstanceId: by.sourceInstanceId,
    at,
    ...(by.boundOn ? { boundOn: by.boundOn } : {}),
  };
  ctx.state = { ...ctx.state, pendingDeckDiscards: [...(ctx.state.pendingDeckDiscards ?? []), discard] };
}

const LISTENS_FOR_ENCOUNTER_DECK_DISCARD = new WeakMap<EngineDeps, boolean>();

/**
 * Whether any ability in the registry triggers on a card discarded from the top of an encounter deck
 * (docs/phase7-wave9.md §3.43 (b)); cached per registry. Encounter cards are discarded from the deck in most games, so
 * nothing is recorded, logged or announced for a registry with no such ability: its games keep their state and their
 * log, a registry that listens for a player deck's discards included.
 */
export function listensForEncounterDeckDiscard(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_ENCOUNTER_DECK_DISCARD.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    return "on" in trigger && trigger.on !== undefined && hearsEncounterDeckDiscard(trigger.on);
  });
  LISTENS_FOR_ENCOUNTER_DECK_DISCARD.set(deps, listens);
  return listens;
}

/**
 * What discarded a card from the top of an encounter deck (`TriggerEvent cardDiscardedFromDeck`, `deck: "encounter"`):
 * the card whose effect or cost did (`how`), and the bound set the discarding ability keeps of the cards "discarded
 * this way", if it keeps one (`DeckDiscard.boundOn`).
 */
export interface EncounterDeckDiscarder {
  readonly sourceInstanceId: InstanceId | null;
  readonly how: "effect" | "cost";
  readonly boundOn?: DeckDiscard["boundOn"];
}

/**
 * The one place a discard from the top of an encounter deck is recorded for its `cardDiscardedFromDeck` announcement
 * (docs/phase7-wave9.md §3.43 (b); `GameState.pendingDeckDiscards`, announced between frames by
 * `announceDeckDiscards`, in the same list and the same shared window as a player deck's). Every path that discards
 * off the top of an encounter deck calls it right after the move, with the deck the card was in:
 * `discardTopOfEncounterDeck`, `EffectSpec discardEncounterUntil`, the `encounterLookDiscard` cost and `moveCardsTo`.
 *
 * Where the card is now says what the discard did: in a discard pile (its own: the deck's, or its owner's for a
 * player card that was in the deck, `discardZoneFor`), or, when it was the deck's last card, in the new deck the
 * reset made at that move (`resetEncounterDeckIfEmpty`; `at: "deck"`). Anywhere else it was not discarded, and nothing
 * is recorded. Nothing is recorded either in a game with no ability that hears one
 * (`listensForEncounterDeckDiscard`).
 *
 * `by` on the record is the side of the source card, for a cost too (`leaveCauseSide` leaves a cost's side out for
 * "an encounter card ability discards …"; here `how` says which it was, as on `tuckedCardDiscarded`).
 */
export function recordEncounterDeckDiscard(
  ctx: Ctx,
  deckId: EncounterDeckId,
  id: InstanceId,
  by: EncounterDeckDiscarder,
): void {
  if (!listensForEncounterDeckDiscard(ctx.deps)) return;
  const at = encounterDeckDiscardAt(ctx.state, deckId, id);
  if (at === null) return;
  const source = by.sourceInstanceId ? getInstance(ctx.state, by.sourceInstanceId) : undefined;
  const side = leaveCauseSide(ctx.state, source?.cardId);
  emit(ctx, {
    type: "cardDiscardedFromEncounterDeck",
    deckId,
    instanceId: id,
    by: by.sourceInstanceId,
    how: by.how,
    at,
  });
  const discard: DeckDiscard = {
    playerId: null,
    encounterDeckId: deckId,
    instanceId: id,
    sourceInstanceId: by.sourceInstanceId,
    at,
    ...(side ? { by: side } : {}),
    how: by.how,
    ...(by.boundOn ? { boundOn: by.boundOn } : {}),
  };
  ctx.state = { ...ctx.state, pendingDeckDiscards: [...(ctx.state.pendingDeckDiscards ?? []), discard] };
}

/**
 * "Discard the top card of your deck →" as a cost (`AbilityCost.discardFromDeck`; docs/phase7-wave3.md §3.33). A deck
 * this cost empties is reset at once (`settlePlayerDecks`; ruling, Apr 30, 2026 (3) answer 7), so its facedown
 * encounter card is dealt before the ability's effects resolve, and the discarding stops there (RRG 1.8 "Player Deck",
 * p. 33: "no further cards are discarded from the newly shuffled deck"). `planCost` has already refused a deck that
 * cannot supply every card. Each card moved is logged as `cardMoved`, and recorded as a discard from the deck by `by`,
 * the card whose cost it is (`recordDeckDiscard`).
 */
export function discardFromDeckAsCost(
  ctx: Ctx,
  playerId: PlayerId,
  count: number,
  by: DeckDiscarder = { sourceInstanceId: null },
): readonly InstanceId[] {
  const discarded: InstanceId[] = [];
  for (let i = 0; i < count; i++) {
    const top = takeTopOfDeck(ctx, playerId);
    if (!top) break;
    const resets = playerDeckResets(ctx, playerId);
    moveCard(ctx, top, { kind: "discard", playerId }, "top");
    recordDeckDiscard(ctx, playerId, top, by);
    discarded.push(top);
    if (playerDeckResets(ctx, playerId) > resets) break;
  }
  return discarded;
}

/**
 * Draws one card at a time. A deck the draw empties is reset at once, after the draw is logged, and the drawing goes on
 * from the new deck (RRG 1.8 "Player Deck", p. 33: "the player continues to draw cards up to the specified number").
 * A drawn obligation goes to the play area (`drawOne`) and still counts as one of the `count` cards drawn.
 */
export function drawCards(ctx: Ctx, playerId: PlayerId, count: number): readonly InstanceId[] {
  const drawn: InstanceId[] = [];
  for (let i = 0; i < count; i++) {
    const card = drawOne(ctx, playerId);
    if (card === null) break;
    drawn.push(card);
  }
  return drawn;
}

/**
 * Draws one card at a time until `playerId`'s hand holds `target()` cards: refilling to hand size. That is the
 * end-of-phase draw ("checking after each card is drawn whether they are at their hand size", RRG 1.8 "Hand Size",
 * p. 21) and "draw up to your hand size" effects. The setup draw and the mulligan are counted draws instead
 * (`flow.ts`; docs/campaign-mode-design.md Q20).
 * `target` is read again after every card, so a drawn Martial Law's "Your hand size is reduced by 1" counts from the
 * next card on. A drawn obligation is not in hand, so the drawing goes on past it (RRG 1.8 "Obligation", p. 30: "unless
 * they are refilling their hand to their hand size"). Every card drawn leaves deck and discard for good (a reset
 * reshuffles only the discard pile), so this stops at the latest when both are empty.
 *
 * Returns false when it stopped early: a drawn card's arrival put something on the stack (a drawn obligation entering
 * play) or is heard as entering the hand (Shapeshifter Surprise's Forced Response). The caller lets that resolve and
 * calls this again, which goes on drawing to the target (RRG 1.8 "Hand Size", p. 21, "one at a time").
 */
export function drawUpTo(
  ctx: Ctx,
  playerId: PlayerId,
  target: () => number,
  /** Which refill this is (`RefillHeldEncounterCard.refill`): its held encounter cards are its own, not the player's. */
  refill: string,
): boolean {
  const recorded = ctx.state.pendingEncounterFromDeck?.length ?? 0;
  // Cards that do not count toward hand size do not fill it (docs/phase7-wave5.md §3.18).
  while (handCountTowardHandSize(ctx.state, playerId, ctx.deps) < target()) {
    const depth = ctx.state.stack.length;
    const entered = ctx.state.pendingEnteredHand?.length ?? 0;
    if (drawOne(ctx, playerId) === null) break;
    // One card at a time: an ability the card's arrival triggers resolves before the next card is drawn (RRG 1.8 "Hand
    // Size", p. 21; ruling Aug 14, 2025). The caller runs this again once it has resolved.
    if (ctx.state.stack.length > depth || enteredHandIsHeard(ctx, entered)) {
      holdRefillEncounterCards(ctx, recorded, refill);
      return false;
    }
  }
  releaseRefillEncounterCards(ctx, refill);
  return true;
}

/** Whether a card recorded as entering a hand since `from` (`pendingEnteredHand`) has an ability that answers it. */
function enteredHandIsHeard(ctx: Ctx, from: number): boolean {
  return (ctx.state.pendingEnteredHand ?? [])
    .slice(from)
    .some((entered) => heard(ctx.state, ctx.deps, { kind: "cardEntersHand", ...entered }));
}

/**
 * A refill stopping early holds back the encounter cards it drew (recorded from index `from` on), so the flow does not
 * deal them while the refill waits. RRG 1.8 "Hand Size" (p. 21) supersedes MC27's "drawn simultaneously" for a refill:
 * cards are drawn one at a time (ruling Aug 14, 2025). MC27's separate instruction to deal the drawn encounter cards
 * afterward ("Afterward, deal each encounter card drawn during that process", MC27 p. 21) still applies, because it does
 * not conflict with drawing one at a time. The MC27 answer covers any multi-card draw from a game step or card ability,
 * and RRG p. 21's one-at-a-time rule covers only drawing up to hand size, so a plain "draw 3" is still simultaneous.
 */
function holdRefillEncounterCards(ctx: Ctx, from: number, refill: string): void {
  const pending = ctx.state.pendingEncounterFromDeck ?? [];
  const drawn = pending.slice(from);
  if (drawn.length === 0) return;
  const kept = pending.slice(0, from);
  const { pendingEncounterFromDeck: _, ...rest } = ctx.state;
  ctx.state = {
    ...rest,
    ...(kept.length > 0 ? { pendingEncounterFromDeck: kept } : {}),
    refillHeldEncounterFromDeck: [
      ...(ctx.state.refillHeldEncounterFromDeck ?? []),
      ...drawn.map((card) => ({ ...card, refill })),
    ],
  };
}

/**
 * A refill that has finished (or will not go on: its player was eliminated) hands back the encounter cards it held,
 * ahead of any recorded since, to be dealt now. Only its own: a refill nested in another's pause for the same player (a
 * drawn card's "after this enters your hand, draw up to your hand size") leaves the outer refill's cards held until
 * that one finishes too (MC27 p. 21 FAQ: "Afterward").
 */
export function releaseRefillEncounterCards(ctx: Ctx, refill: string): void {
  const held = ctx.state.refillHeldEncounterFromDeck ?? [];
  const mine = held.filter((card) => card.refill === refill);
  if (mine.length === 0) return;
  const others = held.filter((card) => card.refill !== refill);
  const { refillHeldEncounterFromDeck: _, ...rest } = ctx.state;
  ctx.state = {
    ...rest,
    ...(others.length > 0 ? { refillHeldEncounterFromDeck: others } : {}),
    pendingEncounterFromDeck: [
      ...mine.map(({ refill: _refill, ...card }) => card),
      ...(ctx.state.pendingEncounterFromDeck ?? []),
    ],
  };
}

/**
 * Draws the top card of `playerId`'s deck and returns it; null when there is none. An obligation in a player deck (The Rise of Red
 * Skull's expert campaign sets, MC10 p. 17) is drawn but never reaches the hand: "If a player draws an obligation card
 * from their player deck, they place that obligation into their play area" (RRG 1.8 "Obligation", p. 30). It is still
 * an encounter card (MC10 p. 17), so it enters play as a revealed obligation does (`enterPlayOnReveal`): faceup,
 * controlled by nobody (the play area holding it makes it that player's, `useAbility`'s obligation check), and
 * announced as entering play. It is placed, not revealed, so no "When Revealed" ability resolves.
 *
 * The exception is an obligation whose own text is about being in the hand ("Forced Response: After this card enters
 * your hand, reveal it. Then, draw 1 card."; `staysInHand`, which already reads that text on every other encounter
 * card): drawing it is it entering the hand, so it is drawn into the hand like any card and its own ability does the
 * rest. Owner decision, 2026-10-08 (docs/phase7-wave8.md §4.1 row 76), read through RRG 1.8 "The Golden Rules"
 * (p. 4): "If the text of a card … directly contradicts the text of … the Rules Reference …, the text of the card …
 * takes precedence." No FFG ruling says a draw counts as entering the hand for such an obligation; p. 30 above stays
 * the rule for every obligation without that text.
 */
function drawOne(ctx: Ctx, playerId: PlayerId): InstanceId | null {
  const top = takeTopOfDeck(ctx, playerId);
  if (!top) return null;
  const obligation = mustCardOf(ctx.state, top).type === "obligation" && !staysInHand(ctx.state, ctx.deps, top);
  const to: ZoneId = obligation ? { kind: "playArea", playerId } : { kind: "hand", playerId };
  const from = relocateCard(ctx, top, to);
  emit(ctx, { type: "cardDrawn", playerId, instanceId: top });
  if (obligation) {
    updateInstance(ctx, top, (i) => ({ ...i, faceup: true, controllerId: null }));
    emit(ctx, { type: "drawnObligationPlaced", playerId, instanceId: top });
  }
  // An encounter card drawn into the hand (Mysterio, docs/phase7-wave5.md §3.5) is recorded for the flow to announce.
  settlePlayerDecks(ctx, from, to, top);
  if (obligation) pushEvent(ctx, { kind: "cardEntersPlay", instanceId: top, playerId });
  return top;
}

/**
 * Every discard from a hand (an effect's or cost's pick, a random discard, the end-of-phase discard) goes through here.
 * A player card goes to that player's discard pile. An encounter card held in a hand (Mystique's treacheries,
 * no owner; `RuleSpec staysInHand`; MC32 p. 7: "When you discard a treachery card from your hand … it is placed in the
 * encounter discard pile") goes to its home's discard pile, faceup (docs/phase7-wave6.md §3.10). A player card held in a
 * hand that is not its owner's (`takeIntoHand.keepOwner`) goes to its owner's discard pile: RRG 1.8 "Ownership and
 * Control" (p. 31), "That card is discarded from a player's hand, it is placed in its owner's discard pile". The log's
 * `cardDiscardedFromHand` names the player whose hand it left either way.
 */
export function discardFromHand(ctx: Ctx, playerId: PlayerId, id: InstanceId): void {
  const ownerId = getInstance(ctx.state, id)?.ownerId ?? null;
  if (ownerId === null) {
    moveCard(ctx, id, discardZoneFor(ctx.state, id), "top");
    updateInstance(ctx, id, (i) => ({ ...i, faceup: true }));
    emit(ctx, { type: "cardDiscardedFromHand", playerId, instanceId: id });
    return;
  }
  if (ownerId !== playerId) {
    moveCard(ctx, id, discardZoneFor(ctx.state, id), "top");
    updateInstance(ctx, id, (i) => ({ ...i, controllerId: ownerId }));
    emit(ctx, { type: "cardDiscardedFromHand", playerId, instanceId: id });
    return;
  }
  moveCard(ctx, id, { kind: "discard", playerId }, "top");
  emit(ctx, { type: "cardDiscardedFromHand", playerId, instanceId: id });
}

/**
 * "Discard N cards at random from your hand", one card at a time with the game's seeded RNG, so a replay discards the
 * same cards. Stops early when no eligible card is left; a hand of one still discards it (ruling, Feb 28, 2026 (4)).
 * `exclude` keeps cards out of the pick (the card whose cost this is). Returns the discarded cards in order.
 */
export function discardRandomFromHand(
  ctx: Ctx,
  playerId: PlayerId,
  amount: number,
  exclude: readonly InstanceId[] = [],
): readonly InstanceId[] {
  const discarded: InstanceId[] = [];
  for (let i = 0; i < amount; i++) {
    const hand = mustPlayer(ctx.state, playerId).hand.filter((id) => !exclude.includes(id));
    if (hand.length === 0) break;
    const [index, rng] = nextInt(ctx.state.rng, hand.length);
    ctx.state = { ...ctx.state, rng };
    const picked = hand[index];
    if (!picked) break;
    discardFromHand(ctx, playerId, picked);
    discarded.push(picked);
  }
  return discarded;
}

/**
 * Sends a card in play to the discard pile its `home` names (its owner's, or its encounter deck's). `sourceCardId`: the
 * card whose ability discards it, if any (`permanentStopsLeaving`); `asCost`: as that ability's cost (`leaveCauseSide`).
 */
export function discardFromPlay(ctx: Ctx, id: InstanceId, sourceCardId?: CardId, asCost = false): void {
  leavePlay(ctx, id, discardZoneFor(ctx.state, id), "top", true, undefined, sourceCardId, asCost);
}

/**
 * `discardFromPlay` for a card leaving play *with* another card and because of it (an attachment as its host leaves, a
 * villain removed or flipped): no "when this leaves play" window of its own before it moves (`leavePlayAtOnce`).
 */
export function discardAtOnce(ctx: Ctx, id: InstanceId): void {
  leavePlayAtOnce(ctx, id, discardZoneFor(ctx.state, id), "top", true, true);
}

/**
 * An attachment whose host leaves play: `leaveNow`'s attachment loop, and the host steps whose host leaves play without
 * going through `leavePlay` (a villain removed, set aside or defeated while others remain, a main scheme stage
 * removed), so every way a host leaves treats its attachments alike (docs/phase7-wave5.md §4.1 Q50):
 * - one whose own leaving an interrupt cancelled (`leavingCancelled`) does not leave play (RRG 1.8 "Cancel", p. 11;
 *   §4.1 Q53), and since its host does, it is unattached in play (RRG 1.8 "Attach To", p. 8, cannot keep it on a card
 *   out of play);
 * - one that can leave play is discarded with its host (`discardAtOnce`);
 * - a permanent or "cannot leave play" one stays in play (`staysInPlayWithoutHost`): a player card is unattached into
 *   its controller's play area (§3.30); a permanent encounter attachment resolves its "attach to" text again and
 *   moves to that host (`rehostPermanentAttachment`, docs/phase7-wave10.md §3.19; MC56 p. 20), and so does a
 *   player's permanent upgrade that prints one; an unowned permanent encounter card with no such host waits in play,
 *   unattached, for the next villain when its "attach to" names one and no villain is in play (`waitsForVillainHost`,
 *   ruling May 10, 2024 (165)), and is otherwise removed from the game; so is a player's permanent card with no such
 *   host (`removedWithoutHost`), unless its own text answers its host leaving. Through `leaveNow` itself rather than
 *   `leavePlayAtOnce`.
 *   The host leaving is a game rule with no source card, so Permanent's own-set exception (§4.1 Q46) never applies
 *   here.
 */
export function discardWithLeavingHost(ctx: Ctx, id: InstanceId): void {
  if (leavingCancelled(ctx.state, id)) unattachInPlay(ctx, id);
  else if (!staysInPlayWithoutHost(ctx, id)) discardAtOnce(ctx, id);
  else if (rehostPermanentAttachment(ctx, id, getInstance(ctx.state, id)?.attachedTo ?? null, true)) return;
  else if (removedWithoutHost(ctx.state, ctx.deps, id))
    leaveNow(ctx, id, { kind: "removedFromGame" }, "top", false, true);
  else unattachInPlay(ctx, id);
}

/**
 * A host's attachments in the order its move takes them: as attached, except that those an interrupt sent to a separate
 * deck (`withHost.toSeparateDeck`, docs/phase7-wave11.md §3.3) come in the order their replacements resolved, after the
 * rest, so that each goes to the bottom of the deck after the one resolved before it. A copy either way.
 */
export function inLeavingOrder(state: GameState, ids: readonly InstanceId[]): readonly InstanceId[] {
  const rank = (id: InstanceId) => separateDeckWithHost(state, id)?.order ?? -1;
  return [...ids].sort((a, b) => rank(a) - rank(b));
}

/**
 * Whether this card's own leaving of play, still on the stack, was cancelled by an interrupt: RRG 1.8 "Cancel" (p. 11)
 * — "the canceled effect is not considered to have occurred" — so a host's move or change that would take it along
 * (`leavePlayAtOnce`, `leaveNow`'s attachment loop) leaves it in play (docs/phase7-wave5.md §4.1 Q53). A cancelled
 * leaving stays on the stack until its frame finishes, which is where a leaving that carries its host's change runs it
 * (`runCarriedHostStep`) and where a host leaving in the same step moves.
 */
export function leavingCancelled(state: GameState, id: InstanceId): boolean {
  return leavingFrameFor(state, id)?.cancelled === true;
}

/** Whether this card's own leaving of play is on the stack and not cancelled: it is about to leave, though still in play. */
export function leavingPlayPending(state: GameState, id: InstanceId): boolean {
  const leaving = leavingFrameFor(state, id);
  return leaving !== undefined && !leaving.cancelled;
}

/**
 * A **defeated** ally, minion, side scheme or player side scheme leaves play (RRG 1.8 "Defeat", p. 15: "If an ally,
 * minion, or side scheme is defeated, it is discarded"). RRG 1.8 "Victory X" (p. 46; docs/phase7-wave3.md §3.4):
 * - "A character or side scheme with the victory X keyword is placed in the victory display when it is defeated";
 * - "An attachment or upgrade with the victory X keyword is placed in the victory display when the card to which it is
 *   attached is defeated. (The card the attachment or upgrade was attached to is discarded as normal.)" — so those go
 *   first, before the host's own attachments are discarded with it.
 * Only a defeat does this: a card discarded any other way ("discard this side scheme") goes to its discard pile.
 *
 * "When X leaves play" interrupts (§4.1 Q17 of docs/phase7-wave5.md) see the whole defeat before anything moves, Victory
 * X attachments included: the defeat waits as one `LeaveRequest defeat`. `sourceCardId`: the card whose ability defeats
 * it, if any (`permanentStopsLeaving`); a defeat by the game's rules has none.
 */
export function defeatFromPlay(ctx: Ctx, id: InstanceId, placement?: DefeatPlacement, sourceCardId?: CardId): void {
  const instance = getInstance(ctx.state, id);
  if (!instance) return;
  const victory = hasKeyword(ctx.state, id, "victory", ctx.deps);
  // "Give this card to the enemy leader as a facedown boost card" (docs/phase7-wave10.md §3.10): onto that card while
  // it is in play; with it gone the defeated card is discarded as normal.
  const givenTo = typeof placement === "object" && "boostCardOf" in placement ? placement.boostCardOf : undefined;
  const holder = givenTo !== undefined && givenTo !== id && cardsInPlay(ctx.state).includes(givenTo) ? givenTo : null;
  // "Tuck this card under …" from its own When Defeated (docs/phase7-wave11-scenarios.md §S3.10): under that card
  // while it is in play; with it gone the defeated card is discarded as normal. Victory X wins over the tuck, as over
  // every defeat destination: an engine reading (authority step 5), RRG 1.8 "Victory X" (p. 46) does not settle it.
  const tuckHost = typeof placement === "object" && "tuckedUnder" in placement ? placement.tuckedUnder : undefined;
  const under =
    !victory && tuckHost !== undefined && tuckHost !== id && cardsInPlay(ctx.state).includes(tuckHost)
      ? tuckHost
      : null;
  const insteadTo =
    typeof placement === "object" && ("boostCardOf" in placement || "tuckedUnder" in placement) ? undefined : placement;
  const going: ZoneId["kind"] = victory
    ? "victoryDisplay"
    : holder !== null
      ? "boost"
      : under !== null
        ? "tucked"
        : insteadTo !== undefined
          ? destinationZoneKind(insteadTo)
          : leaveDestinationKind(ctx.state, ctx.deps, id, discardZoneFor(ctx.state, id).kind, true);
  const source = sourceCardId !== undefined ? { sourceCardId } : {};
  const instead = placement !== undefined && tuckHost === undefined ? { insteadTo: placement } : {};
  const defeat: ReplaceableLeave = { kind: "defeat", ...instead, ...source };
  // The tuck takes the defeat's place as a leaving sent under a card does (`LeaveRequest tuck`, RRG 1.8 "Tuck",
  // p. 45): its apply step tucks the card, or makes the defeat it replaced when the host has gone.
  const request: LeaveRequest = under !== null ? { kind: "tuck", hostInstanceId: under, replaced: defeat } : defeat;
  if (waitsForLeaveInterrupts(ctx, id, request, going)) return;
  if (request.kind === "tuck") {
    // Permanent, Victory X attachments and a full host are read there (`tuckLeavingCard`).
    if (!tuckLeavingCard(ctx, id, request)) discardFromPlay(ctx, id, sourceCardId);
    return;
  }
  // A permanent card this defeat cannot move keeps its Victory X attachments with it.
  if (permanentStopsLeaving(ctx.state, ctx.deps, id, sourceCardId)) {
    emit(ctx, { type: "leavePlayBlocked", instanceId: id, reason: "permanent" });
    return;
  }
  for (const attachment of [...instance.attachments]) {
    if (hasKeyword(ctx.state, attachment, "victory", ctx.deps))
      leavePlayAtOnce(ctx, attachment, { kind: "victoryDisplay" }, "top", false, true);
  }
  if (victory) leavePlay(ctx, id, { kind: "victoryDisplay" }, "top", false, undefined, sourceCardId);
  else if (holder !== null) {
    // After the boost cards already there ("bottom"), which are turned up in the order given, and facedown once it has
    // left play; a double-sided card is removed from the game instead (`removedAsDoubleSided`).
    leavePlay(ctx, id, { kind: "boost", hostInstanceId: holder }, "bottom", false, { faceup: false }, sourceCardId);
    if (locateCard(ctx.state, id)?.kind === "boost") boostCardGivenTo(ctx, holder, id);
  }
  // "… instead of discarding it" (a defeat destination, docs/phase7-wave3.md §3.45) replaces only the discard.
  else if (insteadTo !== undefined) moveCardsTo(ctx, [id], insteadTo, undefined, sourceCardId);
  else discardFromPlay(ctx, id, sourceCardId);
}

/**
 * Whether the Permanent keyword stops this card from being defeated or leaving play by an effect of `sourceCardId`
 * (RRG 1.8 "Permanent", p. 32: "Effects on cards not from this card's set cannot defeat this card, remove this card
 * from play"; docs/phase7-wave5.md §4.1 Q46). An ability on a card of its own set (`ofPermanentCardsSet`: its hero set
 * with the obligation and nemesis set, its scenario set, its modular set, or the card itself) gets through; any other
 * card's does not.
 *
 * With no source card the move is the game's own rule, not a card ability, and the keyword stops it as before: a
 * defeat for reaching zero hit points or zero threat, the Uses keyword's discard, the uniqueness, ally limit and
 * Restricted discards, a villain's signature side scheme removed with its villain, a flipped attachment with no valid
 * host. The rules that get past the keyword on purpose do not ask (an attachment whose host leaves, §3.30 and #525
 * item 8; player elimination, `eliminatePlayer`).
 *
 * `isPermanent` still decides whether the card is permanent at all, so a granted keyword (§4.1 Q45), a blanked text box
 * and a facedown card read as before.
 */
export function permanentStopsLeaving(
  state: GameState,
  deps: EngineDeps,
  id: InstanceId,
  sourceCardId: CardId | undefined,
): boolean {
  if (!isPermanent(state, id, deps)) return false;
  return sourceCardId === undefined || !ofPermanentCardsSet(state, id, sourceCardId);
}

const LISTENS_FOR_LEAVING_PLAY = new WeakMap<EngineDeps, boolean>();

/** Whether any ability in the registry triggers on `cardLeavesPlay` (docs/phase7-wave5.md §3.13); cached per registry. */
function listensForLeavingPlay(deps: EngineDeps): boolean {
  const cached = LISTENS_FOR_LEAVING_PLAY.get(deps);
  if (cached !== undefined) return cached;
  const listens = Object.values(deps.abilities).some((definition) => {
    const trigger = definition.trigger;
    if (!("on" in trigger) || !trigger.on) return false;
    const kinds = typeof trigger.on.on === "string" ? [trigger.on.on] : trigger.on.on;
    return kinds.includes("cardLeavesPlay");
  });
  LISTENS_FOR_LEAVING_PLAY.set(deps, listens);
  return listens;
}

/**
 * An attachment whose host is leaving play but that cannot leave play itself: permanent (RRG 1.8 "Permanent", p. 32:
 * it cannot "leave play … except by card abilities in the same set", and the host leaving is a game rule, "Attach To",
 * p. 8, not a card ability) or under a "cannot leave play" rule. docs/phase7-wave5.md §3.30.
 */
function staysInPlayWithoutHost(ctx: Ctx, id: InstanceId): boolean {
  return staysWithoutHost(ctx.state, ctx.deps, id);
}

const staysWithoutHost = (state: GameState, deps: EngineDeps, id: InstanceId): boolean =>
  isPermanent(state, id, deps) || cannotLeavePlay(state, deps, id, undefined, true, true);

/**
 * The attachments on `hostId` that its leaving play will leave in play, unattached (`discardWithLeavingHost`: a
 * "cannot leave play" card, a player's permanent card whose own text keeps it, an unowned permanent encounter one
 * waiting for the next villain; a facedown one is out of play, and one re-attached or removed from the game is not
 * stranded). Read while the host is still in play, for `TriggerEvent cardLeavesPlay.strandedAttachments`.
 */
function strandedAttachmentsOf(state: GameState, deps: EngineDeps, hostId: InstanceId): readonly InstanceId[] {
  return mustInstance(state, hostId).attachments.filter((id) => {
    const attachment = getInstance(state, id);
    if (!attachment || isFacedownAttachment(state, id) || !staysWithoutHost(state, deps, id)) return false;
    return permanentRehostFor(state, deps, id, hostId, true) === null && !removedWithoutHost(state, deps, id);
  });
}

/**
 * A permanent attachment whose host leaves play and whose "attach to" text names no other legal host
 * (`permanentRehostFor`): removed from the game. RRG 1.8 "Permanent" (p. 32): "If the card to which a permanent
 * attachment was attached leaves play, resolve that attachment's 'attach to' text. If it has none or that text does
 * not have a valid target, remove the attachment from the game." Before #238 the engine left it unattached in its
 * controller's play area (docs/phase7-wave5.md §3.30).
 *
 * Not a card whose own printed answer to its host leaving needs it to stay in play (`AbilityDefinition
 * staysWhenHostLeaves`: Frostbite, `iceman` 46002, however its host leaves; Wrist Navigator, `sm` 27189a, when its host
 * is defeated). Card text takes precedence over the
 * Rules Reference where they contradict (RRG 1.8 "The Golden Rules", p. 4); no ruling covers either card, so this is
 * an engine interpretation, kept to those cards (owner, 2026-10-18). "Cannot leave play" stays absolute (RRG 1.8
 * "'Cannot'", p. 11).
 *
 * An unowned permanent encounter attachment (Flight, `next_evol` 40151) is removed from the game the same way, unless
 * its "attach to" names a villain that is not there yet (no villain in play, or the active counter still to pass):
 * then it waits in play for that villain (`waitsForVillainHost`). Owner decision 2026-11-15 (#525 item 8), revising
 * docs/phase7-wave5.md §4.1 row 26, which discarded it to its encounter discard pile; ruling May 10, 2024 (165) and
 * Sep 26, 2024. Flagged conflict: RRG 1.8 "Permanent" p. 32 reads as removal; the owner chose the rulings' wait
 * (`waitsForVillainHost` has the detail).
 */
function removedWithoutHost(state: GameState, deps: EngineDeps, id: InstanceId): boolean {
  const instance = getInstance(state, id);
  if (!instance || !isPermanent(state, id, deps) || cannotLeavePlay(state, deps, id, undefined, true, true))
    return false;
  if (playerCardOwnerOf(state, id) === null && instance.controllerId === null)
    return !waitsForVillainHost(state, deps, id, instance.attachedTo);
  return !staysForOwnText(state, deps, id, instance.attachedTo);
}

/**
 * Whether one of the card's active interrupts or responses is marked `staysWhenHostLeaves` for this leaving: any
 * leaving for `"leaves"`, a defeat of the host for `"defeated"` (its When Defeated step is on the stack,
 * `leaveAfterWhenDefeated`).
 */
function staysForOwnText(state: GameState, deps: EngineDeps, id: InstanceId, hostId: InstanceId | null): boolean {
  const defeated =
    hostId !== null && state.stack.some((frame) => frame.kind === "effects" && frame.defeatedLeaving === hostId);
  return activeAbilityRefs(state, id, deps).some((ref) => {
    const definition = deps.abilities[ref.id];
    const kind = definition?.trigger.kind;
    if (kind !== "interrupt" && kind !== "response") return false;
    return definition?.staysWhenHostLeaves === "leaves" || (definition?.staysWhenHostLeaves === "defeated" && defeated);
  });
}

/**
 * "(Return this card to your play area.)" when its host leaves play (Wrist Navigator, `sm` 27189a; docs/phase7-wave5.md
 * §3.30). The card does not leave play: it keeps its state (counters, exhaustion) and its controller, and moves
 * unattached to its controller's play area (its owner's if it has no controller). A player card whose player was
 * eliminated stays in the villain's play area (player elimination itself re-resolves "attach to", `eliminatePlayer`).
 * A permanent encounter card with no player owner or controller comes here, past an uncancelled leaving, only to wait
 * for the next villain (`waitsForVillainHost`): it stays in the villain's play area, unattached, until
 * `attachWaitingPermanents` (`state-checks.ts`) attaches it.
 */
function unattachInPlay(ctx: Ctx, id: InstanceId): void {
  const instance = mustInstance(ctx.state, id);
  const playerId = instance.controllerId ?? instance.ownerId;
  const player = playerId === null ? undefined : ctx.state.players.find((p) => p.playerId === playerId);
  const to: ZoneId =
    player !== undefined && !player.eliminated
      ? { kind: "playArea", playerId: player.playerId }
      : { kind: "villainArea" };
  moveCard(ctx, id, to);
}

/**
 * Whose card effect a move out of play is (`LeaveCauseSide`, `TriggerEvent cardLeavesPlay.by`): the side of the source
 * card the move's callers already pass for the Permanent keyword and "card abilities cannot remove" (`sourceCardId`),
 * by its printed type. Undefined with no source card (the game's rule) and for a cost, which is its card's ability but
 * not that ability's effect (RRG 1.8 "Cost", p. 13).
 */
export function leaveCauseSide(
  state: GameState,
  sourceCardId: CardId | undefined,
  asCost = false,
): LeaveCauseSide | undefined {
  if (sourceCardId === undefined || asCost) return undefined;
  const source = state.cardPool[sourceCardId];
  if (!source) return undefined;
  return isPlayerCardType(source) ? "playerCard" : "encounterCard";
}

/** The cause of the move a waiting leaving describes (`leaveCauseSide`); an attachment going with its host has none. */
const requestCauseSide = (state: GameState, request: LeaveRequest): LeaveCauseSide | undefined => {
  const made = leaveMadeBy(request);
  return made.kind === "withHost"
    ? undefined
    : leaveCauseSide(state, made.sourceCardId, "asCost" in made && made.asCost === true);
};

/**
 * The request that says what made a card leave: itself, or for one an interrupt sent under a card (`LeaveRequest
 * tuck`, docs/phase7-wave9.md §3.20) or to a separate deck (`LeaveRequest separateDeck`, docs/phase7-wave11.md §3.3)
 * the move that was replaced, whose source card and cost are still the cause.
 */
export const leaveMadeBy = (request: LeaveRequest): Exclude<LeaveRequest, { readonly kind: "tuck" | "separateDeck" }> =>
  request.kind === "tuck" || request.kind === "separateDeck" ? request.replaced : request;

/**
 * Whether a "would … instead" replacement sent a waiting leaving elsewhere: to a separate deck (`separateDeck`,
 * `withHost.toSeparateDeck`; docs/phase7-wave11.md §3.3). RRG 1.8 "Replacement Effect" (p. 37): the replaced effect
 * "is no longer considered imminent and no further interrupts or responses to that effect can be triggered";
 * "'Would'" (p. 48): "no further interrupts to the original trigger may be used" (`stillImminent`, `applyLeavingPlay`).
 * Not a tuck (`LeaveRequest tuck`): "When an ally leaves play, tuck it under here" (Abduct Superhumans 50081) has no
 * "would" and no "instead", so it is not a replacement effect, and the ally's own leaving keeps its interrupts and
 * responses (docs/phase7-wave9.md §3.20).
 */
export const leaveReplaced = (request: LeaveRequest): boolean =>
  request.kind === "separateDeck" || (request.kind === "withHost" && request.toSeparateDeck !== undefined);

/** What a leaving card is, read while it is still in play (`TriggerEvent cardLeavesPlay`, docs/phase7-wave5.md §3.13). */
function leavingSnapshot(state: GameState, deps: EngineDeps, id: InstanceId) {
  const controllerId = controllerOf(state, id);
  // An uncontrolled card whose "you" the rules name (an obligation in a play area, an attachment on a player card):
  // that player is who it leaves play for (`speakerId`), read now because nothing says so once it has moved.
  const speakerId = controllerId === null ? uncontrolledYouOf(state, id) : null;
  const stranded = strandedAttachmentsOf(state, deps, id);
  return {
    instanceId: id,
    cardId: mustInstance(state, id).cardId,
    controllerId,
    ...(speakerId !== null ? { speakerId } : {}),
    traits: traitsOf(state, id, deps),
    ...(stranded.length > 0 ? { strandedAttachments: stranded } : {}),
  };
}

/**
 * RRG 1.8 "Double-Sided Card" (p. 17): "When a double-sided card would enter an out-of-play area other than the victory
 * display or set-aside area, it is removed from the game."
 *
 * Not a card of a scenario deck whose top card is in play, while it shows its other face or goes back into a scenario
 * deck (`staysInGameForScenarioDeck`; docs/phase7-wave9.md §3.17): MC50 p. 22 has a defeated Inhuman ally flip over and
 * become a card of the Holding Cell deck.
 */
function removedAsDoubleSided(state: GameState, id: InstanceId, requested: ZoneId["kind"]): boolean {
  // A card of a deck kept one face up, whose own text takes it back there (docs/phase7-wave9.md §3.17; MC50 p. 22).
  if (staysInGameForScenarioDeck(state, id, requested)) return false;
  const card = state.cardPool[mustInstance(state, id).cardId];
  // A card whose other face is emitted as its own card (`otherFaceId`, docs/phase7-wave4.md §1.7) is double-sided too.
  const doubleSided =
    card !== undefined && (("flipSide" in card && card.flipSide !== undefined) || card.otherFaceId !== undefined);
  const keepsCard = requested === "victoryDisplay" || requested === "setAside" || requested === "encounterSetAside";
  // An identity card is double-sided. One in play as a minion (docs/phase7-wave9.md §3.30) is the only identity card
  // that leaves play as a card does, so the rule sends it out of the game whatever discards or moves it; a seat's
  // identity never comes here (`eliminatePlayer`).
  // A villain card printed with two sides, in play as a minion (Whisper in the Dark's), leaves play as one double-sided
  // card. Dark Protégé villains are one double-sided card: RRG v1.8 "Double-Sided Card" p. 17 removes it from the game
  // instead of discarding it (FFG ruling 2025-06-10, Magneto's Fortress); "Defeat" p. 15 does the same for a villain.
  const doubleSidedVillainCard = card?.type === "villain" && card.sides.length > 1;
  return (doubleSided || doubleSidedVillainCard || isSeatlessIdentity(state, id)) && !keepsCard;
}

/** Where a card leaving play for `requested` is going (double-sided removal, a discard redirect), read before it moves. */
export function leaveDestinationKind(
  state: GameState,
  deps: EngineDeps,
  id: InstanceId,
  requested: ZoneId["kind"],
  discarded: boolean,
): ZoneId["kind"] {
  if (removedAsDoubleSided(state, id, requested)) return "removedFromGame";
  if (discarded && discardRedirectArea(state, deps, id) !== null) return "scenarioArea";
  return requested;
}

/** The zone kind a `moveCards` destination names (for a waiting `cardLeavesPlay`'s `to`, before the move). */
export function destinationZoneKind(destination: CardDestination): ZoneId["kind"] {
  if (typeof destination === "object") return "scenarioDeck" in destination ? "scenarioDeck" : "scenarioArea";
  switch (destination) {
    case "deckTop":
    case "deckBottom":
    case "deckShuffle":
      return "deck";
    case "separateDeckTop":
    case "separateDeckShuffle":
      return "separateDeck";
    case "scenarioDeckShuffle":
      return "scenarioDeck";
    case "encounterDeckShuffle":
      return "encounterDeck";
    default:
      return destination;
  }
}

/** Where a card in play that a `moveCards` effect moves to `destination` is going, read before it moves. */
export function moveDestinationKind(
  state: GameState,
  deps: EngineDeps,
  id: InstanceId,
  destination: CardDestination,
): ZoneId["kind"] {
  const discarded = destination === "discard" || destination === "separateDiscard";
  return leaveDestinationKind(state, deps, id, destinationZoneKind(destination), discarded);
}

type EventFrame = Extract<StackFrame, { kind: "event" }>;

/**
 * The `cardLeavesPlay` event with an interrupt window for `id` on the stack (§4.1 Q17 of docs/phase7-wave5.md), if any:
 * stage `interrupts` before it starts, `apply` while its interrupts resolve, `responses` while its apply step moves the
 * card (the apply step drops `leaving` once done, so a later leaving of the same card is a new one).
 */
function leavingFrameFor(state: GameState, id: InstanceId): EventFrame | undefined {
  return state.stack.find(
    (frame): frame is EventFrame =>
      frame.kind === "event" &&
      frame.event.kind === "cardLeavesPlay" &&
      frame.event.leaving !== undefined &&
      frame.event.instanceId === id,
  );
}

/**
 * "Interrupt: When X leaves play" resolves before the card moves, with it still in play (RRG 1.8 "Interrupt", p. 25;
 * ruling Jan 17, 2026 (1) #2: the "Leaves Play" bullets happen *as* it leaves; docs/phase7-wave5.md §4.1 Q17). When
 * an interrupt hears this card leaving, its `cardLeavesPlay` goes on the stack carrying `request`, the move waits for
 * its apply step (`applyLeavingPlay`), and this returns true: the caller stops, and anything it would do to the card
 * afterwards is part of `request`. With nothing listening it returns false and costs one cached registry lookup, so an
 * ordinary game moves the card at once and logs exactly what it did before.
 *
 * The attachments its move takes out of play with it wait too, each as a `withHost` leaving right after it (§4.1 Q32,
 * `leavingWithHost`), and an interrupt hearing only one of them is enough to make the card wait.
 *
 * Several cards waiting from one step go on the stack together, in the order they were asked, and share one interrupt
 * window and one response window (§4.1 Q33; `openLeavingInterrupts`). A card already leaving (its window open, or its
 * apply step moving it) does not wait again.
 */
/**
 * Whether a leaving is a discard, for "cannot be discarded" (`cannotLeavePlay` with `by: "discard"`): a `leavePlay`
 * that says so, a `moveCards` to a discard pile, an attachment going with its host (RRG 1.8 "Attach To", p. 8). A
 * defeat and a swap are not read as one.
 */
const isDiscardRequest = (request: LeaveRequest): boolean =>
  request.kind === "zone"
    ? request.discarded
    : request.kind === "moveCards"
      ? isDiscardDestination(request.destination)
      : request.kind === "withHost";

/** `CardDestination`s that are a discard pile (RRG 1.8 "Discard", p. 16). */
export const isDiscardDestination = (destination: CardDestination): boolean =>
  destination === "discard" || destination === "separateDiscard";

export function waitsForLeaveInterrupts(
  ctx: Ctx,
  id: InstanceId,
  request: LeaveRequest,
  going: ZoneId["kind"],
): boolean {
  if (!listensForLeavingPlay(ctx.deps)) return false;
  if (!cardsInPlay(ctx.state).includes(id)) return false;
  // Blocked leaves are refused (and logged) by the caller's own path.
  const made = leaveMadeBy(request);
  const sourceCardId = made.kind === "withHost" ? undefined : made.sourceCardId;
  if (
    permanentStopsLeaving(ctx.state, ctx.deps, id, sourceCardId) ||
    cannotLeavePlay(ctx.state, ctx.deps, id, sourceCardId, isDiscardRequest(request))
  )
    return false;
  const already = leavingFrameFor(ctx.state, id);
  if (already) return already.stage === "interrupts";
  const by = requestCauseSide(ctx.state, request);
  const event: TriggerEvent = {
    kind: "cardLeavesPlay",
    ...leavingSnapshot(ctx.state, ctx.deps, id),
    to: going,
    ...(by !== undefined ? { by } : {}),
    leaving: request,
  };
  const companions = leavingWithHost(ctx, id, request.kind === "defeat" ? "defeat" : "leaveNow");
  const interrupted = (e: TriggerEvent) => hasCandidates(ctx.state, ctx.deps, e, "interrupt");
  if (!interrupted(event) && !companions.some(interrupted)) return false;
  insertWaitingLeaves(ctx, [event, ...companions]);
  return true;
}

/**
 * A change to cards that are not leaving play themselves but take their attachments out of play with them — a villain
 * removed or set aside, a main scheme stage removed or flipped, a card flipped to another type — waits, as `step`, for
 * those attachments' "when this leaves play" interrupts, which resolve while everything is still in play, in one shared
 * window (docs/phase7-wave5.md §4.1 Q32–Q33). The first attachment's `withHost` leaving carries `step` and runs it when
 * it applies (`runHostStep`), calling the same function again, which then goes ahead because the attachments' leavings
 * are already on the stack. Returns true when the caller must stop. With no interrupt hearing any attachment it returns
 * false (a listener for the responses still hears them after the move, `pendingLeftPlay`). `stays`: attachments the
 * change moves elsewhere instead of discarding (`leavingWithHost`).
 */
export function waitsForHostStep(
  ctx: Ctx,
  hostIds: readonly InstanceId[],
  step: HostStep,
  stays?: (attachment: InstanceId) => boolean,
): boolean {
  if (!listensForLeavingPlay(ctx.deps)) return false;
  // Already waited: some attachment (or an attachment's attachment, §4.1 Q50) has its leaving on the stack.
  const attachments = hostIds.flatMap((host) => attachedTree(ctx.state, host));
  if (attachments.some((attachment) => leavingFrameFor(ctx.state, attachment) !== undefined)) return false;
  // A flipped host stays in play; every other step takes its host out of play (§4.1 Q50).
  const flips = step.kind === "flipMainSchemeStage" || step.kind === "flipToOtherFace" || step.kind === "setForm";
  const companions = hostIds.flatMap((host) => leavingWithHost(ctx, host, flips ? "flip" : "leaveNow", stays));
  if (!companions.some((event) => hasCandidates(ctx.state, ctx.deps, event, "interrupt"))) return false;
  const [first, ...rest] = companions;
  if (first?.kind !== "cardLeavesPlay" || first.leaving?.kind !== "withHost") return false;
  insertWaitingLeaves(ctx, [{ ...first, leaving: { ...first.leaving, step } }, ...rest]);
  return true;
}

/**
 * Whether an interrupt hears one of the attachments that leave play with `hostId` when a change takes them out without
 * the host leaving through `leavePlay` (a villain's last stage defeated in a multi-villain game, §4.1 Q32): then the
 * change goes through an event whose interrupt window they can join (`leavingWithHostFrames`).
 */
export function attachmentsWaitForHost(ctx: Ctx, hostId: InstanceId): boolean {
  if (!listensForLeavingPlay(ctx.deps)) return false;
  return leavingWithHost(ctx, hostId, "leaveNow").some((event) =>
    hasCandidates(ctx.state, ctx.deps, event, "interrupt"),
  );
}

/**
 * The `cardLeavesPlay` (with `leaving: withHost`) of each attachment on `hostId` that leaves play because the host
 * does, and that something hears (docs/phase7-wave5.md §4.1 Q32). `how` mirrors the path that will move them:
 * - `leaveNow`: the host leaves play (`discardWithLeavingHost`: a permanent or "cannot leave play" one stays, an
 *   unowned permanent encounter one with no new host waits for the next villain or is removed from the game, #525
 *   item 8), through `leavePlay` or a host step (a villain removed, set aside or defeated while others remain, a main
 *   scheme stage removed; §4.1 Q50);
 * - `defeat`: the same, but a Victory X one goes to the victory display (`defeatFromPlay`);
 * - `flip`: the host flips to another card type and stays in play (RRG 1.8 "Flip", p. 20): its attachments are
 *   discarded (`discardAtOnce`), except a permanent or "cannot leave play" one, which stays attached.
 * An attachment already leaving on its own is not listed, nor one `stays` names (moved elsewhere rather than discarded:
 * a separated identity's other card handing its attachments to the identity, `separatedFlipWaits`). The attachments of
 * one that leaves follow it, depth first, each naming its own host (§4.1 Q50).
 */
export function leavingWithHost(
  ctx: Ctx,
  hostId: InstanceId,
  how: "leaveNow" | "defeat" | "flip",
  stays?: (attachment: InstanceId) => boolean,
): readonly TriggerEvent[] {
  if (!listensForLeavingPlay(ctx.deps)) return [];
  const events: TriggerEvent[] = [];
  for (const attachment of getInstance(ctx.state, hostId)?.attachments ?? []) {
    if (!ctx.state.instances[attachment] || leavingFrameFor(ctx.state, attachment)) continue;
    // Out of play already (RRG 1.8 p. 23): it goes with its host, but it does not leave play.
    if (isFacedownAttachment(ctx.state, attachment)) continue;
    if (stays?.(attachment)) continue;
    const blocked = staysInPlayWithoutHost(ctx, attachment);
    const discarded = () =>
      leaveDestinationKind(ctx.state, ctx.deps, attachment, discardZoneFor(ctx.state, attachment).kind, true);
    let to: ZoneId["kind"] | null;
    // A blocked Victory X one stays for the host's own move, which treats it as `leaveNow` does (`defeatFromPlay`).
    if (how === "defeat" && !blocked && hasKeyword(ctx.state, attachment, "victory", ctx.deps)) to = "victoryDisplay";
    else if (how === "flip") to = blocked ? null : discarded();
    // A permanent encounter attachment that goes to the host its "attach to" names does not leave play (§3.19).
    else if (blocked && permanentRehostFor(ctx.state, ctx.deps, attachment, hostId, true) !== null) to = null;
    else if (blocked && removedWithoutHost(ctx.state, ctx.deps, attachment)) to = "removedFromGame";
    else to = blocked ? null : discarded();
    if (to === null) continue;
    const event: TriggerEvent = {
      kind: "cardLeavesPlay",
      ...leavingSnapshot(ctx.state, ctx.deps, attachment),
      to,
      leaving: { kind: "withHost", host: hostId },
    };
    if (heard(ctx.state, ctx.deps, event)) events.push(event);
    // Its own attachments leave with it, in the same window, right after it (§4.1 Q50): its move takes them as any
    // host's does (`leaveNow`'s attachment loop, `discardWithLeavingHost`).
    events.push(...leavingWithHost(ctx, attachment, "leaveNow"));
  }
  return events;
}

/** Every card attached to `hostId`, and to those, depth first (attachments on attachments, §4.1 Q50). */
function attachedTree(state: GameState, hostId: InstanceId): readonly InstanceId[] {
  return (getInstance(state, hostId)?.attachments ?? []).flatMap((id) => [id, ...attachedTree(state, id)]);
}

/**
 * Puts waiting `cardLeavesPlay` events on the stack, in order, under any already waiting from the same step (the run of
 * waiting leavings on top of the stack), where the first of them opens one interrupt window for all
 * (`openLeavingInterrupts`, docs/phase7-wave5.md §4.1 Q33).
 */
function insertWaitingLeaves(ctx: Ctx, events: readonly TriggerEvent[]): void {
  const frames = events.map((event) => eventFrame(ctx, event));
  const stack = ctx.state.stack;
  let at = 0;
  while (at < stack.length && isWaitingLeave(stack[at])) at++;
  ctx.state = { ...ctx.state, stack: [...stack.slice(0, at), ...frames, ...stack.slice(at)] };
  for (const frame of frames)
    emit(ctx, { type: "framePushed", frameId: frame.frameId, frame: frame.kind, description: describeFrame(frame) });
}

/** A `cardLeavesPlay` waiting for its interrupt window: on the stack, not yet started. */
export const isWaitingLeave = (frame: StackFrame | undefined): boolean =>
  frame?.kind === "event" &&
  frame.stage === "interrupts" &&
  frame.event.kind === "cardLeavesPlay" &&
  frame.event.leaving !== undefined;

/** A `withHost` leaving's card went `to` with its host (docs/phase7-wave5.md §4.1 Q32): its apply step reports it. */
function recordMovedWithHost(ctx: Ctx, frameId: FrameId, to: ZoneId["kind"]): void {
  updateFrame(ctx, frameId, (f) =>
    f.kind === "event" && f.event.kind === "cardLeavesPlay" && f.event.leaving?.kind === "withHost"
      ? { ...f, event: { ...f.event, leaving: { ...f.event.leaving, moved: to } } }
      : f,
  );
}

/**
 * Keeps, on each pending consequential damage frame, the consequential-scoped damage-taken rules of a card leaving play
 * that apply to it (`lingeringConsequentialRules`, docs/phase7-wave6.md §4.1 Q50), read while the card is still in play.
 */
function keepLingeringConsequentialRules(ctx: Ctx, id: InstanceId): void {
  for (const { frameId, rules } of lingeringConsequentialRules(ctx.state, ctx.deps, id)) {
    updateFrame(ctx, frameId, (f) =>
      f.kind === "event" ? { ...f, lingeringDamageRules: [...(f.lingeringDamageRules ?? []), ...rules] } : f,
    );
  }
}

/** How `leavePlay` ended: the card moved, it waits for "when X leaves play" interrupts, or it stays in play. */
export type LeaveOutcome = "left" | "waiting" | "stayed";

/**
 * A card leaves play for `to` (discard, hand, deck, removed from game): its attachments are discarded (a permanent one
 * stays in play, `unattachInPlay`) and its in-play state (damage, threat, counters, statuses, exhaust, engagement) is
 * cleared. RRG "Permanent": a permanent card cannot leave play, except by an ability of a card in its own set,
 * `sourceCardId` (`permanentStopsLeaving`).
 *
 * When a "when X leaves play" interrupt hears it, the card waits in play for that window (`waitsForLeaveInterrupts`)
 * and this returns `"waiting"`; `patch` is what the caller sets on the card once it has left, applied then. `asCost`:
 * `sourceCardId`'s ability moves it as its cost, so the leaving is no card effect's (`leaveCauseSide`).
 */
export function leavePlay(
  ctx: Ctx,
  id: InstanceId,
  requested: ZoneId,
  position: "top" | "bottom" = "top",
  discarded = false,
  patch?: LeavePatch,
  sourceCardId?: CardId,
  asCost = false,
): LeaveOutcome {
  if (permanentStopsLeaving(ctx.state, ctx.deps, id, sourceCardId)) {
    emit(ctx, { type: "leavePlayBlocked", instanceId: id, reason: "permanent" });
    return "stayed";
  }
  if (cannotLeavePlay(ctx.state, ctx.deps, id, sourceCardId, discarded)) {
    emit(ctx, { type: "leavePlayBlocked", instanceId: id, reason: "cannotLeavePlay" });
    return "stayed";
  }
  const request: LeaveRequest = {
    kind: "zone",
    zone: requested,
    position,
    discarded,
    ...(patch ? { patch } : {}),
    ...(sourceCardId !== undefined ? { sourceCardId } : {}),
    ...(asCost ? { asCost: true as const } : {}),
  };
  const going = leaveDestinationKind(ctx.state, ctx.deps, id, requested.kind, discarded);
  if (waitsForLeaveInterrupts(ctx, id, request, going)) return "waiting";
  leaveNow(ctx, id, requested, position, discarded, false, leaveCauseSide(ctx.state, sourceCardId, asCost));
  if (patch) applyLeavePatch(ctx, id, patch);
  return "left";
}

/**
 * What a `leavePlay` caller sets on the card once it has left (`LeavePatch`), applied with the move: after any "when it
 * leaves play" interrupt, which saw the card as it was. A new owner ("take it into your hand") also points its `home`
 * at the players' side and is logged (docs/phase7-wave5.md §4.1 Q35).
 */
export function applyLeavePatch(ctx: Ctx, id: InstanceId, patch: LeavePatch): void {
  const { ownerId, ...rest } = patch;
  // An encounter card a player owns (a Labor card) is never another player's: it goes back to its own deck.
  if (
    ownerId !== undefined &&
    mustInstance(ctx.state, id).ownerId !== ownerId &&
    !isOwnedEncounterCard(ctx.state, id)
  ) {
    updateInstance(ctx, id, (i) => ({ ...i, ownerId, home: { kind: "player" } }));
    emit(ctx, { type: "ownershipChanged", instanceId: id, playerId: ownerId });
  }
  updateInstance(ctx, id, (i) => ({ ...i, ...rest }));
}

/**
 * `leavePlay` without a "when this leaves play" window before the move, for a card leaving with another card and
 * because of it: an attachment or Victory X upgrade as its host leaves, a villain's attachments as it is removed or
 * flipped. RRG 1.8 "Leaves Play" (p. 27) discards them simultaneously with the host (ruling Jan 17, 2026 (1) #2), so
 * they do not wait for a window of their own while the host moves: when an interrupt hears them, their interrupts
 * resolved in the host's window, still in play (docs/phase7-wave5.md §4.1 Q32; their `withHost` leavings record the
 * move). Otherwise a listener hears them after the move (`pendingLeftPlay`).
 *
 * `withHost`: the card leaves because its host does (an attachment as its host leaves play, is flipped or removed), so
 * "upgrades cannot be removed from [the host]" (`cannotLeaveHost`) does not hold it (RRG 1.8 "Attach To", p. 8). A
 * caller moving the card for any other reason leaves it false: a player's elimination taking their upgrade off a
 * host that rule names is stopped by it, as "cannot" is absolute (RRG 1.8 "Cannot", p. 11), and the upgrade stays
 * (engine reading, no ruling on elimination against a "cannot").
 */
export function leavePlayAtOnce(
  ctx: Ctx,
  id: InstanceId,
  requested: ZoneId,
  position: "top" | "bottom" = "top",
  discarded = false,
  withHost = false,
): void {
  // Leaving with its host is the game's rule, with no source card.
  if (permanentStopsLeaving(ctx.state, ctx.deps, id, undefined)) {
    emit(ctx, { type: "leavePlayBlocked", instanceId: id, reason: "permanent" });
    return;
  }
  // Its own leaving was cancelled (§4.1 Q53): it stays where it is, and a caller whose host leaves play unattaches it.
  if (leavingCancelled(ctx.state, id)) return;
  if (cannotLeavePlay(ctx.state, ctx.deps, id, undefined, discarded, withHost)) {
    emit(ctx, { type: "leavePlayBlocked", instanceId: id, reason: "cannotLeavePlay" });
    return;
  }
  leaveNow(ctx, id, requested, position, discarded, true);
}

/**
 * The move itself: the card leaves play now. `withHost`: it leaves because its host does (`leavePlayAtOnce`, the
 * attachment loop below), so a `withHost` leaving of its own on the stack is where the move is recorded (§4.1 Q32).
 * `by`: whose card effect moves it (`leaveCauseSide`), for a leaving announced after the move.
 */
function leaveNow(
  ctx: Ctx,
  id: InstanceId,
  requested: ZoneId,
  position: "top" | "bottom",
  discarded: boolean,
  withHost = false,
  by?: LeaveCauseSide,
): void {
  // An attachment an interrupt sent to the bottom of its owner's separate deck as its host leaves
  // (docs/phase7-wave11.md §3.3): the host's move puts it there instead, not as a discard.
  const toDeck = withHost ? separateDeckWithHost(ctx.state, id) : undefined;
  if (toDeck !== undefined && !(requested.kind === "separateDeck" && requested.name === toDeck.name)) {
    const deck = { kind: "separateDeck", playerId: toDeck.playerId, name: toDeck.name } as const;
    leaveNow(ctx, id, deck, "bottom", false, true, by);
    landedInSeparateDeck(ctx, id, toDeck);
    return;
  }
  // A facedown attachment is out of play (RRG 1.8 "In Play and Out of Play", p. 23), so it does not leave play: it goes
  // where it is sent as a tucked card does, faceup into a discard pile, with no discard "from play", nothing to hear it
  // and no in-play state to clear. `relocateCard` makes it itself again as it comes off its host.
  if (isFacedownAttachment(ctx.state, id)) {
    const to: ZoneId = removedAsDoubleSided(ctx.state, id, requested.kind) ? { kind: "removedFromGame" } : requested;
    if (discarded) updateInstance(ctx, id, (i) => ({ ...i, faceup: true }));
    moveCard(ctx, id, to, position);
    return;
  }
  // "If Odin leaves play, the players lose the game." (docs/phase7-wave4.md §3.8): read while it is still in play.
  const losesBy = leavingPlayLoses(ctx.state, ctx.deps, id);
  const instance = mustInstance(ctx.state, id);
  // "When/After X leaves play" (docs/phase7-wave5.md §3.13): what it was, read while it is still in play. Not recorded
  // while its own waiting `cardLeavesPlay` applies (that event's responses follow), nor when it leaves with its host and
  // has a `withHost` leaving whose interrupts resolved in the host's window (that event's responses follow, §4.1 Q32).
  // Recorded for the responses only when it leaves during that event's interrupts, a replacement's "… instead" (§4.1
  // Q17), and then announced once that event ends (§4.1 Q34).
  const leaving = leavingFrameFor(ctx.state, id);
  // A cancelled one ("… instead" left it attached) has no responses of its own: recorded as below.
  const movedWithHost =
    withHost &&
    leaving?.cancelled === false &&
    leaving.event.kind === "cardLeavesPlay" &&
    leaving.event.leaving?.kind === "withHost";
  const left =
    listensForLeavingPlay(ctx.deps) && leaving?.stage !== "responses" && !movedWithHost
      ? {
          ...leavingSnapshot(ctx.state, ctx.deps, id),
          ...(by !== undefined ? { by } : {}),
          ...(leaving?.stage === "apply" ? { interruptsResolved: true as const } : {}),
        }
      : null;
  const card = ctx.state.cardPool[instance.cardId];
  // A villain card in play as a minion (Whisper in the Dark) is not a villain card while it is one (RRG 1.8 p. 12 Card
  // Types + ruling Nov 2, 2023 #108), so p. 46 "Villain cards cannot be discarded" does not apply; a two-sided one is
  // removed from the game by `removedAsDoubleSided` instead of reaching a discard pile or deck.
  let to: ZoneId = removedAsDoubleSided(ctx.state, id, requested.kind) ? { kind: "removedFromGame" } : requested;
  // A villain card going back to the set-aside area is facedown again there, as setup made it (the villain choice
  // reveals nothing but what card text reveals; `GameSetupConfig.villainChoice`).
  const asideFacedown = to.kind === "encounterSetAside" && isLooseVillainCard(ctx.state, id);
  // "When a card would be placed into a discard pile from play, put it faceup into The Collection instead"
  // (`discardFromPlayDestination`, docs/phase7-wave3.md §3.14). The discard is still attempted (RRG 1.8 FAQ "Rocket
  // Raccoon (#29A)", p. 61), so it is logged as one.
  const redirect = discarded && to === requested ? discardRedirectArea(ctx.state, ctx.deps, id) : null;
  if (discarded && to === requested)
    emit(ctx, {
      type: "cardDiscardedFromPlay",
      instanceId: id,
      cardId: shownCardId(ctx.state, id),
      ...(instance.facedownAs ? { facedownAs: instance.facedownAs } : {}),
    });
  if (redirect !== null) to = { kind: "scenarioArea", name: redirect.area };
  // Its consequential-scoped damage-taken rules still apply to a pending consequential damage (wave 6 §4.1 Q50).
  keepLingeringConsequentialRules(ctx, id);
  // A hero or a villain card in play as a minion (docs/phase7-wave9.md §3.30; Whisper in the Dark) is leaving play
  // itself: the attachment that treats it as one, discarded with it below, is then not what takes it out of play
  // (`syncTreatedAs`).
  const foe = instance.treatedAs !== undefined && instance.treatedAs !== null && isHostOnlyCard(ctx.state, id);
  if (foe) (ctx.leavingHosts ??= []).push(id);
  for (const attachment of inLeavingOrder(ctx.state, instance.attachments)) discardWithLeavingHost(ctx, attachment);
  if (foe) ctx.leavingHosts?.pop();
  // RRG "Tuck": when a card leaves play, each card tucked under it is discarded.
  for (const tuckedId of [...instance.tucked]) {
    // Faceup first: a discard into an emptied deck's discard pile can reset that deck at once (`settlePlayerDecks`).
    updateInstance(ctx, tuckedId, (i) => ({ ...i, faceup: true }));
    moveCard(ctx, tuckedId, discardZoneFor(ctx.state, tuckedId), "top");
    // The game's discard, whatever made the host leave (`TuckedDiscardCause` "rule"; docs/phase7-wave9.md §3.40).
    recordTuckedDiscard(ctx, tuckedId, id);
  }
  // Boost cards still on an enemy that leaves play mid-activation go with it (RRG 1.8 "Boost": they are discarded).
  for (const boostId of [...instance.boostCards]) moveCard(ctx, boostId, discardZoneFor(ctx.state, boostId), "top");
  const dealtTo = to.kind === "dealtEncounter" ? encounterCardDealtEvent(to.playerId, id, "ability") : undefined;
  moveCard(ctx, id, to, redirect !== null ? "bottom" : position, dealtTo);
  // A card in play dealt to a player as a facedown encounter card (`dealAsEncounterCards`): heard as any other deal.
  if (to.kind === "dealtEncounter") {
    markDealtFromEncounterDeck(ctx, id);
    recordEncounterCardDealt(ctx, to.playerId, id, "ability");
  }
  const ownedEncounter = isOwnedEncounterCard(ctx.state, id);
  // A card that re-enters play is a new instance of it: "this phase" starts over (docs/phase7-wave6.md §3.4).
  updateInstance(ctx, id, ({ damageTakenThisPhase: _tally, ...i }) => ({
    ...i,
    damage: 0,
    threat: 0,
    counters: {},
    statuses: { stunned: 0, confused: 0, tough: 0 },
    exhausted: false,
    engagedWith: null,
    // A facedown card is itself again once it leaves play, and a flipped card shows its front — or, for a mode-only
    // card, the face of the mode being played (docs/phase7-wave4.md §3.18).
    facedownAs: null,
    ...(i.treatedAs ? { treatedAs: null } : {}),
    faceup: redirect !== null ? true : asideFacedown ? false : i.facedownAs ? true : i.faceup,
    flipped: card !== undefined && modeOnlyFlipped(card, ctx.state.scenarioRules.difficulty ?? "standard"),
    // A card no player owns that a player controlled in play (Longshot, docs/phase7-wave6.md §3.71) is nobody's once it
    // is back on the scenario's side: control lasts only while it is in play or in that player's own areas.
    ...(i.ownerId === null && !("playerId" in to) ? { controllerId: null } : {}),
    // RRG 1.8 "Ownership and Control" (p. 31): "A player controls the cards in their own out-of-play areas", so a card
    // another player controlled in play (an upgrade on their card) is its owner's again in its owner's discard pile.
    // An encounter card a player owns (a Labor card back in its deck) stays under no player's control.
    ...(i.ownerId !== null && !ownedEncounter && "playerId" in to && i.controllerId !== to.playerId
      ? { controllerId: to.playerId }
      : {}),
  }));
  // A lasting effect naming this copy (a delayed effect, a fixed target) will not name a copy that comes back (RRG 1.8
  // "Leaves Play", p. 27).
  ctx.state = noteLeftPlayInLastingEffects(ctx.state, id);
  // "While Karma is in play": a minion it took goes back when it leaves (docs/phase7-wave4.md §3.29).
  releaseTreatedBy(ctx, id);
  if (movedWithHost && leaving) recordMovedWithHost(ctx, leaving.frameId, to.kind);
  else if (left && leaving?.stage === "apply") {
    // It left during its own leaving's interrupt window: announced after that event ends (§4.1 Q34).
    const announced: TriggerEvent = { kind: "cardLeavesPlay", ...left, to: to.kind };
    updateFrame(ctx, leaving.frameId, (f) =>
      f.kind === "event" ? { ...f, announceAfter: [...(f.announceAfter ?? []), announced] } : f,
    );
  } else if (left) {
    ctx.state = {
      ...ctx.state,
      pendingLeftPlay: [...(ctx.state.pendingLeftPlay ?? []), { ...left, to: to.kind }],
    };
  }
  // The outcome names the card whose text lost it, and the card that left when that is another card (Robert Kelly
  // under Stalked by Sabretooth; Odin's own rule names only Odin).
  if (losesBy !== null) {
    endGame(ctx, {
      result: "loss",
      reason: "cardAbility",
      sourceInstanceId: losesBy,
      ...(losesBy !== id ? { causeInstanceId: id } : {}),
    });
  }
  if (redirect !== null) {
    pushEvent(ctx, { kind: "discardRedirected", instanceId: id, area: redirect.area });
    // Collector III's own "…, then place 1 threat on the main scheme" (`thenPlaceThreat`, docs/phase7-wave3.md §3.14):
    // one Forced Interrupt box, so the follow-up runs right after the redirect it belongs to, through the ordinary
    // interruptible `placeThreat` event rather than a second card's response to `discardRedirected`.
    if (redirect.thenPlaceThreat !== undefined) {
      const schemeInstanceId = mainSchemeForRedirect(ctx.state, ctx.deps, redirect);
      if (schemeInstanceId !== null) {
        pushEvent(ctx, {
          kind: "placeThreat",
          schemeInstanceId,
          amount: redirect.thenPlaceThreat,
          sourceInstanceId: redirect.sourceInstanceId,
        });
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Lasting effects (RRG "Lasting Effects")
// ---------------------------------------------------------------------------

/** The id of the lasting effect created at `GameState.nextLastingSeq` = `seq`. */
export const lastingEffectIdOf = (seq: number): string => `l${seq}`;

export function addLastingEffect(
  ctx: Ctx,
  body: LastingEffectBody,
  duration: LastingDuration,
  whileAttached?: AttachmentBound,
): LastingEffect {
  const effect = {
    ...body,
    id: lastingEffectIdOf(ctx.state.nextLastingSeq),
    duration,
    ...(whileAttached ? { whileAttached } : {}),
  } as LastingEffect;
  ctx.state = {
    ...ctx.state,
    lastingEffects: [...ctx.state.lastingEffects, effect],
    nextLastingSeq: ctx.state.nextLastingSeq + 1,
  };
  emit(ctx, { type: "lastingEffectAdded", effect });
  return effect;
}

export function endLastingEffect(
  ctx: Ctx,
  id: string,
  reason: "expired" | "consumed" | "sourceLeftPlay" | "fired" | "detached" | "targetLeftPlay",
): void {
  if (!ctx.state.lastingEffects.some((effect) => effect.id === id)) return;
  ctx.state = { ...ctx.state, lastingEffects: ctx.state.lastingEffects.filter((effect) => effect.id !== id) };
  emit(ctx, { type: "lastingEffectEnded", id, reason });
}

/** Removes every lasting effect whose duration ends at this boundary (delayed effects are fired by the caller). */
export function expireLastingEffects(
  ctx: Ctx,
  boundary: "endOfPhase" | "endOfRound" | "endOfTurn" | "endOfPlayerPhase",
): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    // "Its next basic thwart or attack action this phase" (`nextBasicPower`, §3.39) still waiting ends with the phase.
    const ends =
      effect.duration.kind === boundary || (boundary === "endOfPhase" && effect.duration.kind === "nextBasicPower");
    if (ends && effect.kind !== "delayedEffects") endLastingEffect(ctx, effect.id, "expired");
  }
}

/** The lasting effects that end when the villain phase next begins (`LastingDuration nextVillainPhaseBegins`). */
export const untilNextVillainPhase = (state: GameState): readonly LastingEffect[] =>
  state.lastingEffects.filter((effect) => effect.duration.kind === "nextVillainPhaseBegins");

/**
 * "Until the next villain phase begins" (docs/phase7-wave8.md §3.13): the villain phase is beginning, so every lasting
 * effect waiting on that ends. Reached twice by design, and the second finds nothing unless something was made in
 * between: once beneath the player phase's end (`finishPlayerPhase`, the `villainPhaseBegins` step), so the effect is
 * gone before anything answers the phase beginning; and as step one starts (`executePlaceThreat`), for an effect made
 * while the player phase's end was still resolving.
 */
export function expireNextVillainPhaseEffects(ctx: Ctx): void {
  for (const effect of untilNextVillainPhase(ctx.state)) endLastingEffect(ctx, effect.id, "expired");
}

/**
 * `characterId` is using basic power `power`, whose event frames are `frameIds` (`resolve`s last-to-first, so the last
 * is the one that finishes last): every lasting effect waiting on that character's next basic power of that kind
 * (`LastingDuration nextBasicPower`, docs/phase7-wave6.md §3.39) is retimed to `endOfEvent` on it, so it applies to this
 * use and ends with it. The first such power ends the whole grant: both of Psychic Kicker's bonuses (§4.1 Q23).
 */
export function startNextBasicPowerEffects(
  ctx: Ctx,
  characterId: InstanceId,
  power: "attack" | "thwart",
  frameIds: readonly FrameId[],
): void {
  const frameId = frameIds[frameIds.length - 1];
  if (!frameId) return;
  for (const effect of [...ctx.state.lastingEffects]) {
    const waiting = effect.duration;
    if (waiting.kind !== "nextBasicPower") continue;
    if (!waiting.characterIds.includes(characterId) || !waiting.powers.includes(power)) continue;
    const duration: LastingDuration = { kind: "endOfEvent", frameId };
    ctx.state = {
      ...ctx.state,
      lastingEffects: ctx.state.lastingEffects.map((e) => (e.id === effect.id ? { ...e, duration } : e)),
    };
    emit(ctx, { type: "lastingEffectRetimed", id: effect.id, duration });
  }
}

/**
 * "Until your next turn ends" (docs/phase7-wave2.md §22): `playerId` has just finished a turn, so every
 * `endOfPlayerTurn` effect waiting on one of theirs reaches its timing point — except one created during that very
 * turn, which was waiting for the turn *after* it (`skipRound`, the round that turn belongs to).
 */
export function expirePlayerTurnEffects(ctx: Ctx, playerId: PlayerId): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    const duration = effect.duration;
    if (duration.kind !== "endOfPlayerTurn" || duration.playerId !== playerId) continue;
    if (duration.skipRound === ctx.state.round) continue;
    if (effect.kind === "delayedEffects") continue;
    endLastingEffect(ctx, effect.id, "expired");
  }
}

/**
 * "Increase the amount of damage *that event* deals" (Embiggen!): a bonus that lasts while one card resolves ends
 * when that card's play finishes, so a card returned to hand and replayed in the same phase does not keep it.
 */
export function expireCardResolutionEffects(ctx: Ctx, instanceId: InstanceId): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    if (effect.duration.kind === "endOfCardResolution" && effect.duration.instanceId === instanceId) {
      endLastingEffect(ctx, effect.id, "expired");
    }
  }
}

/**
 * "Until after that attack resolves" (`LastingDuration awaitingAttack`, spec.ts `applyRuleUntil`): effects frame
 * `frameId` has just resolved an `enemyAttack`. Every effect waiting on it is retimed to `attackFrameId`, the attack it
 * initiated; with no attack (`null`), each ends — a rule scoped to an attack that did not happen does not linger.
 */
export function settleAwaitingAttackEffects(ctx: Ctx, frameId: FrameId, attackFrameId: FrameId | null): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    if (effect.duration.kind !== "awaitingAttack" || effect.duration.frameId !== frameId) continue;
    if (!attackFrameId) {
      endLastingEffect(ctx, effect.id, "expired");
      continue;
    }
    const duration: LastingDuration = { kind: "endOfEvent", frameId: attackFrameId };
    ctx.state = {
      ...ctx.state,
      lastingEffects: ctx.state.lastingEffects.map((e) => (e.id === effect.id ? { ...e, duration } : e)),
    };
    emit(ctx, { type: "lastingEffectRetimed", id: effect.id, duration });
  }
}

/**
 * "That attack" on a resource ability (`LastingDuration endOfPaidFor`, docs/phase7-wave6.md §3.30): the paid-for
 * `ability` frame `frameId` is resolving. Each effect waiting on it is retimed to `effectsFrameId`, the effects frame
 * the ability handed its effects to; with none (the ability was not initiated, or has no effects) each ends.
 */
export function settlePaidForEffects(ctx: Ctx, frameId: FrameId, effectsFrameId: FrameId | null): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    if (effect.duration.kind !== "endOfPaidFor" || effect.duration.frameId !== frameId) continue;
    if (!effectsFrameId) {
      endLastingEffect(ctx, effect.id, "expired");
      continue;
    }
    const duration: LastingDuration = { ...effect.duration, frameId: effectsFrameId };
    ctx.state = {
      ...ctx.state,
      lastingEffects: ctx.state.lastingEffects.map((e) => (e.id === effect.id ? { ...e, duration } : e)),
    };
    emit(ctx, { type: "lastingEffectRetimed", id: effect.id, duration });
  }
}

/**
 * "That attack" as the first attack of a played card (`LastingDuration endOfPaidFor.firstAttackVia`; FFG ruling 190,
 * May 16, 2024): the attack on event frame `attackFrameId`, whose source is `sourceId`, is being initiated. Every
 * effect still waiting on the first attack of that card is retimed to `endOfEvent` on it, so it applies to this attack
 * only and ends as the attack finishes.
 */
export function startFirstAttackEffects(ctx: Ctx, sourceId: InstanceId, attackFrameId: FrameId): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    if (effect.duration.kind !== "endOfPaidFor" || effect.duration.firstAttackVia !== sourceId) continue;
    const duration: LastingDuration = { kind: "endOfEvent", frameId: attackFrameId, ifCancelled: effect.duration };
    ctx.state = {
      ...ctx.state,
      lastingEffects: ctx.state.lastingEffects.map((e) => (e.id === effect.id ? { ...e, duration } : e)),
    };
    emit(ctx, { type: "lastingEffectRetimed", id: effect.id, duration });
  }
}

/** "That attack" on a resource ability: the paid-for card's `playCard` frame, or the ability's effects frame, finished. */
export function expirePaidForEffects(ctx: Ctx, frameId: FrameId): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    if (effect.duration.kind === "endOfPaidFor" && effect.duration.frameId === frameId)
      endLastingEffect(ctx, effect.id, "expired");
  }
}

/**
 * "Until the end of this attack": the attack's event frame is finishing. When it was cancelled (`cancelled`), an effect
 * a played card's first attack had claimed waits for the card's next attack again (`ifCancelled`): a cancelled attack
 * is not considered to have occurred (RRG 1.8 "Cancel", p. 11), and ruling 190 (May 16, 2024) gives "that attack" to
 * the first attack made, as when a stun replaces the first ("no attack is made"; RRG 1.8 "Stun", p. 41).
 */
export function expireEventLastingEffects(ctx: Ctx, frameId: string, cancelled = false): void {
  for (const effect of [...ctx.state.lastingEffects]) {
    if (effect.duration.kind !== "endOfEvent" || effect.duration.frameId !== frameId) continue;
    const back = cancelled ? effect.duration.ifCancelled : undefined;
    if (!back) {
      endLastingEffect(ctx, effect.id, "expired");
      continue;
    }
    ctx.state = {
      ...ctx.state,
      lastingEffects: ctx.state.lastingEffects.map((e) => (e.id === effect.id ? { ...e, duration: back } : e)),
    };
    emit(ctx, { type: "lastingEffectRetimed", id: effect.id, duration: back });
  }
}

/**
 * Total "reduce the cost of the next card you play" waiting for this player, against a specific card being priced.
 * A `cardFilter`-bearing reduction ("the next Avenger ally played this phase", Avengers Tower) only applies while
 * pricing a card it matches, and keeps waiting through any other card `cardInstanceId` names.
 */
export function costReductionFor(
  state: GameState,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
): number {
  return waitingReductions(state, deps, playerId, cardInstanceId).reduce((sum, effect) => sum + effect.amount, 0);
}

/**
 * Whether a "reduce the resource cost of the next [card] … to 0" waits on this play (`costReduction.toZero`,
 * docs/phase7-wave10-hero-packs.md H3.10): the card's resource cost is then 0 whatever `costReductionFor` totals.
 */
export function costSetToZeroFor(
  state: GameState,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
): boolean {
  return waitingReductions(state, deps, playerId, cardInstanceId).some((effect) => effect.toZero === true);
}

/**
 * The "costs N additional resources" total among the lasting changes waiting on this play (the negative amounts of
 * `costReductionFor`, as a positive number): what a cost reduced to 0 is still raised by (H3.10).
 */
export function costIncreaseFor(
  state: GameState,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
): number {
  return waitingReductions(state, deps, playerId, cardInstanceId).reduce(
    (sum, effect) => sum + Math.max(0, -effect.amount),
    0,
  );
}

type CostReductionEffect = Extract<LastingEffect, { kind: "costReduction" }>;

/** Whose play a "next card" reduction waits for: its player's, or any player's ("the next ally played"). */
const reductionIsFor = (effect: CostReductionEffect, playerId: PlayerId): boolean =>
  effect.anyPlayer === true || effect.playerId === playerId;

/**
 * The lasting cost changes a play of this card by `playerId` to their own area is priced with and uses up: one bound to
 * the card itself (`cardInstanceId`, H3.11), whoever plays it, or one waiting for this player's next card that the card
 * matches. A reduction by destination is priced by the play that names the destination (`areaCostReductionFor`).
 */
function waitingReductions(
  state: GameState,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
): readonly CostReductionEffect[] {
  const context: EffectContext = { selfInstanceId: null, controllerId: playerId, event: null, bindings: {}, deps };
  return state.lastingEffects.filter((effect): effect is CostReductionEffect => {
    if (effect.kind !== "costReduction" || effect.into) return false;
    if (effect.cardInstanceId !== undefined) return effect.cardInstanceId === cardInstanceId;
    if (!reductionIsFor(effect, playerId)) return false;
    return !effect.cardFilter || matchesQuery(state, cardInstanceId, effect.cardFilter, context);
  });
}

/** The reductions by destination that a play of this card by `playerId` into `area` uses (docs/phase7-wave8.md §3.35). */
function areaCostReductions(
  state: GameState,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
  area: string,
): readonly CostReductionEffect[] {
  const context: EffectContext = { selfInstanceId: null, controllerId: playerId, event: null, bindings: {}, deps };
  return state.lastingEffects.filter(
    (effect): effect is CostReductionEffect =>
      effect.kind === "costReduction" &&
      effect.cardInstanceId === undefined &&
      effect.into?.scenarioPlayArea === area &&
      reductionIsFor(effect, playerId) &&
      (!effect.cardFilter || matchesQuery(state, cardInstanceId, effect.cardFilter, context)),
  );
}

/**
 * "Reduce the cost of the next ally played to the mission this phase by 2" (docs/phase7-wave8.md §3.35): the total of
 * the reductions waiting on a play of this card into the in-play scenario area `area`, on top of `costReductionFor`'s.
 * 0 for a play to the player's own area (`area` null), which these do not read.
 */
export function areaCostReductionFor(
  state: GameState,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
  area: string | null,
): number {
  if (area === null) return 0;
  return areaCostReductions(state, deps, playerId, cardInstanceId, area).reduce((sum, e) => sum + e.amount, 0);
}

/** The card was played into `area`: every reduction by that destination it matched is used up. */
export function consumeAreaCostReductions(
  ctx: Ctx,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
  area: string,
): void {
  for (const effect of areaCostReductions(ctx.state, ctx.deps, playerId, cardInstanceId, area))
    endLastingEffect(ctx, effect.id, "consumed");
}

/**
 * A card's play has finished resolving: every lasting effect whose duration is "until this player plays a
 * (matching) card" reaches its timing point now. A `delayedEffects` body with that duration is returned rather than
 * run, so the caller can push it through the stack ("Discard this obligation after you play an event", Physical
 * Toll) — the same split `executeEndOfRound` uses for round-end delayed effects.
 *
 * Distinct from `consumeCostReductions`, which fires earlier (as the cost is paid) and only for `costReduction`
 * bodies, so the reduction/increase applies to the card that consumes it and to nothing played after it.
 */
export function endUntilCardPlayedEffects(
  ctx: Ctx,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
): readonly Extract<LastingEffect, { kind: "delayedEffects" }>[] {
  const context: EffectContext = { selfInstanceId: null, controllerId: playerId, event: null, bindings: {}, deps };
  const fired: Extract<LastingEffect, { kind: "delayedEffects" }>[] = [];
  for (const effect of [...ctx.state.lastingEffects]) {
    const duration = effect.duration;
    if (duration.kind !== "untilCardPlayed" || duration.playerId !== playerId) continue;
    if (duration.cardFilter && !matchesQuery(ctx.state, cardInstanceId, duration.cardFilter, context)) continue;
    if (effect.kind === "delayedEffects") fired.push(effect);
    endLastingEffect(ctx, effect.id, effect.kind === "delayedEffects" ? "fired" : "expired");
  }
  return fired;
}

/** The player just played a card: every pending "next card" reduction that card matches is used up. */
export function consumeCostReductions(
  ctx: Ctx,
  deps: EngineDeps,
  playerId: PlayerId,
  cardInstanceId: InstanceId,
): void {
  for (const effect of waitingReductions(ctx.state, deps, playerId, cardInstanceId))
    endLastingEffect(ctx, effect.id, "consumed");
}

/**
 * Turns a double-sided card whose other face is its own `flipSide` to that face, where it is: both faces share one
 * card type, so it keeps its exhausted state, attachments, status cards and counters (RRG 1.8 "Flip", p. 20). The
 * caller has checked it has another face and may flip (`rules.ts` `cannotFlip`), and announces the flip.
 */
export function turnToFlipSide(ctx: Ctx, id: InstanceId): void {
  const flipped = !mustInstance(ctx.state, id).flipped;
  // Its other face is now the one showing: nothing of the card is hidden any more (docs/phase7-wave9.md §3.54).
  updateInstance(ctx, id, ({ reverseHidden: _shown, ...i }) => ({ ...i, flipped }));
  emit(ctx, { type: "cardFlipped", instanceId: id, flipped });
}

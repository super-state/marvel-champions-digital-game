import type { AbilityId, CardId, CoreAspect, EvidenceCombination, Trait, VillainSideLetter } from "@mc/content";
import type { CampaignCardFace, CampaignWindow, LogWrite } from "./campaign.js";
import type { RulesCardType } from "./card-types.js";
import type { ChoiceId, EncounterDeckId, FrameId, GameAreaId, InstanceId, PlayerId } from "./ids.js";
import type { CardPosition, ChoiceBehalf, PendingChoice, UnavailableOptions } from "./choices.js";
import type { Adjustment, DelegableCostPart } from "./commands.js";
import type { GroupId } from "./ids.js";
import type { SharedEvent, SharedPodState, SharedResult } from "./pod.js";
import type {
  AccusationGuess,
  FacedownRole,
  Form,
  GameOutcome,
  GameStep,
  MainSchemeAdvancedBy,
  ZoneId,
} from "./state.js";
import type { BasicPowerName, StatName } from "./spec.js";
import type { StackFrameKind, WindowTiming } from "./stack.js";
import type { EncounterDealSource, TriggerEvent } from "./trigger-events.js";
import type { KeywordAbilityName } from "./keyword-abilities.js";
import type { LastingDuration, LastingEffect } from "./lasting.js";
import type { ResourcePool, ResourceType } from "./resources.js";
import type { ReportedFact } from "./outside-facts.js";

/**
 * Ways the text before a "then" can fail to fully resolve (RRG 1.8 "'Then'", p. 44), besides a required choice finding
 * nothing (`choiceFoundNothing`):
 *
 * - `searchFoundNothing`: a search (a `chooseCards` with `min` >= 1, or a `selectCards`, over a deck) found no card,
 *   or a `searchCollection` had no card left outside the game to find;
 * - `lookFoundNothing`: a `lookAt` over a deck had no card to look at (an empty deck);
 * - `discardUntilFoundNothing`: "discard cards from the top of your deck until you discard an X" found no X. Not the
 *   encounter deck: RRG 1.8 "Encounter Deck" (p. 17) says that emptying it this way leaves the ability "fulfilled";
 * - `revealFoundNothing` / `revealCancelled`: "Reveal that card" had no card, or the revealed card's effects were
 *   cancelled ("cancel the effects of that card and discard it");
 * - `nothingToCancel`: a cancel found nothing to cancel, or what it would cancel cannot be cancelled;
 * - `attackCancelled`: a damage instruction or an `attack` effect of an "(attack)" ability dealt an enemy nothing
 *   because the ability's attack was cancelled (`resolve/attack-ability.ts`, owner decision 2026-10-08, row 65);
 * - `activationDidNotHappen`: "X attacks you" / "X schemes" did not happen: a stunned/confused status cancelled it,
 *   the enemy is not in play, or the activation was skipped or cancelled.
 */
export type PreThenFailure =
  | "searchFoundNothing"
  | "lookFoundNothing"
  | "discardUntilFoundNothing"
  | "revealFoundNothing"
  | "revealCancelled"
  | "nothingToCancel"
  | "attackCancelled"
  | "activationDidNotHappen"
  /** A swap that could not be completed (`swapRefused`, docs/phase7-wave6.md §3.47). */
  | "swapNotCompleted"
  /** A "find" that found no card (`EffectSpec findCard`, docs/phase7-wave6.md §3.48). */
  | "findFoundNothing"
  /**
   * A card `dealAsEncounterCard` named was not dealt: it cannot leave play, or is not a card that can be dealt
   * (docs/phase7-wave8.md §3.75).
   */
  | "cardNotDealt"
  /**
   * A card `passEncounterCard` named was not passed: it is not facedown in front of the player passing it, or there
   * is no other player to pass it to (docs/phase7-wave8.md §3.75).
   */
  | "cardNotPassed"
  /**
   * A `replaceTuckHost` found no pending tuck to send elsewhere, or no card to send it under
   * (docs/phase7-wave9.md §3.40).
   */
  | "tuckNotReplaced"
  /**
   * A `tuckCards` tucked none of its cards: the card they go under already holds its maximum (`RuleSpec tuckLimit`,
   * docs/phase7-wave10-hero-packs.md §H3.12).
   */
  | "tuckRefused"
  /**
   * A `tuckCards` named cards and could reach none of them: each was removed from the game, or is not in the zone the
   * selector names (`CardSelector ref.ownerZone`: "tuck that event from your discard pile" with the event no longer
   * there).
   */
  | "tuckNamedNoCard"
  /**
   * A `replaceAttachHost` found no pending attach to send elsewhere, or no card that can have it attached
   * (docs/phase7-wave9.md §3.49).
   */
  | "attachNotReplaced"
  /**
   * A `replaceLeaveDestination` found no pending leaving it can send elsewhere (none, one already replaced, one with
   * a destination of its own), or no card to send it under (docs/phase7-wave9.md §3.20).
   */
  | "leaveNotReplaced"
  /**
   * A `removeCounters` asked for a number of counters and a card it named held fewer (none included), so fewer were
   * removed than the text says. "Remove all counters" asks for no number and never marks.
   */
  | "countersNotRemoved"
  /**
   * A `giveStatus` could not give its status card to a card it named: the card is already at its capacity for that
   * status (RRG 1.8 "Status Cards", p. 41) or is not a character in play. "Place 3 threat on the main scheme and stun
   * your identity" with the identity already stunned does not fully resolve (MC65 Shadowland insert, FAQ p. 18).
   */
  | "statusNotGiven";

export type GameEvent =
  | {
      readonly type: "gameCreated";
      readonly playerIds: readonly PlayerId[];
      readonly firstPlayerId: PlayerId;
      readonly seed: number;
    }
  | { readonly type: "stepChanged"; readonly from: GameStep; readonly to: GameStep }
  | { readonly type: "roundStarted"; readonly round: number }
  /**
   * Round `round`'s villain phase was skipped (`EffectSpec skipNextVillainPhase`, docs/phase7-wave11-hero-packs.md
   * H3.7): the round goes straight to its end. `remaining` is how many more villain phases are still to be skipped.
   * With `playerPhaseInstead`, a player phase is played in its place, within the same round (`EffectSpec
   * replaceNextVillainPhaseWithPlayerPhase`), and `remaining` counts the replacements still to come.
   */
  | {
      readonly type: "villainPhaseSkipped";
      readonly round: number;
      readonly remaining: number;
      readonly playerPhaseInstead?: true;
    }
  | { readonly type: "turnStarted"; readonly playerId: PlayerId }
  | { readonly type: "turnEnded"; readonly playerId: PlayerId }
  | { readonly type: "deckShuffled"; readonly zone: ZoneId; readonly order: readonly InstanceId[] }
  /**
   * Setup put `stacked` on top of a deck just after shuffling it (`GameSetupConfig.stack`: a tutorial or scripted
   * scenario, never a rules step); `order` is the deck afterward, top first.
   */
  | {
      readonly type: "deckStacked";
      readonly zone: ZoneId;
      readonly stacked: readonly InstanceId[];
      readonly order: readonly InstanceId[];
    }
  /**
   * A player's deck emptied and was reset (RRG 1.8 "Player Deck", p. 33): the `deckShuffled` just before this made their
   * discard pile the new deck, and the `cardMoved` just after deals them their facedown encounter card, if the encounter
   * deck had one.
   */
  | { readonly type: "playerDeckReset"; readonly playerId: PlayerId }
  | {
      readonly type: "cardMoved";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly from: ZoneId;
      readonly to: ZoneId;
    }
  /**
   * `playerId` was dealt the facedown encounter card `instanceId` (RRG 1.8 "Deal, Deal an Encounter Card", p. 15),
   * logged right after the `cardMoved` that put it in their dealt pile. `source` says what dealt it: the villain phase,
   * hazard, a card ability, an encounter deck reset, surge or the unique rule (`EncounterDealSource`). Logged on every
   * deal, whether or not an ability listens; a card revealed at once instead of dealt logs none.
   */
  | {
      readonly type: "encounterCardDealt";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly source: EncounterDealSource;
    }
  /**
   * A permanent encounter attachment whose host left play, or whose player was eliminated, resolved its "attach to"
   * text again and moved to `hostInstanceId` without leaving play (docs/phase7-wave10.md §3.19; MC56 p. 20: "When an
   * attachment with the permanent keyword becomes unattached, resolve its 'attach to' text"). Follows the `cardMoved`
   * of that move; `fromInstanceId` is the card it was on, null for one that was in a play area unattached.
   */
  | {
      readonly type: "permanentAttachmentRehosted";
      readonly instanceId: InstanceId;
      readonly fromInstanceId: InstanceId | null;
      readonly hostInstanceId: InstanceId;
    }
  | { readonly type: "cardDrawn"; readonly playerId: PlayerId; readonly instanceId: InstanceId }
  /**
   * The card just drawn (the `cardDrawn` before this) is an obligation, so it went to the drawing player's play area
   * instead of their hand (RRG 1.8 "Obligation", p. 30; MC10 p. 17). A `cardEntersPlay` announcement follows.
   */
  | { readonly type: "drawnObligationPlaced"; readonly playerId: PlayerId; readonly instanceId: InstanceId }
  | { readonly type: "cardDiscardedFromHand"; readonly playerId: PlayerId; readonly instanceId: InstanceId }
  /**
   * A card was discarded from the top of `playerId`'s deck by card `by`'s effect or cost (null when no card is named),
   * after the `cardMoved` that carried it (docs/phase7-wave7.md §3.55). Logged only in a game whose registry has an
   * ability that triggers on such a discard, so every other game's log is unchanged. `at: "deck"`: the discard emptied
   * the deck, and its reset has shuffled the card into the new one.
   */
  | {
      readonly type: "cardDiscardedFromDeck";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly by: InstanceId | null;
      readonly at: "discard" | "deck";
    }
  /**
   * A card was discarded from the top of encounter deck `deckId` by card `by`'s effect or cost (`how`), after the
   * `cardMoved` that carried it (docs/phase7-wave9.md §3.43 (b)). Logged only in a game whose registry has an ability
   * that triggers on such a discard (`listensForEncounterDeckDiscard`), so every other game's log is unchanged.
   * `at: "deck"`: the discard emptied the deck, and its reset has shuffled the card into the new one.
   */
  | {
      readonly type: "cardDiscardedFromEncounterDeck";
      readonly deckId: EncounterDeckId;
      readonly instanceId: InstanceId;
      readonly by: InstanceId | null;
      readonly how: "effect" | "cost";
      readonly at: "discard" | "deck";
    }
  /**
   * A response to its discard from `playerId`'s deck took the card away from where the discard put it, so the ability
   * that discarded it no longer counts it among the cards "discarded this way" (ruling, April 30, 2026 - Ruling 4,
   * answer 1; docs/phase7-wave7.md §4.1 Q32). `slot`: the bound set it was dropped from.
   */
  | {
      readonly type: "deckDiscardNotCounted";
      /** Whose deck it was discarded from; null for an encounter deck (docs/phase7-wave9.md §3.43 (b)). */
      readonly playerId: PlayerId | null;
      readonly instanceId: InstanceId;
      readonly slot: string;
    }
  /**
   * A response to its discard from `playerId`'s deck took the card away, and the ability that discarded it still
   * counts it: the response's ability says so (`AbilityDefinition.discardsStayCounted`; Skrull Business placing the
   * cards facedown under itself, docs/phase7-wave10-box-heroes.md B3.3, question 14 = A). `slot`: the bound set it
   * stays in; `takenByInstanceId`: the card whose response took it.
   */
  | {
      readonly type: "deckDiscardStillCounted";
      readonly playerId: PlayerId | null;
      readonly instanceId: InstanceId;
      readonly slot: string;
      readonly takenByInstanceId: InstanceId | null;
    }
  /**
   * `playerId` spent a card tucked under `hostInstanceId` "as if it were in their hand" (`RuleSpec
   * spendableFromTucked`, docs/phase7-wave9.md §3.46 (c)): it went from under its host to its owner's discard pile
   * (the `cardMoved` before this). Logged in place of the `cardDiscardedFromHand` a hand card's spending logs.
   */
  | {
      readonly type: "tuckedCardSpent";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
    }
  /**
   * `helperId` pays the `part` part of a cost of `playerId`'s in their place (`CostSelection.paidBy`; `RuleSpec
   * costsPayableByAnyPlayer`, docs/phase7-wave10-hero-packs.md H3.19): the cost is printed on `sourceInstanceId`.
   * Logged as the cost is paid, before what the part does (the helper's damage, their deck's discard). A helper's
   * resources and cards are not logged here: each card's own event names the hand or the play area it left.
   */
  | {
      readonly type: "costPartPaidBy";
      readonly playerId: PlayerId;
      readonly helperId: PlayerId;
      readonly sourceInstanceId: InstanceId;
      readonly part: DelegableCostPart;
    }
  | {
      readonly type: "cardPlayed";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly resourcesPaid: number;
      readonly paid: ResourcePool;
      /**
       * Present only for a card played from the top of its player's deck "as if it was in your hand" (`playableTopOfDeck`,
       * docs/phase7-wave8.md §3.49): where it really was, and what the game counts it as (RRG 1.8 FAQ "Magik (#30A)",
       * p. 64: "that card is considered to have been played from her hand"). `"separateDeck"`: played by an effect from
       * one of its player's separate decks (`EffectSpec playFromHand.from { separateDeck }`, docs/phase7-wave11.md
       * §3.2), with `countsAsFrom: "hand"` only when the effect plays it "as if it were in your hand" (`asIfInHand`).
       * `"tucked"`: played from under a card whose `playableAsIfInHand { tuckedUnder }` permission lets its player
       * play it "as if it were in your hand" (docs/phase7-wave11.md §3.8), with `countsAsFrom: "hand"`. `"deck"`: played
       * by an effect from its player's searched deck (Fetch Quest), with `countsAsFrom: "hand"` only when the effect
       * plays it "as if it were in your hand" (`EffectSpec playFromHand.from { deck: "search", asIfInHand }`, hero-pack
       * spec H3.16, Q102 = A). `"setAside"`: played by an effect from the set-aside area, and `"tucked"` also from a tuck
       * an effect names (Med Lab 38028, Avengers Compound 58034), each "as if it were in your hand", with
       * `countsAsFrom: "hand"` (`PlayOrigin`). A play from the hand logs neither.
       */
      readonly from?: "deckTop" | "separateDeck" | "tucked" | "deck" | "setAside";
      readonly countsAsFrom?: "hand";
      /**
       * Present only for a play under an "as if it were in your hand" permission printed on a card in the player's
       * hand that the play discarded as its additional cost (Photographic Reflexes, `fne` 60040a/b/c;
       * docs/phase7-wave11.md §3.9): that card.
       */
      readonly via?: InstanceId;
      /**
       * Present only on a play whose payment is read for resource types (docs/phase7-wave8.md §3.62): `paidCount` is the
       * number of resources the cost took, so `resourcesPaid` less `paidCount` were overpaid and are not read (§4.1
       * Q34 = A). `paidAs` is the paid resources by the type each was used as, when that is settled as the card is
       * paid for (no wild, a declaration on the command, or one the engine skipped as equivalent); when the player is
       * asked instead, the `wildTypesDeclared` that follows carries it. Every other play logs exactly as before.
       */
      readonly paidCount?: number;
      readonly paidAs?: ResourcePool;
    }
  /**
   * The wilds of the payment for `instanceId` were declared (docs/phase7-wave8.md §3.62, §4.1 Q33 = B): `declared` is
   * the type each wild is used as, in the order generated (`"wild"`: left a wild). `skipped`: the player was not asked,
   * because every legal declaration gave every reader of the payment the same reading; the wilds are then left wild
   * where that is legal. Not skipped, the declaration is the player's own, from the play command's `wildAs` or the
   * `declareWildTypes` choice. `paidAs`: the paid resources by the type each was used as, the overpaid ones left out.
   * `abilityId`: the payment was for that ability of the card (a `useAbility` command, or an interrupt or response
   * paid for inside a window), not for playing the card; its declaration came from `useAbility.wildAs` or the choice.
   */
  | {
      readonly type: "wildTypesDeclared";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly abilityId?: AbilityId;
      readonly declared: readonly ResourceType[];
      readonly skipped: boolean;
      readonly paidAs: ResourcePool;
    }
  /**
   * The player said which resources of the payment for `instanceId` were the paid ones (`choosePaidResources`; owner
   * decision, 2026-10-08, docs/phase7-wave8.md §4.1 row 79): `paidAs` is that set by the type each resource was used
   * as, and `overpaidAs` the rest of what the payment generated. Logged only when the player was asked, which is only
   * when two sets read differently to a card reading the payment. `abilityId` as on `wildTypesDeclared`.
   */
  | {
      readonly type: "paidResourcesChosen";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly abilityId?: AbilityId;
      readonly paidAs: ResourcePool;
      readonly overpaidAs: ResourcePool;
    }
  /** `sourceInstanceId`: the card whose effect exhausted it, absent for a cost, attack, thwart or defense. */
  | { readonly type: "cardExhausted"; readonly instanceId: InstanceId; readonly sourceInstanceId?: InstanceId }
  | { readonly type: "cardReadied"; readonly instanceId: InstanceId }
  /**
   * `fromHeroFormIndex` / `heroFormIndex` are the hero faces before and after (null for alter-ego), present only for an
   * identity with more than one hero face (docs/phase7-wave2.md §3.2), so every other identity logs exactly as before.
   */
  /**
   * A card changed controller because a rule says who controls it: "The first player controls the Milano." when the
   * first player token passes (docs/phase7-wave3.md §3.13).
   */
  | {
      readonly type: "controllerChanged";
      readonly instanceId: InstanceId;
      readonly from: PlayerId | null;
      readonly to: PlayerId;
      /**
       * `effect`: a card took control of it ("detaches Odin … and takes control of him", docs/phase7-wave4.md §3.8).
       * `attachedTo`: an upgrade attached to a card another player controls is controlled by that player, and goes back
       * to its owner when it moves to a card no other player controls (RRG 1.8 "Ownership and Control", p. 31).
       */
      readonly reason: "firstPlayer" | "effect" | "attachedTo";
    }
  /** A player became a card's owner by taking it (RRG 1.8 "Ownership and Control", p. 31; docs/phase7-wave2.md §3.10). */
  | { readonly type: "ownershipChanged"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  /** A scenario deck took its discard pile back, with no penalty (docs/phase7-wave2.md §3.3). */
  | { readonly type: "scenarioDeckReset"; readonly name: string }
  /**
   * The top card of a scenario deck whose top card is in play entered play (`ScenarioSeparateDeck.topCardInPlay`, the
   * Holding Cell deck, MC50 p. 13; docs/phase7-wave9.md §3.17): when the deck was built, when the card above it stopped
   * being the deck's top card, or when it was put into the deck with no card in it and none in play (MC50 p. 22).
   * Logged before the card's own entry into play.
   */
  | { readonly type: "scenarioDeckTopEnteredPlay"; readonly name: string; readonly instanceId: InstanceId }
  /**
   * The card in play as such a deck's top card is no longer the deck's: it left play, or it flipped to a face the deck
   * is not made of (a Holding Cell to its Inhuman ally). The next card, if any, then enters play.
   */
  | { readonly type: "scenarioDeckTopLeft"; readonly name: string; readonly instanceId: InstanceId }
  /**
   * A player card's ability tried to select, look at or move the cards of a scenario deck that is closed to player card
   * effects, or to put a card into it, and nothing happened (`closedToPlayerCard`; the show deck, MojoMania insert
   * p. 11; docs/phase7-wave6.md §3.66). `instanceIds`: the cards a move left where they were; empty for a selection.
   */
  | {
      readonly type: "scenarioDeckClosed";
      readonly name: string;
      readonly sourceCardId: CardId;
      readonly instanceIds: readonly InstanceId[];
    }
  /** A set-aside villain entered play as an additional villain (`addVillain`; docs/phase7-wave2.md §3.4). */
  | {
      readonly type: "villainAdded";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly areaId: GameAreaId | null;
      /**
       * A villain card already in play as a minion became one of the game's villains when nothing treated it as a
       * minion any more (`promoteLooseVillain`, Whisper in the Dark): a status change, it did not enter play.
       */
      readonly asStatusChange?: true;
    }
  /** `EffectSpec discardTokens`: the damage and threat tokens discarded from a card (not a heal). */
  | {
      readonly type: "tokensDiscarded";
      readonly instanceId: InstanceId;
      readonly damage: number;
      readonly threat: number;
    }
  /** A villain was removed from the game without being defeated (`removeVillain`). */
  | { readonly type: "villainRemoved"; readonly instanceId: InstanceId }
  /**
   * Counters moved from one card to another (`EffectSpec moveCounters`, docs/phase7-wave5.md §3.3). `counterType` is
   * the type they had on `from`. `toCounterType` is the type they have on `to` when that differs: an all-purpose
   * counter "loses any previous type it had and gains the type defined on the new card it occupies" (RRG 1.8
   * "All-Purpose Counter", p. 6; docs/phase7-wave9.md §3.6). Absent: they kept their type.
   */
  | {
      readonly type: "countersMoved";
      readonly from: InstanceId;
      readonly to: InstanceId;
      readonly counterType: string;
      readonly amount: number;
      readonly toCounterType?: string;
    }
  /** A main scheme stage turned to its other face (Venom Goblin's environments; docs/phase7-wave5.md §3.3). */
  | {
      readonly type: "mainSchemeFlippedToOtherFace";
      readonly instanceId: InstanceId;
      readonly from: CardId;
      readonly to: CardId;
      readonly stageIndex: number;
    }
  /** "Set this villain aside" (docs/phase7-wave5.md §3.1): out of play, cleared, in the set-aside area. */
  | { readonly type: "villainSetAside"; readonly instanceId: InstanceId }
  /**
   * A player's permanent cards were set aside before setup step 1 (RRG 1.8 "Permanent", p. 32; docs/phase7-wave6.md
   * §3.74): out of the deck, never shuffled, drawn or mulliganed, in the owner's set-aside area until an ability (a
   * Setup) puts them into play. Emitted once per player with any, right after `gameCreated`.
   */
  | {
      readonly type: "cardsSetAside";
      readonly playerId: PlayerId;
      readonly instanceIds: readonly InstanceId[];
      readonly reason: "permanent";
    }
  /**
   * Linked cards were set aside for a player's deck (RRG 1.8 "Linked (Card Title)", p. 27; docs/phase7-wave7.md §3.75):
   * `forPlayer`'s deck holds a card whose title these cards name, so their product's copies wait in the shared
   * set-aside area (`GameState.encounterSetAside`), owned by nobody until a player takes control of one. One entry per
   * deck that names any, after the `cardsSetAside` entries; `cardIds` and `instanceIds` run in step, one per copy.
   *
   * `forPlayer: null` (docs/phase7-wave9.md §3.57): the named card is an encounter card of the scenario, so there is
   * one set for the game, logged once after the players' entries. Only the copies the scenario had not already set
   * aside itself are listed.
   */
  | {
      readonly type: "linkedCardsSetAside";
      readonly forPlayer: PlayerId | null;
      readonly cardIds: readonly CardId[];
      readonly instanceIds: readonly InstanceId[];
    }
  /**
   * An encounter set joined the game because a setup condition held (`GameSetupConfig.autoIncludedSets`;
   * docs/phase7-wave7.md §3.74): the Dreadpool set when a player chose the 'Pool aspect (Deadpool insert, "Using the
   * 'Pool Aspect"; RRG 1.8 FAQ, p. 64). `because.playerIds` are the seats that declared the aspect, in seat order;
   * `shuffledIn` went into encounter deck `deckId` before its setup shuffle and `setAside` into
   * `GameState.encounterSetAside`. One entry per included set, after the `linkedCardsSetAside` entries; a set whose
   * condition failed logs nothing.
   */
  | {
      readonly type: "encounterSetAutoIncluded";
      readonly setId: string;
      readonly because: {
        readonly kind: "aspectChosen";
        readonly aspect: CoreAspect;
        readonly playerIds: readonly PlayerId[];
      };
      readonly deckId: EncounterDeckId;
      readonly shuffledIn: readonly InstanceId[];
      readonly setAside: readonly InstanceId[];
    }
  /** A separate game area was created, or players joined another area (null: the central area; the game is no longer split). */
  | {
      readonly type: "gameAreaCreated";
      readonly areaId: GameAreaId;
      readonly playerIds: readonly PlayerId[];
      readonly schemeInstanceId: InstanceId;
    }
  /** An in-play scenario area no player controls was created, empty (docs/phase7-wave8.md §3.33). */
  | { readonly type: "scenarioPlayAreaCreated"; readonly name: string; readonly closed: boolean }
  /**
   * A card was placed in an in-play scenario area: it is in play with no controller and no engaged player, and so is
   * every card attached to it. `from` says whether it entered play there or was already in play and moved (which is
   * not leaving play: it keeps its damage, tokens, status cards and attachments). `controllerBefore` and
   * `engagedBefore` say what it gave up. The `cardMoved` beside it names the area.
   */
  | {
      readonly type: "scenarioPlayAreaEntered";
      readonly name: string;
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly from: "outOfPlay" | "inPlay";
      readonly controllerBefore: PlayerId | null;
      readonly engagedBefore: PlayerId | null;
    }
  | {
      readonly type: "gameAreaJoined";
      readonly fromAreaId: GameAreaId;
      readonly intoAreaId: GameAreaId | null;
      readonly playerIds: readonly PlayerId[];
    }
  /** A main scheme stage was revealed from a group of alternatives, or removed from the game. */
  | {
      readonly type: "mainSchemeStageRevealed";
      readonly schemeInstanceId: InstanceId;
      readonly stageIndex: number;
      readonly playerId: PlayerId;
    }
  /**
   * The game was set up with chosen stages of its main scheme card (`GameSetupConfig.mainSchemeStageIndexes`,
   * docs/phase7-wave10.md §3.2): `order` is the main scheme deck as stage indexes, first to last. The choice is made
   * in the open (MC56 p. 5), so it is public. Emitted once, right after `gameCreated`; absent when every stage is played.
   */
  | {
      readonly type: "mainSchemeStagesChosen";
      readonly schemeInstanceId: InstanceId;
      readonly order: readonly number[];
    }
  /**
   * The game was set up with a main scheme per player (`GameSetupConfig.mainSchemeChoice`,
   * docs/phase7-wave11-scenarios.md §S3.1): each seat's scheme, in its play area, in seat order, `random` when the
   * game's RNG drew it (expert mode, "at random in expert mode"); `setAside` the unused ones, out of play. The picks
   * are made in the open (MC60 p. 13: "players can look at the '1B' side of the main schemes when making their
   * choice"). Emitted once, right after `gameCreated`.
   */
  | {
      readonly type: "mainSchemesChosen";
      readonly picks: readonly {
        readonly playerId: PlayerId;
        readonly schemeInstanceId: InstanceId;
        readonly cardId: CardId;
        readonly random: boolean;
      }[];
      readonly setAside: readonly InstanceId[];
    }
  /**
   * A main scheme's stages were shuffled (docs/phase7-wave6.md §3.18). `order` is the full walk order of stage indexes
   * from now on; like a `deckShuffled` order it is for the replay log, not for the players to see.
   */
  | {
      readonly type: "mainSchemeStagesShuffled";
      readonly schemeInstanceId: InstanceId;
      readonly order: readonly number[];
    }
  /**
   * A main scheme's current stage went to the victory display as `instanceId`, a new out-of-play copy of the card fixed
   * at `stageIndex` (docs/phase7-wave6.md §3.19). The scheme in play is unchanged until it advances.
   */
  | {
      readonly type: "mainSchemeStageToVictoryDisplay";
      readonly schemeInstanceId: InstanceId;
      readonly stageIndex: number;
      readonly instanceId: InstanceId;
    }
  /**
   * A main scheme stage was removed from the game and can never be revealed. With `schemeInstanceId` it is that scheme's
   * own stage, leaving play with it (a separate game area's); with `null` the stage was not showing: an unused
   * alternative, or one picked at random from the main scheme deck (docs/phase7-wave7.md §3.28). A removed card is out
   * of play in the open, so `stageIndex` is public.
   */
  | {
      readonly type: "mainSchemeStageRemoved";
      readonly schemeInstanceId: InstanceId | null;
      readonly stageIndex: number;
    }
  /** docs/phase7-wave4.md §3.1: an additional form changed; `instanceId` is the form card now showing it. */
  | {
      readonly type: "additionalFormChanged";
      readonly playerId: PlayerId;
      readonly formType: string;
      readonly formName: string;
      readonly instanceId: InstanceId;
    }
  /**
   * The villain instance took another card of its title (docs/phase7-wave4.md §3.7): `swap` (RRG 1.8 "'Swap'", p. 42;
   * dial kept) or `advance` (the defeated card went to the victory display or out of the game; dial reset).
   */
  | {
      readonly type: "villainReplaced";
      readonly instanceId: InstanceId;
      readonly fromCardId: CardId;
      readonly toCardId: CardId;
      readonly reason: "swap" | "advance";
    }
  /**
   * An ally a player controlled is now under no player's control, attached to `hostInstanceId` (`EffectSpec attach`
   * with `as: "captive"`; `isCaptiveAlly`; docs/phase7-wave9.md §3.19), logged after the `cardMoved` that put it there.
   * `from` is the player who controlled it. Control given back is a `controllerChanged` (`EffectSpec detach`).
   */
  | {
      readonly type: "controlReleased";
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
      readonly from: PlayerId;
    }
  /** An attached card was detached into a play area (`EffectSpec detach`, docs/phase7-wave4.md §3.8). */
  | { readonly type: "cardDetached"; readonly instanceId: InstanceId; readonly from: InstanceId }
  /** A card in play turned facedown (`turnFacedown`) or faceup (`changeAdditionalForm`), docs/phase7-wave4.md §3.1. */
  | { readonly type: "cardTurnedFacedown"; readonly instanceId: InstanceId }
  /** An enemy attack in progress now targets another character (`EffectSpec retargetAttack`; §3.21). */
  | {
      readonly type: "attackRetargeted";
      readonly enemyInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly playerId: PlayerId;
    }
  /**
   * A player's attack in progress now targets another character (`EffectSpec retargetAttack` with `attack: "player"`;
   * docs/phase7-wave7.md §3.66). `fromInstanceId`: the character it was against, which is no longer attacked.
   */
  | {
      readonly type: "playerAttackRetargeted";
      readonly attackerInstanceId: InstanceId;
      readonly fromInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly playerId: PlayerId;
    }
  /** A progressing identity swapped to its next version (`EffectSpec swapIdentity`, docs/phase7-wave5.md §3.23). */
  | {
      readonly type: "identitySwapped";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly fromCardId: CardId;
      readonly toCardId: CardId;
    }
  /**
   * A separated identity's other card flipped with a form change (docs/phase7-wave5.md §3.24): `fromCardId` →
   * `toCardId` are its pool sides. `identityExhausted` / `cardExhausted` are the two instances' states afterwards (the
   * ready state follows the physical card). `movedCounters` / `movedAttachments`, when present, were on it and moved to
   * the identity (docs/phase7-wave5.md §4.1 Q38).
   */
  | {
      readonly type: "separatedCardFlipped";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly fromCardId: CardId;
      readonly toCardId: CardId;
      readonly identityExhausted: boolean;
      readonly cardExhausted: boolean;
      readonly movedCounters?: Readonly<Record<string, number>>;
      readonly movedAttachments?: readonly InstanceId[];
    }
  /** A thwart's additional cost is asked of the thwarting player (`RuleSpec additionalThwartCost`; wave 5 §3.21). */
  | { readonly type: "thwartCostAsked"; readonly schemeInstanceId: InstanceId; readonly playerId: PlayerId }
  /**
   * How a basic thwart's additional-cost question ended (docs/phase7-wave5.md §4.1 Q27, Q30): `paid` (the thwart goes
   * ahead), `declined` (the resources were not spent), `damageNotTaken` (some of a "take damage" cost was prevented or
   * could not be assigned, RRG 1.8 "Cost", p. 13), or `abandoned` (paid, but the thwart was no longer legal; `reason`).
   * Anything but `paid` means no thwart and none of the thwarter's own costs paid.
   */
  | {
      readonly type: "thwartCostSettled";
      readonly playerId: PlayerId;
      readonly schemeInstanceIds: readonly InstanceId[];
      readonly outcome: "paid" | "declined" | "damageNotTaken" | "abandoned";
      readonly reason?: string;
    }
  /**
   * A change of form by a player card's effect asks the changing player for its additional cost (`RuleSpec
   * formChangeCost`; docs/phase7-wave8.md §3.63). `sourceInstanceIds`: the cards the cost is printed on.
   */
  | {
      readonly type: "formChangeCostAsked";
      readonly playerId: PlayerId;
      readonly to: Form;
      readonly sourceInstanceIds: readonly InstanceId[];
    }
  /**
   * How an additional cost to change form ended (§3.63; RRG 1.8 "Cost", p. 14): `paid` (the change follows), or, for a
   * change by a card effect, `declined` (asked, and no payment that pays was made) or `unpayable` (not asked: nothing
   * the player holds pays it). Anything but `paid` means nothing was spent and the form did not change. The
   * `changeForm` command logs only `paid`: unpaid, it is refused and logs nothing.
   */
  | {
      readonly type: "formChangeCostSettled";
      readonly playerId: PlayerId;
      readonly to: Form;
      readonly sourceInstanceIds: readonly InstanceId[];
      readonly outcome: "paid" | "declined" | "unpayable";
    }
  /**
   * A "take N indirect damage →" cost has been paid or failed (`AbilityCost.indirectDamage`): `taken` is the damage the
   * payer's characters took of `amount`. Short of it, the cost was not paid (RRG 1.8 "Cost", p. 14) and the effects of
   * `instanceId`'s ability do not resolve; the damage taken stays taken.
   */
  | {
      readonly type: "costDamageSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly amount: number;
      readonly taken: number;
      readonly paid: boolean;
    }
  /**
   * A "look at the top N cards of the encounter deck, discard M of those cards →" cost (`AbilityCost.encounterLookDiscard`,
   * docs/phase7-wave6.md §3.54) has been paid or failed: `lookedAt` are the cards `playerId` looked at, top first, and
   * `discarded` the ones discarded, in the order they were (top first). Fewer looked-at cards than M to discard means
   * the cost was not paid (RRG 1.8 "Cost", p. 13), nothing was discarded, and the effects of `instanceId`'s ability do
   * not resolve.
   */
  | {
      readonly type: "encounterLookCostSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly lookedAt: readonly InstanceId[];
      readonly discarded: readonly InstanceId[];
      readonly paid: boolean;
    }
  /**
   * An "[enemy] attacks you →" cost (`AbilityCost.enemyAttack`, docs/phase7-wave7.md §3.19 (b)) has been paid or
   * failed: `enemyInstanceId`'s attack against `playerId` was made, or (an interrupt canceled it, the enemy left play
   * as it was initiated) it was not, so the cost was not paid (RRG 1.8 "Cost Arrow Icon", p. 14) and the effects of
   * `instanceId`'s ability do not resolve.
   */
  | {
      readonly type: "enemyAttackCostSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly enemyInstanceId: InstanceId;
      readonly paid: boolean;
    }
  /**
   * A "resolve its 'Forced Response' … →" cost (`AbilityCost.resolveAbility`, docs/phase7-wave8.md §3.11) has been
   * paid or failed: `resolved` of `ofInstanceId`'s abilities of kind `trigger` resolved for `playerId`. None, or
   * nothing they could have changed when the cost was paid (§4.1 Q7 = A), means the cost was not paid (RRG 1.8 "Cost
   * Arrow Icon", p. 14) and the effects of `instanceId`'s ability do not resolve.
   */
  | {
      readonly type: "resolveAbilityCostSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly ofInstanceId: InstanceId;
      readonly trigger: "forcedResponse" | "special";
      readonly resolved: number;
      readonly paid: boolean;
    }
  /**
   * A "discard up to N cards from the top of your deck →" cost (`AbilityCost.discardFromDeck` with `choose`,
   * docs/phase7-wave8.md §3.55) has been paid or failed: `playerId` chose `chosen` and `discarded` are the cards that
   * left the top of their deck, top first. Fewer than chosen means the cost was not paid (RRG 1.8 "Cost", p. 13) and
   * the effects of `instanceId`'s ability do not resolve.
   */
  | {
      readonly type: "deckDiscardCostSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly chosen: number;
      readonly discarded: readonly InstanceId[];
      readonly paid: boolean;
    }
  /**
   * A "discard [a chosen number of] cards from the top of the encounter deck →" cost
   * (`AbilityCost.discardFromEncounterDeck`, docs/phase7-wave9.md §3.43 (a)) has been paid or failed: `chosen` is the
   * number `playerId` owed (their pick, or the printed number) and `discarded` the cards that left the top of the
   * deck, top first. Fewer than `chosen` with `deckEmptied` is a paid cost (RRG 1.8 "Encounter Deck", p. 17: a discard
   * that empties the deck "is considered to be fulfilled"); the deck was reset at that card's move. Nothing discarded
   * means the cost was not paid and the effects of `instanceId`'s ability do not resolve.
   */
  | {
      readonly type: "encounterDiscardCostSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly chosen: number;
      readonly discarded: readonly InstanceId[];
      readonly deckEmptied: boolean;
      readonly paid: boolean;
    }
  /**
   * A "remove [up to] N threat from [a card] →" cost (`AbilityCost.removeThreat`, docs/phase7-wave9.md §3.7 (b)) has
   * been paid or failed: `chosen` is the amount the payer owed (their pick, or the printed number) and `removed` what
   * came off `fromInstanceId`, logged before this as `threatRemoved`. Less than chosen means the cost was not paid
   * (RRG 1.8 "Cost", p. 13) and the effects of `instanceId`'s ability do not resolve.
   */
  | {
      readonly type: "threatCostSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly fromInstanceId: InstanceId;
      readonly chosen: number;
      readonly removed: number;
      readonly paid: boolean;
    }
  /**
   * A "ready [a card] →" cost (`AbilityCost.readyCards`, docs/phase7-wave8.md §3.54) has been paid or failed:
   * `instanceIds` are the cards picked to ready and `readied` how many of them are ready. Fewer than all of them (a
   * replacement took a ready) means the cost was not paid (RRG 1.8 "Cost Arrow Icon", p. 14) and the effects of
   * `instanceId`'s ability do not resolve.
   */
  | {
      readonly type: "readyCardsCostSettled";
      readonly instanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly instanceIds: readonly InstanceId[];
      readonly readied: number;
      readonly paid: boolean;
    }
  /**
   * A rule's additional cost to attack, thwart or defend with a character was paid with the power's own costs
   * (`RuleSpec additionalPowerCost`, docs/phase7-wave9.md §3.31). `sourceInstanceIds`: the cards whose rules asked.
   */
  | {
      readonly type: "additionalPowerCostPaid";
      readonly playerId: PlayerId;
      readonly characterInstanceId: InstanceId;
      readonly power: "attack" | "thwart" | "defend";
      readonly sourceInstanceIds: readonly InstanceId[];
    }
  /**
   * An additional cost to attack an enemy was paid by the attacking character's controller as the attack was made
   * against it (`RuleSpec additionalAttackCost`, docs/phase7-wave10-hero-packs.md H3.16; `attack-cost.ts`).
   * `sourceInstanceId`: the card whose rule asked. What was paid is logged by the payment itself (a
   * `cardDiscardedFromHand` for each card discarded).
   */
  | {
      readonly type: "additionalAttackCostPaid";
      readonly playerId: PlayerId;
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly sourceInstanceId: InstanceId;
    }
  /** The same cost could not be paid as the attack was made (`executePayAttackCost`): the attack is not undone. */
  | {
      readonly type: "additionalAttackCostNotPaid";
      readonly playerId: PlayerId;
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly sourceInstanceId: InstanceId;
      readonly reason: string;
    }
  /**
   * A defender was declared whose defense has an additional cost: its controller is asked to pay it
   * (`additionalPowerCostAsked`), and one who does not pay has not declared it (`additionalPowerCostNotPaid`): the
   * character stays ready and the Declare Defender step is asked again without it.
   */
  | {
      readonly type: "additionalPowerCostAsked";
      readonly playerId: PlayerId;
      readonly characterInstanceId: InstanceId;
      readonly power: "defend";
    }
  | {
      readonly type: "additionalPowerCostNotPaid";
      readonly playerId: PlayerId;
      readonly characterInstanceId: InstanceId;
      readonly power: "defend";
    }
  /** A card would ready and a rule asks its readier for an additional cost first (`RuleSpec readyCost`; §3.19). */
  | { readonly type: "readyCostAsked"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  /**
   * A set-aside modular set was chosen at random and joined the encounter deck (docs/phase7-wave4.md §3.18): the cards
   * `instanceIds` names, which leaves out one the effect revealed first and one no longer set aside. `placement`
   * (docs/phase7-wave6.md §3.62): `shuffleIn`, shuffled into the whole deck (`instanceIds` in the set's order);
   * `shuffledOnTop`, shuffled on their own and placed on top of it (`instanceIds` from the top down).
   */
  | {
      readonly type: "setAsideModularSetShuffledIn";
      readonly encounterSetId: string;
      readonly instanceIds: readonly InstanceId[];
      readonly placement: "shuffleIn" | "shuffledOnTop";
    }
  | { readonly type: "cardTurnedFaceup"; readonly instanceId: InstanceId }
  | {
      readonly type: "formChanged";
      readonly playerId: PlayerId;
      readonly to: Form;
      readonly byEffect?: boolean;
      readonly fromHeroFormIndex?: number | null;
      readonly heroFormIndex?: number | null;
    }
  | {
      readonly type: "damageDealt";
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
      readonly sourceInstanceId: InstanceId | null;
      /** No player dealt it although a player controls its source (`TriggerEvent dealDamage.noPlayer`). */
      readonly noPlayer?: true;
      /** Retaliate damage (`TriggerEvent dealDamage.retaliate`), so a log can name the keyword. */
      readonly retaliate?: true;
      /** Unpreventable damage (`TriggerEvent dealDamage.unpreventable`, docs/phase7-wave11-hero-packs.md §H3.3). */
      readonly unpreventable?: true;
      /** Consequential damage, and for what (`TriggerEvent dealDamage.consequentialFrom`), so a log can say so. */
      readonly consequentialFrom?: "attack" | "thwart";
    }
  | {
      readonly type: "damagePrevented";
      readonly attackSourceInstanceId?: InstanceId;
      readonly preventerInstanceId?: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
      /** `reduced`: constant reductions and caps brought it to 0 (docs/phase7-wave3.md §3.15). */
      readonly reason: "tough" | "cancelled" | "effect" | "cannotTakeDamage" | "reduced";
    }
  /**
   * `amount` damage to `targetInstanceId` was never dealt: a "cannot be dealt damage" rule (`cannotTakeDamage.stage:
   * "dealt"`, docs/phase7-wave11-scenarios.md §S3.5) dropped it before its interrupt window. Not a prevention (RRG 1.8
   * "Damage", p. 14: prevention reduces the damage taken): no `damagePrevented` accompanies it, and nothing was dealt.
   */
  | {
      readonly type: "damageNotDealt";
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
      readonly sourceInstanceId: InstanceId | null;
    }
  /**
   * `amount` of a damage event (or of placed damage) was not taken because `maxSustainedDamage` held the target at its
   * cap (docs/phase7-wave6.md §3.3). Not a prevention: no `damagePrevented` accompanies it (§4.1 Q9).
   */
  | { readonly type: "damageCapped"; readonly targetInstanceId: InstanceId; readonly amount: number }
  /**
   * A `doubleDamageTaken` rule doubled the damage a character takes (docs/phase7-wave6.md §3.68): `from` is the damage
   * after every increase and reduction, `to` after doubling (before any per-attack or sustained-damage cap), and
   * `doubledBy` the cards whose rules doubled it, one per doubling.
   */
  | {
      readonly type: "damageDoubled";
      readonly targetInstanceId: InstanceId;
      readonly from: number;
      readonly to: number;
      readonly doubledBy: readonly (InstanceId | null)[];
    }
  /** An interrupt increased a pending damage event by `amount` (`increaseDamage`, docs/phase7-wave4.md §3.52). */
  | { readonly type: "damageIncreased"; readonly targetInstanceId: InstanceId; readonly amount: number }
  /** An interrupt reduced the damage a pending damage event deals by `amount` (`EffectSpec reduceDamage`). */
  | { readonly type: "damageReduced"; readonly targetInstanceId: InstanceId; readonly amount: number }
  | { readonly type: "threatPrevented"; readonly schemeInstanceId: InstanceId; readonly amount: number }
  | {
      readonly type: "damagePlaced";
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
      readonly sourceInstanceId: InstanceId | null;
    }
  | { readonly type: "revealCancelled"; readonly instanceId: InstanceId; readonly scope: "whenRevealed" | "allEffects" }
  /**
   * The reveal of `instanceId` in progress was replaced (`EffectSpec revealCard.instead`, docs/phase7-wave9.md §3.41;
   * RRG 1.8 "Replacement Effect", p. 36): it ended unresolved where the replacing ability left the card, and
   * `withInstanceIds` are revealed by `playerId` instead (each logs its own `encounterCardRevealed`).
   */
  | {
      readonly type: "revealReplaced";
      readonly instanceId: InstanceId;
      readonly withInstanceIds: readonly InstanceId[];
      readonly playerId: PlayerId;
    }
  | { readonly type: "damageHealed"; readonly targetInstanceId: InstanceId; readonly amount: number }
  /**
   * A heal of damage the target had healed nothing: a `RuleSpec cannotBeHealed` matched it (docs/phase7-wave6.md
   * §3.12, "Robert Kelly cannot be healed by player card effects"). `sourceInstanceId` is the card whose ability, cost
   * or basic power tried to heal it, null when no card did.
   */
  | {
      readonly type: "healBlocked";
      readonly targetInstanceId: InstanceId;
      readonly sourceInstanceId: InstanceId | null;
      readonly amount: number;
    }
  /** "Set his hit point dial to 1" (Captain America's Helmet): sustained damage set from the remaining hit points, not healed. */
  | {
      readonly type: "hitPointsSet";
      readonly instanceId: InstanceId;
      readonly remaining: number;
      readonly damage: number;
    }
  | {
      readonly type: "statusRemoved";
      readonly instanceId: InstanceId;
      readonly status: "stunned" | "confused" | "tough";
      readonly reason: StatusDiscardCause;
    }
  | {
      readonly type: "threatPlaced";
      readonly schemeInstanceId: InstanceId;
      readonly movedFromSchemeId?: InstanceId;
      readonly amount: number;
      readonly sourceInstanceId: InstanceId | null;
      /** The threat the scheme entered play with, not a placement (`TriggerEvent placeThreat.entering`). */
      readonly entering?: true;
    }
  | {
      readonly type: "threatRemoved";
      readonly schemeInstanceId: InstanceId;
      readonly amount: number;
      readonly sourceInstanceId: InstanceId | null;
      /** No player removed it although a player controls its source (`TriggerEvent removeThreat.noPlayer`). */
      readonly noPlayer?: true;
    }
  | {
      readonly type: "enemyActivated";
      readonly enemyInstanceId: InstanceId;
      readonly activation: "attack" | "scheme";
      readonly playerId: PlayerId;
    }
  /**
   * An enemy activation that did not begin because a `cannotActivate` rule covers the enemy (docs/phase7-wave6.md
   * §3.34): no `enemyActivated`, no boost card, no status card spent, no interrupt window.
   */
  | {
      readonly type: "activationBlocked";
      readonly enemyInstanceId: InstanceId;
      readonly activation: "attack" | "scheme";
      readonly playerId: PlayerId;
    }
  /** An initiated activation did nothing because the enemy's stat for it is printed "—" (`dashedStatSkipsActivation`). */
  | {
      readonly type: "activationSkipped";
      readonly enemyInstanceId: InstanceId;
      readonly activation: "attack" | "scheme";
      readonly reason: "dashedStat" | "leftPlay";
    }
  /**
   * An activation cancelled by a "Boost" ability of one of its own boost cards (`EffectSpec cancelBoostedActivation`)
   * has ended: no damage or threat, no further boost card turned faceup. `discardedBoostCards` are the enemy's boost
   * cards discarded with it, still facedown or the cancelling card itself (unless its ability moved it). Logged once
   * the cancelling ability has resolved, before the activation's `triggerEvent` "cancelled" line.
   */
  | {
      readonly type: "activationCancelled";
      readonly enemyInstanceId: InstanceId;
      readonly activation: "attack" | "scheme";
      readonly byInstanceId: InstanceId;
      readonly discardedBoostCards: readonly InstanceId[];
    }
  /**
   * A keyword's enemy activation (quickstrike's attack, teamwork's activation) was initiated while an ability was
   * resolving: its status check and its "when … attacks / schemes" interrupt window are done, and it now waits beneath
   * that ability's root frame `abilityFrameId` until the ability has finished, then resolves its steps
   * (`resolve/initiated-activation.ts`; FFG rulings 137 and 194). No `framePushed` or `framePopped` is logged for the
   * move: the frame never left the stack.
   */
  | {
      readonly type: "activationAwaitsAbility";
      readonly activationFrameId: FrameId;
      readonly abilityFrameId: FrameId;
      readonly enemyInstanceId: InstanceId;
      readonly activation: "attack" | "scheme";
    }
  /**
   * An "(attack)" ability's attack has dealt its own damage and now waits for the rest of its ability (RRG 1.8 "Attack
   * (Player Ability Type)", p. 10: the ability is a single attack; `resolve/attack-ability.ts`). From here until the
   * ability's last effect, damage it deals to enemies is this attack's, and the attack finishes after it: each enemy
   * attacked (retaliate), "after … attacks", "at the end of this attack".
   *
   * `begun`: the attack began with its ability, before the `attack` instruction that deals its damage (owner decision,
   * 2026-10-08, docs/phase7-wave8.md §4.1 row 73). It has dealt nothing yet and waits for that instruction, which is
   * logged as `attackResumed`; the attack then waits again (a second `attackAwaitsAbility`, without `begun`).
   */
  | {
      readonly type: "attackAwaitsAbility";
      readonly attackFrameId: FrameId;
      readonly abilityFrameId: FrameId;
      readonly attackerInstanceId: InstanceId;
      readonly begun?: true;
    }
  /**
   * The `attack` instruction of an "(attack)" ability took over the attack the ability began with (row 73,
   * `resumeBegunAttack` in `resolve/attack-ability.ts`): the same event frame `attackFrameId`, moved from beneath the
   * ability's root frame `abilityFrameId` back to the top of the stack at its damage step. No `framePushed` or
   * `framePopped` is logged for the move: the frame never left the stack. What the instruction gave the attack:
   * `targetInstanceId` (the character it deals its damage to: the enemy the instruction names, or the character the
   * attack's window moved it onto), `amount` (the instruction's amount, before what the window added to the attack),
   * `overkill` and `keywords` (the instruction's own).
   */
  | {
      readonly type: "attackResumed";
      readonly attackFrameId: FrameId;
      readonly abilityFrameId: FrameId;
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
      readonly overkill: boolean;
      readonly keywords: readonly ("piercing" | "ranged" | "overkill")[];
    }
  /**
   * A damage instruction of an "(attack)" ability named an enemy its player's identity may not attack right now (a
   * guard minion engaged with that player and the villain, a `cannotAttack` rule), so that enemy is not attacked and is
   * dealt none of that instruction's damage (RRG 1.8 "Guard", p. 21; owner ruling Q49, docs/phase7-wave8.md §4.1,
   * narrowed 2026-11-15 by #525 item 6: only guard minions engaged when the attack was initiated count, still engaged
   * and with guard as that enemy would be attacked). The instruction's other
   * targets are dealt theirs. `sourceInstanceId`: the card whose ability it is.
   *
   * `reason: "attackCancelled"`: the enemy could be attacked, but the ability's attack was cancelled, so the
   * instruction's damage to it is not dealt (owner decision, 2026-10-08, docs/phase7-wave8.md §4.1 row 65; RRG 1.8
   * "Cancel", p. 11). Absent for an enemy that cannot be attacked.
   *
   * `reason: "attackRetargeted"`: the enemy could be attacked, but the ability's attack was moved onto one character
   * in its "when … attacks" window ("resolve this attack against [this minion] instead"), which is its only target
   * from then on (owner decision, docs/phase7-wave9.md §4.1 Q4 = A, provisional; `playerAttackRetargeted` names the
   * move). The enemy is not attacked and is dealt none of the attack's damage.
   */
  | {
      readonly type: "attackTargetSkipped";
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly sourceInstanceId: InstanceId | null;
      readonly reason?: "attackCancelled" | "attackRetargeted";
    }
  /**
   * A player's attack ended before dealing damage because its attacker left play first (docs/phase7-wave4.md §4 Q20,
   * user decision 2026-09-25: Speed Demon's "(Resolve Speed Demon's attack first.)" defeating the attacking ally). No
   * damage is dealt and nothing hangs off it (no `characterAttacked`, so no retaliate).
   *
   * `targetLeftPlay`: a basic attack whose target left play first (RRG 1.8 "Consequential Damage", p. 13, its Iron Fist
   * example). The attacker is not considered to have attacked, and an ally takes no consequential damage.
   */
  | {
      readonly type: "playerAttackEnded";
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly reason: "attackerLeftPlay" | "targetLeftPlay";
    }
  /**
   * A basic thwart ended before removing any threat because its scheme left play first (RRG 1.8 "Consequential
   * Damage", p. 13): the thwarter is not considered to have thwarted, and an ally takes no consequential damage.
   */
  | {
      readonly type: "playerThwartEnded";
      readonly thwarterInstanceId: InstanceId;
      readonly schemeInstanceId: InstanceId;
      readonly reason: "targetLeftPlay";
    }
  /**
   * `outsideActivation`: a card ability dealt this one, not the activation procedure ("give the villain 1 facedown
   * boost card"). RRG 1.8 "Boost, Boost Icon" (p. 11): it "remains facedown on that enemy until that enemy
   * activates", so it is expected *not* to be turned faceup in the villain phase it was dealt in.
   */
  | {
      readonly type: "boostCardDealt";
      readonly enemyInstanceId: InstanceId;
      readonly instanceId: InstanceId;
      readonly outsideActivation?: true;
      /** Held for the friendly holder's next basic power (`CardInstance.heldForBasicPowers`). */
      readonly forBasicPower?: true;
    }
  /**
   * An activation's boost cards were withheld by an interrupt to it ("Do not give Master Mold a boost card for this
   * activation", `modifyAttack.noBoost`, docs/phase7-wave6.md §3.15): its automatic boost card and any additional ones
   * were not dealt. Not logged for an activation an effect started with `boost: false` (its `triggerEvent` says so).
   */
  | {
      readonly type: "boostWithheld";
      readonly enemyInstanceId: InstanceId;
      readonly activation: "attack" | "scheme";
    }
  /**
   * A card effect counted the boost icons on `cardInstanceId` (`EffectSpec countBoostIcons`, one per card): "for each
   * boost icon discarded this way" can come to nothing, and only this says so (issue #627). It carries instances, not
   * card ids: Astral Projection counts a card that stays facedown on the deck, and this must not name it.
   */
  | {
      readonly type: "boostIconsCounted";
      readonly cardInstanceId: InstanceId;
      readonly count: number;
      /** The card whose icons were counted instead (`replaceBoostCount`). */
      readonly countedInstanceId?: InstanceId;
      /** `count` is not the card's own: an interrupt changed it (`adjustBoostCount`). */
      readonly adjusted?: true;
      /** An encounter card's effect made the count, so the log reads it as the villain's. */
      readonly byEncounter?: true;
    }
  /** A facedown boost card moved from one card to another (`moveBoostCards`, docs/phase7-wave5.md §3.6). */
  | {
      readonly type: "boostCardMoved";
      readonly instanceId: InstanceId;
      readonly fromInstanceId: InstanceId;
      readonly toInstanceId: InstanceId;
    }
  /** A boost card's icons, or its "Boost" ability, were cancelled (Attacrobatics, Target Acquired). */
  | {
      readonly type: "boostCancelled";
      readonly instanceId: InstanceId;
      readonly scope: "icons" | "ability" | "discarded";
    }
  /**
   * A boost card's icons and "Boost" ability are ignored (`RuleSpec ignoreBoost`, docs/phase7-wave7.md §3.67; RRG 1.8
   * "Ignore", p. 23): it is turned faceup and discarded as usual, adds 0 and resolves no ability. Not a cancel, so no
   * `boostCancelled` goes with it. Logged once per card, after its `boostCardFlipped` (whose `boostIcons` is then 0).
   */
  | {
      readonly type: "boostIgnored";
      readonly enemyInstanceId: InstanceId;
      readonly instanceId: InstanceId;
      /**
       * Only the card's "Boost" ability is ignored (`RuleSpec ignoreBoost` with `only: "abilities"`): its icons count
       * as usual, and its `boostCardFlipped` carries them.
       */
      readonly abilityOnly?: true;
    }
  /**
   * A boost card's count was multiplied (`RuleSpec boostIconsMultiplied`, "each boost icon counts twice"): `counted` is
   * what it would have added, `icons` what it adds. Logged at the count, before the card is discarded.
   */
  | {
      readonly type: "boostIconsMultiplied";
      readonly enemyInstanceId: InstanceId;
      readonly instanceId: InstanceId;
      readonly factor: number;
      readonly counted: number;
      readonly icons: number;
    }
  | {
      readonly type: "boostCardFlipped";
      readonly enemyInstanceId: InstanceId;
      readonly instanceId: InstanceId;
      readonly boostIcons: number;
    }
  /**
   * A villainous character that is not an enemy (an ally or a hero) turned its boost card faceup as one of its basic
   * powers resolved (RRG 1.8 "Villainous", p. 47; MC60 p. 26 FAQ; docs/phase7-wave11-scenarios.md §S3.7). `boostIcons`
   * is the card's count at the flip, amplify icons included (MC60 p. 4's updated Amplify text over RRG 1.8 p. 7, the
   * owner's decision of 2026-11-14; `resolve/villainous.ts`);
   * the icons go to `stat` for this use, and the card is discarded once its Boost ability has resolved. Not an enemy's
   * boost card, so never a `boostCardFlipped`.
   */
  | {
      readonly type: "characterBoostCardFlipped";
      readonly characterInstanceId: InstanceId;
      readonly instanceId: InstanceId;
      readonly power: BasicPowerName;
      readonly stat: StatName;
      readonly boostIcons: number;
    }
  /**
   * A character was declared the defender of an enemy attack (RRG 1.8 "Defend, Defense", p. 15). Without `byEffect`: the
   * Declare Defender step's own declaration (step 2 of the attack, p. 9), `playerId` the player who decided (the attacked
   * player, or the player already defending the attack: `defenseDecider`), the defender exhausted next. `byEffect`: a
   * card ability declared it ("declare [character] the defender [without exhausting them]", `EffectSpec
   * declareDefender`), `playerId` the defender's controller; the character is the attack's defender all the same (a
   * hero's is a basic defense, p. 15), and nothing else about the step is implied (no exhaustion unless the effect says
   * so). Logged once per declaration: an effect naming the character that already defends declares nothing new.
   */
  | {
      readonly type: "defenderDeclared";
      readonly attackInstanceId: InstanceId;
      readonly defenderInstanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly byEffect?: true;
      /**
       * The step's declaration did not exhaust the defender: a rule has it defend without exhausting (`RuleSpec
       * defendsWithoutExhausting`, docs/phase7-wave9.md §3.47). No `cardExhausted` follows, and a defender that was
       * already exhausted stays so. Absent on every other declaration.
       */
      readonly withoutExhausting?: true;
    }
  | { readonly type: "defenseDeclined"; readonly attackInstanceId: InstanceId; readonly playerId: PlayerId }
  /** The declared defender left play before damage: the attack is undefended and targets that player's identity (RRG 1.8 p. 9 step 5). */
  | {
      readonly type: "defenderLeftPlay";
      readonly enemyInstanceId: InstanceId;
      readonly defenderInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      /**
       * The ally had been declared by a "(defense)" ability, so that player's hero becomes the defender instead of the
       * attack being undefended (RRG 1.8 FAQ "Mutant Protectors (#17)", p. 63): not a basic defense.
       */
      readonly heroDefends?: true;
    }
  | {
      readonly type: "attackResolved";
      readonly enemyInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly baseAtk: number;
      readonly boostIcons: number;
      readonly defenseReduction: number;
      readonly damageDealt: number;
      /**
       * The enemy `damageDealt` goes to instead of the attacked character (`modifyAttack.damageTo`, Psychic
       * Misdirection; docs/phase7-wave6.md §3.36). Absent when the attack's damage goes to its target.
       */
      readonly damageTo?: InstanceId;
      /**
       * The scheme the attack removed threat from instead of dealing damage (`modifyAttack.removesThreatFrom`,
       * Determined Defense): `damageDealt` is then 0 and `threatInstead` is the amount the attack had calculated,
       * which a `thwart` or `removeThreat` event then takes off the scheme (less when a crisis icon or patrol stops it).
       */
      readonly removesThreatFrom?: InstanceId;
      readonly threatInstead?: number;
    }
  /**
   * An enemy attacked another enemy (`EffectSpec enemyAttacksEnemy`, docs/phase7-wave3.md §3.23): not an activation, so
   * no boost and no defense, and `damageDealt` is the attacker's ATK. `skipped` says why nothing was dealt: the
   * attacker or target left play before the attack resolved, a rule forbids the attack now, or the ATK is "—".
   */
  | {
      readonly type: "enemyAttackedEnemy";
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly damageDealt: number;
      readonly skipped?: "leftPlay" | "cannotAttack" | "dashedStat";
    }
  /**
   * The scheme half of `attackResolved`: how an activation's threat total was arrived at, each term separately, so a
   * client can show "SCH 1 + 2 boost" rather than one number (RRG 1.8 "Scheme (Enemy Activation)", p. 39, and "Boost",
   * p. 11). `baseSch` already includes an `schBonus` on this activation; `threatBonus` is a change to the *threat*
   * rather than to SCH ("reduce the amount of threat placed … by 1"), which is why it is a separate term.
   * `threatPlaced` is what the following `threatPlaced` event carries, floored at 0.
   */
  | {
      readonly type: "schemeResolved";
      readonly enemyInstanceId: InstanceId;
      readonly schemeInstanceId: InstanceId;
      readonly baseSch: number;
      readonly boostIcons: number;
      readonly threatBonus: number;
      readonly threatPlaced: number;
      /**
       * The activation removed its total from the scheme instead of placing it (`modifyAttack.removesThreat`,
       * docs/phase7-wave6.md §3.35); `threatPlaced` is then 0 and a `removeThreat` event follows.
       */
      readonly removesThreat?: true;
      /**
       * Part of the total went on this card instead of on the main scheme (`EffectSpec enemyScheme.divert`,
       * docs/phase7-wave9.md §3.9): `threatPlaced` is the rest, what the main scheme's own `threatPlaced` event
       * carries, and this card's `threatPlaced` event comes first. Absent when nothing was diverted.
       */
      readonly diverted?: { readonly toInstanceId: InstanceId; readonly amount: number };
    }
  | {
      readonly type: "characterDefeated";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      /**
       * What the card was treated as while it was in play facedown (an Ultron Drone, `CardInstance.facedownAs`), absent
       * for a card that was faceup. Leaving play turns it faceup, so without this a reader of the state after the command
       * would name its earlier moments ("Drone attacks you") by the card underneath (#291).
       */
      readonly facedownAs?: FacedownRole;
      /**
       * An identity's defeat only: the card that defeated it, the source of the defeating damage or the card whose
       * ability says "defeat" (`TriggerEvent characterDefeated.sourceInstanceId`). Absent when nothing named one (damage
       * placed on it, a "cannot be defeated" rule ending), and always on an ally, minion or villain.
       */
      readonly sourceInstanceId?: InstanceId;
      /** An identity's defeat only: the defeating damage was an attack's (`TriggerEvent characterDefeated.fromAttack`). */
      readonly fromAttack?: true;
      /**
       * An identity's defeat only: `sourceInstanceId` was a villain or a minion as it defeated the hero, read then, since
       * a facedown Drone or a card treated as a minion is not one by its card, and the elimination can move it from play.
       */
      readonly sourceRole?: "villain" | "minion";
    }
  | { readonly type: "schemeDefeated"; readonly instanceId: InstanceId; readonly cardId: CardId }
  /**
   * A character kept in play at zero or fewer remaining hit points by a "cannot be defeated" rule is no longer under
   * one (the card granting it left play, its condition ended): the defeat sweep that follows defeats it by the game's
   * rule, with no defeating player and no defeating card (docs/phase7-wave7.md §3.34, §4.1 Q21).
   *
   * Also a side scheme kept in play at no threat by a `notDefeatedWithoutThreat` rule that stopped covering it
   * (docs/phase7-wave8.md §3.40): its `schemeDefeated` follows at once.
   */
  | { readonly type: "defeatProtectionEnded"; readonly instanceId: InstanceId; readonly cardId: CardId }
  /**
   * A damaged character's hit points fell to or below the damage on it with no damage dealt: a "gets +X hit points"
   * stopped applying (its card left play, its condition ended, the value it counts dropped). RRG 1.8 "Hit Points"
   * (p. 22) defeats it, so the defeat sweep follows, with no defeating player and no defeating card.
   */
  | {
      readonly type: "hitPointsFell";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly from: number;
      readonly to: number;
      readonly damage: number;
    }
  /**
   * An identity or villain that was not defeated at zero stood with more damage than its maximum hit points, and its
   * hit point dial reads zero (RRG 1.8 "Hit Points", p. 22; `settleDials`): `amount` damage past zero is not kept,
   * leaving `damage` on the card, its maximum hit points. The damage was dealt and taken in full where it was logged.
   */
  | {
      readonly type: "damageBeyondZeroLost";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly amount: number;
      readonly damage: number;
    }
  /**
   * A character in play had more sustained damage than a `maxSustainedDamage` cap now allows (the cap came back after a
   * blank, a [per_hero] amount fell, the card entered play over a damaged character): `amount` damage is removed,
   * leaving `damage`, the cap. Ruling October 10, 2025: "once Boarding Party's ability is back in effect, it
   * will immediately affect the amount of sustained damage Magneto has, possibly resulting in less damage on Magneto."
   * Not a heal: no `damageHealed`, nothing a "when healed" ability answers, and "cannot be healed" does not stop it.
   */
  | {
      readonly type: "damageAboveCapRemoved";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly amount: number;
      readonly damage: number;
    }
  /**
   * The card now showing faceup on top of `playerId`'s deck under a `topOfDeckFaceup` rule (docs/phase7-wave8.md
   * §3.48): logged when the rule turns on over a deck with a card in it, and each time the top card changes while it
   * holds (a draw, a discard, a swap, a shuffle, a deck reset, a card put on top), one card at a time. The card is
   * still in the deck and still `faceup: false`; this line is what tells a replay what every player knew.
   */
  | {
      readonly type: "deckTopShown";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
    }
  /**
   * The top card of `playerId`'s deck, which was showing, is facedown again: the rule stopped holding (the other form,
   * a blank text box, a false `while`). Not logged when the shown card simply left an emptied deck: its own
   * `cardMoved` says so, and there is no card left to hide.
   */
  | { readonly type: "deckTopHidden"; readonly playerId: PlayerId }
  /**
   * The card now showing faceup on top of the encounter deck under a `topOfDeckFaceup { deck: "encounter" }` rule
   * (docs/phase7-wave9.md §3.42): logged when the rule turns on over a deck with a card in it (the player phase
   * begins, a change to hero form), and each time the top card changes while it holds (a discard, a card dealt or
   * given as a boost card, a shuffle, a deck reset, a card put on top, another villain becoming active), one card at a
   * time. The card is still in the deck and still `faceup: false`; this line is what tells a replay, and a client that
   * keeps what its player has seen, what every player knew (ruling, March 19, 2026 – Ruling 5: a card can be "facedown
   * but known").
   */
  | {
      readonly type: "encounterTopShown";
      readonly deckId: EncounterDeckId;
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
    }
  /**
   * The top card of the encounter deck, which was showing, is facedown again: the rule stopped holding (the villain
   * phase began, the other form, a blank text box). Not logged when the shown card left an emptied deck: its own
   * `cardMoved` says so.
   */
  | { readonly type: "encounterTopHidden"; readonly deckId: EncounterDeckId }
  | { readonly type: "villainStageAdvanced"; readonly stageIndex: number; readonly instanceId: InstanceId }
  /**
   * An ability that had triggered did not resolve because a rule in effect ignores it (`RuleSpec ignoreAbilities`;
   * docs/phase7-wave8.md §3.21). An ignored ability that never triggered logs nothing: it is not there to trigger.
   */
  | { readonly type: "abilityIgnored"; readonly instanceId: InstanceId; readonly abilityId: AbilityId }
  /**
   * A ranged attack ignored the attacked character's retaliate (RRG 1.8 "Ranged", p. 36; "Retaliate X", p. 38), where
   * retaliate would otherwise have dealt `amount` damage to the attacker. Logged so the player sees why no retaliate
   * damage followed, above all when the attack only gained ranged partway through (a boost card attaching Red Skull's
   * Luger; issue #623). An attacker or target no longer in play, or a character with no retaliate, logs nothing.
   */
  | {
      readonly type: "retaliateIgnoredByRanged";
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
    }
  /**
   * A villain's next stage was revealed with no defeat (`EffectSpec revealNextVillainStage`; docs/phase7-wave8.md
   * §3.18): it is now at `stageIndex`, the printed stage `toStageNumber`, at full hit points with everything on it
   * kept. A stage reached by defeating the one before it is `villainStageAdvanced` and never this.
   */
  | {
      readonly type: "villainStageRevealed";
      readonly instanceId: InstanceId;
      readonly stageIndex: number;
      readonly fromStageNumber: number;
      readonly toStageNumber: number;
      readonly cause: "effect";
    }
  /** A villain turned to its other face on the same stage (Green Goblin insert, "When the Villain Changes Form"). */
  | {
      readonly type: "villainFlipped";
      readonly instanceId: InstanceId;
      readonly from: VillainSideLetter;
      readonly to: VillainSideLetter;
      /**
       * Present (true) when one of the two faces prints ∞ hit points, so the flip set the dial to the new face's hit
       * points instead of keeping the damage (docs/phase7-wave3.md §3.1). Absent on every other flip, whose log is
       * unchanged.
       */
      readonly hitPointsReset?: true;
    }
  /**
   * The face a villain is put into play on was set (`EffectSpec setVillainSide`, docs/phase7-wave11-scenarios.md
   * §S3.4): `to` is the face up from now on, `from` the one before (the same when the draw landed on it). `random`: the
   * face was drawn from the game's RNG. Not a flip: nothing answers it as one.
   */
  | {
      readonly type: "villainSideSet";
      readonly instanceId: InstanceId;
      readonly from: VillainSideLetter;
      readonly to: VillainSideLetter;
      readonly random: boolean;
    }
  /**
   * A card whose other face is a card of its own turned over (`otherFaceId`, docs/phase7-wave4.md §3.10). `typeChanged`:
   * the new face is another card type, so its attachments, tucked cards, status cards and tokens were discarded.
   * `keptCounters`: the counters it held through that change of type, by type (`flipCard.keepCounters`,
   * docs/phase7-wave9.md §3.26); absent when it kept none.
   */
  | {
      readonly type: "cardFlippedToOtherFace";
      readonly instanceId: InstanceId;
      readonly from: CardId;
      readonly to: CardId;
      readonly typeChanged: boolean;
      readonly keptCounters?: Readonly<Record<string, number>>;
    }
  /** A player's ability tried to discard a card a `playersCannotDiscard` rule protects (docs/phase7-wave4.md §3.44). */
  | { readonly type: "discardRefused"; readonly instanceId: InstanceId }
  /**
   * A card being set aside from a player's zone went to scenario area `area` instead, by the `setAsideDestination` rule
   * of `sourceInstanceId` (Damnation, community pack `mephisto-nep`).
   */
  | {
      readonly type: "setAsideRedirected";
      readonly instanceId: InstanceId;
      readonly area: string;
      readonly sourceInstanceId: InstanceId | null;
    }
  /** An ally started (`as: "minion"`) or stopped (`as: null`) being treated as a minion (docs/phase7-wave4.md §3.9). */
  /** A resource ability used in a payment put its own effects on the stack (docs/phase7-wave4.md §3.30). */
  | {
      readonly type: "resourceAbilityEffects";
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly playerId: PlayerId;
    }
  /** A pending consequential damage event's amount was changed before it applied (`modifyConsequentialDamage`). */
  | {
      readonly type: "consequentialDamageModified";
      readonly instanceId: InstanceId;
      readonly from: number;
      readonly to: number;
    }
  | { readonly type: "treatedAsChanged"; readonly instanceId: InstanceId; readonly as: "minion" | "ally" | null }
  /** A double-sided encounter card turned over; `flipped` is true when its other face is now up. */
  | { readonly type: "cardFlipped"; readonly instanceId: InstanceId; readonly flipped: boolean }
  /**
   * A double-sided card entered play with its other face up (`EffectSpec putIntoPlay.otherFace`,
   * docs/phase7-wave11-scenarios.md §S3.15): the face it starts on, not a flip, so nothing answers it as one.
   * `playerId`: the player the entry is attributed to.
   */
  | { readonly type: "cardEnteredOnOtherFace"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  /** The active counter moved (The Wrecking Crew insert, "The Active Villain"). */
  | {
      readonly type: "activeVillainChanged";
      /** When changing encounter decks: public pile contents at the handoff, before later deals or a reshuffle. */
      readonly encounterPile?: { readonly count: number; readonly discard: readonly InstanceId[] };
      readonly from: InstanceId;
      readonly to: InstanceId;
      /** `focusedScheme`: the villain of the main scheme Focused Defense is attached to (docs/phase7-wave4.md §3.2). */
      /** `nextInRow`: one place along `GameState.villainRow` from the villain that held it (wave 8 §3.7). */
      readonly reason:
        | "effect"
        | "activeVillainDefeated"
        | "focusedScheme"
        | "activationOrder"
        | "noActiveVillain"
        | "nextInRow";
    }
  /**
   * The villains were laid out in a row, left to right (`GameState.villainRow`; `addVillain` with `row: "shuffled"`,
   * docs/phase7-wave8.md §3.7). `order` is the whole row as the seeded RNG shuffled it, so a replay of the log rebuilds
   * it without the RNG; the leftmost holds the active counter (an `activeVillainChanged` follows when that moved it).
   */
  | { readonly type: "villainRowSet"; readonly order: readonly InstanceId[] }
  /** `schemeInstanceId` only for a separate game area's own stage (docs/phase7-wave2.md §3.1); absent is the central one. */
  | { readonly type: "mainSchemeCompleted"; readonly stageIndex: number; readonly schemeInstanceId?: InstanceId }
  | {
      readonly type: "mainSchemeAdvanced";
      readonly stageIndex: number;
      readonly schemeInstanceId?: InstanceId;
      /** What advanced it (`MainSchemeState.advancedBy`, docs/phase7-wave7.md §3.12); absent only in an older log. */
      readonly advancedBy?: MainSchemeAdvancedBy;
    }
  | {
      readonly type: "encounterCardRevealed";
      /** A reveal off a named scenario deck, even if its resolution spanned a player choice. */
      readonly scenarioDeck?: string;
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly playerId: PlayerId;
    }
  /**
   * Two cards exchanged locations (`EffectSpec swapCards`, RRG 1.8 "'Swap'", p. 42; docs/phase7-wave6.md §3.47). `how`:
   * `leftAndEntered` (different titles: `outgoing` left play, `incoming` entered play, ready), `sameTitle` (neither left
   * or entered play; the in-play instance kept its state and took the other's card, so `incoming` names the instance now
   * out of play holding the old card), `outOfPlay` (neither was in play). `cardIds` are the two cards' ids as they were.
   */
  | {
      readonly type: "cardsSwapped";
      readonly how: "leftAndEntered" | "sameTitle" | "outOfPlay";
      readonly outgoing: InstanceId;
      readonly incoming: InstanceId;
      readonly cardIds: readonly [CardId, CardId];
    }
  /**
   * A main scheme in play was swapped with a set-aside one (`EffectSpec swapCards`, `resolve/swap-main-scheme.ts`;
   * docs/phase7-wave11-scenarios.md §S3.2; RRG 1.8 "'Swap'", p. 42): `incoming` took `outgoing`'s main scheme slot and
   * `playArea` (null: the villain's play area), at its first stage with the B side faceup and no threat, and `outgoing`
   * took `incoming`'s place in the set-aside area, its attachments discarded (logged before this) and its tokens gone.
   * `threat`: what was on `outgoing`; a `placePreviousThreat` places it on `incoming` next. `cardIds`: [old, new].
   */
  | {
      readonly type: "mainSchemeSwapped";
      readonly outgoing: InstanceId;
      readonly incoming: InstanceId;
      readonly cardIds: readonly [CardId, CardId];
      readonly playArea: PlayerId | null;
      readonly threat: number;
    }
  /**
   * A "find" found this card (`EffectSpec findCard`, RRG 1.8 "Find", p. 19; docs/phase7-wave6.md §3.48), logged before
   * it moves. `from`: where it was (absent for a villain or main scheme, which have no zone). `alreadyThere`: it was at
   * the destination already, so it stays as it is. `deckShuffled`: it was in a deck, so each deck searched for it is
   * shuffled after the move (RRG 1.8 "Search", p. 39); one `deckShuffled` per deck follows. A fixed-order separate deck
   * (`SeparateDeckState.fixedOrder`, docs/phase7-wave11.md §3.1) is searched without a shuffle and logs none. A find
   * that found nothing logs no `cardFound`, only the `deckShuffled` of each shuffled deck it searched
   * (docs/phase7-wave6.md §4.1 Q77). For a "find X and
   * reveal it" (`revealCard` of a `find` ref, docs/phase7-wave8.md §3.1) `alreadyThere` reads "already in play": the
   * card is revealed where it is and does not enter play.
   */
  | {
      readonly type: "cardFound";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly from?: ZoneId;
      readonly alreadyThere: boolean;
      readonly deckShuffled: boolean;
    }
  /**
   * A facedown encounter card dealt to `fromPlayerId` was passed to `toPlayerId` (`EffectSpec passEncounterCard`,
   * docs/phase7-wave8.md §3.75), logged after its `cardMoved`: it is at the back of `toPlayerId`'s queue, still
   * facedown, and that player reveals it. The card's identity is not on this line (it is facedown).
   */
  | {
      readonly type: "encounterCardPassed";
      readonly instanceId: InstanceId;
      readonly fromPlayerId: PlayerId;
      readonly toPlayerId: PlayerId;
    }
  /**
   * A card found faceup in play was revealed where it is ("find X and reveal it", RRG 1.8 "Find", p. 19;
   * docs/phase7-wave8.md §3.1), logged at the reveal's placement step, after its `encounterCardRevealed`: it does not
   * enter play, so no `cardEntersPlay` follows and a side scheme gains no starting threat. `engaged`: a minion that
   * engaged `playerId` by it (a `cardMoved` to their play area precedes this when it changed play areas); false for a
   * minion already engaged with them and for every other card type, which stays where it is. A reveal whose effects
   * were cancelled logs none.
   */
  | {
      readonly type: "revealedInPlay";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly playerId: PlayerId;
      readonly engaged: boolean;
    }
  /**
   * Every engaged minion changed players at once (`EffectSpec rotateEngagement`, docs/phase7-wave9.md §3.24), logged
   * once after the `cardMoved` of each: `moves` in the order the engagements then resolve (the first player's new
   * minions first, then each next player's in player order). Not logged when nothing moved.
   */
  | {
      readonly type: "engagementRotated";
      readonly moves: readonly { readonly instanceId: InstanceId; readonly from: PlayerId; readonly to: PlayerId }[];
    }
  /**
   * A minion is now held by an environment (`EffectSpec attach` with `as: "heldMinion"`; `isHeldMinion`,
   * docs/phase7-wave9.md §3.21; MC50 p. 15), logged after the `cardMoved` that put it on `hostInstanceId`.
   * `engagedBefore`: the player it was engaged with, null for one that entered play by it or was engaged with nobody.
   * Its release has no event of its own: the `cardMoved` off the host is the whole of it.
   */
  | {
      readonly type: "minionHeld";
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
      readonly engagedBefore: PlayerId | null;
    }
  /**
   * A swap that could not be completed (RRG 1.8 "'Swap'", p. 42): `missingCard` (a ref named no card, or both the same
   * one), `bothInPlay` (no card swaps two cards in play; not built), `cannotLeavePlay` (the in-play card is permanent and
   * this ability is not of its set, or cannot leave play), `unsupported` (an identity or villain: `swapIdentity`,
   * `swapVillain`), `unique` (the incoming card would break the unique rule), `cannotEnterPlay` (a `RuleSpec
   * cannotEnterPlay` names the incoming card).
   */
  | {
      readonly type: "swapRefused";
      readonly reason: "missingCard" | "bothInPlay" | "cannotLeavePlay" | "unsupported" | "unique" | "cannotEnterPlay";
      readonly instanceIds: readonly InstanceId[];
    }
  /** An empty separate deck took its discard pile back and was shuffled, with no penalty (`resetSeparateDeckIfEmpty`). */
  | { readonly type: "separateDeckReset"; readonly playerId: PlayerId; readonly name: string }
  /**
   * A revealed attachment with no "attach to" text that its own When Revealed did not attach is discarded: it never
   * entered play (RRG 1.8 "Attach To", p. 8: "If such a card cannot remain in its prior state or game area, discard
   * it"). For a Labor card, RRG 1.8 FAQ "Hercules Hero Pack – Labor Cards" (p. 65): "Q: What happens if a labor card
   * fails to find a target when it is revealed? A: That Labor card is discarded." Logged before the move, which for a
   * Labor card ends on the bottom of the Labor deck (`returnedToSeparateDeck` follows; same FAQ, and ruling March 6,
   * 2026 – Ruling 3 (2)); `playerId` is the player who revealed it. The discard is this log entry: no ability
   * trigger answers the discard of a revealed card that is not in play (a treachery's included).
   */
  | {
      readonly type: "revealedCardDiscarded";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly playerId: PlayerId;
      readonly reason: "notAttached";
    }
  /**
   * A card of a separate deck with no discard pile (Storm's Weather deck) would have gone to `instead` (a discard pile,
   * a hand or another deck) and went back into its own deck, facedown (`noDiscardPileDeckFor`, docs/phase7-wave6.md
   * §3.46, §4.1 Q26). Logged before the move. A deck's returned card goes to its bottom, so a Labor card that leaves
   * play other than to the victory display is placed "on the bottom of the Labor deck" (RRG 1.8 FAQ, p. 65).
   *
   * `replaced`: a card leaving play that an interrupt sent to the bottom of its owner's separate deck instead
   * (`EffectSpec replaceLeaveDestination { to: { separateDeck } }`, docs/phase7-wave11.md §3.3), whatever deck it came
   * from; logged as it moves, with `instead` where it was going when the replacement resolved.
   */
  | {
      readonly type: "returnedToSeparateDeck";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly playerId: PlayerId;
      readonly name: string;
      readonly instead: ZoneId["kind"];
      readonly replaced?: true;
    }
  /** `schemeInstanceId` is present only when the token went somewhere other than the central main scheme (§10.3). */
  | { readonly type: "accelerationTokenAdded"; readonly total: number; readonly schemeInstanceId?: InstanceId }
  /** "Place it here instead" (`accelerationTokenDestination`; The Master of Time 2B). */
  | { readonly type: "accelerationTokenRedirected"; readonly from: InstanceId; readonly to: InstanceId }
  /** `grantAdditionalMulligans` (docs/phase7-wave5.md §3.27): the player's extra mulligans now total `extraMulligans`. */
  | { readonly type: "additionalMulligansGranted"; readonly playerId: PlayerId; readonly extraMulligans: number }
  /**
   * `countTowardStartingHand` (docs/phase7-wave8.md §3.44): `amount` more cards the player already holds count toward
   * their starting hand, `credit` in all.
   */
  | {
      readonly type: "startingHandCredited";
      readonly playerId: PlayerId;
      readonly amount: number;
      readonly credit: number;
    }
  /**
   * The starting draw (RRG 1.8 Appendix II step 14, p. 51) of a player with a credit: of a hand size of `handSize`,
   * `credit` cards were already counted, so `drawn` were drawn (never below 0). The credit is cleared. Logged before
   * the draw's own `cardDrawn` events, and only for a player who had a credit.
   */
  | {
      readonly type: "startingHandCreditApplied";
      readonly playerId: PlayerId;
      readonly handSize: number;
      readonly credit: number;
      readonly drawn: number;
    }
  /**
   * RRG 1.8 "End of Player Phase" (p. 18) step 2: `playerId` drew `drawn` cards to refill to `handSize`, read once the
   * drawing stopped. Logged for every player still in the game, a full hand (`drawn: 0`) too, so a small hand size
   * (Iron Man's 1 with no Tech upgrades) does not read as a missed draw (issue #150).
   */
  | { readonly type: "handRefilled"; readonly playerId: PlayerId; readonly drawn: number; readonly handSize: number }
  | { readonly type: "playerEliminated"; readonly playerId: PlayerId }
  /**
   * `EffectSpec sitOutScenario` during setup, after that player's `playerEliminated`: the player never started the
   * scenario, and `startingPlayerCount` is the count every per player value reads from now on.
   */
  | { readonly type: "playerSatOut"; readonly playerId: PlayerId; readonly startingPlayerCount: number }
  | { readonly type: "firstPlayerChanged"; readonly playerId: PlayerId }
  | { readonly type: "choiceRequested"; readonly choice: PendingChoice }
  | {
      readonly type: "choiceResolved";
      readonly choiceId: ChoiceId;
      readonly playerId: PlayerId;
      readonly selectedOptionIds: readonly string[];
      /** The answered choice's `PendingChoice.onBehalfOf`: `playerId` chose this for the enemy team (MC56 p. 6). */
      readonly onBehalfOf?: ChoiceBehalf;
    }
  | {
      readonly type: "framePushed";
      readonly frameId: FrameId;
      readonly frame: StackFrameKind;
      readonly description: string;
    }
  | { readonly type: "framePopped"; readonly frameId: FrameId; readonly frame: StackFrameKind }
  | {
      readonly type: "triggerEvent";
      readonly event: TriggerEvent;
      readonly phase: "initiated" | "resolved" | "cancelled";
    }
  /**
   * A tough status card will prevent this damage, so the interrupts waiting on it get no window (docs/phase7-wave3.md
   * §3.12). Logged only when some interrupt was waiting.
   */
  | { readonly type: "interruptsPreempted"; readonly event: TriggerEvent; readonly reason: "tough" }
  /**
   * An optional interrupt or response on a player's card in play answered `event` but was not offered: it has no valid
   * target (`noTarget`) or its cost cannot be paid (`cannotPay`; RRG 1.8 "Initiating Abilities", p. 24, step 2). Said
   * so the client can tell its player why nothing was asked (#431; `unofferedAbilities`). It changes nothing.
   */
  | {
      readonly type: "abilityNotOffered";
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly playerId: PlayerId;
      readonly timing: "interrupt" | "response";
      readonly reason: "noTarget" | "cannotPay";
      readonly event: TriggerEvent;
    }
  /**
   * An interrupt that was to resolve (a forced one, or one a player picked) for damage that would be taken did not:
   * an interrupt that resolved before it changed the pending amount, and `event`, the damage as it now stands, no
   * longer meets this ability's triggering condition (RRG 1.8 "Interrupt", p. 25: "further interrupts to the original
   * triggering condition cannot be triggered"). The ability did not initiate: no cost was paid and no effect resolved.
   */
  | {
      readonly type: "interruptConditionLapsed";
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly event: TriggerEvent;
    }
  | {
      readonly type: "windowOpened";
      readonly event: TriggerEvent;
      /** The other triggering conditions sharing this window (`Frame<"window">.alsoEvents`, RRG 1.8 p. 45), if any. */
      readonly alsoEvents?: readonly TriggerEvent[];
      readonly timing: WindowTiming;
      /** The "would" interrupts' earlier tier of this window (`trigger.would`, RRG 1.8 "'Would'", p. 48). */
      readonly would?: true;
      readonly candidates: readonly {
        readonly instanceId: InstanceId;
        readonly abilityId: AbilityId;
        readonly forced: boolean;
      }[];
    }
  /**
   * A script raised a named moment (`EffectSpec raiseMoment`, docs/phase7-wave8.md §3.39), for `playerId` as "you".
   * Logged whether or not any ability answers it; when one could, a `triggerEvent` of kind `momentRaised` follows.
   * `carried` / `carriedVars`: what `raiseMoment.carry` stamped on it (§3.71), absent when it carried nothing.
   */
  | {
      readonly type: "momentRaised";
      readonly name: string;
      readonly playerId: PlayerId;
      readonly sourceInstanceId: InstanceId | null;
      readonly carried?: Readonly<Record<string, readonly InstanceId[]>>;
      readonly carriedVars?: Readonly<Record<string, number>>;
    }
  /**
   * The last player's turn ended while these "Forced Action" abilities could still be triggered (they became
   * outstanding after their player's turn), so the player phase waits: each is put to its player, in player order,
   * before the end-of-phase steps (docs/phase7-wave9.md §3.53; RRG 1.8 "Action", p. 6).
   */
  /**
   * The other faces of these double-sided cards are hidden from every player until each flips (`EffectSpec
   * attach.hideReverse`, `CardInstance.reverseHidden`; docs/phase7-wave9.md §3.54). They share one front and were
   * shuffled among themselves first; the event names the instances and nothing of what each one is.
   */
  | { readonly type: "reversesHidden"; readonly instanceIds: readonly InstanceId[] }
  | {
      readonly type: "forcedActionsRequired";
      readonly actions: readonly {
        readonly playerId: PlayerId;
        readonly instanceId: InstanceId;
        readonly abilityId: AbilityId;
      }[];
    }
  | {
      readonly type: "abilityResolved";
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly controllerId: PlayerId | null;
      /** The ability is a "Forced Action" (`AbilityTriggerSpec action.forced`; docs/phase7-wave9.md §3.53). */
      readonly forced?: true;
      /**
       * On an ability `instanceId` gained from another card's rule (`RuleSpec grantsLabeledAbility`;
       * docs/phase7-wave9.md §3.3): the granting card, whose text the ability is. Absent on a card's own ability.
       */
      readonly grantedByInstanceId?: InstanceId;
    }
  | {
      readonly type: "abilityUseRecorded";
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly uses: number;
    }
  | { readonly type: "targetChosen"; readonly slot: string; readonly instanceIds: readonly InstanceId[] }
  /** `EffectSpec lookAt`: `playerId` looked at these cards (RRG 1.8 "Look, Looked-At", p. 27); nothing moved. */
  | { readonly type: "cardsLookedAt"; readonly playerId: PlayerId; readonly instanceIds: readonly InstanceId[] }
  /**
   * `EffectSpec lookAt` with `rearrange` (docs/phase7-wave9.md §3.12): `playerId` put the cards they looked at back
   * over the positions those cards held. `instanceIds[i]` is the card now at `positions[i]`; `moved` is how many are
   * somewhere new (0: nothing was swapped). Each card that changed zones has its own `cardMoved` before this. No card
   * id is on this line: the cards are facedown before and after, and which face is where is only for a viewer the
   * rules let look (`faceVisible`).
   */
  | {
      readonly type: "cardsRearranged";
      readonly playerId: PlayerId;
      readonly positions: readonly CardPosition[];
      readonly instanceIds: readonly InstanceId[];
      readonly moved: number;
    }
  /**
   * A required choice found nothing to choose (RRG 1.8 "Choose (Game Element)", p. 12), so the text before a "then"
   * did not fully resolve: `thenSkipped` follows for each "then" it gates.
   */
  | {
      readonly type: "choiceFoundNothing";
      readonly slot: string;
      /**
       * Which effect found nothing: a `chooseTarget` reads only cards in play, a `chooseCards` may read hands (another
       * seat's, which the client's Undo must not let a player learn and take back).
       */
      readonly choice: "chooseTarget" | "chooseCards";
    }
  /**
   * An optional search (`isOptionalSearch`: a `chooseCards` with `min` 0 among a deck's cards, "may search your deck
   * and discard pile for X") found no card `playerId` could take, so there was nothing to choose and the search passed.
   * Logged so the player is told rather than the step passing silently (owner decision 2026-11-08). Nothing about the
   * deck's contents beyond "no valid card" is carried. A required search that finds nothing logs
   * `preThenUnresolved { cause: "searchFoundNothing" }` instead.
   */
  | { readonly type: "searchFoundNothing"; readonly playerId: PlayerId; readonly slot: string }
  /**
   * The text before a "then" did not fully resolve for a reason other than a required choice finding nothing
   * (`PreThenFailure`; `resolve/then.ts`). `thenSkipped` follows for each "then" it gates. `instanceId`: the card the
   * failed part was about, where there is one (the enemy that did not attack, the card whose reveal was cancelled).
   */
  | { readonly type: "preThenUnresolved"; readonly cause: PreThenFailure; readonly instanceId?: InstanceId }
  /** RRG 1.8 "'Then'" (p. 44): the pre-"then" text did not fully resolve, so the post-"then" text was skipped. */
  | { readonly type: "thenSkipped" }
  /**
   * A payment spent cards from a hand (`payPayment`: a play's, an ability's, a basic power's, a form change's, or one an
   * effect or a prompt asked for), logged once after its spending: each card, the player who spent it (the hand it was
   * in, or the payer for a tucked card spent as if in hand) and the resources it generated as the payment priced it
   * (`handCardResources`: a doubling or a conversion counted). A card's own "when you spend this card" resource ability
   * logs its own `resourcesGenerated` besides. `payingForInstanceId`: the card paid for, as the payment read it, else
   * null. Not logged for a payment of resource abilities in play alone.
   */
  | {
      readonly type: "paymentCommitted";
      readonly playerId: PlayerId;
      readonly payingForInstanceId: InstanceId | null;
      readonly fromHand: readonly {
        readonly instanceId: InstanceId;
        readonly cardId: CardId;
        readonly spenderId: PlayerId;
        readonly resources: ResourcePool;
      }[];
    }
  /**
   * "Treat the next card you spend as if it has double the resources" (`RuleSpec doubleNextCardSpent`; community pack
   * `yondu-dh`, Jackpot!) doubled `instanceId`, the first card `playerId` spent in this payment: its `paymentCommitted`
   * resources already count the `factor`. Logged right after that line; each grant in `lastingEffectIds` then ends as
   * `consumed`.
   */
  | {
      readonly type: "spentCardDoubled";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly factor: number;
      readonly lastingEffectIds: readonly string[];
    }
  | {
      readonly type: "resourcesGenerated";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly amount: number;
      readonly pool: ResourcePool;
    }
  | {
      readonly type: "counterAdded";
      readonly instanceId: InstanceId;
      readonly counterType: string;
      readonly amount: number;
    }
  /**
   * `EffectSpec chooseGroup` (docs/phase7-wave9.md §3.67): `playerId` chose a group of the pod, bound under `bind`. Also
   * logged when the pod is one group and nobody was asked.
   */
  | { readonly type: "groupChosen"; readonly playerId: PlayerId; readonly bind: string; readonly groupId: GroupId }
  /**
   * An `inGroup` block is to be resolved in another group's game area (docs/phase7-wave9.md §3.67): nothing of it
   * resolved here. `block` is its place among the `inGroup` blocks of `abilityId` on `sourceCardId`, from 1
   * (`podBlocksOf`). This is what a host forwards to the pod's coordinator; never emitted in a pod of one group.
   */
  | {
      readonly type: "podEffectRequested";
      readonly toGroupId: GroupId;
      readonly sourceCardId: CardId;
      readonly abilityId: AbilityId;
      readonly block: number;
    }
  /**
   * A script asked the pod's shared record for a change (`EffectSpec sharedEvent`, docs/phase7-wave9.md §3.66): damage
   * to the shared villain or threat on the shared scheme. `seq` is this group's count of such events, from 1. This is
   * what a host forwards to the pod's coordinator in Epic Multiplayer; with a local coordinator a `sharedStateChanged`
   * follows in the same command when the record changed.
   */
  | { readonly type: "sharedEventEmitted"; readonly seq: number; readonly event: SharedEvent }
  /** This group's copy of the pod's shared record changed; `shared` is the whole record after the change. */
  | { readonly type: "sharedStateChanged"; readonly shared: SharedPodState }
  /**
   * A result of a shared event was applied in this group's game, once nothing was resolving (`applyInbound`): the
   * shared villain flipped or was defeated, or the shared scheme was completed. What it did follows in the log (a
   * `cardFlipped`, a `momentRaised`, a `gameEnded`).
   */
  | { readonly type: "sharedResultApplied"; readonly result: SharedResult }
  /**
   * Counters that were to be placed on a card and were not, because the card may hold no more of them (`RuleSpec
   * counterLimit`, "Max 1 [per player] synergy counters here"; docs/phase7-wave9.md §3.61). `amount` is the number not
   * placed; the ones that were placed have their own `counterAdded` (or `countersMoved`). `fromInstanceId`: they were
   * being moved from that card, and stay on it (RRG 1.8 "Move", p. 30).
   */
  | {
      readonly type: "countersNotPlaced";
      readonly instanceId: InstanceId;
      readonly counterType: string;
      readonly amount: number;
      readonly reason: "limit";
      readonly fromInstanceId?: InstanceId;
    }
  /**
   * A card that was to be tucked under `hostInstanceId` and was not, because that card may hold no more (`RuleSpec
   * tuckLimit`, "Max 3 cards tucked here"; docs/phase7-wave10-hero-packs.md §H3.12). It stays where it was; a card
   * that was leaving play makes the move the tuck replaced.
   */
  | {
      readonly type: "cardNotTucked";
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
      readonly reason: "limit";
    }
  | {
      readonly type: "counterRemoved";
      readonly instanceId: InstanceId;
      readonly counterType: string;
      readonly amount: number;
      /**
       * The counters were on a main scheme stage that advanced and went back to the token pool with it (RRG 1.8 "Main
       * Scheme", p. 27, step 1): not a removal by a card.
       */
      readonly returnedOnAdvance?: true;
    }
  | {
      readonly type: "statusGiven";
      readonly instanceId: InstanceId;
      readonly status: "stunned" | "confused" | "tough";
      /** `constant`: given by a `keepsGivingStatus` rule between frames (docs/phase7-wave6.md §3.9). */
      readonly reason?: "constant";
    }
  | {
      readonly type: "cardDiscardedFromPlay";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      /**
       * What the card was treated as while it was in play facedown (an Ultron Drone, `CardInstance.facedownAs`), absent
       * for a card that was faceup. Leaving play turns it faceup, so without this a reader of the state after the command
       * would name its earlier moments ("Drone attacks you") by the card underneath (#291). Same as `characterDefeated`'s.
       */
      readonly facedownAs?: FacedownRole;
    }
  /**
   * RRG 1.8 "Vulnerable" (p. 48): the `status` card just given made this character stunned or confused, so its
   * vulnerable keyword discards it, without defeating it (docs/phase7-wave9.md §3.1). Logged right after the
   * `statusGiven` and before the discard itself (`cardDiscardedFromPlay`, or the character waiting for a "when this
   * leaves play" interrupt). Not logged for a character that cannot leave play (`leavePlayBlocked` follows instead).
   */
  | {
      readonly type: "vulnerableDiscarded";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly status: "stunned" | "confused";
    }
  /**
   * RRG 1.8 "Player Side Scheme Limit" (p. 34): `chosenBy` chose this player side scheme to discard for the limit (the
   * player who played one past it, otherwise the first player). Logged before the discard itself, which is not a defeat.
   */
  | { readonly type: "playerSideSchemeLimitDiscard"; readonly instanceId: InstanceId; readonly chosenBy: PlayerId }
  | {
      readonly type: "overkillSpilled";
      readonly fromInstanceId: InstanceId;
      readonly toInstanceId: InstanceId;
      readonly amount: number;
    }
  /** Why a `placeThreat` follows a damage event: a constant `excessDamageAsThreat` rule converted excess damage dealt. */
  | {
      readonly type: "excessDamageAsThreat";
      readonly sourceInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly schemeInstanceId: InstanceId;
      readonly amount: number;
    }
  | { readonly type: "surgeTriggered"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  /**
   * An enemy keyword resolved with an effect of its own: teamwork (trait) found another minion with `trait` in play, so
   * the minion that entered play activates against `playerId` (RRG 1.8 "Teamwork (Trait)", p. 43). The activation
   * follows as `enemyActivated`.
   */
  | {
      readonly type: "keywordResolved";
      readonly keyword: "teamwork";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly trait: Trait;
    }
  /**
   * A keyword the engine resolves as its own ability (`keyword-abilities.ts`) resolved on `instanceId`: temporary
   * discarding its card as the round ends (RRG 1.8 "Temporary", p. 44; docs/phase7-wave6.md §3.26). `playerId` is the
   * player resolving it, its card's controller. The discard follows as `cardMoved`.
   */
  | {
      readonly type: "keywordResolved";
      readonly keyword: KeywordAbilityName;
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId | null;
    }
  /** A `playCostReduction` ability reduced the cost of a card being played (docs/phase7-wave3.md §3.20). */
  | {
      readonly type: "playCostReduced";
      readonly cardInstanceId: InstanceId;
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly amount: number;
    }
  /**
   * A revealed card gained surge as it was revealed: from a `firstRevealGainsSurge` rule (docs/phase7-wave3.md §3.8), or
   * from another card's ability naming it (`EffectSpec gainSurge.target`).
   */
  | { readonly type: "surgeGranted"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  /**
   * A "choose one" resolved. `onlyOption`: nobody was asked, because every other option could not be chosen (an
   * exhausted character cannot be exhausted, Security Cameras `aos` 50097; RRG 1.8 "Choose (Option)", p. 12), so the
   * log can say why the remaining one happened on its own (issue 182). `tag`: the option's name, when it has one
   * (`EffectSpec chooseOne` option `tag`). `unavailable`: with `onlyOption`, the options that were not offered and why
   * (#412).
   */
  | {
      readonly type: "optionChosen";
      readonly label: string;
      readonly index: number;
      readonly onlyOption?: true;
      readonly tag?: string;
      readonly unavailable?: UnavailableOptions;
    }
  /**
   * `EffectSpec basicPowerBy` (docs/phase7-wave8.md §3.64): the card `sourceInstanceId` had `playerId` make a basic
   * power, and this is the one they chose. Logged just before the power is declared; what the power then does is
   * logged as any basic power's is. `useAtk`: a thwart they chose to make with ATK (`RuleSpec thwartWithAtk`).
   * `divide`: they divided it (a character who may: `RuleSpec divideBasicPower`; owner decision, 2026-10-08,
   * docs/phase7-wave8.md §4.1 row 82), with each target's share in the order chosen; `targetInstanceId` is the first.
   * `withoutExhausting`, `ignores`: the effect's `BasicPowerTerms` (docs/phase7-wave11-hero-packs.md §H3.14).
   */
  | {
      readonly type: "basicPowerInstructed";
      readonly playerId: PlayerId;
      readonly characterInstanceId: InstanceId;
      readonly power: "attack" | "thwart";
      readonly targetInstanceId: InstanceId;
      readonly sourceInstanceId: InstanceId | null;
      readonly useAtk?: true;
      readonly divide?: readonly { readonly targetInstanceId: InstanceId; readonly amount: number }[];
      readonly withoutExhausting?: true;
      readonly ignores?: readonly ("patrol" | "crisis")[];
    }
  /**
   * `EffectSpec basicPowerBy` made no basic power. `noLegalUse`: the player has no ready character with a legal
   * target (or the effect named no player). `costNotPaid`: the power's own additional cost was not paid. `refused`:
   * the power could no longer be declared when its turn came, with the engine's reason in `message`.
   */
  | {
      readonly type: "basicPowerNotMade";
      readonly playerId: PlayerId | null;
      readonly sourceInstanceId: InstanceId | null;
      readonly reason: "noLegalUse" | "costNotPaid" | "refused";
      readonly message?: string;
    }
  /**
   * `EffectSpec chooseNumber` (docs/phase7-wave6.md §3.69): `playerId` chose `amount`, bound as `<bind>.amount`. Also
   * logged when the range held one number and nobody was asked.
   */
  | { readonly type: "numberChosen"; readonly playerId: PlayerId; readonly bind: string; readonly amount: number }
  /** `EffectSpec chooseCardType` (docs/phase7-wave7.md §3.33): `playerId` chose this card type. */
  | { readonly type: "cardTypeChosen"; readonly playerId: PlayerId; readonly cardType: RulesCardType }
  /**
   * `EffectSpec reportFact` (docs/phase7-wave7.md §3.83): `playerId` reported a fact from outside the game, bound as
   * `<bind>.amount`. `amount` is the number reported, or 1 for yes and 0 for no.
   */
  | {
      readonly type: "factReported";
      readonly playerId: PlayerId;
      readonly fact: ReportedFact;
      readonly bind: string;
      readonly amount: number;
    }
  /**
   * `EffectSpec searchCollection` (docs/phase7-wave7.md §3.81): `ownerId` found `cardId` in their collection, and it
   * joined the game as the new instance `instanceId`, which they own until the game ends (RRG 1.8 "Search", p. 39).
   * The one event that creates a player's card after setup: a replay needs nothing but the choice that led to it.
   */
  | {
      readonly type: "cardAddedFromCollection";
      readonly cardId: CardId;
      readonly instanceId: InstanceId;
      readonly ownerId: PlayerId;
    }
  | {
      readonly type: "cardPutIntoPlayFacedown";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly as: FacedownRole["kind"];
      /** Where it came from when not the top of the player's deck (`putIntoPlayFacedown.from`). */
      readonly from?: "discard";
    }
  /**
   * RRG "Unique Icon": a card that would have entered play matched one already in play.
   * `disposition` is the RRG's own resolution — a player card's entry simply "has no
   * effect"; a non-villain encounter card "is discarded".
   */
  | {
      readonly type: "uniqueEntryBlocked";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly matchedInstanceId: InstanceId;
      readonly disposition: "noEffect" | "discarded";
    }
  /**
   * A card an effect would put into play did not enter play and stayed where it was. `noLegalHost`: an upgrade with no
   * host its "attach to" text allows (RRG 1.8 "Attach To", p. 8: "the card is not able to be attached, so it remains in
   * its prior state or game area"); a put into play places it as playing it would (RRG 1.8 "Play, Put into Play", p. 32).
   */
  | {
      readonly type: "putIntoPlayRefused";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      /**
       * `noSuchArea`: `into` names an in-play scenario area the game does not have. `cardType`: no place for it there.
       * `cannotEnterPlay`: a `RuleSpec cannotEnterPlay` names the card (docs/phase7-wave8.md §3.43).
       * `maxPerPlayer`: `playerId`, or the player who controls every host it could attach to, already controls as
       * many copies as its "Max N per player" allows (RRG 1.8 "Max, Maximum", p. 28: "A player cannot take control of
       * another copy of a 'Max 1 per player' card they already control"; docs/phase7-wave9.md §4.1 Q37 = A).
       * `wrongForm`: a "[type] form only" card and `playerId`'s identity is in another form (RRG 1.8 "Play, Put into
       * Play", p. 32).
       */
      readonly reason: "noLegalHost" | "noSuchArea" | "cardType" | "cannotEnterPlay" | "maxPerPlayer" | "wrongForm";
    }
  /**
   * A played upgrade whose host is the card its additional cost to play put into play (`additionalCostToPlay
   * .attachToSlot`; docs/phase7-wave10-box-heroes.md B3.1) found that card out of play as it would enter: it has no
   * host and went to its owner's discard pile, its effects unresolved (RRG 1.8 "Attach To", p. 8). What was paid
   * stays paid.
   */
  | { readonly type: "playedUpgradeHasNoHost"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  | { readonly type: "lastingEffectAdded"; readonly effect: LastingEffect }
  /**
   * A sequential damage pool has finished (`EffectSpec assignDamage.sequential`, docs/phase7-wave8.md §3.37): of
   * `pool` damage, `dealt` was dealt, one character at a time (each a `damageDealt` of its own, before this), and
   * `lost` was left when no character could take it. `dealt` counts what the pool spent, whatever a tough status card
   * or another prevention then stopped.
   */
  | {
      readonly type: "damagePoolResolved";
      readonly playerId: PlayerId | null;
      readonly sourceInstanceId: InstanceId | null;
      readonly pool: number;
      readonly dealt: number;
      readonly lost: number;
    }
  /**
   * `EffectSpec pairCards` resolved (docs/phase7-wave8.md §3.36): `playerId` assigned each `cardInstanceId` to
   * `characterInstanceId`, and `matched` says whether the two share a resource icon, so a replay shows why a
   * character did or did not take part. A card left unassigned is in no pair. Logged with no pairs when there was
   * nothing to assign (no card, no character); `playerId` is null only when the effect named no player.
   */
  | {
      readonly type: "cardsPaired";
      readonly playerId: PlayerId | null;
      readonly sourceInstanceId: InstanceId | null;
      readonly pairs: readonly {
        readonly cardInstanceId: InstanceId;
        readonly characterInstanceId: InstanceId;
        readonly matched: boolean;
      }[];
    }
  /**
   * A note recorded on a card's play (`modifyCardEffect.note`, docs/phase7-wave6.md §3.52: "remove up to 3 charge
   * counters → that event deal +1 damage for each counter removed", read by Charged Card). `total` is the note's value
   * after this write (notes of one name add up); it ends with the play.
   */
  /**
   * A played event was given a destination other than the discard pile for when its effects have resolved (`EffectSpec
   * afterResolving`, docs/phase7-wave7.md §3.68). Logged when the destination is written, not when the card moves.
   */
  | { readonly type: "playDestinationSet"; readonly instanceId: InstanceId; readonly to: "hand" }
  /**
   * A played event went to its owner's hand after its effects resolved instead of to the discard pile (§3.68). Logged
   * before the move's own `cardMoved`; no discard is logged, as the card never reached the pile.
   */
  | { readonly type: "playedEventReturned"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  | {
      readonly type: "playNoted";
      readonly instanceId: InstanceId;
      readonly name: string;
      readonly value: number;
      readonly total: number;
    }
  /**
   * "That thwart removes 1 additional threat" (`EffectSpec modifyThwart`, docs/phase7-wave6.md §3.55): the thwart in
   * progress (its scheme and thwarter) will remove `extraThreat` more; `total` is its extra after this write (extras
   * add up). `sourceInstanceId`: the card whose ability added it.
   */
  | {
      readonly type: "thwartModified";
      readonly schemeInstanceId: InstanceId;
      readonly thwarterInstanceId: InstanceId;
      readonly extraThreat: number;
      readonly total: number;
      readonly sourceInstanceId: InstanceId | null;
    }
  /** A lasting effect that was waiting on an attack is now scoped to it (`awaitingAttack` → `endOfEvent`). */
  | { readonly type: "lastingEffectRetimed"; readonly id: string; readonly duration: LastingDuration }
  | {
      readonly type: "lastingEffectEnded";
      readonly id: string;
      /**
       * `detached`: its `whileAttached` card is no longer on that host (docs/phase7-wave6.md §3.50, §4.1 Q28).
       * `targetLeftPlay`: the only card it named left play as a new copy (a main scheme swapped out,
       * docs/phase7-wave11-scenarios.md §S3.2; a fixed target that left play and came back, `ctx.ts`
       * `forgetReturnedCopy`), or a character it copied traits from left play.
       */
      readonly reason: "expired" | "consumed" | "sourceLeftPlay" | "fired" | "detached" | "targetLeftPlay";
    }
  /** `patrol`: a thwart by a player a patrol minion is engaged with, against the main scheme (docs/phase7-wave3.md §3.5). */
  | {
      readonly type: "threatRemovalBlocked";
      readonly schemeInstanceId: InstanceId;
      readonly reason: "crisis" | "patrol" | "rule";
    }
  /**
   * A card stayed in play when something tried to move or defeat it: it "cannot leave play" (RRG 1.8 "'Cannot'",
   * p. 11), or its Permanent keyword stopped an effect from outside its set or a game rule (`permanent`; RRG 1.8
   * "Permanent", p. 32; `effects.ts` `permanentStopsLeaving`, docs/phase7-wave5.md §4.1 Q46).
   */
  | {
      readonly type: "leavePlayBlocked";
      readonly instanceId: InstanceId;
      readonly reason: "cannotLeavePlay" | "permanent";
    }
  /** A flip effect did nothing to this card: a `cannotFlip` rule names it (docs/phase7-wave7.md §3.64). */
  | { readonly type: "flipBlocked"; readonly instanceId: InstanceId }
  /**
   * One of the scenario's rulebook-printed setup instructions resolved (`GameSetupConfig.scenarioSetupInstructions`;
   * MC21 p. 11's optional Tower Defense setup damage). `text` and `citation` are copied from the instruction so the
   * trace says why the state changed without the setup config to hand.
   */
  | {
      readonly type: "scenarioSetupInstructionResolved";
      readonly instructionId: string;
      readonly text: string;
      readonly citation: string;
    }
  /**
   * An optional setup rule the players turned on was applied with the amount they stated
   * (`GameSetupConfig.setupOptions`; MC45 p. 8's threat on Gene Pool, docs/phase7-wave8.md §3.5), after RRG 1.8
   * Appendix II step 11 and before step 12. `text` and `citation` are copied from the option so the trace says why the
   * state changed without the setup config to hand. A game that states no option never logs this.
   */
  | {
      readonly type: "setupOptionApplied";
      readonly option: string;
      readonly amount: number;
      readonly text: string;
      readonly citation: string;
    }
  /**
   * Campaign mode's four trace events (design §6.1). They exist for `rules-qa-engineer`'s replay: with them, the
   * campaign half of a game reads off the event stream the way the rules half already does, and the runner's
   * `campaignResultOf` can be checked against what actually happened rather than against what was asked for.
   *
   * One of a scenario's campaign setup instructions resolved at its window, in printed order. `text` and `citation`
   * are copied from the instruction so the trace reads without the `CampaignDefinition` to hand, exactly as
   * `CampaignStepTrace` does for a between-games step.
   */
  | {
      readonly type: "campaignInstructionResolved";
      readonly instructionId: string;
      readonly window: CampaignWindow;
      readonly text: string;
      readonly citation: string;
    }
  /**
   * Hidden piles were put together (`EffectSpec dealHiddenPiles`, docs/phase7-wave9.md §3.29 (a); MC50 p. 5,
   * "Preparing the Evidence"). **Sizes only, never a card id:** the log is read by the players, and which card went
   * to which pile is what they may not know. `from` is the encounter set the cards are of. `kept`: a pile of one of
   * these names was already there (seeded from outside the game), so nothing was dealt and the sizes are the piles'
   * as they stand. A replay of the command log deals the same piles, because the deal draws on `GameState.rng`.
   */
  | {
      readonly type: "hiddenPilesDealt";
      readonly from: string;
      readonly piles: readonly { readonly pile: string; readonly size: number }[];
      readonly kept: boolean;
      /**
       * The piles were filled from the campaign log, not dealt (`EffectSpec seedHiddenPiles`, docs/phase7-wave9.md
       * §3.75; MC50 p. 18: "simply place the A.I.M. and S.H.I.E.L.D. envelopes within reach"). `faceup` is how many
       * cards started the game faceup beside them (the evidence gained in earlier scenarios). Still sizes only.
       */
      readonly seeded?: true;
      readonly faceup?: number;
    }
  /**
   * Cards came out of a hidden pile faceup, by id (`EffectSpec gainFromHiddenPile`; MC50 p. 18: "When the players gain
   * an evidence card, they turn it faceup"). They are in `GameState.revealedPileCards` and open to every player from
   * here on, which is why this event may name them. `requested` is how many the effect asked for; `remaining` is the
   * pile's size afterward. Logged with no card when the pile was empty.
   */
  | {
      readonly type: "hiddenPileCardsGained";
      readonly pile: string;
      readonly cardIds: readonly CardId[];
      readonly requested: number;
      readonly remaining: number;
    }
  /**
   * A whole hidden pile was turned faceup (`EffectSpec revealHiddenPile`; MC50 p. 19, "the players take the evidence
   * cards from the A.I.M. envelope"): every card left in it, by id, now in `GameState.revealedPileCards`.
   */
  | { readonly type: "hiddenPileRevealed"; readonly pile: string; readonly cardIds: readonly CardId[] }
  /**
   * `EffectSpec accuse` (docs/phase7-wave9.md §3.29 (b); MC50 p. 19): `playerId` chose the combination `accused` for
   * the players; its `boardMember` is the accused. The guess is the players' own, so the row is open.
   */
  | { readonly type: "accusationMade"; readonly playerId: PlayerId; readonly accused: EvidenceCombination }
  /**
   * `EffectSpec identifyMole` (docs/phase7-wave9.md §3.29 (b); MC50 p. 19): the cards of the hidden pile `pile`, turned
   * faceup just before this (`hiddenPileRevealed`), make the row `mole`, whose `boardMember` is the mole. `accused` is
   * the row it was compared with and `wrong` the guesses that differ (none: the accusation is correct). `mole` is
   * null when the pile's cards make no row of the grid, and `accused` is null when no accusation was made; `wrong` is
   * empty either way.
   */
  | {
      readonly type: "moleIdentified";
      readonly pile: string;
      readonly accused: EvidenceCombination | null;
      readonly mole: EvidenceCombination | null;
      readonly wrong: readonly AccusationGuess[];
    }
  /**
   * A campaign-log field named cards, and which instances they turned out to be (the `campaignLog` `CardSelector`).
   *
   * **Only this read is traced.** `ValueSpec`/`Predicate` reads happen inside `resolveValue`/`evaluate`, which are
   * pure and re-entrant and which legality checks, `preview()` and `why-not.ts` call speculatively many times per
   * command; emitting there would put reads that never happened into the log and make the event stream depend on
   * which questions a client asked. Those reads stay reconstructible instead: the log is frozen in
   * `GameState.campaign.log`, so the same spec against the same state gives the same answer forever.
   */
  | {
      readonly type: "campaignLogRead";
      readonly field: string;
      readonly seatNumber: number | null;
      readonly cardIds: readonly CardId[];
      readonly instanceIds: readonly InstanceId[];
    }
  /** `recordInCampaignLog` resolved: the write as it went into `GameState.campaignWrites`, for the runner to fold in. */
  | { readonly type: "campaignLogWritten"; readonly write: LogWrite }
  /** `removeFromCampaign` resolved (RRG 1.8 p. 29), by face — ruling April 30, 2026 (4). */
  | { readonly type: "campaignCardRemoved"; readonly instanceId: InstanceId; readonly card: CampaignCardFace }
  /**
   * A manual adjustment began (`Command adjust`, issue #791): `playerId` corrected the game state by hand. Logged first,
   * so the events that follow (a `damagePlaced`, a `cardDiscarded`, a defeat) read as its result. Not a game event:
   * nothing in the rules answers it.
   */
  | { readonly type: "manualAdjustment"; readonly playerId: PlayerId; readonly adjustment: Adjustment }
  | { readonly type: "gameEnded"; readonly outcome: GameOutcome };

export type GameEventType = GameEvent["type"];

/**
 * Why status cards were discarded (`GameEvent statusRemoved.reason`, `TriggerEvent statusDiscarded.cause`).
 * `preventedDamage`: a tough card used up by damage; `cannotHave`: stalwart began to apply, or a status limit fell below
 * what is held (a `cannotHaveStatus` rule sheds nothing: ruling Feb 15, 2024, #145); `cost`: paid as an
 * `AbilityCost.discardStatus` (docs/phase7-wave6.md §3.6).
 */
export type StatusDiscardCause =
  | "cost"
  | "cancelledAttack"
  | "cancelledSchemeOrThwart"
  | "preventedDamage"
  | "piercing"
  | "effect"
  | "cannotHave";

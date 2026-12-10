import type { AbilityId, CardId, Trait } from "@mc/content";
import type { EventPattern } from "./abilities.js";
import type { BasicPowerShare, Command } from "./commands.js";
import type { EncounterDeckId, FrameId, GameAreaId, InstanceId, PlayerId } from "./ids.js";
import type { StatusDiscardCause } from "./events.js";
import type {
  CardDestination,
  DefeatPlacement,
  EffectSpec,
  Predicate,
  StatName,
  StatusName,
  TargetCategory,
  ValueSpec,
} from "./spec.js";
import { PAID_CARDS_SLOT, PAID_IN_PLAY_CARDS_SLOT, type Bindings, type Vars } from "./stack.js";
import type { DeckDiscard, MainSchemeAdvancedBy, StatusCounts, ZoneId } from "./state.js";

/**
 * Something that happens in the game and that abilities can hook. Every one of
 * these gets an `interrupt` window before it and a `response` window after it
 * when it resolves through the stack (RRG "Ability: Simultaneous Timing
 * Priority").
 */
/**
 * What a pattern's `targetIs` reads of an event's target as the event happened, when the event itself may have changed
 * it before an "after" ability is read (the family of `cardLeavesPlay.traits` and `characterDefeated.
 * attachedInstanceIds`). A response reads the game as its triggering condition happened: the clauses of the query this
 * carries are matched against it, every other clause against the card as it now is (`resolve/triggers.ts`).
 *
 * Carried: the names, the status cards and what the card was (`was`). An absent field falls back to the live card, so
 * events stamped before a field existed stay valid.
 */
export interface TargetSnapshot {
  /**
   * The card this snapshot is of. An "(attack)" ability's attack begun against the first enemy an instruction names
   * keeps that enemy's snapshot when it later names another as its target (`attack.targetInstanceId`), so the snapshot
   * is read only for the card it was taken of. Absent on a snapshot stamped before it carried this: the event's target.
   */
  readonly instanceId?: InstanceId;
  /** The name it was showing (`currentName`; `TargetQuery.name`). Absent for a card with none. */
  readonly name?: string;
  /** The titles (and subtitle) naming it (`titlesNaming`; `TargetQuery.titled`). */
  readonly titles: readonly string[];
  /**
   * The status cards it held as the damage was dealt (`TargetQuery.hasStatus`, `hasAnyStatus`): "After Cypher attacks
   * and damages a confused enemy" still finds the enemy confused when that damage defeated it and its status cards
   * left play with it (owner ruling 2026-10-06, docs/phase7-wave7.md §4.1). Read before the damage is applied, so a
   * tough card this damage is about to use is counted, and one a piercing attack discarded first is not.
   */
  readonly statuses?: StatusCounts;
  /**
   * What it was as the damage was dealt (`TargetQuery.categories`, `trait`, `withoutTrait`, `anyTrait`, `facedown`),
   * the same read as `characterDefeated.asDefeated`: "After your hero attacks and defeats a minion" (Battle Fury,
   * `thor` 06018) still finds a minion when the attack defeated a Drone, a player card facedown as a minion that is its
   * printed self again in its owner's discard pile by the response window (issue #228). The same holds for every card
   * that is a minion only while in play (a Controlled minion facedown, an ally a Beguiled-style attachment turns).
   */
  readonly was?: DefeatedSnapshot;
}

/**
 * What a defeated character was as its defeat was initiated, read while it was still in play (`characterDefeated.
 * asDefeated`). By the response window an ally or minion has left play and is its printed self again: a player card
 * in play facedown as a minion (`CardInstance.facedownAs`) is an event or an upgrade in a discard pile, an ally an
 * attachment treated as a minion (`treatedAs`) is an ally, and a trait a card in play gave it is gone. A response
 * reads the game as its triggering condition happened (the family of `cardLeavesPlay.traits`), so a pattern's
 * `targetIs` reads these in place of the live card (`resolve/triggers.ts`).
 */
export interface DefeatedSnapshot {
  /** Its categories (`categoriesOf`, with any a `countsAs` rule added): `TargetQuery.categories`. */
  readonly categories: readonly TargetCategory[];
  /** Its traits, granted ones included (`traitsOf`): `TargetQuery.trait`, `withoutTrait`, `anyTrait`. */
  readonly traits: readonly Trait[];
  /** Whether it was in play facedown as something else (`CardInstance.facedownAs`): `TargetQuery.facedown`. */
  readonly facedown: boolean;
}

/**
 * Where a played card was played from (`TriggerEvent cardPlayed.from`, `PlayOrigin` in `actions.ts`): its owner's hand,
 * the top of the deck or a tuck under an as-if-in-hand permission, or a zone an effect played it from.
 */
export type PlayedFrom = "hand" | "deckTop" | "tucked" | "separateDeck" | "deck" | "setAside";

export type TriggerEventBody =
  | {
      readonly kind: "dealDamage";
      readonly targetInstanceId: InstanceId;
      /**
       * The damage this event is still to deal: what it was created with, less what "prevent N of that damage"
       * interrupts have prevented and plus what "increase that damage" interrupts have added. 0 as the event is
       * created is 0 damage as it would be dealt, which opens no window at all (owner ruling 2026-10-06). While its
       * "would take" interrupts resolve (`constantsApplied`), it also has the constant modifiers to the damage taken in
       * it, so that is what they answer (`eventAmount`); the resolved event takes them out again.
       */
      readonly amount: number;
      /**
       * The damage **dealt** (RRG 1.8 "Prevent", p. 35: "the amount of damage that character 'takes' is reduced, but
       * the amount of damage 'dealt' is not reduced"): `amount` plus everything an interrupt prevented. Written by
       * `preventDamage` the first time it takes anything off `amount`, kept in step by `increaseDamage`, and stamped on
       * every resolved event, so in an interrupt window an absent `dealt` means "`amount`, nothing prevented yet".
       * "After X deals damage / is dealt damage" reads this (owner ruling 2026-10-07, docs/phase7-wave7.md §4.1): a
       * positive amount reached the damage-dealing process, whether or not a tough status card, a prevention, a
       * constant reduction or "cannot take damage" then kept the target from taking it.
       */
      readonly dealt?: number;
      /**
       * The damage **taken**: what was placed on the target, after preventions, constant reductions and caps, a tough
       * status card and "cannot take damage". Stamped on the resolved event only (absent in the interrupt window) and
       * always equal to its `results.amount` (absent there when 0). "After X takes damage" reads it.
       */
      readonly taken?: number;
      /**
       * The constant modifiers to the damage taken (increases, reductions and the caps; not doubling) are already in
       * `amount`: set as the damage reaches its "would take" interrupts (RRG 1.8 "Damage", p. 14, step 3;
       * `damageConstantsBeforeWouldTake`), so those interrupts answer the modified amount and the damage step re-checks
       * only the caps, which have the last word over what an interrupt changed since. `removed` is what the modifiers
       * took off (negative when they added): the resolved event adds it back, so its `amount` reads as it does for
       * damage that opened no window (the amount before the constants, less what interrupts prevented).
       */
      readonly constantsApplied?: { readonly removed: number };
      readonly sourceInstanceId: InstanceId | null;
      /** Damage from an attack; defense, retaliate and overkill key off this. */
      readonly fromAttack: boolean;
      /** The attack/activation event frame this damage belongs to; damage/defeat results are reported there. */
      readonly parentFrameId?: FrameId | null;
      /**
       * Overkill spill (RRG 1.8 "Overkill", p. 31): the attack frame whose defeated target this excess spilled from. The
       * spill reports only its per-character `damageTaken.<instanceId>` result there (docs/phase7-wave5.md §4.1 Q65),
       * not the attack's `damage`/`damaged`/`defeated` totals, which count the attacked target's damage alone.
       */
      readonly spilledFromFrameId?: FrameId | null;
      /** This attack has overkill even if its source lacks the keyword (Relentless Assault, Charge). */
      readonly overkill?: boolean;
      /** "This damage ignores tough status cards" (Lightning Strike, errata RRG 1.8 p. 65): taken through a tough status card, which stays. */
      readonly ignoreTough?: boolean;
      /**
       * "Unpreventable damage" (docs/phase7-wave11-hero-packs.md §H3.3, `EffectSpec dealDamage.unpreventable`): taken
       * through a tough status card, which stays, and past every reduction and prevention; increases and "cannot"
       * rules (caps, "cannot take damage") still apply.
       * A redirect of it ("deal that damage to X instead", `sourceFromEvent`) keeps it unpreventable (Q103 at A).
       */
      readonly unpreventable?: true;
      /**
       * This attack has piercing even if its attacker lacks the keyword ("this attack gains piercing"): the attacked
       * character's tough status cards are discarded before damage (RRG 1.8 "Piercing", p. 32). Stamped when the
       * attack pushes its damage, so every way of granting the keyword is already folded in.
       */
      readonly piercing?: boolean;
      /**
       * Set once this attack's piercing has resolved ahead of the damage's interrupt window (ruling January 17, 2026
       * (3) #2: a keyword has timing priority over triggered abilities): how many tough status cards it discarded. The
       * damage step announces them and does not pierce a second time.
       */
      readonly toughPierced?: number;
      /**
       * This attack has ranged, its attacker's own or granted to this attack, stamped as `piercing` is. Read by the
       * damage rules keyed to an attack's keyword ("unless … the attack has ranged", `cannotTakeDamage.
       * exceptAttackKeyword`; docs/phase7-wave7.md §3.30).
       */
      readonly ranged?: true;
      /**
       * This instance of an attack's damage was dealt with the attacker's ATK ("uses their ATK to attack and damage",
       * docs/phase7-wave10.md §3.17): a basic attack's damage, an attack or damage instruction marked `usesAtk`
       * ("damage … equal to your ATK"), and overkill damage spilled from either (rulings December 17, 2025 (2) #3 and
       * January 11, 2026 (1), (2)). Stamped as the attack pushes the damage; every damage of an enemy's attack is
       * stamped as it is applied (`damageUsedStat`, `rules.ts`), so the damage's response window always reads it here.
       * Absent for a flat amount and for damage that is not an attack's.
       */
      readonly usedStat?: "atk";
      /** The card whose ability produced this damage when that isn't the source ("damage from Black Panther upgrades"). */
      readonly viaInstanceId?: InstanceId | null;
      /** An ally's consequential damage (RRG 1.8 "Consequential Damage", p. 13), so "for this use" can cancel it (§3.21). */
      readonly consequential?: true;
      /** With `consequential`: the basic power it follows, read by a rule's `ConsequentialDamageScope.from` (§3.31). */
      readonly consequentialFrom?: "attack" | "thwart";
      /**
       * Indirect damage (RRG 1.8 "Indirect Damage", p. 24): one character's assigned share, stamped where the shares
       * are dealt (`dealIndirectDamage`), whatever dealt them — an ability, a cost, or an enemy attack that deals
       * indirect damage. Read by `EventPattern.indirect` ("after a friendly character takes indirect damage").
       */
      readonly indirect?: true;
      /**
       * Attack damage dealt to a character the attack is not against ("damage from that attack is dealt to the chosen
       * enemy instead of you", Psychic Misdirection; `modifyAttack.damageTo`, docs/phase7-wave6.md §3.36 and §4.1 Q18):
       * still `fromAttack` from the attacker, but the attack's piercing and overkill and its "prevent N damage from
       * this attack" budget (all about the attacked character) do not apply to it.
       */
      readonly notAttacked?: true;
      /**
       * A share of an attack's damage dealt to a character that is not the attacked character: indirect damage assigned
       * to another character (RRG 1.8 "Indirect Damage", p. 24: "Only the defending character, or the attacked player's
       * identity if the attack was undefended, is considered to have been attacked, even if other characters were
       * assigned some or all of the indirect damage"), or a divided attack's share (`divideDamageEvenly`). The attack's
       * piercing discards tough status cards "from the attacked character" only ("Piercing", p. 32; ruling January 24,
       * 2025 #64), so not this character's. Narrower than `notAttacked`: the share is still the attack's damage for
       * everything else (its totals, its keywords as the damage-taken rules read them).
       */
      readonly pierceExempt?: true;
      /**
       * Damage no player deals although a player controls its source (`EffectSpec dealDamage.by` naming nobody;
       * docs/phase7-wave7.md §4.1 Q2): nothing keyed to the source's controller answers it and a defeat it causes has
       * no defeating player (`sourcePlayerOf`). What applies to any damage still applies: a tough status card absorbs it.
       */
      readonly noPlayer?: true;
      /** The attacked character's retaliate keyword deals it to its attacker (RRG 1.8 "Retaliate X", p. 38). */
      readonly retaliate?: true;
      /**
       * The target as it took this damage (`TargetSnapshot`), stamped as the damage is applied, so it is absent in the
       * damage's interrupt window and present in its response window. "After Deadpool takes damage" still names him
       * when that damage turned him to his alter-ego side before the response is read (docs/phase7-wave7.md §3.79).
       */
      readonly targetAsDamaged?: TargetSnapshot;
    }
  | {
      readonly kind: "healDamage";
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
      /** The card whose ability heals it, read by `RuleSpec cannotBeHealed` (docs/phase7-wave6.md §3.12). */
      readonly sourceInstanceId?: InstanceId | null;
    }
  | {
      readonly kind: "placeThreat";
      readonly schemeInstanceId: InstanceId;
      /** The source scheme of a move, retained if an interrupt changes the amount placed. */
      readonly movedFromSchemeId?: InstanceId;
      readonly amount: number;
      readonly sourceInstanceId: InstanceId | null;
      readonly parentFrameId?: FrameId | null;
      /**
       * The threat a card enters play with (a side scheme's or player side scheme's starting threat, hinder, a flip's
       * new side scheme face): it lands on the card as one event, but no threat is "placed", so no interrupt, response
       * or "each time" effect answers it (FAQ "Jennifer Walters (#19B)", RRG 1.8 Appendix IV: "Side schemes enter play
       * with threat already on them, meaning threat is not 'placed' at this point"). A When Revealed that places more
       * threat on the scheme ("Place an additional 1 per hero threat here") is a placement of its own, without this.
       * Absent on every placement.
       */
      readonly entering?: true;
      /**
       * Villain phase step one with several main schemes (docs/phase7-wave5.md §4.1 Q71): every scheme's threat lands
       * before any completion is checked. `"deferred"`: this placement skips the completion check; `"closing"`: the
       * last placement of the batch checks every main scheme, even if its own amount was prevented to 0 or it was
       * cancelled. Absent everywhere else, where each placement checks as it lands.
       */
      readonly completionCheck?: "deferred" | "closing";
    }
  | {
      readonly kind: "removeThreat";
      readonly schemeInstanceId: InstanceId;
      readonly amount: number;
      readonly sourceInstanceId: InstanceId | null;
      /**
       * "The player who removed that threat" (The Search for Spiral, `mojo` 39016), and this event's player
       * (`PlayerRef eventPlayer`): the thwarting player for a thwart's removal; else the player using the ability that
       * removes it (an effects frame's `byPlayer`), whatever card it is on, so a scheme's own "Hero Action: … remove 3
       * threat from here" names the player who used it although no player controls the scheme (RRG 1.8 "Ability",
       * p. 4: "Any player can use such an ability on an encounter card"; "You, Your", p. 49: that player performs it);
       * else the player the removing card acts for (`sourcePlayerOf`: its controller, or the player an obligation or
       * an attachment on a player card speaks to). Absent or null for a removal no player makes: any other encounter
       * card's forced ability, an enemy's scheme that removes threat.
       */
      readonly playerId?: PlayerId | null;
      readonly parentFrameId?: FrameId | null;
      /** "…, ignoring any crisis icons in play": this removal skips the crisis check (RRG 1.8 "Crisis Icon", p. 14). */
      readonly ignoreCrisis?: boolean;
      /**
       * A removal no player makes although a player controls its source (`EffectSpec removeThreat.by` naming nobody;
       * docs/phase7-wave7.md §4.1 Q2): `playerId` is null and the source's controller is not read in its place
       * (`sourcePlayerOf`), so no rule on what one player may do applies and a scheme it defeats has no defeating
       * player. It is still a player card's removal: a crisis icon stops it (RRG 1.8 "Crisis Icon", p. 14).
       */
      readonly noPlayer?: true;
      /**
       * This removal is the first half of a move (`EffectSpec moveThreat`; RRG 1.8 "Move", p. 30): the frame of the
       * move's `placeThreat`, still on the stack below it. An interrupt that places "that threat" elsewhere
       * (`EffectSpec placeThreat.ofRemovedThreat`) takes its tokens out of that placement (ruling Nov 21, 2025).
       */
      readonly movePlacementFrameId?: FrameId;
    }
  | {
      readonly kind: "attack";
      readonly attackerInstanceId: InstanceId;
      /**
       * The attacked character. Null only on a `labeled` or `begun` attack that began before any enemy could be named
       * (its enemy is chosen after an earlier instruction of the ability, or every enemy named was guarded): it takes
       * the first enemy an instruction attacks as its target then, and stays null if it attacks nobody.
       */
      readonly targetInstanceId: InstanceId | null;
      readonly playerId: PlayerId;
      /** Damage for an "(attack)" ability; absent/null = the attacker's ATK (a basic attack). */
      readonly amount?: number | null;
      readonly basic?: boolean;
      readonly overkill?: boolean;
      /** "This attack gains piercing/ranged": keywords this attack has that its attacker need not (`AttackKeyword`). */
      readonly keywords?: readonly ("piercing" | "ranged" | "overkill")[];
      /**
       * "This attack ignores guard" (`EffectSpec attack.ignores`): this attack is not stopped by guard, so the guard
       * minions it got past are recorded as ignored (`guardsIgnored`) and "resolve this attack against …" keeps the
       * waiver. Set on the event an `attack` instruction makes, and on the attack its ability begins with.
       */
      readonly ignoresGuard?: true;
      /**
       * The attack in progress deals its damage with the attacker's ATK (docs/phase7-wave10.md §3.17): written as the
       * event is made for an `attack` instruction marked `usesAtk` and for a friendly character made to attack, and
       * as the attack deals its damage for a basic attack (`attackUsesAtk`, `rules.ts`, which reads a basic attack
       * before then), and for the attack of an "(attack)" ability as one of its damage instructions marked
       * `usesAtk` deals its damage. `"thw"`: a basic attack made with THW instead ("uses their THW instead of their
       * ATK", `modifyBasicPower.useStat`), written as it deals its damage. Absent for a flat amount.
       */
      readonly usedStat?: "atk" | "thw";
      /**
       * The attacked hero made a basic defense against this attack: a friendly character's attack its player defended
       * (Old Rivals; `resolve/friendly-attack.ts`), so the hero's DEF is taken off its damage (RRG 1.8 "Attack (Enemy
       * Activation)" step 4, p. 9). Absent on every other attack.
       */
      readonly basicDefense?: true;
      /**
       * A friendly character's attack on its own player (Old Rivals; `resolve/friendly-attack.ts`): the player it is
       * made against, who may defend it, by the Declare Defender question or by a "(defense)" ability
       * (`declareLabeledDefense`). Absent on every other attack.
       */
      readonly attackedPlayerId?: PlayerId;
      /** The card whose ability made this attack (the event card for "Hero Action (attack)"). */
      readonly sourceInstanceId?: InstanceId | null;
      /**
       * The ability that made this attack, absent for a basic attack and for an attack no ability made: "When you use
       * your 'Optic Blast' ability" (Full Blast 33008) hears only that ability's attack, not an "(attack)" event's
       * (`EventPattern.sourceAbility`, docs/phase7-wave6.md §3.84).
       */
      readonly sourceAbilityId?: AbilityId;
      /**
       * The same attack resolved against another target ("resolve this attack against each minion engaged with that
       * player", Thor 25013; `EffectSpec resolveAttackAgainst`, docs/phase7-wave4.md §3.22): the attacker's own "when
       * it attacks" abilities don't re-trigger, as with an enemy attack's `additionalResolution`.
       */
      readonly additionalResolution?: true;
      /**
       * The attacked character as this attack's damage was dealt to it (`TargetSnapshot`), copied from that damage as
       * it is applied: absent in the attack's interrupt window (which reads the live card) and for an attack that
       * dealt its target no damage, present in its response window. So a status card the attack's own ability gave
       * before the damage counts, and one discarded before the damage does not. Damage to a character the attack is
       * not against (`notAttacked`) is not read.
       */
      readonly targetAsDamaged?: TargetSnapshot;
      /**
       * The attack an "(attack)"-labeled ability makes when it has no `attack` effect of its own (RRG 1.8 "Labeled
       * Ability", p. 26: resolving the ability "is considered to be an attack made by that player's identity"; owner
       * ruling Q48, docs/phase7-wave8.md §4.1). It deals no damage itself: it opens as the ability begins resolving,
       * before its first instruction (p. 26: "when the labeled ability begins resolving (after costs have been
       * paid)"; owner decision, 2026-10-08, row 61), and the damage of the ability's instructions is this attack's
       * (`resolve/attack-ability.ts`). `targetInstanceId` is the first enemy its first damage instruction would
       * attack, read as the attack begins, or null when none can be named yet.
       */
      readonly labeled?: true;
      /**
       * The attack of an "(attack)"-labeled ability that has an `attack` effect, begun as the ability began resolving
       * because another instruction resolves before that effect (RRG 1.8 "Labeled Ability", p. 26: "when the labeled
       * ability begins resolving (after costs have been paid)"; owner decision, 2026-10-08, row 73;
       * `resolve/attack-ability.ts`). Its interrupt window opens then. Until its `attack` instruction is reached the
       * event carries what could be read as it began: `targetInstanceId` (the enemy that instruction names if it is
       * already chosen, else null), the instruction's `keywords` and `overkill`, and `amount` 0 (the damage is not
       * known yet). The instruction then takes this event over and gives it its target, amount and keywords, so the
       * resolved event reads as any other attack's. An attack no instruction took over attacked only the enemies the
       * ability's other damage instructions named (`attacked`, always present on it).
       */
      readonly begun?: true;
      /**
       * On an "(attack)" ability's attack once it has finished: every enemy it attacked, in order, each once (RRG 1.8
       * "Attack (Player Ability Type)", p. 10: "When an attack targets multiple enemies, the attacking character is
       * considered to have attacked each of those enemies"; owner ruling Q50). These are the enemies an instruction of
       * the ability targeted, never an enemy that only lost hit points to it (an overkill spill). The event's targets
       * (`eventSubjects`, so `targetIs`, `eventTarget`) are these when present. Absent when it is exactly
       * `[targetInstanceId]`, so a one-target attack reads as it always has; always present on a `labeled` attack.
       */
      readonly attacked?: readonly InstanceId[];
      /**
       * A condition derived from this attack for one character its overkill damaged other than the attacked one (the
       * identity of a defeated ally's controller, the villain beyond a defeated minion): `targetInstanceId` is that
       * character and `results` its damage alone. It shares the attack's response window (`overkillSpillConditions`,
       * `resolve/event.ts`) and is heard only by "attacks and damages" (`requireResults` `damage`/`damaged`): FFG ruling
       * January 11, 2026 (2), "if Jigsaw attacks with overkill and damages both an ally and an identity, his Forced
       * Response triggers twice"; RRG 1.8 "Overkill" (p. 31): the spill "is considered damage from an attack, but does
       * not constitute an attack against that character".
       */
      readonly overkillSpill?: true;
    }
  | {
      readonly kind: "thwart";
      readonly thwarterInstanceId: InstanceId;
      readonly schemeInstanceId: InstanceId;
      readonly playerId: PlayerId;
      /**
       * Threat this thwart removes: a "(thwart)" ability's (or a divided basic thwart's share) from the start; absent
       * or null on a basic thwart until it resolves (it removes the thwarter's THW, `select.ts` `thwartAmount`). Once
       * resolved, the threat actually removed, which is what its response window sees.
       */
      readonly amount?: number | null;
      readonly basic?: boolean;
      /** A basic thwart made with ATK instead of THW (the Assault keyword, or "may use their ATK"; §3.11). */
      readonly useAtk?: boolean;
      /**
       * Every scheme of the one divided basic thwart this share belongs to, this share's own included (RRG 1.8
       * "Assault", p. 8, and docs/phase7-wave7.md §4.1 Q3: a divided basic thwart is one basic thwart). The character
       * is thwarting each of them for as long as any share is resolving, which is what `thwartInProgress` reads.
       */
      readonly dividedAmong?: readonly InstanceId[];
      /** "…, ignoring any crisis icons in play": passed to the threat removal this thwart makes. */
      readonly ignoreCrisis?: boolean;
      /** "…, ignoring the patrol keyword": this thwart is not stopped by patrol (docs/phase7-wave4.md §3.32). */
      readonly ignorePatrol?: boolean;
      readonly sourceInstanceId?: InstanceId | null;
      /**
       * This is one instance of the threat a "(thwart)" ability removes by its controller's identity: the root effects
       * frame of that ability's resolution, which carries its `ThwartSession`. The ability is a single thwart (RRG 1.8
       * "Thwart", p. 44), so only its first instance opens an interrupt window and none opens a response window; the
       * ability's one resolved `thwart` event (without this field) follows its last effect. `resolve/thwart-session.ts`.
       */
      readonly abilityFrameId?: FrameId;
      /**
       * On the resolved event of a "(thwart)" ability that removed several instances of threat: each instance in order,
       * with the threat actually removed. `schemeInstanceId` is then the first instance's scheme, `amount` the total,
       * and the event's targets (`eventSubjects`) are all of these schemes. Absent for a single instance.
       */
      readonly instances?: readonly { readonly schemeInstanceId: InstanceId; readonly amount: number }[];
      /**
       * A thwart that removes no threat: "Interrupt (thwart): When the villain schemes, reduce the amount of threat
       * placed on the scheme by 1" (Emergency 01085; owner decision, 2026-10-03). As it applies, the scheme activation
       * `activationFrameId` places `amount` less threat (its `threatBonus`); `schemeInstanceId` is the scheme that
       * activation places its threat on, and `amount` (the thwart's) is 0. See `EffectSpec modifyAttack.threatBonus`.
       */
      readonly reducesThreatPlaced?: { readonly activationFrameId: FrameId; readonly amount: number };
    }
  /** A defender was declared (basic defense) or a "(defense)" ability made the identity the defender. */
  | {
      readonly kind: "defended";
      readonly defenderInstanceId: InstanceId;
      /**
       * The attacking character, the event's source: an enemy, except for a friendly character's attack on its own
       * player (Old Rivals, `resolve/friendly-attack.ts`), whose attacker is no enemy (ruling Oct 26, 2023 (102)). A
       * pattern for a defense "against an enemy attack" asks for an enemy source (`sourceIs`).
       */
      readonly enemyInstanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly basic: boolean;
    }
  | {
      readonly kind: "enemyAttack";
      readonly enemyInstanceId: InstanceId;
      /**
       * The player the attack was initiated against: the "you" of "**When** [enemy] attacks you" (`PlayerRef
       * attackedPlayer` with `initiated`). A declared defender never changes it.
       */
      readonly attackedPlayerId: PlayerId;
      /**
       * The attack's target player now: the attacked player until another player's hero or ally defends, or another
       * player's "(defense)" ability makes their identity the defender, and that player from then on. The "you" of
       * "**After** [enemy] attacks you" (RRG 1.8 "Defend, Defense", pp. 15-16; `EventPattern.usesAttackedPlayer`), and
       * of a constant or boost ability while the attack resolves (p. 16; `PlayerRef attackedPlayer`).
       */
      readonly targetPlayerId: PlayerId;
      readonly targetInstanceId: InstanceId;
      /** The same attack resolved against another player (Whirlwind): the attacker's "when it attacks" abilities don't re-trigger. */
      readonly additionalResolution?: boolean;
      /** "That attack does not get a boost card" (Escaped Convict, I See You): step 1 deals nothing. */
      readonly noBoost?: boolean;
      /** `EffectSpec enemyActivation.boostCards`: given as this activation's boost cards at its step 1. */
      readonly appliedBoostCards?: readonly InstanceId[];
      /** `EffectSpec enemyAttack.statBonusTiming`: the `atkBonus` read once this attack's interrupts have resolved. */
      readonly deferredBonus?: DeferredActivationBonus;
      /** As on `attack`: a condition derived for a character this attack's overkill damaged. */
      readonly overkillSpill?: true;
    }
  /**
   * An enemy attack has reached its damage step (RRG 1.8 "Attack (Enemy Activation)", pp. 8-9: step 2 has declared
   * the defender, step 3 has resolved the boost cards, a defending ally that left play has made the attack undefended
   * (step 5), and step 4's damage is not yet dealt). An interrupt: "When an enemy resolves an undefended attack against
   * you, deal that damage to [this ally]" (`on.enemyAttacks(…, { atDamage: true, undefended: true })`). RRG 1.8
   * "Interrupt" (p. 25) resolves it before the damage, so ahead of the attack's `dealDamage` and of the tough status
   * card that damage would discard (RRG 1.8 "Damage", p. 14; owner decision 2026-10-16: attack-triggered interrupts
   * are scripted on the attack, not on its damage, so a tough card does not pre-empt them). An interrupt's
   * `modifyAttack` (`damageTo`, `atkBonus`, …) changes the damage this step then deals.
   *
   * `undefended` is 1 when nobody defends the attack now (the attack's `undefended` result), else 0, so a pattern
   * narrows by it with `eventAtLeast` / `eventAtMost`. `targetPlayerId` ("you") and `targetInstanceId` are the attack's
   * target as the damage step reads them: the defending player and the defender, or the attacked player's identity
   * when undefended. Pushed only when an ability could react (`heard`), so other games resolve as before.
   */
  | {
      readonly kind: "enemyAttackDamageStep";
      readonly enemyInstanceId: InstanceId;
      readonly attackedPlayerId: PlayerId;
      readonly targetPlayerId: PlayerId;
      readonly targetInstanceId: InstanceId;
      readonly defenderInstanceId: InstanceId | null;
      readonly undefended: 0 | 1;
    }
  | {
      readonly kind: "enemyScheme";
      readonly enemyInstanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly noBoost?: boolean;
      /** `EffectSpec enemyActivation.boostCards`: given as this activation's boost cards at its step 1. */
      readonly appliedBoostCards?: readonly InstanceId[];
      /**
       * A Boost ability started this scheme during an enemy attack, or during a scheme that was itself so started: it
       * follows that attack (RRG 1.8 "Activation", p. 6), and a boost card's "after this attack" still has one to answer
       * (ruling 191, May 16, 2024; `Predicate currentSchemeStartedByAttackBoost`).
       */
      readonly startedByAttackBoost?: true;
      /** `EffectSpec enemyScheme.divert` (docs/phase7-wave9.md §3.9), read at this activation's place-threat step. */
      readonly divert?: SchemeThreatDivert;
      /** `EffectSpec enemyScheme.wouldPlaceThreat`, resolved at this activation's place-threat step. */
      readonly wouldPlaceThreat?: SchemeWouldPlaceThreat;
      /** `EffectSpec enemyScheme.statBonusTiming`: the `schBonus` read once this scheme's interrupts have resolved. */
      readonly deferredBonus?: DeferredActivationBonus;
    }
  /**
   * An enemy was given a facedown boost card (docs/phase7-wave9.md §3.44): "Hero Response (defense): After an
   * attacking enemy is given a facedown boost card, look at that card and the top card of the encounter deck. You may
   * swap those cards" (Up, Up, and Away, `falcon` 53005). An announcement: the card is on the enemy, facedown, and
   * nothing has been turned up (RRG 1.8 "Attack (Enemy Activation)" step 1, p. 8, "Scheme (Enemy Activation)" step 1,
   * "Boost, Boost Icon", p. 11). One event, with a response window of its own, for each boost card: the activation's
   * own card, each additional one, and a card a card ability gives ("give the villain a facedown boost card"). Only
   * recorded when an ability in the registry listens (`recordBoostGiven`), and announced between frames
   * (`announceBoostCardsGiven`).
   *
   * `enemyInstanceId` is the event's source and `boostInstanceId` its target ("that card"), whose face no player may
   * read: a pattern must not narrow by it. `activation`: the activation of that enemy in progress as it was given the
   * card ("an attacking enemy" is `activation: "attack"`), null when it is not activating (the card waits facedown,
   * p. 11). `playerId`: the player that activation is against ("you"), null with no activation.
   *
   * During its own activation an enemy is given its boost cards one at a time in a game that listens, each window
   * resolved before the next card is taken off the deck, so the card a response swapped onto the top of the deck is
   * the next boost card given.
   */
  | {
      readonly kind: "boostCardGiven";
      readonly enemyInstanceId: InstanceId;
      readonly boostInstanceId: InstanceId;
      readonly activation: "attack" | "scheme" | null;
      readonly playerId: PlayerId | null;
    }
  /**
   * A facedown boost card is about to be given to a card: "Interrupt: When an enemy would be given a facedown boost
   * card, remove 1[per_hero] support counters from here instead." (Public Support 60163b, `fne`;
   * docs/phase7-wave11-scenarios.md E23). RRG 1.8 "Boost, Boost Icon" (p. 11); "'Would'" (p. 48); "Replacement
   * Effect" (p. 37): a replaced give "is no longer considered imminent", so no card is given and no `boostCardGiven`
   * follows it.
   *
   * One event per card, before it is given: `enemyInstanceId` is the card to hold it (the event's source, as for
   * `boostCardGiven`), `activation` / `playerId` the activation of that enemy in progress and the player it is
   * against (null when it is not activating). `outsideActivation`: a card ability gives it (`EffectSpec
   * giveBoostCard`), not the activation (its step 1, or an additional boost card an effect adds to it). `named`: a
   * chosen card (`giveBoostCard.card`), the event's target, not yet moved; absent, the card is whatever is on top of
   * the encounter deck when the event applies.
   *
   * Interrupt only: the give is this event's apply step (`applyBoostCardBeingGiven`), which gives as before, so
   * `boostCardGiven` still follows a give that was not replaced. Cancelled or replaced (`cancelTriggeringEvent`,
   * `replaceTriggeringEvent`), nothing is given: the deck's top card stays on top and a named card stays where it was.
   * An activation's own card still counts as one of its boost cards for the give step, so "1 additional boost card"
   * is not given in its place.
   * A replaced give does not leave the giving effect's text before a "then" unresolved, as a replaced named deal
   * (`encounterCardBeingDealt`) does: no printed card yet gives a boost card before a "then" (engine reading,
   * authority step 5).
   *
   * Pushed only when an ability could react (`boostAwaitingInterrupt`, `heard`); otherwise the card is given at once,
   * with the log, state and replay of a game that has no such ability. **Not** heard (engine reading, authority step
   * 5): a boost card given as a cost (`AbilityCost.giveBoostCards`; all costs are paid at once, RRG 1.8 "Cost", p. 13),
   * a defeated card given to the enemy leader as its own boost card (`defeatFromPlay`), and the boost card of a
   * villainous character's basic power.
   */
  | {
      readonly kind: "boostCardBeingGiven";
      readonly enemyInstanceId: InstanceId;
      readonly activation: "attack" | "scheme" | null;
      readonly playerId: PlayerId | null;
      readonly outsideActivation?: true;
      readonly named?: { readonly instanceId: InstanceId };
      /** Held for the friendly holder's next basic power (`EffectSpec giveBoostCard.forBasicPower`). */
      readonly forBasicPower?: true;
    }
  /**
   * A facedown boost card is about to be turned faceup during an enemy's activation: "When a boost card … would be
   * turned faceup" (Defiance 26018). Interrupt only, and the card is still facedown while its window is open: FFG ruling
   * (Alex Werner, RRG 1.0-1.4 rulings, "Is there any meaningful difference between 'is' and 'would be' for interrupts?")
   * says Defiance discards the card without turning it faceup, while Preemptive Strike's "is turned face up" sees it.
   * Not announced for a villainous ally's or hero's own boost card (Defiance's "on an enemy", §S3.7).
   */
  | {
      readonly kind: "boostCardTurningFaceup";
      readonly enemyInstanceId: InstanceId;
      readonly boostInstanceId: InstanceId;
      readonly activation: "attack" | "scheme";
      /** "You": the player the activation is against. */
      readonly playerId: PlayerId;
      /** An attack's target character (the defender, once declared), as on `boostCardTurnedFaceup`. */
      readonly targetInstanceId?: InstanceId;
    }
  /**
   * A boost card was turned faceup during an activation (RRG 1.8 "Boost", p. 11), before its "Boost" ability resolves
   * and its icons are added: "When a boost card is turned faceup" (Attacrobatics, an interrupt) and "After a boost card is
   * turned faceup" (Target Acquired, a response). `boostIcons` is what it would add now, 0 once cancelled.
   */
  | {
      readonly kind: "boostCardTurnedFaceup";
      /** The card holding it: an enemy, or a villainous ally or hero using a basic power (§S3.7). */
      readonly enemyInstanceId: InstanceId;
      readonly boostInstanceId: InstanceId;
      /**
       * The activation, or for a villainous character's own card (`resolve/villainous.ts`) "attack" for its basic
       * attack or a hero's basic defense (it is during an attack) and null for a thwart or a recovery.
       */
      readonly activation: "attack" | "scheme" | null;
      readonly boostIcons: number;
      /** "You": the player the activation is against, or for a villainous character's own card its controller. */
      readonly playerId: PlayerId;
      /**
       * An attack's target character as the card is turned faceup (the defender, once declared): "an enemy attacking
       * **you**" names the identity (`EventPattern.youAreIdentity`). Absent on a scheme's boost card.
       */
      readonly targetInstanceId?: InstanceId;
    }
  /**
   * An enemy attacks another enemy ("That minion attacks another enemy of your choice", Moondragon; `EffectSpec
   * enemyAttacksEnemy`, docs/phase7-wave3.md §3.23). An attack but not an activation (§4 Q12, the user's decision,
   * 2026-09-23), so it is deliberately not an `enemyAttack`: no boost card, no defense, and no "when this enemy
   * attacks/activates" ability hears it. Its interrupt window comes before the damage; its apply step deals the
   * attacker's ATK to the target as attack damage and names the target in a `characterAttacked` event (retaliate).
   * No player is a subject: nobody is attacked, and the player whose ability caused it is not attacking.
   */
  | {
      readonly kind: "enemyAttacksEnemy";
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      /** The card whose ability made the attack (Moondragon), for the log. */
      readonly sourceInstanceId: InstanceId | null;
      /**
       * The attacker is dealt and resolves a boost card for this attack, this player resolving it (Headpool's
       * controller; FFG ruling January 26, 2026 (4); owner decision 2026-10-16, audit finding 14). Absent: no boost.
       */
      readonly boostPlayerId?: PlayerId;
    }
  /**
   * "After [character] is attacked", named after the attack's damage resolves so
   * the target is the character that was actually hit (the defender, if one was
   * declared). Retaliate X hangs off this; so does any card ability worded the
   * same way.
   */
  | {
      readonly kind: "characterAttacked";
      readonly attackerInstanceId: InstanceId;
      readonly targetInstanceId: InstanceId;
      readonly playerId: PlayerId | null;
      /**
       * The attack had ranged (printed on the attacker, or granted to this attack alone), so it "ignores the retaliate
       * keyword" (RRG 1.8 "Ranged", p. 35). Stamped when the attack pushes this event, alongside `dealDamage.piercing`.
       */
      readonly ranged?: boolean;
      /**
       * The player the target was engaged with as the attack was made, before its damage was dealt (absent: engaged
       * with no one). By the response window an attack may have defeated the minion, and a card out of play is engaged
       * with no one, so a pattern's `engagedWithPlayer` / `engagedWith` clauses read this for a target that has left
       * play (`EffectContext.lastKnown`, `resolve/triggers.ts`); a target still in play is read live. "After a
       * character in this play area is attacked" (Battle in the Bodega 60134b) still hears an attack that defeated the
       * minion engaged with that player (owner Q208 open, built A; a response reads the game as its triggering
       * condition happened, RRG 1.8 "Response", p. 38).
       */
      readonly targetEngagedWith?: PlayerId;
    }
  | { readonly kind: "cardEntersPlay"; readonly instanceId: InstanceId; readonly playerId: PlayerId | null }
  /**
   * `payment`: what was paid to play the card, stamped as the play is announced (the play frame's `paid.*` and
   * `overpaid.*` vars and a chosen `x`: `playPaymentVars`), so an "after you play" ability reads the payment of "that
   * event" from the event it answers, whatever has left the stack since ("remove 1 threat … for each different
   * resource type used to pay for that event", Jubilee's Coat 47004; docs/phase7-wave8.md §3.62). Absent for a play
   * that recorded no payment.
   */
  | {
      readonly kind: "cardPlayed";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      /**
       * Where the card was played from, and `countsAsFrom: "hand"` when the game counts it as played from the hand
       * from elsewhere ("as if it were in your hand"; RRG 1.8 FAQ "Magik (#30A)", p. 64). Read by
       * `EventPattern.playedFromHand`. Absent on an event built by hand: from the hand.
       */
      readonly from?: PlayedFrom;
      readonly countsAsFrom?: "hand";
      readonly payment?: Vars;
      /**
       * The cards that paid for the play (`PAID_CARDS_SLOT`, docs/phase7-wave9.md §3.46 (b)), which an answering
       * ability reads as slot `paid.cards` (`carriedByEvent`). Absent when no card paid.
       */
      readonly paidCards?: readonly InstanceId[];
      /** The cards in play whose resource ability paid for the play (`PAID_IN_PLAY_CARDS_SLOT`); absent when none did. */
      readonly paidInPlayCards?: readonly InstanceId[];
      /**
       * The card whose ability or permission played this one, as the play recorded it (`PLAYED_VIA_SLOT`): the
       * `playFromHand.via` card (Wolverine's Claws; docs/phase7-wave6.md §3.42) or the hand card discarded to play it
       * as if it were in the hand (Photographic Reflexes; docs/phase7-wave11.md §3.9). Read by `EventPattern.playedVia`
       * and `notPlayedVia`. Absent for every other play.
       */
      readonly via?: InstanceId;
    }
  /**
   * A card has been paid for and is about to resolve: "When you play an [Attack] event" (Embiggen!, Shrink). An
   * interrupt here happens before the card's own abilities resolve, which is what lets a modifier apply to every
   * instance of damage the event deals. `cardPlayed` stays where it is — announced after the card has resolved — so
   * "after you play" responses are unaffected. Only put on the stack when an ability could react (`heard`).
   */
  | {
      readonly kind: "cardBeingPlayed";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      /** As `cardPlayed.from` / `countsAsFrom`. */
      readonly from?: PlayedFrom;
      readonly countsAsFrom?: "hand";
      /** The cards that paid for the play, as `cardPlayed.paidCards` has them; absent when no card paid. */
      readonly paidCards?: readonly InstanceId[];
      /** As `cardPlayed.paidInPlayCards`. */
      readonly paidInPlayCards?: readonly InstanceId[];
    }
  | {
      readonly kind: "cardRevealed";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      /**
       * "After another card is revealed that gives 1 or more heroes the Unregistered trait" (Hunting Rebel Heroes, `cw`
       * 56097b; docs/phase7-wave10.md §3.16): for each trait a constant ability of the revealed card grants
       * (`TraitGrantSpec.trait`), the cards in play that grant reaches, read once every step of the reveal has
       * completed and the card is in play (`traitGrantReach`). Whether a card already had the trait is not asked: the
       * text "gives" it to every card it names (owner decision, docs/phase7-wave10.md §4.1 question 12 = A,
       * provisional). A trait whose grant reaches no card is left out. Read by `EventPattern.grantsTrait` and
       * `TargetRef grantedTo`. Absent on a reveal that grants nothing, and in a game where no ability asks.
       */
      readonly grantedTo?: Readonly<Record<string, readonly InstanceId[]>>;
      /**
       * `"encounterDeck"`: the reveal began at an encounter deck, a facedown encounter card dealt from one included
       * (`Frame<"reveal">.source`; docs/phase7-wave6.md §3.64, §4 Q35). "After a player reveals a [Tracksuit] minion
       * from the encounter deck" (Tracksuit Mafia, `fne` 60204; docs/phase7-wave11-scenarios.md §S3.10) reads it with
       * `EventPattern.eventIs { from: "encounterDeck" }`, so a minion revealed from under that scheme, from a set-aside
       * area, a scenario deck or a discard pile is not heard. Absent on every other reveal.
       */
      readonly from?: "encounterDeck";
    }
  /**
   * A revealed treachery (or a revealed event) has **resolved**: "After you resolve a treachery, … attach that treachery
   * facedown here" (Spider-Man Noir, `spdr` 31015). RRG 1.8 "Resolve" (p. 37): "A treachery card is resolved when it is
   * revealed and one or more of its abilities resolve"; treacheries and events are the only card types that are
   * resolved, so no other type announces it. Keyword abilities count (surge and incite are When Revealed abilities,
   * RRG 1.8 "Reveal" step 3, p. 38; "Surge", p. 42), and a card whose effects were all cancelled has not resolved
   * (RRG 1.8 "Cancel", p. 11) — FAQ "Spider-Man Noir (#15)" (RRG 1.8 p. 63): "some part of the treachery card must be
   * resolved … If no part of the treachery card resolves, he cannot attach it."
   *
   * Announced with `cardRevealed`, after reveal step 4 (the discard), so `to` is where the card went — the encounter
   * discard pile, or wherever its own When Revealed moved it — and a response can take it from there. Before any surge
   * card is revealed ("Complete the process of resolving the original card, as well as any response abilities … before
   * revealing the additional card", RRG 1.8 "Surge", p. 42). Response window only; pushed only when an ability listens.
   */
  | {
      readonly kind: "encounterCardResolved";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly to: ZoneId["kind"] | null;
    }
  /**
   * Cards were spent from a player's hand to generate resources for one payment (docs/phase7-wave2.md §12): "Hero
   * Response: After you spend this card, …" (Pym Particles 12006 and seven more), "Interrupt: When you spend this card
   * to play an ally, …". One event per payment, listing every card that payment spent, so the responses of several
   * spent cards share one window and their controller orders them (RRG 1.8 "Response", p. 38: responses to triggering
   * conditions one effect causes "can be resolved in any order").
   *
   * **When.** Pushed once the costs are paid (step 5 of RRG 1.8 "Initiating Abilities", p. 24) and on top of the card
   * or ability being paid for, so both windows resolve before that card commences being played (step 6). RRG 1.8
   * "Cost Arrow Icon" (p. 14): "Responses to the text preceding the cost arrow icon resolve before the text following
   * the icon resolves"; ruling, Feb 28, 2026 (1): "Any abilities triggered by paying a cost resolve immediately before
   * the effect following the arrow resolves." Pushed only when an ability could react (`heard`).
   *
   * **Where the ability is.** The spent cards are in the discard pile by now, which the trigger scan does not read. RRG
   * 1.8 "Resource Card" (p. 37): "Some resource cards have card text that is active while using the card to generate
   * resources", and a spent resource "is also considered to be spent by that player's identity" — so while this event
   * resolves, each spent card's own abilities on this event are live, controlled by the spender (`resolve/triggers.ts`).
   *
   * - `cardInstanceIds`: the cards discarded from hand, in payment order. A "Resource:" ability of a card in play is not
   *   a card being spent, so it is not listed.
   * - `playerId`: whose hand they came from ("you"). `forPlayerId`: the player whose cost they paid — "After you spend
   *   this card **for a player**, heal 1 damage from that player's identity" (Everyday Hero 28019). They differ when
   *   another player helps pay for an alliance card (RRG 1.8 "Alliance", p. 6; docs/phase7-wave4.md §3.17): one event
   *   per spender, each naming the paying player as `forPlayerId`.
   * - `payingForInstanceId` / `purpose`: what the payment was for — the card being played (`playCard`), the card whose
   *   ability's cost it paid (`ability`), or neither (`effect`: "spend X resources" inside an effect). The played card
   *   is the event's *target*, so "When you spend this card to play a THWART event" is a `targetIs` query; an
   *   ability's source is deliberately not a target, so a query for "an ally" cannot match an ally's own ability cost.
   */
  | {
      readonly kind: "resourcesSpent";
      readonly cardInstanceIds: readonly InstanceId[];
      readonly playerId: PlayerId;
      readonly forPlayerId: PlayerId;
      readonly payingForInstanceId: InstanceId | null;
      readonly purpose: "playCard" | "ability" | "effect";
    }
  /**
   * A player generated resources to pay a cost (docs/phase7-wave5.md §3.25): "After the engaged player generates any
   * number of resources, deal an equal amount of damage to that player's hero" (M.O.R.B.I.U.S., `spdr` 31027 errata,
   * RRG 1.8 p. 68). Response only (an announcement), pushed with `resourcesSpent` once per payment for each player who
   * generated at least 1 resource in it, when an ability listens.
   *
   * - `amount`: every resource that player generated in the payment, overpaid ones included (RRG 1.8 "Cost", p. 13:
   *   resources are generated by discarding cards from hand or using "Resource" abilities; the excess is generated and
   *   then lost) — hand cards as they counted for that card (doubled, Haywire'd), and each resource ability use. A
   *   counter spent as if it were a resource (`spentAsIfResource`, docs/phase7-wave5.md §4.1 Q5) pays but is not
   *   generated, so it adds nothing, and a payment of only those raises no event.
   * - `playerId` ("that player") is the generating player; `forPlayerId`, `payingForInstanceId` and `purpose` are as
   *   on `resourcesSpent`. The card paid for is the event's target when `purpose` is `playCard`.
   */
  | {
      readonly kind: "resourcesGenerated";
      readonly playerId: PlayerId;
      readonly amount: number;
      readonly forPlayerId: PlayerId;
      readonly payingForInstanceId: InstanceId | null;
      readonly purpose: "playCard" | "ability" | "effect";
    }
  /**
   * An ally or minion at 0 hit points is being defeated. Interruptible ("when
   * attached minion would be defeated … instead", "when attached minion is
   * defeated"); the card leaves play when it applies. `overkill` carries excess
   * damage from an overkill attack, dealt only if the defeat happens.
   */
  | {
      readonly kind: "characterDefeated";
      readonly instanceId: InstanceId;
      /**
       * Defeated by an effect that says "defeat" (`EffectSpec defeat`; Nova Prime), not by reaching zero remaining hit
       * points, so applying it does not re-check the dial (docs/phase7-wave3.md §3.9).
       */
      readonly byEffect?: true;
      /**
       * The defeating effect ignores the defeated card's own "When Defeated" abilities (`EffectSpec defeat`
       * `ignoreWhenDefeated`; RRG 1.8 "Ignore", p. 23): none of them resolves as the defeat applies. Every other part of
       * the defeat, and every other card's ability that answers it, is unchanged.
       */
      readonly ignoreWhenDefeated?: true;
      /**
       * Set by the defeat sweep on villains that reached zero together: whether each could be defeated ("cannot be
       * defeated while X has any hit points remaining") was read once for all of them, before any applied, so applying
       * one does not re-read it after another has already advanced to a fresh stage (docs/phase7-wave4.md §3.3).
       */
      readonly protectionChecked?: true;
      /**
       * The defeating damage was attack damage (`dealDamage.fromAttack`: an attack's damage, or its overkill spill), or
       * the defeat was an "(attack)" ability's own instruction (`attack-ability.ts`, "A defeat instruction"), so
       * "When an ally is defeated by an enemy attack" (Regroup, `drax` 19032) is `fromAttack: true` with `sourceIs` an
       * enemy (docs/phase7-wave3.md §3.45). Absent for any other defeat.
       */
      readonly fromAttack?: true;
      /**
       * "Return it to its owner's hand instead of discarding it" (Regroup): where the defeated card goes instead of its
       * discard pile, set by an interrupt's `EffectSpec setDefeatDestination` (docs/phase7-wave3.md §3.45). It is still
       * defeated — When Defeated, Victory X and "after … is defeated" all still apply; only the discard is replaced.
       * `{ boostCardOf }`: onto that card as a facedown boost card (docs/phase7-wave10.md §3.10).
       */
      readonly destination?: DefeatPlacement;
      readonly parentFrameId?: FrameId | null;
      /**
       * The damage event that dealt the defeating damage, told "defeated" as well as its parent: "If that character is
       * defeated this way" after a card's own `dealDamage` (Out for Blood; docs/phase7-wave4.md §3.54), which has no
       * attack to be the parent.
       */
      readonly reportFrameId?: FrameId | null;
      /** The attack whose overkill spill dealt the defeating damage, told this character's defeat (`spillDefeatedKey`). */
      readonly spilledFromFrameId?: FrameId | null;
      readonly overkill?: {
        readonly amount: number;
        readonly toInstanceId: InstanceId;
        readonly sourceInstanceId: InstanceId | null;
        /**
         * The attack's card and its ranged keyword, carried onto the spill, which is "damage from an attack" (RRG 1.8
         * "Overkill", p. 31), so a rule reading the attack sees the same one (docs/phase7-wave7.md §3.30).
         */
        readonly viaInstanceId?: InstanceId | null;
        readonly ranged?: true;
        /** The defeating damage's `usedStat`: overkill damage of an attack that used ATK used it too (§3.17 of wave 10). */
        readonly usedStat?: "atk";
      };
      /**
       * The player whose card dealt the defeating damage ("after *you* defeat a
       * minion"), when the defeat came from a damage event with a player-controlled
       * source. It is the event's player subject, so `playerIs: "controller"` matches it.
       */
      readonly defeatedByPlayerId?: PlayerId | null;
      /**
       * **What** dealt the defeating damage, where `defeatedByPlayerId` is **who**: the card that was the damage's
       * source (the attacking character, or the card whose effect dealt it). It is the event's source subject, so
       * `sourceIs` matches it — which is how "After Wasp (or an event you play) defeats a minion" (Small but Mighty,
       * 13001a) says what "you defeat" cannot: an ally's attack has the same defeating *player* and a different
       * defeating *card*. Null when nothing player- or card-driven defeated it.
       */
      readonly sourceInstanceId?: InstanceId | null;
      /**
       * For a defeat by an effect (`byEffect`) that an "(attack)" ability made as its attack (`attack-ability.ts`, "A
       * defeat instruction"): the card whose ability says "defeat", where `sourceInstanceId` is then the attacking
       * identity, as `dealDamage.viaInstanceId` is to its source. The rules that read the defeating card (Permanent,
       * "card abilities cannot remove") read this one. Absent for every other defeat.
       */
      readonly viaInstanceId?: InstanceId | null;
      /**
       * Excess damage (RRG 1.8 "Excess Damage", p. 19): how far the damage that defeated this character went beyond its
       * remaining hit points, the value overkill would spill ("If a card ability counts excess damage dealt, that ability
       * counts the same value of excess damage that is calculated when resolving the overkill keyword", RRG 1.8
       * "Overkill", p. 31; `excessDamageOf`). From any damage (an attack, an event or ability, an indirect share, an
       * overkill spill). Absent (never 0) when there was none: exactly lethal damage, a defeat by an effect that is not
       * damage ("defeat a minion"), a sweep with no damage behind it. Prevented, reduced-away and tough-absorbed damage
       * is never taken and so never excess. Read by `ValueSpec defeatExcessDamage` (docs/phase7-wave5.md §4.1 Q68).
       */
      readonly excessDamage?: number;
      /**
       * The defeating damage was an ally's consequential damage (`dealDamage.consequential`, RRG 1.8 "Consequential
       * Damage", p. 13), from its attack or its thwart alike: "if she was defeated by taking excess consequential damage"
       * (SP//dr, `spiderham` 30021) is this with `excessDamage`, through `ValueSpec defeatExcessDamage`'s
       * `consequential` option. Absent for any other defeat.
       */
      readonly consequential?: true;
      /**
       * The cards attached to the character when its defeat was initiated ("is defeated", before any interrupt), set as
       * the event goes on the stack (`eventFrame`). By its response window the character has left play and a card
       * like Death-Glow has set itself aside, so "After the enemy with Death-Glow is defeated" (Flight of the
       * Valkyrior, 25008) reads this, through `EventPattern.targetHadAttachment` (docs/phase7-wave4.md §3.22).
       * Absent when nothing was attached.
       */
      readonly attachedInstanceIds?: readonly InstanceId[];
      /**
       * For a villain's defeat, the printed number of the stage that was defeated (`VillainStage.stageNumber`), read as
       * the defeat is initiated. By the response window the villain shows its next stage, so "after [villain] (II) is
       * defeated" reads this, through `EventPattern.eventAtLeast` / `eventAtMost` (docs/phase7-wave7.md §3.34). Absent
       * for any other character.
       */
      readonly villainStageNumber?: number;
      /**
       * What the character was when its defeat was initiated, set as the event goes on the stack (`eventFrame`): "After
       * a Controlled minion is defeated" answers a player card that was in play facedown as a Controlled minion and
       * is itself again in its owner's discard pile (docs/phase7-wave9.md §3.32). Read by a pattern's `targetIs`
       * (`DefeatedSnapshot`). Absent on an event stamped before the field existed, which reads the live card.
       */
      readonly asDefeated?: DefeatedSnapshot;
    }
  /**
   * An encounter card has been flipped faceup and is about to resolve (RRG "Reveal"): the point to cancel it.
   *
   * `from`: as `cardRevealed.from`, `"encounterDeck"` only for a reveal that began at an encounter deck or at a
   * facedown encounter card dealt from one (`Frame<"reveal">.source`). "When a card is revealed from the encounter
   * deck" (Black Widow 01075, Enhanced Spider-Sense 01004; `on.encounterCardRevealedFromEncounterDeck`) reads it, so a
   * minion revealed from under Tracksuit Mafia, a set-aside card or a scenario deck's card is not heard (ruling
   * September 14, 2026 - Ruling 1; docs/phase7-wave11-scenarios.md §S7 E22). Wording that says only "revealed" hears
   * every reveal.
   */
  | {
      readonly kind: "encounterCardRevealing";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly from?: "encounterDeck";
    }
  /**
   * An encounter card is about to be revealed and is still facedown: "When you would reveal an encounter card"
   * (Scarlet Spider 30020, Spider-Tingle 31020). RRG 1.8 "Interrupt" (p. 25): a "would" interrupt resolves before its
   * triggering condition initiates, and "Reveal" (p. 38) step 1 turns the card faceup, so the player answers without
   * seeing the card. Interrupt only; announced only when an ability could answer it. `from` as on
   * `encounterCardRevealing`.
   */
  | {
      readonly kind: "encounterCardBeingRevealed";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly from?: "encounterDeck";
    }
  /**
   * A side scheme reached no threat and is defeated (RRG 1.8 "Defeat", p. 15). `defeatedByPlayerId` is the player
   * whose thwart or card effect removed the last threat — "the player who defeated this scheme" (Crossbones' Assault
   * 04070), "the defeating player" (Mystique's Manipulations errata, RRG 1.8 p. 66). Null when no player did it.
   *
   * `sourceInstanceId` is the card that removed that last threat, the `characterDefeated` field of the same name: the
   * thwarting character for a thwart (basic or "(thwart)"-labeled — the character performs it, RRG 1.8 "Thwart",
   * p. 44), the card whose effect removed the threat otherwise.
   */
  | {
      readonly kind: "schemeDefeated";
      readonly instanceId: InstanceId;
      readonly defeatedByPlayerId?: PlayerId | null;
      readonly sourceInstanceId?: InstanceId | null;
      /**
       * How much more threat the defeating removal attempted to remove than the scheme had (its `removeThreat.amount`,
       * after every modifier, minus the threat there as it applied): 0 when it removed exactly the last threat. Absent
       * for a defeat no removal made (a scheme held at no threat whose protection ended, `checkSchemeProtectionEnded`).
       * Read by `Predicate exactlyDefeated` (docs/phase7-wave11.md §3.7).
       */
      readonly excessThreat?: number;
      /**
       * The defeating removal was a thwart's (a basic thwart, a `thwart` effect or a "(thwart)"-labeled ability's
       * removal; `thwartOfRemoval`): "After you thwart and exactly defeat a side scheme". Absent for a plain removal.
       */
      readonly byThwart?: true;
      /**
       * The thwart frame whose removal initiated this defeat (`byThwart`), which records its `defeated` result once the
       * defeat actually happens (`applySchemeDefeated`; `EffectSpec atEndOfThwart`, docs/phase7-wave11-hero-packs.md
       * H3.12). Absent for any other defeat.
       */
      readonly thwartFrameId?: FrameId;
      /**
       * What the scheme was as its defeat was initiated (`DefeatedSnapshot`), the `characterDefeated` field of the same
       * name. A side scheme whose When Defeated turns it over to another card (Secure the Landing Pad into the ally
       * Cosmo, `mts` 21180) is no side scheme by the response window, yet "After you thwart and exactly defeat a side
       * scheme" (Stealth Training 60028) answers it: a response reads the game as its triggering condition happened
       * (RRG 1.8 "Response", p. 38; issue #700). Absent on an event stamped before the field existed.
       */
      readonly asDefeated?: DefeatedSnapshot;
    }
  | { readonly kind: "villainStageAdvanced"; readonly stageIndex: number; readonly instanceId: InstanceId }
  /** `schemeInstanceId` is set only for a separate game area's own stage (docs/phase7-wave2.md §3.1). */
  | {
      readonly kind: "mainSchemeAdvanced";
      readonly stageIndex: number;
      readonly schemeInstanceId?: InstanceId;
      /** What advanced it (`MainSchemeState.advancedBy`, docs/phase7-wave7.md §3.12); absent only in an older save. */
      readonly advancedBy?: MainSchemeAdvancedBy;
    }
  /**
   * A main scheme stage was completed and did not end the game or advance: a separate game area's stage ("Forced
   * Response: After this stage is complete, …", Kang's stage 3 cards), or a stage whose next stage is a group of
   * alternatives that card text must choose among (docs/phase7-wave2.md §3.1, §3.4).
   */
  | { readonly kind: "mainSchemeCompleted"; readonly schemeInstanceId: InstanceId; readonly stageIndex: number }
  /**
   * A deck ran out of cards (docs/phase7-wave4.md §3.11): "After your deck runs out of cards" (Soul World, `mts` 21033) and
   * "After a player resets their deck" (Universal Church of Truth, 21068) are a player's deck, which resets the moment it
   * empties (RRG 1.8 "Player Deck", p. 33); "After the infinity stone deck runs out" (Thanos I–III, 21111–21113) is a
   * scenario deck. Announced between frames, and only when an ability listens.
   *
   * "After the encounter deck resets" (Wheel of Genres, `mojo` 39026a; docs/phase7-wave6.md §3.60) is an encounter
   * deck, `deckId` naming which (The Wrecking Crew has one per villain): it resets at the move that empties it (RRG 1.8
   * "Encounter Deck", p. 17), the acceleration token is placed, and this is announced after both.
   */
  | {
      readonly kind: "deckRanOut";
      readonly deck: "player" | "scenario" | "encounter";
      readonly playerId?: PlayerId;
      readonly name?: string;
      readonly deckId?: EncounterDeckId;
    }
  /**
   * Counters are removed from a card by an effect (docs/phase7-wave4.md §3.15): "When the last lock counter is removed from
   * here" (Holding Cell, `aos` 50105a, an interrupt), "After the last invocation counter is removed from Fireball"
   * (`mts` 21076–21079), "After the last power counter is removed from here" (Phoenix Force, `phoenix` 34002a).
   * `remaining` is what the card will hold after the removal (`eventAtMost: { remaining: 0 }` is "the last"). Pushed
   * only when an ability listens; its apply step removes them (so the uses keyword's discard follows).
   *
   * `paidAsCost`: removed by a counter cost (`AbilityCost.spendCounters`; "Remove 1 power counter from Phoenix Force →",
   * docs/phase7-wave6.md §3.85). A cost is paid at once (RRG 1.8 "Cost", p. 13), so the counters are already gone when
   * it is pushed: an announcement, response only, whose apply step removes nothing. Its responses resolve before the
   * paid-for ability's effects, as the cost's other announcements do (RRG 1.8 "Cost Arrow Icon", p. 14).
   */
  | {
      readonly kind: "countersRemoved";
      readonly instanceId: InstanceId;
      readonly counterType: string;
      readonly amount: number;
      readonly remaining: number;
      readonly paidAsCost?: true;
    }
  /**
   * Counters were placed on a card (docs/phase7-wave6.md §3.2): "After you place a magnet counter on this scheme"
   * (Asteroid M, Factory Online, The Rule of Magnus, `mut_gen` 32141b–32143b, errata RRG 1.8 p. 68), "After a power
   * counter is placed here" (Phoenix Force, `phoenix` 34002b). An announcement (response only), pushed by `EffectSpec
   * addCounters` once per target and by `moveCounters` once per type moved onto its target, and only when an ability
   * listens. One event per placement with `amount` the number placed (§4.1 Q8): six placed at once is one event, so
   * "if there are at least 3 … remove 3" checks once and leaves 3. `playerId` is the player resolving the placing
   * ability ("you"), null when none does. `counterType` is the type as stored on the card: an all-purpose counter has
   * already taken the card's type (ruling, Jan 26, 2026 (2)), which the placing card's script names.
   *
   * `paidAsCost`: placed by a counter cost (`AbilityCost.placeCounters`; "place 1 charge counter on Gambit →",
   * docs/phase7-wave6.md §3.53), already on the card when announced; `playerId` is then the paying player.
   */
  | {
      readonly kind: "countersPlaced";
      readonly targetInstanceId: InstanceId;
      readonly counterType: string;
      readonly amount: number;
      readonly playerId: PlayerId | null;
      readonly paidAsCost?: true;
      /**
       * The counters are still to be placed: "When a charm counter **would be placed** on the Enchantment card in your
       * play area, … place 1 threat here instead" (Prime Real Estate 1B, Sovereign Sorceress 2B, `tt` 55004b, 55005b;
       * docs/phase7-wave9.md §3.55; RRG 1.8 "'Would'", p. 48). Pushed in front of an `EffectSpec addCounters`
       * placement, one event per card with `amount` the number about to be placed there, and only when an interrupt
       * answers it (`placeCountersOrAnnounce`); the counters are not on the card yet. It has an interrupt window and
       * no response window: its apply step places the counters and then announces this event without `imminent`,
       * which is what "after … is placed" answers. An interrupt that cancels or replaces it (RRG 1.8 "Replacement
       * Effect", p. 37) leaves the counters unplaced: nothing is announced and the placing effect's `<bind>.amount`
       * does not count them. `eventAmount` is the number of counters, so "1 threat instead" for each is
       * `replaceTriggeringEvent` with `placeThreat(eventAmount, …)`.
       *
       * `countOn` names the frame variable the placing effect reads as "placed this way" (`addCounters.bind`), raised
       * by `amount` if the counters land.
       *
       * Not announced this way: counters moved from another card (`moveCounters`), a counter cost (`paidAsCost`:
       * every cost is paid at once, RRG 1.8 "Cost", p. 13) and a keyword's counters as its card enters play (Uses).
       */
      readonly imminent?: { readonly countOn?: { readonly frameId: FrameId; readonly name: string } };
    }
  /**
   * A status card was discarded from a card (docs/phase7-wave6.md §3.5): "After a tough status card is discarded from
   * Colossus" (Iron Will, Organic Steel, `mut_gen` 32004, 32006). An announcement (response only), one per status card,
   * from every path that discards one: a tough card used up by damage (RRG 1.8 "Tough", p. 44), piercing, a stun or
   * confuse spent, an effect, a status the card can no longer hold (stalwart). Several discarded by
   * one step (piercing on two tough cards) share one response window (§4.1 Q5), so a response with no limit answers
   * each and one that exhausts its card answers once. Pushed only when an ability listens; a status that was never
   * held (a `cannotHaveStatus` refusal) announces nothing.
   */
  | {
      readonly kind: "statusDiscarded";
      readonly instanceId: InstanceId;
      readonly status: StatusName;
      readonly cause: StatusDiscardCause;
    }
  /**
   * A status card was placed on a character (docs/phase7-wave7.md §3.27): "Forced Response: After a status card is
   * placed on Mister Sinister" (`next_evol` 40136–40138). The mirror of `statusDiscarded`: an announcement (response
   * only), one per status card that actually lands, from every path that gives one, since all of them go through
   * `giveStatus`: an effect or a cost, the toughness keyword (RRG 1.8 "Toughness", p. 45: "Forced Response: After this
   * character enters play, give it a tough status card"), a constant's refill (`RuleSpec keepsGivingStatus`). A give the
   * character cannot hold places nothing and announces nothing: it already has one (RRG 1.8 "Status Cards", p. 41: "A
   * character cannot have more than one status card of each type at a time"; steady and `statusLimit` raise that), or
   * it is stalwart or "cannot be stunned" (p. 40; "Stun, Stunned", p. 41: "stunned status cards cannot be placed on that
   * character"). The card is already on the character when announced. Those placed by one step (one effect stunning
   * two enemies, a steady character given two) share one response window, as `statusDiscarded`'s do (wave 6 §4.1 Q5).
   * Pushed only when an ability listens. No effect moves a status card from one character to another today; one that
   * did would take it off the first (`statusDiscarded` is not that: nothing is discarded) and has to put it on the
   * second through `giveStatus`, so it would be announced as a placement there, as counters moved onto a card are
   * (`countersPlaced`, wave 6 §3.2), and refused there by the same capacity rule.
   *
   * `sourceInstanceId` is the card whose ability, cost, keyword or constant placed it (the character itself for its
   * own toughness; null when no card did). `playerId` is the player whose ability placed it ("you"): the one using the
   * ability or paying the cost, as `removeThreat.playerId` reads it, so null for an encounter card's forced ability, a
   * keyword and a constant.
   */
  | {
      readonly kind: "statusPlaced";
      readonly instanceId: InstanceId;
      readonly status: StatusName;
      readonly sourceInstanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
    }
  /**
   * A status card is about to be given to a character (docs/phase7-wave9.md §3.33): "Forced Interrupt: When attached
   * enemy would gain a confused or stunned status card, discard this card instead" (Solid Sound Constructs, `aos`
   * 50144). The "would" twin of `statusPlaced`: interrupt only (RRG 1.8 "Interrupt", p. 25: a "would" interrupt
   * resolves "before its triggering condition initiates, when that condition becomes imminent"), one per status card, pushed by an effect
   * that gives one (`EffectSpec giveStatus`, a `divide` of status cards; `giveStatusOrAnnounce`) only when an ability
   * hears it, so a game with no such ability, or one whose ability does not match this give, keeps its log, its state
   * and its replay. The card is not on the character yet. A give the character has no room for is not imminent and
   * opens no window (RRG 1.8 "Status Cards", p. 41; stalwart, p. 40): the room is read when the give is announced and
   * again as its window would open, so the second of two stuns given to one character is not asked about once the
   * first has landed.
   *
   * Uncancelled, the card is given as the event applies, through `giveStatus` like any other: `statusPlaced` is
   * announced, and a vulnerable character is discarded (RRG 1.8 "Vulnerable", p. 48). Cancelled or replaced
   * (`cancelTriggeringEvent`, `replaceTriggeringEvent`; RRG 1.8 "Replacement Effect", p. 37), no card is given: the
   * character did not become stunned or confused, so vulnerable does not read it, nothing is announced as placed, and
   * the giving effect's `<bind>.amount` does not count it.
   *
   * `sourceInstanceId` and `playerId` are `statusPlaced`'s: the card whose effect gives it, and the player whose
   * ability it is ("you"), null for an encounter card's forced ability. `countOn` names the frame variable the giving
   * effect reads as "status cards given this way" (`EffectSpec giveStatus.bind`), raised by one if the card lands.
   *
   * Not announced: a status card given as a cost (`CostSpec giveStatus`; every cost is paid at once, RRG 1.8 "Cost",
   * p. 13), by the toughness keyword as a character enters play (p. 45), or by a constant's refill (`RuleSpec
   * keepsGivingStatus`): those keep placing their card at once.
   */
  | {
      readonly kind: "statusBeingGiven";
      readonly instanceId: InstanceId;
      readonly status: StatusName;
      readonly sourceInstanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      /** The card replaces another (`StatusGiver.replacing`): landed, it is not announced as `statusPlaced` (post-RRG 1.5 #181). */
      readonly replacing?: true;
      readonly countOn?: { readonly frameId: FrameId; readonly name: string };
      /**
       * The effects frame of the `giveStatus` that gives it: a card that is not given after all (no room left, or
       * replaced by an "instead" interrupt) marks that frame's pre-"then" text unresolved (`statusNotGiven`).
       */
      readonly givingFrameId?: FrameId;
    }
  /**
   * A character's hit points were reset (docs/phase7-wave6.md §3.67): "Forced Response: After MaGog's hit points are
   * reset" (Jolt of Adrenaline, Surge of Aggression, `mojo` 39005, 39006). An announcement (response only), pushed by
   * `EffectSpec setRemainingHitPoints` once per character it sets to its maximum hit points (no damage left), and only
   * when an ability listens. A dial set below the maximum is not a reset, and neither is a villain's next stage. The
   * exception is a set flagged `reset` ("reset his hit points to 10 instead", docs/phase7-wave9.md §3.5), announced at
   * whatever number it sets.
   */
  | { readonly kind: "hitPointsReset"; readonly instanceId: InstanceId }
  /**
   * An ability attached a card to a host (docs/phase7-wave8.md §3.61): "Forced Response: After you attach a [named]
   * upgrade to an enemy, take 1 damage." An announcement (response only), pushed by the one way an ability attaches a
   * card (`attachCard`: the `attach` effect, `findCard`'s `{ attachTo }`, an attach cost) once per card that landed on
   * a new host, already attached, and only when an ability listens. A card already on that host did not move and
   * announces nothing. `playerId`: the player resolving the ability or paying the cost ("you attach"), null for an
   * encounter card's ability with no player. Not announced for a card played or revealed onto the host its own
   * "attach to" names: that card enters play (`cardEntersPlay`), and RRG 1.8 "Attach To" (p. 8) keeps the two apart
   * ("the 'attach to' phrase on a card is not resolved if another ability causes that card to attach").
   */
  | {
      readonly kind: "cardAttached";
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
      readonly playerId: PlayerId | null;
      /**
       * The attach is still to come: "When a … attachment **would be attached** to the villain, attach it to [this
       * card] instead" (docs/phase7-wave9.md §3.49; RRG 1.8 "'Would'", p. 48). Such an event is interrupt only: the
       * card is where it was (an encounter deck, a discard pile, in front of the revealing player), the attach is the
       * event's apply step, and `EffectSpec replaceAttachHost` replaces it (RRG 1.8 "Replacement Effect", p. 37). It
       * is pushed only when an interrupt hears it (`resolve/imminent-attach.ts`), so a game with no such ability keeps
       * its log, its state and its replay. Nothing answers it in a response window: the attach it performs announces
       * what an attach always did (the card entering play, and this event without `imminent` for an ability's attach).
       *
       * `entry`: how the card is being attached. `"placement"`: by its own "attach to" text as it enters play (a
       * reveal's placement step, RRG 1.8 "Reveal", p. 38, or a card put into play); `"ability"`: by another ability's
       * `attach` effect ("attach this card to the villain" on a boost ability, a search that attaches).
       * `sourceInstanceId`: the card whose ability attaches it, null for a placement.
       */
      readonly imminent?: ImminentAttach;
    }
  /**
   * A card stopped being attached to a host, however it went (community pack `yondu-dh`, D'ast Whistlin': "After the
   * Yaka Arrow upgrade is attached to or removed from an enemy, deal 1 damage to that enemy"): moved to another host,
   * returned to a hand, discarded, or taken out of play with its host. An announcement (response only), recorded by the
   * one move every zone change makes (`relocateCard`, `pendingUnattached`) and announced between frames, only when an
   * ability listens. The attached card is the source, `hostInstanceId` (the host it left, which may have left play
   * itself) the target, so `eventTarget` is "that enemy". A move from one host to another is heard twice, this first and
   * then that move's `cardAttached`; RRG 1.8 "Attach To" (p. 8) makes the move one change, and the engine reads "removed
   * from" as having happened before "attached to" (an engine reading, no ruling). Not announced for a facedown card
   * coming off its host (out of play, RRG 1.8 p. 23). `to`: the kind of zone it went to. `playerId`: the card's
   * controller before the move (null for one no player controlled).
   */
  | {
      readonly kind: "cardUnattached";
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
      readonly playerId: PlayerId | null;
      readonly to: ZoneId["kind"];
    }
  /**
   * A character ignored a guard or patrol keyword, or a crisis icon, that would otherwise have stopped the attack or
   * thwart it just made (docs/phase7-wave6.md §3.8, §4.1 Q6): "After you ignore the guard or patrol keyword on a minion"
   * (Acute Control, `mut_gen` 32034), "After you ignore the crisis icon on a scheme" (Intangible Interference, 32035).
   * One per card ignored (`cardInstanceId`: the guard or patrol minion, or the card showing the crisis icon), recorded
   * as the attack or threat removal applies and announced (response only) once that attack or thwart has finished.
   * Waived by a `characterIgnores` rule or by the thwart's own "ignoring the patrol keyword / any crisis icons".
   * Nothing is recorded for an attack or thwart that was cancelled or whose threat removal was stopped anyway. Pushed
   * only when an ability listens; several from one attack or thwart share one response window.
   *
   * `"retaliate"` (docs/phase7-wave7.md §3.30): an attacker's `characterIgnores` waived the attacked character's
   * retaliate, which would otherwise have dealt it damage (both still in play once the attack resolved, retaliate
   * above 0, and the attack without ranged, which ignores retaliate by itself). `cardInstanceId` is the attacked
   * character; `playerId` is the attacker's controller, null for an enemy.
   */
  | {
      readonly kind: "keywordIgnored";
      readonly characterInstanceId: InstanceId;
      readonly playerId: PlayerId | null;
      readonly ignored: "guard" | "patrol" | "crisis" | "retaliate";
      readonly cardInstanceId: InstanceId;
    }
  /**
   * "After Loki is swapped with a set-aside Loki villain" (Loki's Cape, `mts` 21172): `EffectSpec swapVillain` exchanged
   * the villain's card (docs/phase7-wave4.md §3.7). Response window only; pushed only when an ability listens.
   */
  | {
      readonly kind: "villainSwapped";
      readonly villainInstanceId: InstanceId;
      readonly fromCardId: CardId;
      readonly toCardId: CardId;
    }
  /**
   * A main scheme stage **would be** completed by reaching its target threat (docs/phase7-wave4.md §3.4): "Forced
   * Interrupt: When this stage would be completed, remove all the threat from this stage instead." (Under Siege and The
   * Armies of Thanos, `mts` 21098b/21099b; Upgrading Adaptoids 1B, `aos` 50104b). Pushed only when an ability listens;
   * its apply step completes the stage (a loss on the final stage, else When Completed and the advance) unless an
   * interrupt cancelled it or the threat has fallen below the target.
   */
  | { readonly kind: "mainSchemeCompleting"; readonly schemeInstanceId: InstanceId; readonly stageIndex: number }
  /**
   * A main scheme stage turns from its A side to its B side (docs/phase7-wave8.md §4.1 Q56; RRG 1.8 Appendix II step
   * 12b, p. 51, and "Main Scheme" advance step 3, p. 27). Pushed behind the A side's own Setup / When Revealed frames.
   * Its apply step makes the B side the faceup one (`MainSchemeState.faceupSide`), so that side's abilities are live
   * from then on, and puts the B side's `resolve` abilities on the stack in that order, resolved by `playerId`.
   */
  | {
      readonly kind: "mainSchemeTurnsToB";
      readonly schemeInstanceId: InstanceId;
      readonly stageIndex: number;
      readonly resolve: readonly ("setup" | "whenRevealed")[];
      readonly playerId: PlayerId;
    }
  /**
   * An enemy **would** activate (docs/phase7-wave5.md §3.2): "Hero Interrupt: When an enemy would activate, cancel that
   * activation" (Web Binding, `sm` 27006); "Forced Interrupt: When a villain would activate, if no villain is in play,
   * resolve this card's 'Ambush!' ability. Continue that activation." (Sinister Synchronization 1B / Sinister Beatdown
   * 2B, 27100b/27101b). Pushed after the status check (a stun or confuse replaces the activation first, FAQ "Norman
   * Osborn (#1A)", RRG 1.8 p. 58) and only when an ability listens. `enemyInstanceId` is null for the villain's step-2
   * activation with no villain in play. Its apply step initiates the attack or scheme; a cancelled one never happens.
   */
  /**
   * An acceleration token was placed on this card (docs/phase7-wave5.md §3.4): "Forced Response: After an acceleration
   * token is placed on this scheme, deal 3 indirect damage to the first player." (Hapless Pedestrians 1B, `sm` 27064b).
   * Response only; pushed by `addAccelerationToken` only when an ability listens.
   */
  | { readonly kind: "accelerationTokenPlaced"; readonly instanceId: InstanceId }
  /**
   * An encounter card left a player's deck: drawn into the hand, or discarded (docs/phase7-wave5.md §3.5). Maze of
   * Mirrors / Edge of Reality (`sm` 27087, 27088): "Forced Interrupt: When you would draw or discard an encounter card
   * from your deck, deal it to yourself as a facedown encounter card → draw 1 card." Announced between frames after the
   * draw or discard is done (MC27 p. 21 FAQ), with an interrupt window whose replacement is `dealAsEncounterCard`. Always
   * pushed: its apply step deals a card nothing replaced facedown to that player, who draws 1 card, the printed handling
   * as the engine's fallback (`dealUnhandledEncounterCard`, §4.1 Q4). An obligation drawn goes to the play area as before.
   */
  | {
      readonly kind: "encounterCardFromPlayerDeck";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly how: "draw" | "discard";
    }
  /**
   * A card entered a player's hand from anywhere else (docs/phase7-wave6.md §3.10): drawn, searched for, returned from
   * play, moved there by an effect. "Forced Response: After this card enters your hand, …" (Infiltration, Shapeshifter
   * Surprise, `mut_gen` 32082-32083; MC32 p. 7: "If one of these treachery cards subsequently enters your hand, trigger
   * its Forced Response at that time"). `playerId`: whose hand ("you"); `from`: the zone it came from. Response only:
   * the card is already in the hand. Recorded by `settlePlayerDecks` only when an ability in the registry listens, and
   * announced between frames after any `encounterCardFromPlayerDeck` of the same draw has resolved, so a card that draw's
   * fallback dealt away is no longer in the hand to answer it.
   */
  | {
      readonly kind: "cardEntersHand";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly from: ZoneId["kind"] | null;
    }
  /**
   * A player has been dealt a facedown encounter card: "Response: After a player is dealt an encounter card, …"
   * (docs/phase7-wave9.md §3.12). RRG 1.8 "Deal, Deal an Encounter Card" (p. 15): step three of the villain phase, and
   * "If a card ability instructs a player to be dealt an encounter card, the player takes the top card of the encounter
   * deck and places it facedown in front of them"; "Villain Phase" (p. 47) step three with its hazard cards; "Player
   * Deck" (p. 33), a deck that ran out; "Surge" (p. 42), the card the keyword deals, heard when it is dealt and before
   * it is revealed (docs/phase7-wave9.md §4.1 Q19; `resolveSurge`). One event per card dealt, `playerId` the player it
   * was dealt to ("a player", `PlayerRef eventPlayer`), `instanceId` the facedown card and `source` what dealt it
   * (`EncounterDealSource`).
   *
   * Response only: the card is already in front of the player. Recorded as it is dealt (`recordEncounterCardDealt`)
   * only when an ability in the registry listens, and announced between frames (`announceEncounterCardsDealt`): the
   * cards one step or one effect dealt share one response window (RRG 1.8 "Triggering Condition", p. 45), so step
   * three asks once, after every player's card and the hazard cards are dealt, not once per card. A card no longer
   * among that player's dealt cards by then is not announced.
   *
   * The after-the-fact sibling of the "would be dealt" interrupt, `encounterCardBeingDealt` (docs/phase7-wave9.md
   * §3.45): that one opens before each card is taken from the deck, and a deal it replaces is never announced here.
   */
  | {
      readonly kind: "encounterCardDealt";
      readonly playerId: PlayerId;
      readonly instanceId: InstanceId;
      readonly source: EncounterDealSource;
    }
  /**
   * A player is about to be dealt the top card of the encounter deck, facedown: "Interrupt: When a player would be
   * dealt an encounter card, remove 1 recon counter from here instead." (docs/phase7-wave9.md §3.45). RRG 1.8 "Deal,
   * Deal an Encounter Card" (p. 15); "'Would'" (p. 48); "Replacement Effect" (p. 37): "When an effect is replaced, it
   * is no longer considered imminent and no further interrupts or responses to that effect can be triggered."
   *
   * One event per card, before it leaves the deck: `playerId` the player it is to be dealt to ("a player",
   * `PlayerRef eventPlayer`), `source` what deals it (`EncounterDealSource`, shared with `encounterCardDealt`) and
   * `sourceInstanceId` the card whose ability or surge keyword deals it (`eventSource`), null for the game's own
   * deals (step three of the villain phase, a hazard icon, a player deck that ran out). The card is not named: it is
   * whatever is on top of the encounter deck when the event applies, and nothing is on the stack for it until then.
   *
   * Interrupt only: the deal is this event's apply step (`applyEncounterCardBeingDealt`), which deals as every deal
   * does, so `encounterCardDealt` still follows a deal that was not replaced. Cancelled or replaced
   * (`cancelTriggeringEvent`, `replaceTriggeringEvent`), no card is taken: the card stays on top of the encounter
   * deck, the player is dealt nothing by that deal (or what the replacing ability says), a surge reveals nothing, and
   * the next deal takes that same card. Each card has its own window (RRG 1.8 "Triggering Condition", p. 45): step
   * three deals one card, and only then asks about the next player's.
   *
   * Pushed only when an ability could react (`dealEncounterCardOrAnnounce`, `heard`); otherwise the card is dealt at
   * once, with the log, state and replay of a game that has no such ability.
   *
   * **A named card** (`named`; "deal that minion to the first player", "deal that card to yourself as a facedown
   * encounter card": `EffectSpec dealAsEncounterCard`) is a deal like any other and is heard the same way
   * (docs/phase7-wave9.md §3.45: "a card's 'deal … as a facedown encounter card'"). The card is known and is the
   * event's target (`eventTarget`); it has not moved yet. The apply step deals it from wherever it then is
   * (`dealAsEncounterCards`: a card in play leaves play by it). Cancelled or replaced, it stays exactly where it was
   * (the encounter discard pile, under a card, in play), nothing is dealt, and the text before a "then" of the
   * dealing effect is unresolved (`preThenUnresolved { cause: "cardNotDealt" }`), as for a card that could not be
   * dealt. `source` is `"ability"` and `sourceInstanceId` the card whose ability deals it.
   *
   * **Not** announced: a card dealt as a cost (`AbilityCost.dealEncounterCards`, `dealEncounterCardsTo`; all costs are paid at once, RRG 1.8
   * "Cost", p. 13, as `cardBeingDiscarded` and `statusBeingGiven` have it), the engine's own handling of an encounter
   * card found in a player deck (`dealUnhandledEncounterCard`, a fallback no card text makes), and "reveal an
   * additional encounter card" for a card that could not be given or enter play (no deal; `source: null` of
   * `dealEncounterCardTo`).
   */
  | {
      readonly kind: "encounterCardBeingDealt";
      readonly playerId: PlayerId;
      readonly source: EncounterDealSource;
      readonly sourceInstanceId: InstanceId | null;
      /** The deal of a named card rather than of the encounter deck's top card. */
      readonly named?: {
        readonly instanceId: InstanceId;
        /** The dealing effect's frame, whose pre-"then" text is unresolved when the card is not dealt. */
        readonly frameId: FrameId;
        /** The dealing ability's card, for the Permanent keyword's same-set exception (`dealAsEncounterCards`). */
        readonly sourceCardId?: CardId;
        /** The decks a find searched for the card, shuffled once the deal is settled (RRG 1.8 "Search", p. 39). */
        readonly searched?: readonly ZoneId[];
      };
    }
  /**
   * A card in a player's hand or deck is about to be discarded by the effect of a card's ability: "Interrupt: When an
   * encounter card effect would discard a card you control, discard [this card] instead of discarding that card."
   * (docs/phase7-wave9.md §4.1 Q20 = B). RRG 1.8 "Ownership and Control" (p. 31): "A player controls the cards in their
   * own out-of-play areas (such as the hand, the deck, and the discard pile)", so "a card you control" reaches a hand
   * and a deck; "Discard" (p. 16): "Discarding is the act of attempting to move a card from a non-discard-pile play
   * area to a discard pile." The in-play half of the same text is `cardLeavesPlay` with `to: "discard"`.
   *
   * `instanceId` is the card (`eventTarget`), `playerId` the player whose hand or deck holds it, who controls it
   * (`eventPlayer`), `from` which of the two, and `sourceInstanceId` the card whose ability discards it
   * (`eventSource`). `to` is always `"discard"`, so one `eventIs: { to: "discard", by }` reads this event and
   * `cardLeavesPlay` alike. `by`: the side of that card (`LeaveCauseSide`, `leaveCauseSide`), the same notion as
   * `cardLeavesPlay.by`, read by the same function; absent with no source card.
   *
   * Interrupt only ("would", RRG 1.8 p. 48): the discard is this event's apply step (`discard`, `applyWouldDiscard`),
   * and cancelling or replacing the event (`EffectSpec replaceTriggeringEvent`; RRG 1.8 "Replacement Effect", p. 37)
   * leaves the card where it was, in the hand or on the deck. Pushed only when an ability hears it
   * (`resolve/would-discard.ts`); otherwise the card is discarded at once, with the log, state and replay of a game
   * that has no such ability.
   *
   * Announced for the effects that discard named or chosen cards: `EffectSpec discardFromHand` (chosen and `random`:
   * a random card is picked first, then announced) and a `moveCards` to the discard pile of a card in a hand or a
   * deck ("discard the top N cards of your deck"), each card its own event. **Not** announced: a cost (RRG 1.8 "Cost",
   * p. 13: the arrow "distinguishes a cost from an effect"), whichever card prints it; the game's own discards (the
   * end-of-phase discard down to hand size); and `EffectSpec discardDeckUntil` ("discard cards from the top of your
   * deck until …"), whose next card depends on the one before (a replaced card would stay on top and be the next card
   * again; reported with §4.1 Q20).
   */
  | {
      readonly kind: "cardBeingDiscarded";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId;
      readonly from: "hand" | "deck";
      readonly to: "discard";
      readonly sourceInstanceId: InstanceId | null;
      readonly by?: LeaveCauseSide;
      /** The card whose ability discards it, as `moveCardsTo` reads it. */
      readonly sourceCardId?: CardId;
      /** The discard this event performs when it applies. */
      readonly discard: OutOfPlayDiscard;
    }
  /**
   * A card is about to be tucked under another (docs/phase7-wave9.md §3.40; RRG 1.8 "Tuck", p. 45: "When a player is
   * instructed to tuck a card under another card"): "Forced Interrupt: When a card would be tucked under your identity
   * by a player card effect, tuck it under here instead." (Silk Sense Overload, `silk` 52028). `instanceId` is the card
   * (`eventTarget`), `hostInstanceId` the card it is to go under, `sourceInstanceId` the card whose ability tucks it
   * (`eventSource`), and `playerId` the player the host speaks to (its controller, or the "you" of an uncontrolled
   * card; `eventPlayer`, `playerIs`), null for a host with none. `under` says what the host is, so "under your
   * identity" is `eventIs: { under: "identity" }` with `playerIs: "controller"`.
   *
   * `by`: the side of the card whose effect tucks it (`LeaveCauseSide`, `leaveCauseSide`): "by a player card effect"
   * is `eventIs: { by: "playerCard" }`, and a treachery that tucks itself is an encounter card's. The same notion as
   * `cardLeavesPlay.by`, read by the same function from the same source card. Absent with no source card.
   *
   * Interrupt only ("would", RRG 1.8 p. 48): the tuck is this event's apply step (`tuckCardUnder`), and
   * `EffectSpec replaceTuckHost` replaces it (RRG 1.8 "Replacement Effect", p. 37). Pushed only when an ability
   * hears it (`tuckOrAnnounce`); otherwise the card is tucked at once, with the log and state of a game that has no
   * such ability. Announced by `EffectSpec tuckCards` only: a swap with a tucked card (`swapCards`, RRG 1.8 "Swap",
   * p. 42) instructs no one to tuck, so it is not heard here.
   */
  | {
      readonly kind: "cardBeingTucked";
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
      readonly sourceInstanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly under: TuckHostKind;
      readonly by?: LeaveCauseSide;
      /** The card whose ability tucks it, as `leavePlay` reads it (the Permanent keyword's same-set exception). */
      readonly sourceCardId?: CardId;
      /** `EffectSpec tuckCards.facedown`. */
      readonly facedown?: true;
      /**
       * The tuck is a leaving card's new destination (`EffectSpec replaceLeaveDestination`, docs/phase7-wave9.md
       * §3.20): the frame of that card's waiting `cardLeavesPlay`. The card is still in play and leaves when that
       * event applies, so this event's apply step (and a `replaceTuckHost`) records the host there (`LeaveRequest
       * tuck`) instead of moving the card.
       */
      readonly leavingFrameId?: FrameId;
    }
  /**
   * A card tucked under another was discarded (docs/phase7-wave9.md §3.40 (b)): "Forced Response: After a player card
   * effect discards this card from under an identity, that identity takes 2 damage." (Hunting the Spider-Bride,
   * `silk` 52031), read from the card itself where the discard left it (`AbilityDefinition.activeIn: "tucked"`).
   * `instanceId` is the discarded card ("this card", `eventTarget`), `hostInstanceId` the card it was under,
   * `sourceInstanceId` the card whose ability discarded it (`eventSource`; null when none did), and `playerId` the
   * player the host speaks to (`eventPlayer`: "that identity" is `identityOf(eventPlayer)` when `under` is
   * `"identity"`), null for a host with none.
   *
   * The cause is two fields. `by` is the side of the card whose ability discarded it (`LeaveCauseSide`, read by
   * `leaveCauseSide` from the source card's printed type), **whether as that ability's effect or as its cost**; `how`
   * says which (`TuckedDiscardCause`). `cardLeavesPlay.by` is the same notion narrowed to effects: it is this event's
   * `by` when `how` is `"effect"` and absent otherwise. They are kept apart here because of owner decision §4.1 Q7 = A
   * (provisional): "a player card effect" on 52031 is any discard a player card causes, so its pattern is
   * `eventIs: { by: "playerCard" }` with no `how`; under answer B it would add `how: "effect"`. A constant's discard
   * (an identity's "discard all but 4", a state check) is an effect of its card's ability (RRG 1.8 "Ability", p. 4;
   * "Player Card", p. 33: identity cards are player cards). `how: "rule"` has no `by`: the cards under a card that
   * leaves play, or flips to another card type, are discarded by the game (RRG 1.8 "Tuck", p. 45; "Flip", p. 19).
   *
   * Response only: announced after the card has reached its discard pile, between frames
   * (`announceTuckedDiscards`), the cards one effect or one cost discarded sharing one response window (RRG 1.8
   * "Triggering Condition", p. 45). Recorded (`recordTuckedDiscard`) only when an ability in the registry listens. A
   * tucked card that stops being tucked any other way (swapped out, returned to a hand, shuffled into a deck, removed
   * from the game, played from under its host) was not discarded and is not heard.
   */
  | {
      readonly kind: "tuckedCardDiscarded";
      readonly instanceId: InstanceId;
      readonly hostInstanceId: InstanceId;
      readonly sourceInstanceId: InstanceId | null;
      readonly playerId: PlayerId | null;
      readonly under: TuckHostKind;
      readonly by?: LeaveCauseSide;
      readonly how: TuckedDiscardCause;
    }
  /**
   * A card was discarded from the top of a player's deck (docs/phase7-wave7.md §3.55): "Response: After this card is
   * discarded from the top of your deck, shuffle it back into your deck" / "add it to your hand" / "put her into play
   * under your control" (`next_evol` 40043, 40060, 40057), read from the card itself in the discard pile
   * (`AbilityDefinition.activeIn: "discard"`), and "After you discard a card from the top of your deck, attach that
   * card facedown here" (40045) on a card in play. `playerId`: whose deck ("you", whoever's card did the discarding);
   * `instanceId`: the card ("this card" / "that card", `eventTarget`); `sourceInstanceId`: the card whose effect or
   * cost discarded it, null when none is named.
   *
   * Which discards (owner decision, 2026-10-05, §4.1 Q31): any effect or cost that moves a card from a player's deck to
   * that player's discard pile, one event per card, in discard order: a player card's effect, a "discard the top card
   * of your deck →" cost, an encounter card's "discard the top 5 cards of your deck", a "discard until" loop. Every
   * such move is recorded by `recordDeckDiscard` (`resolve/deck-discard.ts`). A card discarded from a hand or from
   * play, and a card discarded from an encounter deck, is not one. `fromTop` is always true: a player deck is only
   * discarded from off its top, or from the top cards an effect has just looked at, which are the top of the deck
   * while they are looked at.
   *
   * Response only: the card is already in the discard pile. Recorded only when an ability in the registry listens, and
   * announced between frames, so the cards one effect or cost discarded share one response window (RRG 1.8 "Triggering
   * Condition", p. 45) that resolves before the discarding ability's next effect. A response that takes the card away
   * leaves nothing for another to act on: once the card is no longer where the discard put it, nothing more is offered
   * for it (`deckDiscardStillThere`), and the discarding ability no longer counts it (ruling, April 30, 2026 - Ruling
   * 4, answer 1; §4.1 Q32; `settleDeckDiscards`), unless the response that took it says it stays counted
   * (`AbilityDefinition.discardsStayCounted`, docs/phase7-wave10-box-heroes.md B3.3).
   *
   * `at`: where the discard left the card. `"discard"`: the player's discard pile. `"deck"`: the discard emptied the
   * deck, whose reset shuffled this card into the new deck at once (RRG 1.8 "Player Deck", p. 33; MC40 p. 21: "Player
   * decks reset as soon as they are empty, so Domino's deck is reset with Jackpot shuffled into it"). The response
   * still resolves, on the card in the new deck (owner decision, 2026-10-05, §4.1 Q33): "add it to your hand" and "put
   * her into play" take it from there. A "shuffle it back into your deck" has already been done by the reset (MC40
   * p. 21), which its pattern says with `eventIs: { at: "discard" }`.
   *
   * **The encounter deck** (`deck: "encounter"`, docs/phase7-wave9.md §3.43 (b)): "Forced Response: After a Serpent
   * Society minion is discarded from the top of the encounter deck, deal that minion to the first player as a
   * facedown encounter card" (Serpent Solutions, `falcon` 53031). `playerId` is null (the deck is no player's, so
   * `playerIs` never matches), `encounterDeckId` names the deck, `how` says whether an effect or a cost discarded the
   * card and `by` which side's card that was (the source card's side for a cost too, as `tuckedCardDiscarded.by`).
   * Heard only by a pattern that asks for it, `eventIs: { deck: "encounter" }` (`hearsEncounterDeckDiscard`): every
   * pattern written for a player's deck keeps hearing a player's deck alone, and a registry with no such pattern
   * records nothing (`listensForEncounterDeckDiscard`). Recorded by `recordEncounterDeckDiscard` from every path that
   * discards off the top of an encounter deck: `discardTopOfEncounterDeck` (`EffectSpec discardEncounterCards`,
   * `AbilityCost.discardFromEncounterDeck`), `EffectSpec discardEncounterUntil`, `AbilityCost.encounterLookDiscard`
   * (the looked-at cards "are still considered part of that deck", RRG 1.8 "Look, Looked-At", p. 27) and a
   * `moveCards` from the deck to its discard pile. A boost card discarded after an activation leaves play, not the
   * deck (RRG 1.8 "Boost, Boost Icon", p. 11: "After applying a boost card to an activation, discard it"), and is
   * not one; neither is a revealed or dealt card. Everything above holds as written: one event per card in discard
   * order, the cards one effect or cost discarded sharing one response window (RRG 1.8 "Triggering Condition",
   * p. 45), `at: "deck"` for the card whose discard emptied the deck (RRG 1.8 "Encounter Deck", p. 17: the discard
   * pile is "immediately shuffled" into a new deck, that card in it), and a card a response took away is neither
   * offered to another response nor counted by the discarding ability (§4.1 Q32).
   */
  | {
      readonly kind: "cardDiscardedFromDeck";
      readonly instanceId: InstanceId;
      readonly playerId: PlayerId | null;
      readonly deck: "player" | "encounter";
      readonly fromTop: true;
      readonly sourceInstanceId: InstanceId | null;
      readonly at: "discard" | "deck";
      readonly encounterDeckId?: EncounterDeckId;
      readonly by?: LeaveCauseSide;
      readonly how?: "effect" | "cost";
    }
  /**
   * A card leaves play (docs/phase7-wave5.md §3.13): "Interrupt: When Spider-Man leaves play, …" (`sm` 27017,
   * Ghost-Spider 27048) and "Response: After a [Web-Warrior] ally leaves play, …" (Web of Life and Destiny 27023, Warrior
   * of the Great Web 30029). RRG 1.8 "Leaves Play" (p. 27) covers defeat, discard, the victory display, returning to hand
   * or deck and removal from the game. Only pushed when an ability listens.
   *
   * Two shapes (wave 5 §4.1 Q17: RRG 1.8 "Interrupt", p. 25; ruling Jan 17, 2026 (1) #2):
   * - with `leaving`: pushed by `leavePlay` *before* the move, when some interrupt hears it. The card is still in play,
   *   with its attachments, counters and controller, while the interrupt window runs; the apply step performs the move
   *   `leaving` describes (`applyLeavingPlay`) and the responses see the card gone. A replacement ("… instead") cancels
   *   the event and moves the card itself; that move is announced after the "cancelled" line (§4.1 Q34). The
   *   attachments leaving with it wait with it (`leaving: withHost`, §4.1 Q32), and every card leaving from one step
   *   shares one interrupt window and one response window (§4.1 Q33).
   * - without it: recorded by `leavePlay` after the move (`pendingLeftPlay`) and announced between frames, when no
   *   interrupt heard it before the move; its interrupt window, if any, is late. `interruptsResolved` marks a card that
   *   left during its own leaving's interrupt window (a replacement's move): only the responses open.
   *
   * Either way the event carries what the card was while still in play — `cardId`, `controllerId` and `traits` (granted
   * ones included) — and a trigger's `targetIs` trait clauses read `traits`. `to` is where it went (with `leaving`: where
   * it is going, until the apply step sets where it went). The card's own abilities answer the responses from wherever
   * it went (`leftCardCandidates`).
   */
  | {
      readonly kind: "cardLeavesPlay";
      readonly instanceId: InstanceId;
      readonly cardId: CardId;
      readonly controllerId: PlayerId | null;
      /**
       * For a card no player controlled: the player its "you" named while it was in play (`uncontrolledYouOf`), the one
       * whose play area held the obligation or whose card the attachment was on (RRG 1.8 "Obligation", p. 30;
       * "Attachment", p. 8). The event's player when there is no controller ("After a player discards an obligation,
       * that player …", Mojo in the Middle `mojo` 39060), and who the card's own leaves-play abilities resolve as.
       * Absent for a controlled card and for one that spoke to no player (a minion, a scheme).
       */
      readonly speakerId?: PlayerId;
      readonly to: ZoneId["kind"];
      readonly traits: readonly Trait[];
      /**
       * The attachments that stay in play, unattached, once this card has left: a player's permanent or "cannot leave
       * play" card on it (RRG 1.8 "Permanent", p. 32; "Attach To", p. 8). Read while it was still in play. To each of
       * them this event's card is still "attached [card]" (`hostOfSelf`, `TargetRef host`), so "After attached enemy
       * leaves play, set this card aside" on a permanent upgrade hears its former host leave (docs/phase7-wave8.md
       * §3.61). Absent when there is none.
       */
      readonly strandedAttachments?: readonly InstanceId[];
      /**
       * Whose card effect made the card leave play (`LeaveCauseSide`, `leaveCauseSide`), read from the move's source
       * card: "When an encounter card effect would discard a card you control" is `eventIs: { by: "encounterCard" }`
       * with `to: "discard"`. Absent when no card effect moved it: a game rule (a defeat at zero hit points or zero
       * threat, a uses card emptied, the ally limit, an attachment going with its host), or an ability's cost.
       */
      readonly by?: LeaveCauseSide;
      readonly leaving?: LeaveRequest;
      readonly interruptsResolved?: true;
    }
  /**
   * A boost card has been resolved for an activation — its Boost ability done and its icons counted — and is about to be
   * discarded (docs/phase7-wave5.md §3.5). Mysterio I–III (`sm` 27084–27086): "Forced Response: After you resolve a boost
   * card during Mysterio's activation, place that card in your discard pile / on the bottom of your deck / on the top of
   * your deck if it has the [Illusion] trait." Response only, pushed only when an ability listens; a card a response
   * moved is not then discarded.
   */
  | {
      readonly kind: "boostCardResolved";
      readonly enemyInstanceId: InstanceId;
      readonly boostInstanceId: InstanceId;
      readonly playerId: PlayerId;
    }
  | {
      readonly kind: "enemyActivating";
      readonly enemyInstanceId: InstanceId | null;
      readonly activation: "attack" | "scheme";
      readonly playerId: PlayerId;
      /**
       * Set when a card effect makes the activation (`EffectSpec enemyAttack` / `enemyScheme` / `enemyActivation`)
       * rather than step two of the villain phase. RRG 1.8 "Activation" (p. 6): attacks and schemes a card ability
       * causes "are also considered activations", so "when [enemy] activates against you" interrupts them too (owner
       * ruling, docs/phase7-wave5.md §4.1 Q67). It carries what the effect fixed for the attack or scheme, which
       * `continueActivation` initiates once the interrupts are done.
       */
      readonly cardCaused?: CardCausedActivation;
    }
  /**
   * A boost card's icons are about to be counted for an activation (docs/phase7-wave2.md §3.6): "When boost icons on an
   * encounter card would be counted" (Chaos Control) and "increase or decrease the number of boost icons on that card by
   * 1 for this count" (Scarlet Witch's Crest) interrupt it with `replaceBoostCount` / `adjustBoostCount`. Announced only
   * when an ability could react.
   *
   * A count made by a card effect (`EffectSpec countBoostIcons`: "take damage equal to the number of boost icons on
   * that card", "for each boost icon discarded this way") is the same event with `enemyInstanceId: null`, one per
   * encounter card counted (docs/phase7-wave2.md §4 Q8: both cards say "on an encounter card", not "on a boost
   * card"). `playerId` is then the player resolving the counting effect, null when it has none. An interrupt's
   * `replaceBoostCount` / `adjustBoostCount` is recorded on the event itself (`countFrom`, `countAdjust`), and the
   * number counted is stamped on it as it applies (`counted`), so the log carries why the count is what it is.
   */
  | {
      readonly kind: "boostIconsCounting";
      readonly enemyInstanceId: InstanceId | null;
      readonly cardInstanceId: InstanceId;
      readonly playerId: PlayerId | null;
      /** Effect counts only: "count the number of boost icons on that card instead" (`replaceBoostCount`). */
      readonly countFrom?: InstanceId;
      /** Effect counts only: "increase or decrease … by 1 for this count" (`adjustBoostCount`), summed. */
      readonly countAdjust?: number;
      /** Effect counts only: the icons counted, floored at 0. Set as the event applies. */
      readonly counted?: number;
      /** Effect counts only: an encounter card's effect is counting. */
      readonly byEncounter?: true;
    }
  /**
   * A character used a basic power (docs/phase7-wave2.md §3.11): "After you use a basic power" (Quicksilver's Super
   * Speed; Captain Marvel ally 04032). FAQ "Quicksilver (#1A)" (RRG 1.8 p. 61): a stunned attack or a
   * confused thwart "is not considered to have used a basic power", so it is announced only once the power resolves.
   * Announced only when an ability could react. The *interrupt* side of the same moment is `basicPowerUsing`.
   *
   * `stat`: the stat powering this use, which is not always the power's own (docs/phase7-wave8.md §4.1 Q54). A basic
   * thwart against a scheme with assault, or one a rule lets the character make with ATK, is `power: "thwart"` with
   * `stat: "atk"` (RRG 1.8 "Assault", p. 8); "uses their THW instead of their ATK" makes an attack `stat: "thw"`, and
   * "use its ATK instead of its DEF" a defense `stat: "atk"`. Otherwise THW, ATK, DEF or REC by the power. A
   * substitution made while the event waits on the stack rewrites it (`setBasicPowerStat`), so a card reads the stat
   * here and never infers it from the power's name.
   */
  | {
      readonly kind: "basicPowerUsed";
      readonly characterInstanceId: InstanceId;
      readonly power: "attack" | "thwart" | "defense" | "recover";
      readonly stat: StatName;
      readonly playerId: PlayerId;
    }
  /**
   * A character is using a basic power, before the power's own value is read (docs/phase7-wave2.md §17.4): "Hero
   * Interrupt: When you use one of your hero's basic powers (THW, ATK, or DEF), … get +2 to that power for this use"
   * (Rapid Growth 13005), "When you use one of Venom's basic powers, … Venom gets +1 to that power for this use"
   * (Venom's Pistol). The interrupt twin of `basicPowerUsed`, the way `cardReadying` is to a ready and
   * `encounterCardRevealing` is to a reveal: one event whose shape is the same for every power, so a card that names
   * several of them at once is one trigger rather than one per power (each power's own event — `attack`, `thwart`,
   * the enemy attack a defense belongs to — has a different shape and a different subject).
   *
   * Pushed **on top of** the power's own events, so it resolves first: an interrupt to it runs before the power's
   * value is read, which is what "for this use" needs. Its *response* window therefore also runs before the power
   * resolves — "after you use a basic power" is `basicPowerUsed`, which is announced beneath the power.
   *
   * A basic recovery pushes it too, on top of its `basicRecovery` event (docs/phase7-wave6.md §3.40). Recovery is an
   * alter-ego power (RRG 1.8 "Recover, Recovery", p. 36), so the Hero Interrupts that name no power never see it.
   *
   * `stat`: the stat powering this use (see `basicPowerUsed`): what `modifyBasicPower` adds to, and what
   * `Predicate basicPowerStatIs` and `eventIs: { stat }` read.
   */
  | {
      readonly kind: "basicPowerUsing";
      readonly characterInstanceId: InstanceId;
      readonly power: "attack" | "thwart" | "defense" | "recover";
      readonly stat: StatName;
      readonly playerId: PlayerId;
    }
  /**
   * A player's character is about to attack or thwart (docs/phase7-wave10.md §3.21): "Forced Interrupt: When attached
   * character would scheme, thwart, or attack, discard this card instead." (Tangled Up, `cw` 56181.) One "would"
   * point for every way the act is made:
   *
   * - **a basic attack or thwart**, of a hero or an ally: pushed by the command once its costs are paid (the character
   *   is exhausted, the power's own additional cost paid) and after a stunned or confused status card has had its
   *   say, in place of everything the power does. Its apply step is the power itself (`basic`): the attack or thwart
   *   events, the consequential damage, the `basicPowerUsing` / `basicPowerUsed` announcements;
   * - **an attack- or thwart-labeled ability** (an event, or an ability of a card in play), which is its player's
   *   identity's attack or thwart (RRG 1.8 "Labeled Ability", p. 26): pushed above the ability's frame
   *   (`abilityFrameId`) as it begins resolving, after its costs are paid. The ability resolves once this has.
   *
   * Replaced (`replaceTriggeringEvent`; RRG 1.8 "'Would'", p. 48, "Replacement Effect", p. 37), the act never
   * happened: nothing of the basic power is pushed, the character has not attacked, thwarted or used a basic power,
   * and the ability resolves none of its effects. What was paid stays paid (RRG 1.8 "Cost", p. 13), a played event
   * is discarded, and the ability's use counts toward its limit, as a use a status card cancels does.
   *
   * Pushed only when an ability could react; otherwise the act goes ahead at once. A basic defense or recovery, and
   * an attack or thwart an unlabeled effect has a character make, do not announce it.
   */
  | {
      readonly kind: "characterWouldAct";
      readonly act: "attack" | "thwart";
      readonly characterInstanceId: InstanceId;
      readonly playerId: PlayerId;
      /** **Engine-internal.** The basic power this stands in front of, carried out by the apply step. */
      readonly basic?: BasicPowerResume;
      /** **Engine-internal.** The labeled ability's frame waiting beneath this event. */
      readonly abilityFrameId?: FrameId;
    }
  /**
   * The healing of a basic recovery (docs/phase7-wave6.md §3.40): its apply step heals the identity by its REC as it
   * is then. "When you make a basic recovery, discard this card instead of healing damage" (Death Factor, 35030) is an
   * interrupt that replaces this event, which replaces the healing only (§4.1 Q20): the identity is exhausted already
   * and `basicPowerUsed { power: "recover" }`, beneath this frame, still announces the recovery. Pushed only when an
   * ability could react to it or to its `basicPowerUsing`; otherwise the command heals at once as before.
   */
  | {
      readonly kind: "basicRecovery";
      readonly characterInstanceId: InstanceId;
      readonly playerId: PlayerId;
    }
  /**
   * A card is about to ready (docs/phase7-wave2.md §3.11): "When attached character would ready, discard this card
   * instead" (Frozen in Time) replaces it. Pushed only when an ability could react; otherwise the card readies at once.
   */
  | {
      readonly kind: "cardReadying";
      readonly instanceId: InstanceId;
      /**
       * The card whose ability readies it, for "cannot be readied by player card effects" (Unnatural Storm;
       * docs/phase7-wave4.md §3.19). Absent for the end-of-phase ready.
       */
      readonly sourceInstanceId?: InstanceId;
    }
  /**
   * A card **has** readied (docs/phase7-wave2.md §21): "Hero Response: After you ready Quicksilver, ready this card."
   * (Friction Resistance, `qsv` 14009.) The "-ed" twin of `cardReadying`, in the same idiom as
   * `basicPowerUsing`/`basicPowerUsed`: an announcement, so it opens a response window and nothing else.
   *
   * Announced only when the ready actually changed the card from exhausted to ready — never when the card was
   * already ready, and never when RRG 1.8 "'Cannot'" (p. 11) stopped it (All Tied Up). "After you ready X" is a
   * fact about a ready that happened.
   */
  | { readonly kind: "cardReadied"; readonly instanceId: InstanceId }
  | { readonly kind: "turnStarted"; readonly playerId: PlayerId }
  /**
   * A minion engaged a player (RRG 1.8 "Engage", p. 18): it entered play in their area, was put into play engaged with
   * them, or moved to them. "After you engage a minion" (Thor). Announced after the minion's keywords (quickstrike):
   * ruling, Jan 17, 2026 (3) answer 2, "keywords have timing priority over triggered abilities".
   */
  | { readonly kind: "minionEngaged"; readonly minionInstanceId: InstanceId; readonly playerId: PlayerId }
  /** A player's turn is about to end: "Forced Interrupt: When your turn ends, discard your hand." (Hulk). The turn ends when it applies. */
  | { readonly kind: "turnEnding"; readonly playerId: PlayerId }
  /**
   * An encounter card's surge is about to resolve (its player deals themself another encounter card): "When the surge
   * keyword on an encounter card would be resolved" (Espionage). Ruling, Aug 3, 2026 (3): surge "is treated as a When
   * Revealed ability".
   */
  | { readonly kind: "surgeResolving"; readonly instanceId: InstanceId; readonly playerId: PlayerId }
  /**
   * A player chose an option of a "choose one" (`EffectSpec chooseOne`), and it has not resolved yet: "Forced
   * Interrupt: When you choose the 'Avoid' effect or the 'Trip' effect on a Trap! card, take 2 indirect damage" (Path
   * of a Thousand Cuts, `shadowland` 65049). RRG 1.8 "Interrupt" (p. 25): an interrupt resolves "when its triggering
   * condition initiates, but before that triggering condition resolves", so its interrupt window opens with the
   * option chosen and before the option's effects (it is pushed above them), and its response window follows. It
   * changes nothing when it applies. `playerId` is the chooser ("you"), `sourceInstanceId` the card whose ability
   * holds the choice (`EventPattern.sourceIs` reads it: "on a Trap! card"), `tag` the option's name when it has one
   * (`eventIs: { tag }`), `index` its place in the list. Pushed only when an ability could answer it.
   */
  | {
      readonly kind: "optionChoosing";
      readonly playerId: PlayerId;
      readonly sourceInstanceId: InstanceId | null;
      readonly index: number;
      readonly tag?: string;
    }
  /**
   * An ability resolved: it was triggered and its effects resolved (RRG 1.8 "Resolve", p. 37). "After you resolve the
   * ability of a Preparation card you control" (Black Widow; Synth-Suit too, ruling Feb 28, 2026 (2)).
   *
   * `carried` (docs/phase7-wave9.md §3.43 (c)): the slots the ability holds once its effects have resolved, by its
   * own names: what its costs bound (`AbilityCost.discardFromEncounterDeck.slot`, `encounterLookDiscard.slot`, …), its
   * chosen targets, the slots its own event gave it, and what its effects bound (a card an effect discarded, found or
   * chose; a branch's slots as they came back to the ability). An answering ability reads them as `moment.<slot>`
   * (`carriedByEvent`), so "After you resolve Falcon's 'Eagle-Eyed' ability, … for each icon in the discarded card's
   * boost area" (Talon Line, `falcon` 53012) reads `moment.<slot>`, the card Eagle-Eyed discarded, where that card
   * now is. A card a response took away from a "discarded this way" set (§4.1 Q32) is still in the carried set: the
   * resolved ability no longer counts it, but it is the card that was discarded. Slots only: a var of the set
   * (`<slot>.boostIcons`) says what the resolved ability counted, not what the card prints, so an answering ability
   * reads the card (`ValueSpec boostIcons`, `starIcons`). Absent when the ability holds no slot.
   *
   * Made as the ability's effects frame finishes (`announceAbilityResolved`), and only if something could respond
   * then: an answering ability's own condition may read `carried`, so it is judged once the slots are known.
   */
  | {
      readonly kind: "abilityResolved";
      readonly instanceId: InstanceId;
      readonly abilityId: AbilityId;
      readonly controllerId: PlayerId | null;
      readonly carried?: Readonly<Record<string, readonly InstanceId[]>>;
    }
  /**
   * A card (villain or double-sided encounter card) has flipped. An announcement: the flip has happened.
   *
   * `playerId`: the player whose effect flipped the card, the "you" of the effect or cost that turned it ("After you
   * flip to this side", Pursued by the Past side B, `aoa` 45075b; docs/phase7-wave8.md §2.5, §3.6). It is the event's
   * player subject, so an uncontrolled card's Forced Response to its own flip resolves as that player. Absent when the
   * flip had no "you" (an effect resolved with no player).
   */
  | { readonly kind: "cardFlipped"; readonly instanceId: InstanceId; readonly playerId?: PlayerId }
  /**
   * A player's identity is about to change form (the hero/alter-ego flip, or a change between hero faces): "Interrupt:
   * When you change to hero form, …" printed on the face being left, which is still the face showing while this
   * event's interrupt window is open. The "would" twin of `formChanged`, as `cardReadying` is to a ready: its apply
   * step makes the change (`setForm`) and announces `formChanged`. Pushed only when an interrupt listens for it
   * (`changeIdentityForm`); otherwise the identity turns at once, as it did before this event existed. Interrupt-only:
   * "after you change form" answers `formChanged`.
   *
   * An additional cost to change form (`RuleSpec formChangeCost`) is paid before this event resolves: RRG 1.8
   * "Initiating Abilities" (p. 24), costs are paid (step 5) before the change becomes imminent, so the order is cost,
   * this interrupt window, the change, then `formChanged`.
   *
   * `to`, `change` and `identityInstanceId` read as on `formChanged` (the identity is the event's target). An additional
   * form change ("[type] form") has no such window.
   */
  | {
      readonly kind: "formChanging";
      readonly playerId: PlayerId;
      readonly to: "hero" | "alterEgo";
      readonly change: "identity";
      readonly identityInstanceId: InstanceId;
      /** The once-per-round player action, which this change uses up (`setForm`). */
      readonly voluntary: boolean;
      /** The hero face changed to, for an identity with more than one. */
      readonly heroFormIndex: number;
    }
  /** A player changed form (by the once-per-round flip or a card effect): "after you change to this form". */
  /**
   * `fromHeroForm` / `toHeroForm`: the hero faces before and after, for an identity with more than one (a three-sided
   * identity changing between its hero forms is a change of form with `to: "hero"`; docs/phase7-wave2.md §3.2).
   */
  | {
      readonly kind: "formChanged";
      readonly playerId: PlayerId;
      /** The identity's form after the change (unchanged by an additional form change). */
      readonly to: "hero" | "alterEgo";
      readonly fromHeroForm?: number | null;
      readonly toHeroForm?: number | null;
      /**
       * `identity`: the hero/alter-ego flip. `additional`: an additional form ("[type] form" keyword; RRG 1.8 "Form,
       * Change Form", p. 21, "it does count as changing form for the purpose of triggering card effects"), with its type,
       * the name now showing and the form card as the event's target. docs/phase7-wave4.md §3.1.
       */
      readonly change: "identity" | "additional";
      readonly formType?: string;
      readonly formName?: string;
      readonly formCardInstanceId?: InstanceId;
      /**
       * `identity` changes: the identity card that flipped, the event's target, so "When a character flips … move all
       * threat from that character" (MojoMania 1B, `mojo` 39025b) names it as `eventTarget` (docs/phase7-wave6.md
       * §3.59, §4 Q34: a hero's change of form is a flip, RRG 1.8 "Flip", p. 20).
       */
      readonly identityInstanceId?: InstanceId;
      /**
       * `identity` changes: the identity's traits just before the change, printed and granted (copied ones included,
       * docs/phase7-wave6.md §3.50), read from the face it changed away from. "After a MUTANT alter-ego changes into hero
       * form" (Moira MacTaggert, `rogue` 38018) is asked once the identity shows its hero face, which may not have the
       * trait; a pattern's `targetIs` trait clauses read these as they read `cardLeavesPlay.traits` (docs/phase7-
       * wave6.md §3.56). Absent for an additional form change (its target is the form card).
       */
      readonly fromTraits?: readonly Trait[];
    }
  /**
   * A named moment a script raised (`EffectSpec raiseMoment`, docs/phase7-wave8.md §3.39): "After you resolve a mission
   * attempt". An announcement (`isAnnouncement`): what the name stands for has already happened, so it opens a response
   * window and no interrupt window. `playerId` is "you", `sourceInstanceId` the card whose effect raised it. A pattern
   * names the moment with `eventIs: { name }`.
   *
   * `carried` / `carriedVars`: the slots `raiseMoment.carry` named and their vars, by the raising ability's own names
   * (docs/phase7-wave8.md §3.71); absent when it named none. An answering ability reads them as `moment.<slot>`
   * (`carriedByEvent`).
   */
  | {
      readonly kind: "momentRaised";
      readonly name: string;
      readonly playerId: PlayerId;
      readonly sourceInstanceId: InstanceId | null;
      readonly carried?: Readonly<Record<string, readonly InstanceId[]>>;
      readonly carriedVars?: Readonly<Record<string, number>>;
    }
  | { readonly kind: "playerPhaseEnded" }
  | { readonly kind: "villainPhaseEnded" }
  /**
   * "When/After the [player|villain] phase begins" (docs/phase7-wave3.md §3.2): Museum Ship and Nebula's Ship (`gmw`),
   * Blazing Inferno (`gmw`), Sibling Rivalry (`gam`), Ronan the Accuser (`ron`), and 15 more in the pool. RRG 1.8 "Round
   * Overview" (p. 4) steps 1 and 4 make the phase's beginning its own point, before its first step: an interrupt and a
   * response window, then the player phase's first turn or the villain phase's step one. Pushed only when an ability is
   * listening, so every game without one logs exactly as before.
   */
  | { readonly kind: "phaseBeginning"; readonly phase: "player" | "villain" }
  /**
   * "When/After the [player|villain] phase ends" and "When/After the round ends" (docs/phase7-wave3.md §3.2). RRG 1.8
   * "End of Player Phase" (p. 18) step 5 and "Villain Phase" (p. 47) step 6b: "Resolve any 'when/after the [villain]
   * phase ends' or 'when/after the round ends' effects" — so the villain phase's end **is** the round's end, one timing
   * point, after "until the end of the phase/round" effects have ended (steps 4 and 6a). Its apply step resolves the
   * "at the end of the phase/round" delayed effects, which RRG 1.8 "Delayed Effect" (p. 16) places "immediately after
   * their specified timing point [...] and before responses". The Collector's and Hela's ∞ faces, Rogue Vessel (`gmw`),
   * Regroup (`drax`), Magical Enhancements (`drs`), the temporary keyword. Pushed only when an ability is listening.
   *
   * `"round"`: the round ends with no villain phase, which was skipped (`EffectSpec skipNextVillainPhase`,
   * docs/phase7-wave11-hero-packs.md H3.7, Q101). "When the round ends" hears it (`eventIs: { phase: ["villain",
   * "round"] }`, the DSL's `on.roundEnding()`, the temporary keyword); "when the villain phase ends" does not.
   */
  | { readonly kind: "phaseEnding"; readonly phase: "player" | "villain" | "round" }
  /**
   * "After resolving step one of the villain phase" (docs/phase7-wave3.md §3.2): 36 printed cards, among them
   * Terrestrial Invasion 1B, Protect the Planet 2B and Bombardment (`gmw`). Announced once step one's threat and its
   * own interrupts and responses have resolved, before step two begins (RRG 1.8 "Villain Phase", p. 47). Not a
   * `placeThreat` response: that also fires on every scheme, incite and card-placed threat. Response window only.
   */
  | { readonly kind: "villainStepResolved"; readonly step: "placeThreat" }
  /**
   * "At the start of step three of the villain phase (deal encounter cards)" (Wheel of Genres, Stopped, `mojo` 39026b;
   * docs/phase7-wave6.md §3.61). RRG 1.8 "Villain Phase" (p. 47) step 3: "Deal one encounter card to each player."
   * Announced once step two has finished and before step three deals anything, when an interrupt listens; the step's
   * own deal (one card each, then the hazard icons') follows the frame and reads the encounter deck and the icons in
   * play as the interrupt left them. Cards the interrupt deals are not that deal. Interrupt window only: nothing
   * printed answers "after step three starts", and its apply step changes nothing.
   */
  | { readonly kind: "villainStepStarting"; readonly step: "dealEncounterCards" }
  /**
   * A card discarded from play went to a scenario area instead (`RuleSpec discardFromPlayDestination`; The Collection,
   * docs/phase7-wave3.md §3.14): "…, then place 1 threat on the main scheme" (Collector III) responds to it. Response only.
   */
  | { readonly kind: "discardRedirected"; readonly instanceId: InstanceId; readonly area: string }
  /**
   * A card went into the scenario out-of-play area `area` (`moveCards` to `{ scenarioArea }`, or a `setAsideDestination`
   * redirect): "When a card is put into Damnation from a player's deck, put 1 additional card into Damnation from that
   * player's deck" (Exposing Intentions, community pack `mephisto-nep` 14). One event per card, announced once the
   * whole move is done (the cards of one move share one window), and only when an ability listens, so a game without
   * one logs nothing new. `from` is the zone kind it left and `fromPlayerId` that zone's player (null for a zone of no
   * player); `ownerId` is the card's owner; `sourceInstanceId` the card whose ability moved it (null for none). The
   * event player is `fromPlayerId`, else the owner ("that player"). Narrow it with `eventIs: { area, from }`. Both
   * windows hear it after the move: a "When … is put into" interrupt resolves as its response would (engine reading,
   * authority step 5: what such text does, "put 1 additional card", does not depend on the card still being on its way).
   */
  | {
      readonly kind: "cardPutIntoScenarioArea";
      readonly instanceId: InstanceId;
      readonly area: string;
      readonly ownerId: PlayerId | null;
      readonly from: ZoneId["kind"] | "unknown";
      readonly fromPlayerId: PlayerId | null;
      readonly sourceInstanceId: InstanceId | null;
    }
  /**
   * Damage was prevented, by the card `preventerInstanceId` (docs/phase7-wave4.md §3.20): "After Abjuration prevents 2
   * or more damage from a single attack, discard it" (Abjuration, `mts` 21082) is a forced response with `selfIs:
   * "source"`, `fromAttack: true` and `eventAtLeast: { amount: 2 }`. Announced (response only) when an ability listens,
   * for a `preventAllDamage` constant and for a `preventDamage` effect (whose card is the preventer). A tough status
   * card, a reduction and "cannot take damage" are not a card preventing damage and announce nothing.
   */
  | {
      readonly kind: "damagePrevented";
      readonly targetInstanceId: InstanceId;
      readonly amount: number;
      readonly preventerInstanceId: InstanceId | null;
      readonly fromAttack: boolean;
      /** The card dealing the damage. */
      readonly sourceInstanceId: InstanceId | null;
    };

/**
 * What a card effect fixed for the activation it makes, carried by that activation's `enemyActivating` announcement.
 * `kind`: "X attacks you" is an attack and "X schemes" a scheme whatever the player's form; `"byForm"` is "X activates
 * against you", read from the player's form as the activation begins (after the interrupts, as in the villain phase).
 * `vars` seeds the attack's or scheme's frame (`atkBonus`, `schBonus`, the keywords, the boost changes).
 */
export interface CardCausedActivation {
  readonly kind: "attack" | "scheme" | "byForm";
  /** "X attacks [that character]": the attack's target, when it is not the player's identity. */
  readonly targetInstanceId?: InstanceId;
  readonly additionalResolution?: boolean;
  readonly noBoost?: boolean;
  /** Handed on to the attack's or scheme's event (`TriggerEvent enemyAttack.appliedBoostCards`). */
  readonly appliedBoostCards?: readonly InstanceId[];
  /** Handed on to the scheme's event (`TriggerEvent enemyScheme.startedByAttackBoost`). */
  readonly startedByAttackBoost?: true;
  readonly divert?: SchemeThreatDivert;
  readonly wouldPlaceThreat?: SchemeWouldPlaceThreat;
  /** Handed on to the attack's or scheme's event (`TriggerEvent enemyAttack.deferredBonus`). */
  readonly deferredBonus?: DeferredActivationBonus;
  readonly vars: Vars;
  /** A rule waiting on "that attack" (`LastingDuration awaitingAttack`) is retimed to this activation's attack. */
  readonly settlesAwaitingAttack?: boolean;
}

/**
 * An activation bonus read when the activation's ATK / SCH is set (`EffectSpec enemyAttack.statBonusTiming`): after the
 * "when [enemy] activates / attacks / schemes" interrupts, at the apply step of the attack's or scheme's event, in the
 * scope of the ability whose effect initiated it. An attack reads `atkBonus`, a scheme `schBonus`. Engine extension of
 * FFG ruling #147, Feb 15 2024 (authority tier 5, built on #147's order: interrupts to the initiated activation, then
 * the rest of the card, then the activation); RRG 1.8 "Interrupt", p. 25.
 *
 * The scope is the one the effect had, read later: `selfInstanceId` names the card even after it left play (a revealed
 * treachery is in the discard pile by then), so a bonus reading `self` sees it there, and the `event` the value sees
 * is the activation being resolved, not the reveal or other event that triggered the ability.
 *
 * `shared`: the same attack resolved against several players (`additionalResolution`) reads the bonus once, at its
 * first resolution, as the eager form does; `fixed` then carries that value to the other resolutions still queued.
 * Separate activations from one effect ("each enemy attacks you") each read their own, after their own interrupts.
 */
export interface DeferredActivationBonus {
  readonly atkBonus?: ValueSpec;
  readonly schBonus?: ValueSpec;
  readonly selfInstanceId: InstanceId | null;
  readonly controllerId: PlayerId | null;
  readonly bindings: Bindings;
  readonly vars: Vars;
  /** The effect frame and effect index that initiated the resolutions sharing one reading (`additionalResolution`). */
  readonly shared?: string;
  /** The value the first of the `shared` resolutions read. */
  readonly fixed?: { readonly atkBonus?: number; readonly schBonus?: number };
}

/**
 * Part of one scheme activation's threat placed on a card instead of on the main scheme (`EffectSpec
 * enemyScheme.divert`, docs/phase7-wave9.md §3.9). `amount` and `toInstanceId` were fixed when the effect that
 * initiated the activation resolved; `if` is evaluated at the place-threat step in the scope of that effect's ability
 * (its card, its controller, its slots and vars), which is why they travel with the event.
 */
export interface SchemeThreatDivert {
  readonly amount: number;
  readonly toInstanceId: InstanceId;
  readonly if?: Predicate;
  readonly selfInstanceId: InstanceId | null;
  readonly controllerId: PlayerId | null;
  readonly bindings: Bindings;
  readonly vars: Vars;
}

/**
 * The effects one scheme activation resolves as it is about to place threat on a main scheme (`EffectSpec
 * enemyScheme.wouldPlaceThreat`), with the scope of the ability that initiated the activation as it was when that
 * effect resolved, which is why they travel with the event (as `SchemeThreatDivert`).
 */
export interface SchemeWouldPlaceThreat {
  readonly effects: readonly EffectSpec[];
  readonly selfInstanceId: InstanceId | null;
  readonly controllerId: PlayerId | null;
  readonly abilityId?: AbilityId;
  readonly bindings: Bindings;
  readonly vars: Vars;
}

/**
 * `results` is attached when the event's response window opens: what the event
 * actually did (`amount`, and for attacks/activations `damage`, `damaged`,
 * `defeated`, `undefended`, `threatPlaced`, `threatRemoved`, and one
 * `damageTaken.<instanceId>` per character that took damage, `damageTakenKey`). A `removeThreat` that took its scheme
 * from some threat to none records `lastThreatRemoved` (docs/phase7-wave7.md §3.34). An enemy attack that reached its
 * damage step records `totalAtk` (`TOTAL_ATK_RESULT`), and for a hero's basic defense `defenderDef` and
 * `exactlyDefended` (`DEFENDER_DEF_RESULT`, `EXACTLY_DEFENDED_RESULT`). Damage, and the attack it belongs to, records
 * `excessDealt` (the excess of the damage taken) and `excessAsDealt` (of the damage dealt, `EXCESS_AS_DEALT_RESULT`).
 */
export type TriggerEvent = TriggerEventBody & {
  readonly results?: Vars;
  /**
   * The cards that entered play after this condition occurred, in the order they entered: none of them answers it
   * in a response window (RRG 1.8 "Triggering Condition", p. 45; "Response", p. 38; the owner's answer 43B,
   * `entered-since.ts`). Absent until a card does, which is nearly always.
   */
  readonly enteredPlaySince?: readonly InstanceId[];
};

/**
 * The result key an enemy attack records "its total ATK for that attack" under (docs/phase7-wave8.md §3.81): the
 * enemy's ATK as the attack's damage step read it (constant modifiers and "+N ATK for this attack" included; a printed
 * dash is an unmodifiable 0) plus the boost icons counted for it, before the defender's DEF (RRG 1.8 "Attack (Enemy
 * Activation)" step 4, p. 9). Absent (read as 0) for an attack that never reached that step: a stunned enemy, a
 * cancelled attack. The result `damage` is what the attack then dealt.
 */
export const TOTAL_ATK_RESULT = "totalAtk";

/**
 * The result key an enemy attack records its defending hero's DEF for that attack under (Redirection Mastery, `iron_fist`
 * 64018: "deal damage to the attacker equal to your DEF for that attack"): the stat the attack's damage step subtracted
 * for a hero's basic defense (RRG 1.8 "Attack (Enemy Activation)" step 4, p. 9), every modifier included. Recorded only
 * for a basic defense by a player's identity, the only defense that subtracts DEF; absent (read as 0) for an
 * undefended attack, an ally's defense, a defense made by a "(defense)" ability alone, and an attack that never reached
 * its damage step. Where an effect has the hero use another stat instead (`modifyAttack.defenseUsesAtk`, The Best
 * Defense), that stat's value stands in for DEF here and in `EXACTLY_DEFENDED_RESULT` (with Redirection Mastery: owner
 * question pending, built to A).
 */
export const DEFENDER_DEF_RESULT = "defenderDef";

/**
 * The result key (1) an enemy attack records when its defender **exactly defended** it: a hero's basic defense whose
 * DEF for that attack (`DEFENDER_DEF_RESULT`) equals the attack's total ATK (`TOTAL_ATK_RESULT`: modifiers, "+N ATK for
 * this attack" and boost icons included). FFG ruling September 10, 2026 (4): "the defender's modified DEF must equal
 * the attacker's modified ATK for that attack; damage prevention/reduction effects cannot be used to meet this
 * requirement". The comparison is DEF against ATK at the damage step, before any damage exists to prevent or reduce,
 * so a prevention or reduction can never make it hold. A basic defense is required: an identity made the defender only
 * by a "(defense)" ability (an event alone) does not exactly defend (FFG ruling October 12, 2026 (4)). Absent (read as
 * 0) otherwise. Read on the `defended` response, which carries the attack's results (`after.exactlyDefends`).
 */
export const EXACTLY_DEFENDED_RESULT = "exactlyDefended";

/**
 * The result key (1) a thwart records when its removal **exactly defeated** a side scheme: the scheme's defeat got past
 * its interrupt window and the removal attempted no more threat than the scheme had (`schemeDefeated.excessThreat` 0;
 * MC60 p. 4: "defeated by a thwart that did not attempt to remove more threat than was necessary"). Beside the thwart's
 * `defeated`. It reaches an ally's consequential damage as `thwart.exactlyDefeated`. An attack's exact defeat of an
 * enemy is its `defeated` with no `excessAsDealt` (FFG ruling August 3, 2026 (6): no excess damage **dealt**), which
 * the cards DSL composes (`exactlyDefeatedByPower`).
 */
export const EXACTLY_DEFEATED_RESULT = "exactlyDefeated";

/**
 * The result key an attack records "the damage dealt by this attack" under: every point of damage it dealt to the
 * attacked characters plus every point its overkill spilled onto another character (RRG 1.8 "Overkill", p. 31: the
 * spill "is considered damage from an attack"). Beside `damage`, which counts the attacked characters' damage taken
 * only (the condition "attacks and damages" answers, one per damaged character: ruling January 11, 2026 (2)). Read by
 * a response to the attack as a whole ("after X attacks you, ... for each point of damage dealt by this attack").
 * It counts damage dealt, before anything that changes the damage taken: RRG 1.8 "Damage" (p. 14), "the amount of damage
 * dealt is not modified" when the damage taken is (such as by damage being prevented), and a tough status card
 * prevents it ("Tough", p. 44; ruling January 17, 2026 (3): prevention stops "damage taken, not dealt"). Damage the
 * defender's DEF covers is never dealt and is not counted.
 */
export const ATTACK_DAMAGE_RESULT = "attackDamage";

/**
 * The result key a damage event, and the attack it belongs to, record the excess of the damage **dealt** under: the
 * amount dealt beyond the target's remaining hit points, before anything that changes the damage taken (a constant
 * reduction, a tough status card, a prevention; `excessAsDealtOf`, `resolve/event.ts`, which says what "dealt" is in
 * each case). Beside `excessDealt`, which despite its name is the excess of the damage **taken**, the value overkill
 * spills (RRG 1.8 "Overkill", p. 31) and the one every "excess damage" ability reads unless the owner has ruled its
 * card counts the damage dealt (February 8, 2026 - Ruling 2; owner answer 31B, docs/phase7-wave10.md §4.0). Absent
 * (read as 0) when the amount dealt did not exceed the remaining hit points.
 */
export const EXCESS_AS_DEALT_RESULT = "excessAsDealt";

/**
 * The result key an attack/activation records one character's damage taken under (docs/phase7-wave5.md §4.1 Q65):
 * every share of its damage the character actually took, an indirect attack's assignment and an overkill spill
 * included, after prevention, reductions and tough. Summed if the character took damage from it more than once.
 */
export const damageTakenKey = (instanceId: InstanceId): string => `damageTaken.${instanceId}`;

/**
 * The result key an attack records a character's defeat by its overkill spill under: the spill is damage from the
 * attack, so "attacks and defeats" answers that character too (ruling January 11, 2026 (2), Captain Marvel: her Forced
 * Response "triggers for both instances"; `resolve/event.ts` `overkillSpillConditions`).
 */
export const spillDefeatedKey = (instanceId: InstanceId): string => `spillDefeated.${instanceId}`;

export type TriggerEventKind = TriggerEvent["kind"];

/**
 * What dealt a player a facedown encounter card (`TriggerEvent encounterCardDealt.source`; the "would be dealt"
 * interrupt `encounterCardBeingDealt` carries the same, docs/phase7-wave9.md §3.45): step three of the villain
 * phase's one card each (`villainPhase`) or its additional card for a hazard icon (`hazard`; RRG 1.8 "Villain Phase",
 * p. 47), a card ability's effect or cost (`ability`; "Deal, Deal an Encounter Card", p. 15), a player deck that ran
 * out (`deckReset`; "Player Deck", p. 33), the surge keyword (`surge`; "Surge", p. 42: "the player resolving the
 * card deals themself a facedown encounter card from the top of the encounter deck"; docs/phase7-wave9.md §4.1 Q19),
 * or the unique rule turning away an encounter card being revealed (`uniqueRule`; "Unique Icon", p. 46: "the player
 * revealing it is dealt a facedown encounter card"; docs/phase7-wave9.md §4.1 Q38).
 */
export type EncounterDealSource = "villainPhase" | "hazard" | "ability" | "deckReset" | "surge" | "uniqueRule";

/**
 * Whose card effect makes a card leave play (`TriggerEvent cardLeavesPlay.by`): the side of the card whose ability's
 * effect moves it, by that card's printed type (RRG 1.8 "Card Types", p. 12: attachment, environment, main scheme,
 * minion, obligation, side scheme, treachery and villain cards are encounter cards; the rest are player cards). Any
 * ability of such a card counts, a When Revealed, a Boost, a Forced Response or a constant one alike (RRG 1.8
 * "Ability", p. 4). A cost is not an effect (RRG 1.8 "Cost", p. 13: the cost arrow "distinguishes a cost from an
 * effect"), and a move the game's rules make has no card effect behind it, whatever card set it up: damage from an
 * encounter card that leaves an ally at zero hit points defeats it by "Defeat" (p. 15), and a card's attachments go
 * with it by "Leaves Play" (p. 27).
 */
export type LeaveCauseSide = "encounterCard" | "playerCard";

/**
 * The discard a `cardBeingDiscarded` event performs when it applies, as plain data so the stack stays serializable and
 * replayable (as `LeaveRequest` is for a card in play): `hand`, a card of `EffectSpec discardFromHand` (`random`: it
 * was picked at random), through `discardFromHand`; `moveCards`, one card of a `moveCards` to the discard pile,
 * through `moveCardsTo`. `boundOn`: the set the discarding ability keeps of the cards "discarded this way"
 * (`DeckDiscard.boundOn`); a card whose discard is replaced leaves it.
 */
export type OutOfPlayDiscard =
  | { readonly kind: "hand"; readonly random?: true }
  | { readonly kind: "moveCards"; readonly boundOn?: DeckDiscard["boundOn"] };

/**
 * What a tucked card's host is (`TriggerEvent cardBeingTucked.under`, `tuckedCardDiscarded.under`): an identity card
 * ("under your identity", "from under an identity") or any other card. Read when the event is made.
 */
export type TuckHostKind = "identity" | "other";

/**
 * How a tucked card came to be discarded (`TriggerEvent tuckedCardDiscarded.how`): as the `effect` of a card's ability
 * (a triggered ability, an action, a When Revealed or a constant alike), as an ability's `cost` (RRG 1.8 "Cost",
 * p. 13: the arrow "distinguishes a cost from an effect"), or by a `rule` of the game with no card's ability behind it
 * (its host left play, RRG 1.8 "Tuck", p. 45).
 */
export type TuckedDiscardCause = "effect" | "cost" | "rule";

/**
 * The move a `cardLeavesPlay` event with an interrupt window performs when it applies (docs/phase7-wave5.md §4.1 Q17),
 * as plain data so the stack stays serializable and replayable: the `leavePlay` call that waited (`zone`, with `patch`
 * for what its caller sets on the card afterwards), one card of a `moveCards` effect, an ally's or minion's defeat
 * (`defeatFromPlay`: Victory X, "instead of discarding it"), or an attachment leaving with its host (`withHost`).
 *
 * `sourceCardId`: the card whose ability makes the card leave, if any, for the Permanent keyword's same-set exception
 * (RRG 1.8 "Permanent", p. 32; `effects.ts` `permanentStopsLeaving`, docs/phase7-wave5.md §4.1 Q46). Absent for a move
 * the game's rules make. `asCost`: that ability moves the card as its cost, not as its effect (`LeaveCauseSide`).
 */
export type LeaveRequest =
  | {
      readonly kind: "zone";
      readonly zone: ZoneId;
      readonly position: "top" | "bottom";
      readonly discarded: boolean;
      readonly patch?: LeavePatch;
      readonly sourceCardId?: CardId;
      readonly asCost?: true;
    }
  | {
      readonly kind: "moveCards";
      readonly destination: CardDestination;
      readonly into?: PlayerId;
      readonly sourceCardId?: CardId;
      readonly asCost?: true;
    }
  | { readonly kind: "defeat"; readonly insteadTo?: DefeatPlacement; readonly sourceCardId?: CardId }
  /**
   * A swap's outgoing card (`EffectSpec swapCards`, docs/phase7-wave6.md §3.47): once its interrupts resolve, the swap
   * with `with` completes (`swapCards` again), taking the out-of-play card's place as that card enters play in its own.
   */
  | { readonly kind: "swap"; readonly with: InstanceId; readonly sourceCardId?: CardId }
  /**
   * A leaving an interrupt sent under a card (`EffectSpec replaceLeaveDestination`, docs/phase7-wave9.md §3.20): the
   * card is tucked under `hostInstanceId` when the leaving applies, in place of the move `replaced` describes, which
   * still says what made it leave (its source card, a cost, a defeat). `replaced` is performed after all when the
   * host has left play by then.
   */
  | { readonly kind: "tuck"; readonly hostInstanceId: InstanceId; readonly replaced: ReplaceableLeave }
  /**
   * A leaving an interrupt sent to the bottom of its owner's separate deck (`EffectSpec replaceLeaveDestination` with
   * `to.separateDeck`, docs/phase7-wave11.md §3.3): placed there when the leaving applies, in place of the move
   * `replaced` describes, which still says what made it leave (its source card, a cost, a defeat).
   */
  | ({ readonly kind: "separateDeck"; readonly replaced: ReplaceableLeave } & SeparateDeckPlacement)
  /**
   * An attachment (or Victory X upgrade) leaving play because its host `host` does (§4.1 Q32): its interrupts share
   * the host's window, and its host's move takes it (`leaveNow` records where in `moved`). `step`: the host has no
   * leaving of its own on the stack (a villain removed or set aside, a main scheme stage removed or flipped), so this
   * frame's apply step performs the host's change, which takes the attachments with it. `toSeparateDeck`: an interrupt
   * sent it to the bottom of its owner's separate deck instead (docs/phase7-wave11.md §3.3), so the host's move puts
   * it there rather than where it was going.
   */
  | {
      readonly kind: "withHost";
      readonly host: InstanceId;
      readonly step?: HostStep;
      readonly moved?: ZoneId["kind"];
      readonly toSeparateDeck?: SeparateDeckPlacement;
    };

/**
 * Where `EffectSpec replaceLeaveDestination { to: { separateDeck } }` sends a leaving card: the bottom of `playerId`'s
 * separate deck `name` (the card's owner's). `instead`: where it was going (`TriggerEvent cardLeavesPlay.to` when the
 * replacement resolved), for the log's `returnedToSeparateDeck`. `order`: among the attachments of one host move
 * sent to separate decks, the order their replacements resolved, which is the order they go to the bottom (the first
 * resolved goes first, so the last ends lowest).
 */
export interface SeparateDeckPlacement {
  readonly playerId: PlayerId;
  readonly name: string;
  readonly instead: ZoneId["kind"];
  readonly order: number;
}

/**
 * The leavings whose destination `EffectSpec replaceLeaveDestination` can replace (`LeaveRequest tuck.replaced`,
 * `separateDeck.replaced`).
 */
export type ReplaceableLeave = Extract<LeaveRequest, { readonly kind: "zone" | "moveCards" | "defeat" }>;

/**
 * A change to a card that is not itself leaving play but takes its attachments out of play, as plain data so that it
 * can wait on the stack for the attachments' "when this leaves play" interrupts and then run (docs/phase7-wave5.md §4.1
 * Q32; `waitsForHostStep`, `runHostStep`). Each names the engine function that makes the change.
 */
export type HostStep =
  | { readonly kind: "removeVillains"; readonly ids: readonly InstanceId[] }
  | { readonly kind: "setVillainsAside"; readonly ids: readonly InstanceId[] }
  | { readonly kind: "removeMainSchemeStage"; readonly schemeId: InstanceId }
  /** `advanceMainScheme`: the old stage is removed from the game with its attachments (RRG 1.8 "Main Scheme", p. 27). */
  | {
      readonly kind: "advanceMainScheme";
      readonly schemeId: InstanceId;
      readonly nextIndex: number;
      readonly advancedBy: MainSchemeAdvancedBy;
    }
  /** `joinGameArea`, whose first change removes the joining area's own stage (docs/phase7-wave5.md §4.1 Q50). */
  | { readonly kind: "joinGameArea"; readonly fromId: GameAreaId; readonly intoId: GameAreaId | null }
  /**
   * `flipMainSchemeStage`; `reveal`: on completion (its frames pushed), else a "flip this card" (`cardFlipped` after).
   * `flippedBy`: the player whose effect flipped it (`cardFlipped.playerId`), when it had one.
   */
  | {
      readonly kind: "flipMainSchemeStage";
      readonly schemeId: InstanceId;
      readonly reveal: boolean;
      readonly playerId: PlayerId;
      readonly flippedBy?: PlayerId;
    }
  /**
   * `setForm` for a separated identity whose other card flips with it and discards what the identity cannot take
   * (`separatedFlipWaits`, docs/phase7-wave5.md §4.1 Q50); its `formChanged` announcement follows the change.
   */
  | {
      readonly kind: "setForm";
      readonly playerId: PlayerId;
      readonly to: "hero" | "alterEgo";
      readonly voluntary: boolean;
      readonly heroFormIndex: number;
    }
  /**
   * `flipToOtherFace` to a new card type, from a "flip this card" (`cardFlipped` after). `reveal`: the flip also reveals
   * the new face (`flipCard.reveal`), and `flipToOtherFace` pushes the `cardFlipped` itself, under the reveal.
   */
  | {
      readonly kind: "flipToOtherFace";
      readonly id: InstanceId;
      readonly playerId: PlayerId;
      readonly reveal?: true;
      /** The player whose effect flipped it (`cardFlipped.playerId`), when it had one. */
      readonly flippedBy?: PlayerId;
      /** `flipCard.keepCounters`: the counter types it keeps through the change of type. */
      readonly keepCounters?: readonly string[];
    }
  /**
   * `swapMainScheme` (docs/phase7-wave11-scenarios.md §S3.2): the main scheme in play swapped out with `incoming`, a
   * set-aside main scheme, its attachments discarded; `placePreviousThreat` / `sourceInstanceId` as
   * `MainSchemeSwapOptions`. `frameId`: the swapping ability's effects frame, marked for a "then" if the swap is refused
   * when it resumes.
   */
  | {
      readonly kind: "swapMainScheme";
      readonly schemeId: InstanceId;
      readonly incoming: InstanceId;
      readonly placePreviousThreat?: true;
      readonly sourceInstanceId?: InstanceId;
      readonly frameId?: FrameId;
    };

/** How a card about to be attached is being attached (`TriggerEvent cardAttached.imminent`). */
export interface ImminentAttach {
  readonly entry: "placement" | "ability";
  readonly sourceInstanceId: InstanceId | null;
}

/** The `cardFlipped` announcement for a card `by` flipped (`null` or absent: the flip had no "you"). */
export const cardFlippedEvent = (instanceId: InstanceId, by?: PlayerId | null): TriggerEvent => ({
  kind: "cardFlipped",
  instanceId,
  ...(by ? { playerId: by } : {}),
});

/**
 * What a caller of `leavePlay` sets on the card once it has left (`tuckCards`, `takeIntoHand`), with the move and after
 * any "when it leaves play" interrupt (`applyLeavePatch`). `ownerId`: "take it into your hand" of another player's card
 * changes its owner then, not before the card waits (docs/phase7-wave5.md §4.1 Q35).
 */
export interface LeavePatch {
  readonly faceup?: boolean;
  readonly controllerId?: PlayerId | null;
  readonly attachedTo?: null;
  readonly ownerId?: PlayerId;
}

/**
 * A basic attack or thwart whose costs are paid, held by its `characterWouldAct` event until that event's interrupt
 * window has passed (docs/phase7-wave10.md §3.21): the command as it was given, the targets it was checked against
 * (`shares`: one target, or a divided power's), and for a thwart whether it uses ATK and whether the schemes'
 * additional thwart cost is already paid.
 */
export type BasicPowerResume =
  | {
      readonly power: "attack";
      readonly command: Extract<Command, { type: "basicAttack" }>;
      readonly shares: readonly BasicPowerShare[];
    }
  | {
      readonly power: "thwart";
      readonly command: Extract<Command, { type: "basicThwart" }>;
      readonly shares: readonly BasicPowerShare[];
      readonly useAtk: boolean;
      readonly thwartCostPaid: boolean;
      /** `BasicPowerTerms.ignores` of a thwart a card had the player make (docs/phase7-wave11-hero-packs.md §H3.14). */
      readonly ignores?: readonly ("patrol" | "crisis")[];
    };

/**
 * The stat a basic power uses when nothing substitutes another (RRG 1.8 "Basic Power", p. 10): the default of the
 * `stat` on `basicPowerUsing` / `basicPowerUsed`.
 */
export const BASIC_POWER_STAT = {
  attack: "atk",
  thwart: "thw",
  defense: "def",
  recover: "rec",
} as const satisfies Record<"attack" | "thwart" | "defense" | "recover", StatName>;

/**
 * Announcement events describe a state change that the engine has already made
 * (a card moved, a stage advanced). They only open a response window — there is
 * nothing left to interrupt.
 */
export function isAnnouncement(event: TriggerEvent): boolean {
  switch (event.kind) {
    case "dealDamage":
    case "healDamage":
    case "placeThreat":
    case "removeThreat":
    case "attack":
    case "thwart":
    case "enemyAttack":
    case "enemyScheme":
    case "enemyAttacksEnemy":
    // RRG 1.8 "Defend, Defense" (p. 15) names abilities that trigger "when your hero defends against an attack"
    // (Expert Defense, Desperate Defense), and "Interrupt" (p. 25) resolves them as the triggering condition
    // initiates. The defender is recorded before this event is pushed, so the interrupt window sees it.
    //
    // The *response* side is not symmetric: RRG 1.8 p. 16, "Abilities that trigger after a character defends an
    // attack resolve after that attack ends", so this event's response window is deferred to the end of the
    // attack it belongs to rather than opened here (`resolve/event.ts`, `deferredResponses`).
    case "defended":
    case "characterAttacked":
    case "characterDefeated":
    case "encounterCardRevealing":
    // "When you would reveal an encounter card": the reveal is still to come.
    case "encounterCardBeingRevealed":
    case "boostCardTurnedFaceup":
    // "When boost icons on an encounter card would be counted" (docs/phase7-wave2.md §3.6): the count is still to come.
    case "boostIconsCounting":
    // "When an enemy resolves an undefended attack against you": the attack's damage is still to come.
    case "enemyAttackDamageStep":
    // "When attached character would ready" (docs/phase7-wave2.md §3.11): the ready is still to come.
    case "cardReadying":
    // "When you use one of your hero's basic powers" (§17.4): the power is still to come.
    case "basicPowerUsing":
    // "When you make a basic recovery … instead of healing damage" (wave 6 §3.40): the healing is still to come.
    case "basicRecovery":
    // "When attached character would … thwart, or attack" (docs/phase7-wave10.md §3.21): the act is still to come.
    case "characterWouldAct":
    case "turnEnding":
    // "Interrupt: When you change to hero form" (`formChanging`): the change is still to come.
    case "formChanging":
    // "When a card would be tucked" (docs/phase7-wave9.md §3.40): the tuck is still to come.
    case "cardBeingTucked":
    // "When … would discard a card you control" from a hand or a deck (§4.1 Q20): the discard is still to come.
    case "cardBeingDiscarded":
    // "When X would gain a stunned status card" (docs/phase7-wave9.md §3.33): the give is still to come.
    case "statusBeingGiven":
    // "When a player would be dealt an encounter card" (docs/phase7-wave9.md §3.45): the deal is still to come.
    case "encounterCardBeingDealt":
    // "When an enemy would be given a facedown boost card" (docs/phase7-wave11-scenarios.md E23): the give is to come.
    case "boostCardBeingGiven":
    // "When a boost card … would be turned faceup" (Defiance): the flip is still to come.
    case "boostCardTurningFaceup":
    // "Forced Interrupt: When your turn begins, …" (The Poison, `gmw` 16125). A turn beginning is a timing point like a
    // phase beginning (below): RRG 1.8 "Interrupt" (p. 25) resolves an interrupt "immediately before that triggering
    // condition resolves", and nothing in the RRG makes a "begins" timing point response-only. The turn's state
    // (`beginTurn`) is set before the event is pushed, but no player action can be taken until its frame has left the
    // stack, so an interrupt still resolves before anything the turn does. Its apply step changes nothing, and
    // "After your turn begins" (Quinjet, `cap` 03019) still answers in the response window as before.
    case "turnStarted":
    case "surgeResolving":
    // "When you choose the 'Avoid' effect" (`optionChoosing`): the option is still to resolve.
    case "optionChoosing":
    case "cardBeingPlayed":
    // docs/phase7-wave3.md §3.2: "When the villain phase begins/ends" are interrupts to these timing points.
    case "phaseBeginning":
    case "phaseEnding":
    // "At the start of step three of the villain phase" (docs/phase7-wave6.md §3.61): the step's deal is still to come.
    case "villainStepStarting":
    // "When you spend this card" (an interrupt) and "After you spend this card" (a response) both have a window. The
    // cards are already discarded when it is pushed — every cost is paid at once (RRG 1.8 "Cost", p. 13) — so its
    // apply step changes nothing; see docs/phase7-wave2.md §12.2 for what that does and does not let an interrupt do.
    case "resourcesSpent":
    /**
     * "Forced Interrupt: When an environment enters play, …" (None Shall Pass 1B): the card is already in the play
     * area by the time this is pushed, but nothing it does *on* entering has happened yet — the enter-play keywords
     * (toughness, uses counters, the restricted and ally-limit checks) are this event's own apply step
     * (`resolve/event.ts`), so an interrupt runs before them and a response after, which is also what RRG 1.8
     * "Ally Limit" (p. 7) asks for: the check "occurs before abilities that resolve upon entering play".
     */
    case "cardEntersPlay":
    // "When this stage would be completed" (docs/phase7-wave4.md §3.4): the completion is still to come.
    case "mainSchemeCompleting":
    // The stage's turn to its B side is this event's apply step (docs/phase7-wave8.md §4.1 Q56).
    case "mainSchemeTurnsToB":
    // "When an enemy would activate" (docs/phase7-wave5.md §3.2): the activation is still to come.
    case "enemyActivating":
    // "Interrupt: When attached side scheme is defeated" (Chance Encounter, Followed, Ambush, Twisted Reality;
    // docs/phase7-wave4.md §3.37): the scheme and its attachments are still in play; its When Defeated and its leaving
    // play are this event's apply step (RRG 1.8 "When Defeated Abilities", p. 48: a forced interrupt; the card "leaves
    // play after its 'When Defeated' ability is resolved").
    case "schemeDefeated":
    // "When you would draw or discard an encounter card from your deck" (docs/phase7-wave5.md §3.5): an interrupt. The
    // card is already where the draw or discard put it when this is pushed (after the whole draw, MC27 p. 21 FAQ); the
    // interrupt's own effect moves it on, and the apply step deals it only if nothing did (§4.1 Q4).
    case "encounterCardFromPlayerDeck":
      return false;
    // "When X leaves play" (docs/phase7-wave5.md §3.13, §4.1 Q17): an interrupt window before the move (`leaving`), or a
    // late one after it; only the responses when its interrupts already resolved (the card left during them).
    case "cardLeavesPlay":
      return event.interruptsResolved === true;
    // "When the last lock counter is removed from here" (docs/phase7-wave4.md §3.15): the removal is still to come,
    // unless a cost removed them (`paidAsCost`, §3.85 of wave 6): then they are gone already, and only responses answer.
    case "countersRemoved":
      return event.paidAsCost === true;
    // "When a … attachment would be attached" (docs/phase7-wave9.md §3.49): the attach is still to come. One that
    // already happened is an announcement, as before.
    case "cardAttached":
      return event.imminent === undefined;
    // "When a … counter would be placed" (docs/phase7-wave9.md §3.55): the placement is still to come. One already
    // made is an announcement, as before.
    case "countersPlaced":
      return event.imminent === undefined;
    default:
      return true;
  }
}

export interface EventSubjects {
  readonly sources: readonly InstanceId[];
  readonly targets: readonly InstanceId[];
  readonly players: readonly PlayerId[];
}

/** The cards and players an event is "about", used to match ability trigger patterns. */
export function eventSubjects(event: TriggerEvent): EventSubjects {
  const of = (
    sources: readonly (InstanceId | null)[],
    targets: readonly (InstanceId | null)[],
    players: readonly (PlayerId | null)[],
  ): EventSubjects => ({
    sources: sources.filter((id): id is InstanceId => id !== null),
    targets: targets.filter((id): id is InstanceId => id !== null),
    players: players.filter((id): id is PlayerId => id !== null),
  });

  switch (event.kind) {
    case "dealDamage":
      return of([event.sourceInstanceId], [event.targetInstanceId], []);
    case "damagePrevented":
      return of([event.preventerInstanceId], [event.targetInstanceId], []);
    case "healDamage":
      return of([], [event.targetInstanceId], []);
    case "placeThreat":
      return of([event.sourceInstanceId], [event.schemeInstanceId], []);
    case "removeThreat":
      return of([event.sourceInstanceId], [event.schemeInstanceId], [event.playerId ?? null]);
    case "attack":
      // An "(attack)" ability's attack that attacked several enemies attacked each of them (`attack.attacked`).
      return of([event.attackerInstanceId], event.attacked ?? [event.targetInstanceId], [event.playerId]);
    case "thwart":
      // A "(thwart)" ability that removed threat from several schemes thwarted each of them (`thwart.instances`).
      return of(
        [event.thwarterInstanceId],
        event.instances
          ? [...new Set(event.instances.map((instance) => instance.schemeInstanceId))]
          : [event.schemeInstanceId],
        [event.playerId],
      );
    case "enemyAttack":
      return of([event.enemyInstanceId], [event.targetInstanceId], [event.attackedPlayerId, event.targetPlayerId]);
    // "Against you" at the damage step is the attack's target player as it stands now (the defending player, or the
    // attacked player when undefended).
    case "enemyAttackDamageStep":
      return of([event.enemyInstanceId], [event.targetInstanceId], [event.targetPlayerId]);
    case "enemyScheme":
      return of([event.enemyInstanceId], [], [event.playerId]);
    case "characterAttacked":
      return of([event.attackerInstanceId], [event.targetInstanceId], [event.playerId]);
    case "enemyAttacksEnemy":
      return of([event.attackerInstanceId], [event.targetInstanceId], []);
    case "defended":
      return of([event.enemyInstanceId], [event.defenderInstanceId], [event.playerId]);
    case "cardEntersPlay":
    case "cardPlayed":
    case "cardBeingPlayed":
    case "cardRevealed":
    case "encounterCardRevealing":
    case "encounterCardBeingRevealed":
    // "That treachery" is `eventTarget`; "you" (the player who resolved it) the player subject.
    case "encounterCardResolved":
      return of([event.instanceId], [event.instanceId], [event.playerId]);
    // The defeating card is the event's source, so `sourceIs` reads "after [this card] defeats …"; the defeated card
    // stays the target, and the defeating player the player subject.
    case "characterDefeated":
      return of([event.sourceInstanceId ?? null], [event.instanceId], [event.defeatedByPlayerId ?? null]);
    case "schemeDefeated":
      // The defeating player, so "after *you* defeat a side scheme" reads like the `characterDefeated` case above.
      return of([event.sourceInstanceId ?? null], [event.instanceId], [event.defeatedByPlayerId ?? null]);
    case "cardFlipped":
      return of([], [event.instanceId], [event.playerId ?? null]);
    case "discardRedirected":
      return of([], [event.instanceId], []);
    case "cardPutIntoScenarioArea":
      return of([event.sourceInstanceId], [event.instanceId], [event.fromPlayerId ?? event.ownerId]);
    case "mainSchemeCompleted":
    case "mainSchemeCompleting":
    case "mainSchemeTurnsToB":
      return of([], [event.schemeInstanceId], []);
    case "enemyActivating":
      return of([event.enemyInstanceId], [event.enemyInstanceId], [event.playerId]);
    case "accelerationTokenPlaced":
      return of([], [event.instanceId], []);
    case "encounterCardFromPlayerDeck":
      return of([], [event.instanceId], [event.playerId]);
    case "cardEntersHand":
      return of([], [event.instanceId], [event.playerId]);
    case "encounterCardDealt":
      return of([], [event.instanceId], [event.playerId]);
    // The card is still on the deck and is not named; the dealing card is the source, the player dealt to "you". A
    // named card (`named`) is the target.
    case "encounterCardBeingDealt":
      return of([event.sourceInstanceId], event.named ? [event.named.instanceId] : [], [event.playerId]);
    // The card being tucked is the target ("it"), the tucking card the source, the host's player "you".
    case "cardBeingTucked":
      return of([event.sourceInstanceId], [event.instanceId], [event.playerId]);
    // The card about to be discarded is the target ("that card"), the discarding card the source, its player "you".
    case "cardBeingDiscarded":
      return of([event.sourceInstanceId], [event.instanceId], [event.playerId]);
    // The discarded card is the target ("this card"), the discarding card the source, the host's player "you".
    case "tuckedCardDiscarded":
      return of([event.sourceInstanceId], [event.instanceId], [event.playerId]);
    // The discarded card is the target ("this card", "that card"); the deck's player is "you"; the discarding card the
    // source.
    case "cardDiscardedFromDeck":
      return of([event.sourceInstanceId], [event.instanceId], [event.playerId]);
    case "cardLeavesPlay":
      return of([], [event.instanceId], [event.controllerId ?? event.speakerId ?? null]);
    case "boostCardGiven":
      return of([event.enemyInstanceId], [event.boostInstanceId], [event.playerId]);
    // The enemy to hold it is the source, as for `boostCardGiven`; a named card is the target ("that card").
    case "boostCardBeingGiven":
      return of([event.enemyInstanceId], [event.named?.instanceId ?? null], [event.playerId]);
    case "boostCardResolved":
      return of([event.enemyInstanceId], [event.boostInstanceId], [event.playerId]);
    case "boostIconsCounting":
      return of([event.enemyInstanceId], [event.cardInstanceId], [event.playerId]);
    case "basicPowerUsed":
    case "basicPowerUsing":
    case "basicRecovery":
    case "characterWouldAct":
      return of([event.characterInstanceId], [event.characterInstanceId], [event.playerId]);
    case "cardReadying":
    // The readied card is the event's *target*, so "after you ready Quicksilver" is
    // `targetIs: { categories: ["identity"], controller: "you" }` — the query's own `controller` says whose ready it
    // was, which is why neither of these carries a player subject.
    case "cardReadied":
      return of([], [event.instanceId], []);
    case "boostCardTurnedFaceup":
    case "boostCardTurningFaceup":
      return of([event.enemyInstanceId], [event.boostInstanceId], [event.playerId]);
    case "countersRemoved":
      return of([], [event.instanceId], []);
    // The placer is "you" ("After you place a magnet counter"); the card they went on is the target ("here").
    case "countersPlaced":
      return of([], [event.targetInstanceId], [event.playerId]);
    case "villainSwapped":
      return of([], [event.villainInstanceId], []);
    // The card the status card was discarded from is the target ("from Colossus").
    case "statusDiscarded":
      return of([], [event.instanceId], []);
    // The character it was placed on is the target ("on Mister Sinister"); the placing card and player are the source
    // and "you".
    case "statusPlaced":
      return of([event.sourceInstanceId], [event.instanceId], [event.playerId]);
    // The character about to get it is the target ("attached enemy"); the giving card and player the source and "you".
    case "statusBeingGiven":
      return of([event.sourceInstanceId], [event.instanceId], [event.playerId]);
    // The attached card is the source ("a Frostbite upgrade"), its host the target ("to an enemy"), the attacher "you".
    case "cardAttached":
      return of([event.instanceId], [event.hostInstanceId], [event.playerId]);
    // The card that came off is the source ("the Yaka Arrow"), the host it left the target ("from an enemy").
    case "cardUnattached":
      return of([event.instanceId], [event.hostInstanceId], [event.playerId]);
    // The character whose hit points were reset is the target ("After MaGog's hit points are reset").
    case "hitPointsReset":
      return of([], [event.instanceId], []);
    // "You" ignored it; "that minion" / "that scheme" is the target.
    case "keywordIgnored":
      return of([event.characterInstanceId], [event.cardInstanceId], [event.playerId]);
    case "deckRanOut":
      return of([], [], [event.playerId ?? null]);
    // An additional form's card, or the identity for the hero/alter-ego flip.
    case "formChanged":
      return of([], [event.formCardInstanceId ?? event.identityInstanceId ?? null], [event.playerId]);
    case "formChanging":
      return of([], [event.identityInstanceId], [event.playerId]);
    case "turnStarted":
    case "turnEnding":
      return of([], [], [event.playerId]);
    case "minionEngaged":
      return of([event.minionInstanceId], [event.minionInstanceId], [event.playerId]);
    case "surgeResolving":
      return of([event.instanceId], [event.instanceId], [event.playerId]);
    case "abilityResolved":
      return of([event.instanceId], [], [event.controllerId]);
    // The card whose choice it is ("on a Trap! card") is the source; the chooser is "you".
    case "optionChoosing":
      return of([event.sourceInstanceId], [], [event.playerId]);
    // The raising card is the source ("Bishop's 'Energy Absorption'"); the player who resolved it is "you".
    case "momentRaised":
      return of([event.sourceInstanceId], [], [event.playerId]);
    case "resourcesSpent":
      // `forPlayerId` first, so `eventPlayer` is "that player" (Everyday Hero); the spender is "you" either way.
      return of(
        event.cardInstanceIds,
        [event.purpose === "playCard" ? event.payingForInstanceId : null],
        event.forPlayerId === event.playerId ? [event.playerId] : [event.forPlayerId, event.playerId],
      );
    case "resourcesGenerated":
      // The generating player first: "that player" (`eventPlayer`) is who generated them.
      return of(
        [],
        [event.purpose === "playCard" ? event.payingForInstanceId : null],
        event.forPlayerId === event.playerId ? [event.playerId] : [event.playerId, event.forPlayerId],
      );
    default:
      return of([], [], []);
  }
}

/**
 * Whether a pattern on `cardDiscardedFromDeck` asks for the encounter deck's discards: `eventIs: { deck: "encounter" }`
 * (or a list holding it). The one test of it, for the registry's gate (`listensForEncounterDeckDiscard`) and for the
 * match itself (`resolve/triggers.ts`), so a pattern that does not ask never hears one in any game.
 */
export function hearsEncounterDeckDiscard(pattern: EventPattern): boolean {
  const kinds = typeof pattern.on === "string" ? [pattern.on] : pattern.on;
  if (!kinds.includes("cardDiscardedFromDeck")) return false;
  const deck = pattern.eventIs?.deck;
  return deck === "encounter" || (Array.isArray(deck) && deck.includes("encounter"));
}

/**
 * Whether a pattern hears `kind` among its own `on` kinds, or through the one alias the engine makes: a pattern on
 * `attack` whose target is this card or the card it is attached to also hears an `enemyAttacksEnemy` with that card the
 * attacked enemy, however the pattern names it: `selfIs: "target"` (`on.thisIsAttacked`, "When/After [this card] is
 * attacked"), `targetIs: { self: true }` ("After a character attacks and damages Gorgon", `shadowland` 65021) or
 * `targetIs: { hostOfSelf: true }` ("When Kang is attacked" on Temporal Shield, `toafk` 11014). Whether the attacked
 * card is an enemy is left to the event: an `enemyAttacksEnemy` only ever attacks one.
 *
 * An enemy is a character (RRG 1.8 "Character", p. 12: "Identities, allies, villains and minions are characters"), so an
 * enemy's attack on this card is "a character attacks" it; and the owner's decision on enemy-against-enemy attacks
 * (docs/phase7-wave3.md §4 Q12, §3.23) already gives the target its tough status, damage reduction and retaliate as for
 * any attack. No FFG ruling covers an enemy's attack against an enemy with such an ability (Sinister Syndicate's Shocker
 * 24045, Speed Demon 24046; The Punisher community scenario), so this is the rules-expert's reading of the RRG
 * (2026-11-12), at authority step 5. A text that names who attacks still has to say so: "a character **you control**
 * attacks Black Widow" (`aos` 50064) adds a `sourceIs` with a controller. The rest of the pattern reads the
 * `enemyAttacksEnemy` event as it is: its source is the attacking enemy, it has no player subject (so a `playerIs`
 * pattern never matches it), and the `attack`-only fields (`attackKind`, `attackHas`, `sourceAbility`) never match it.
 * A "cannot attack" or "cannot be stunned" rule then stops what the ability does, not the trigger (RRG 1.8 "'Cannot'",
 * p. 11).
 */
export function patternHearsKind(pattern: EventPattern, kind: TriggerEventKind): boolean {
  const kinds: readonly TriggerEventKind[] = typeof pattern.on === "string" ? [pattern.on] : pattern.on;
  if (kinds.includes(kind)) return true;
  if (kind !== "enemyAttacksEnemy" || !kinds.includes("attack")) return false;
  return pattern.selfIs === "target" || pattern.targetIs?.self === true || pattern.targetIs?.hostOfSelf === true;
}

/**
 * The suffix of the slot that keeps, beside a set of cards "discarded this way", the cards a response to their discard
 * took away from it (`settleDeckDiscards`, docs/phase7-wave7.md §4.1 Q32): `<slot>.takenAway`. The discarding ability
 * no longer counts them, and they are still the cards it discarded (`abilityResolved.carried`).
 */
export const TAKEN_AWAY_SUFFIX = ".takenAway";

/**
 * The suffix of the slot that keeps, beside a set of cards "discarded this way" from a player's deck, the cards a
 * response took away that the ability still counts (docs/phase7-wave7.md §4.1 Q32 = A, `settleDeckDiscards`):
 * `<slot>.countedAway`. They are out of the set, so the ability's later effects ("add them to your hand") do not move
 * them again, and their icons still count (`<slot>.*` totals, `ValueSpec totalPrintedResources` over the slot).
 */
export const COUNTED_AWAY_SUFFIX = ".countedAway";

/**
 * The slots an ability hands to the abilities that answer its resolution (`abilityResolved.carried`,
 * docs/phase7-wave9.md §3.43 (c)): its own, each set of discarded cards whole again (`TAKEN_AWAY_SUFFIX`).
 * Undefined when it holds none.
 */
export function slotsCarriedByResolved(
  bindings: Bindings,
): Readonly<Record<string, readonly InstanceId[]>> | undefined {
  const carried: Record<string, readonly InstanceId[]> = {};
  for (const [slot, ids] of Object.entries(bindings)) {
    if (slot.endsWith(TAKEN_AWAY_SUFFIX) || slot.endsWith(COUNTED_AWAY_SUFFIX)) continue;
    carried[slot] = [
      ...ids,
      ...(bindings[`${slot}${TAKEN_AWAY_SUFFIX}`] ?? []),
      ...(bindings[`${slot}${COUNTED_AWAY_SUFFIX}`] ?? []),
    ];
  }
  return Object.keys(carried).length > 0 ? carried : undefined;
}

/**
 * The prefix an ability answering a moment reads its carried slots and vars under (`EffectSpec raiseMoment.carry`), and
 * one answering `abilityResolved` the resolved ability's slots (`abilityResolved.carried`).
 */
export const MOMENT_PREFIX = "moment.";

const NOTHING_CARRIED: {
  readonly bindings: Readonly<Record<string, readonly InstanceId[]>>;
  readonly vars: Readonly<Record<string, number>>;
} = { bindings: {}, vars: {} };

/**
 * What the event an ability answers hands to that ability's slots and vars (docs/phase7-wave8.md §3.71): the slots and
 * vars a `momentRaised` carries, each under `MOMENT_PREFIX`, so the raising ability's `pulled` is the answering
 * ability's `moment.pulled` and `pulled.count` its `moment.pulled.count`. The prefix keeps them apart from the
 * answering ability's own slots and cost results. An `abilityResolved` hands over the resolved ability's slots the
 * same way (docs/phase7-wave9.md §3.43 (c)), and no vars. A play's `cardBeingPlayed` and `cardPlayed` hand over the
 * cards that paid for it as slot `paid.cards` (`PAID_CARDS_SLOT`, §3.46 (b)). Every other event, and one that carries
 * nothing, gives nothing.
 *
 * Read wherever an ability is judged or resolved against its event: its condition and targets (`resolve/triggers.ts`,
 * `target-validity.ts`), its cost (`actions.ts`) and its frame (`abilityFrame`).
 */
export function carriedByEvent(event: TriggerEvent | null | undefined): typeof NOTHING_CARRIED {
  const prefixed = <T>(record: Readonly<Record<string, T>> | undefined): Record<string, T> =>
    Object.fromEntries(Object.entries(record ?? {}).map(([key, item]) => [`${MOMENT_PREFIX}${key}`, item]));
  if (event?.kind === "abilityResolved" && event.carried) return { bindings: prefixed(event.carried), vars: {} };
  // The cards that paid for a play, under the slot's own name: there is one play, so nothing to keep apart (§3.46 (b)).
  // So do the cards in play whose resource ability paid (`PAID_IN_PLAY_CARDS_SLOT`).
  if (
    (event?.kind === "cardPlayed" || event?.kind === "cardBeingPlayed") &&
    (event.paidCards?.length || event.paidInPlayCards?.length)
  )
    return {
      bindings: {
        ...(event.paidCards?.length ? { [PAID_CARDS_SLOT]: event.paidCards } : {}),
        ...(event.paidInPlayCards?.length ? { [PAID_IN_PLAY_CARDS_SLOT]: event.paidInPlayCards } : {}),
      },
      vars: {},
    };
  if (event?.kind !== "momentRaised" || (!event.carried && !event.carriedVars)) return NOTHING_CARRIED;
  return { bindings: prefixed(event.carried), vars: prefixed(event.carriedVars) };
}

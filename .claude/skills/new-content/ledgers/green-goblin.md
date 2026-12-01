# The Green Goblin (scenario pack): ledger

Run on 2026-11-28, after the pack was already live (it went in with pass one only: PRs 258 and 261). This is the
second pass, done late, and the worked example for the skill.

**What is in it** (from `packages/content/src/data/gob/cards.ts`): two scenarios, Risky Business (Norman Osborn /
Green Goblin, two-sided, three stages; Hostile Takeover; Criminal Enterprise / State of Madness) and Mutagen Formula
(Green Goblin, three stages; Unleashing the Mutagen), and four modular sets (Goblin Gimmicks, A Mess of Things, Power
Drain, Running Interference). 38 encounter-deck cards.

**Audits:** `deck-audit-goblin-risky`, `-mutagen`, `-modules` (190 tests, card by card) and `-sweep` (every
encounter-deck card revealed in both forms). 267 tests pass.

## What the pack brought that the table had never shown

From `new-mechanics.sh packages/cards/src/wave1/gob packages/cards/src/core`, plus the data.

| New here                                                                  | Cards                                                     | On the table                                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A side card that turns over (`flipCard`, `stateCheck`, `flipSide`)        | Criminal Enterprise / State of Madness                    | **Shown as** the villain's flip: called out, turned over where it lies, new counters after. Fixed in PR 269; measured both ways in PR 271.                                                                                                             |
| A villain that flips back and forth, not only forward                     | Norman Osborn / Green Goblin                              | **Shown as** the villain's flip. Named by the side up in questions since PR 271. Both sides readable in the card panel ("Other side", #319).                                                                                                           |
| Named counters taken off (`removeCounters`)                               | Criminal Enterprise, State of Madness                     | **Shown as** a counter change: the card rings, "−1 infamy" floats, the token lifts off with its last counter (PR 269).                                                                                                                                 |
| An interrupt of the villain's own that replaces damage or a scheme        | Norman Osborn, Green Goblin                               | **Shown as** an interrupt: stamped Forced Interrupt, what it stops stamped Interrupted (PR 267).                                                                                                                                                       |
| Indirect damage (`dealIndirectDamage`)                                    | Green Goblin's When Revealed, Pumpkin Bombs, others       | **Shown as** damage: the strike and burst on the hero. Split with an ally out: a question to divide it, each click counted on the character, then each struck in turn (browser-checked 2026-11-30, scene `pumpkin`).                                   |
| Encounter cards discarded off the deck, counted (`discardEncounterCards`) | Power Drain's set, Wicked Ambitions, both When Completeds | **Shown as** a mill: the top cards turn up and go to the discard pile, the card that did it named. The count ("Count boost icons · +3") is words only.                                                                                                 |
| A main scheme's When Completed                                            | Hostile Takeover, Unleashing the Mutagen                  | **Shown as** the stage advancing, the discard credited to the stage that completed (PR 261).                                                                                                                                                           |
| A boost card that acts at the end of the activation (`atEndOfActivation`) | Goblin Knight, Monster, Goblin Soldier, Goblin Thrall     | **Shown as** a card entering play, or shown and shuffled into the encounter deck (PR 261).                                                                                                                                                             |
| An encounter attachment on the player's own identity                      | All Tied Up, Media Coverage                               | **Shown as** an attachment: revealed, flies on ("equip" flight, measured), tucked beside the hero with its Action in its menu (PR 261).                                                                                                                |
| "Cannot ready" (`cannotReady`)                                            | All Tied Up                                               | **Designed** (2026-11-28): a lock on the card's plate; when a ready is stopped, the card is stamped \"Can't ready\" with \"All Tied Up\" under it.                                                                                                     |
| "Cannot change form" (`cannotChangeForm`)                                 | All Tied Up                                               | **Designed** (2026-11-28): the same lock on the hero's plate; the hero's menu says \"Can't ready or change form: All Tied Up.\"                                                                                                                        |
| A When Revealed resolved again (`repeatWhenRevealed`)                     | Media Coverage                                            | **Designed** (2026-11-28): before it resolves again, the revealed card is stamped \"Again\" with \"Media Coverage\" under it, and Media Coverage rings.                                                                                                |
| The villain heals                                                         | Regenerative Healing, Shock Therapy                       | **Shown as** healing: "+2 Healed" floats green on the villain, a heal burst, his health goes up. With nothing to heal, Regenerative Healing is stamped Surge. Browser-checked 2026-11-30 (scenes `shocktherapy`, `regenerative`, `regenerativesurge`). |

## Fixed on 2026-11-28: rules that stop or repeat something now say so

Both were failure pattern 6. They are built from the engine's rules, not the cards' names, so any later card with
"cannot ready", "cannot change form" or "resolve ... 1 additional time" gets them, on either side of the table.

1. **All Tied Up gave no reason.** Now: a lock on the plate of any card of the player's that a rule holds down
   (`BattleCard.held`); the hero's menu says "Can't ready or change form: All Tied Up."; and as the player phase ends,
   a card that would have readied and didn't is stamped "Can't ready" with the card whose rule it is under it
   (`BattleBeat.stayedExhausted`). Scene `tiedhero`.
2. **Media Coverage's repeat was anonymous.** Now: before a When Revealed resolves again, the revealed card is stamped
   "Again" with "Media Coverage" under it and Media Coverage rings (`BattleBeat.again`). Scene `mediacoverage`.

## Checked in the browser on 2026-11-30

Healing, the indirect split and the busiest table, each with a debug scene and measured in
`e2e/battle-goblin-table.spec.ts`:

1. **Villain healing** (`shocktherapy`, `regenerative`, `regenerativesurge`): shown. The boost icons counted for Shock
   Therapy are still words only ("Count boost icons · +2"); the discarded card is seen going to the pile.
2. **Indirect damage split** (`pumpkin`): shown. Each character is struck from Pumpkin Bombs in turn, about 1.5 s apart.
3. **Goblin Nation's busiest table** (`goblincrowd`: main scheme and four side schemes, six minions, Goblin Glider and
   Hysteria on the Goblin; failure pattern 10). Two things fixed:
   - a third row of schemes put Goblin Nation on the player's deck at every screen size. The schemes keep their two
     columns; the top row fills from the left (a fifth scheme top left, a sixth top right), and the hero's row and the
     player's piles step down into the room above the hand until the lowest scheme's label clears the deck
     (`table/layout.ts`, Adam's direction, 2026-12-01, after a three-column try he turned down). The browser test failed
     before the fix.
   - Hysteria was stamped "Nothing to do" just before dealing its extra boost card: an ability that changes the
     activation in progress (`modifyAttack`) works outside its own frame, so it is never idle now (`model.ts`; the
     mutagen audit checks it).
     Goblin Nation's +1 ATK shows as a "+1 ATK" pill on every Goblin and not on Scorpion.

Still open: the form change is left out of the hero's menu while barred (the menu's note says why); showing it barred
in place would be a new piece of the menu, for Adam to see first. A token whose number changes drops onto its card from
above: on the villain's top row it starts off the top of the screen (seen on the heal; every counter does it).

## The watcher's lists for this pack

- Silent, words only, engine events with no rule: none.
- Changes not played out by a beat of their own kind: one, known and recorded (`shown-baseline/*.played.json`). A
  player card played from the hand (01059) has no beat; the table flies it from the hand to its place itself.
- Before the watcher was tightened (2026-11-28) it reported this pack fully shown while the flip swapped in place.
  It now compares which side of a card is up and gates all four Goblin audit files on anything new that is borrowed
  or repainted. Proved by undoing the flip fix: the risky audit fails with "02006a | side | borrowed".
- The sweep never reveals All Tied Up itself (it is used as the quiet boost card, and is taken as one in its own
  game); the modules audit covers it. To fix in the sweep.

## Done?

- [x] Every card in an audit, both forms.
- [x] Everything new listed.
- [x] The watcher's lists empty or recorded.
- [x] Every standing rule's three moments (All Tied Up, Media Coverage: 2026-11-28).
- [ ] A debug scene and browser test for each new mechanic (the flip, healing, indirect damage, the crowded table:
      both; `tiedup`, `tiedhero`, `mediacoverage`: scene and audit test, no browser test).
- [ ] One whole game of each scenario played since the fixes (Risky Business: a partial game, both flips seen;
      Mutagen Formula: not played).

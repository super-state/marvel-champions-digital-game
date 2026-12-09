# The Wrecking Crew (scenario pack, Breakout): ledger

Started on 2026-12-04, before the pack is on the table. It is the next box on the scenario shelf after The Green Goblin
(released 2020-02-07, `room/places/scenario-catalogue.ts`), still padlocked there, and not in `VILLAINS` (`model.ts`).
This is the "before either pass" step of the skill: what is in it, and what is new. Every line below is _open_ until
Adam has seen how the table would show it.

**What is in it** (from `packages/content/src/data/twc/cards.ts`, `scenarios.ts`): one scenario, Breakout, and 69
cards, all encounter cards:

- the main scheme Breakout (1A setup, 1B; the players lose if it completes), set `wrecking_crew`;
- four villains, each two-sided (A for Standard, B for Expert): Wrecker 07002/07003, Thunderball 07017/07018,
  Piledriver 07032/07033, Bulldozer 07046/07047;
- four signature side schemes, one per villain: Day of Reckoning, Thunderstruck, Pile It On!, Clear the Road;
- four encounter decks of 15 cards, one per villain (sets `wrecker`, `thunderball`, `piledriver`, `bulldozer`).
  Each holds the shared cards (Held Hostage, Corrupt Prison Guard, Escaped Convict, Buddy System, Get Wrecked!, and
  I've Been Waiting For This! in three of them, Chaos In the Prison in three) and the villain's own cards: Wrecker's
  Magic Crowbar, Wrecker's Command, Crowbar Toss, Mystical Link, You're Dead Meat!; Thunderball's Ball and Chain,
  Radioactive Buildup, Energy Projectiles, Lightning Blast, Tactical Prowess; Piledriver's Distracting Taunts,
  Oversized Hands, Escape Plan, Pummel, Uncanny Resilience; Bulldozer's Bulldozer's Helmet, Ramming Speed, Bull Rush,
  Headbutt, Leading the Charge.
- No modular set (`modularSetCount: 0`), no environment, no obligation. Nemesis sets set aside.

**Rules:** the engine already plays it. `packages/cards/src/wave1/twc` has every card scripted and its 72 tests pass
(2026-12-04); `packages/engine/src/multi-villain.test.ts` covers the four-villain set-up. Upstream's
`bug-fix/breakout-pool-set-aside-619` (Deadpool's Dreadpool set at Breakout) is not in our line; it only matters once
Deadpool is on the table.

**Audits:** none yet.

## Initial board probe (2026-12-04)

Breakout added to `VILLAINS` in a scratch test only, dealt, and two villain phases driven under the watcher:

- **Only Wrecker is drawn.** The table's snapshot has one villain (`model.ts`, `state.villains[0]`); Thunderball,
  Piledriver and Bulldozer are in the engine's game but nowhere on the table: no card, health, stage, status or
  attachment.
- **The villain in the middle never changes.** After the second villain phase the engine's active villain was
  Thunderball; the table still showed Wrecker as the villain.
- **The active counter moving is silent.** The watcher: `event activeVillainChanged (no rule yet)`, unclassified.
- One encounter deck and one discard pile are drawn; the game has four of each.
- The four side schemes are drawn, with their threat, but nothing says whose each one is.
- A boost card discarded after Mystical Link was credited to Mystical Link's threat beat (borrowed).

## Presentation requirements at the initial board probe

From `new-mechanics.sh packages/cards/src/wave1/twc` (against Core and Green Goblin), plus `scenarios.ts` and the
cards' text.

| New here                                                                   | Cards                                                                                             | On the table                                                                                                                                     |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Four villains in play at once** (`multipleVillains`)                     | Breakout                                                                                          | **Open.** Only one is drawn. Needs a layout for four villains, each with its own side scheme and deck: Adam's call, sketched in a scene first.   |
| **The active villain** and its counter moving (`setActiveVillain`)         | Breakout 1B every round, Escaped Convict, Buddy System, Crowbar Toss, I've Been Waiting For This! | **Open.** Not shown at all; the table keeps the first villain in the middle. Needs a counter the player can see move, and a rule in the watcher. |
| **An encounter deck and discard pile per villain** (`perVillain`)          | every encounter card                                                                              | **Open.** One deck drawn. A card dealt or revealed has to come off the right villain's deck.                                                     |
| A villain schemes onto **his own side scheme** (`schemeThreatDestination`) | each villain                                                                                      | **Open.** Threat lands on a side scheme; the table must say whose scheme it is and why the main scheme didn't move.                              |
| A side scheme that **stays at 0 threat** and **can't leave play**          | the four signature schemes (`notDefeatedWithoutThreat`, `cannotLeavePlay`)                        | **Open.** A standing rule (skill, section b): thwarting it to 0 leaves it there, which looks like a bug unless the card says so.                 |
| A side scheme's **blow-up at 10 threat**, then back down to 3              | Hard Hitter, Gamma Blast, Pile Drive, Charge!                                                     | Probably **shown as** damage, stun, discard and mill, and a counter change. To check.                                                            |
| **Defeating one villain** without winning; win when all four are down      | `winCondition: allVillainsDefeated`                                                               | **Open.** Until now a villain defeated meant the game was won.                                                                                   |
| A question **between villains** (least or most threat; ties: first player) | Buddy System, Get Wrecked!, Escaped Convict, Breakout 1B (`pickVillainBy`)                        | **Open.** A villain is picked on the table by clicking him, so all four have to be drawn first.                                                  |
| A **villain that isn't active** schemes or attacks                         | Get Wrecked!, Crowbar Toss, Lightning Blast, Pummel, Bull Rush, Held Hostage                      | **Open.** The activation must come from his card, wherever he stands.                                                                            |
| An encounter attachment **on a side scheme**                               | Held Hostage                                                                                      | **Open.** Tucked on the scheme, with its Hero Action reachable there.                                                                            |
| Threat that can't be removed **by thwarting** (only)                       | Held Hostage                                                                                      | Probably **shown as** Countdown to Oblivion's lock on the threat pill, worded "by thwarting". To check.                                          |
| "**Players cannot attack other villains**" (`cannotAttack`)                | Distracting Taunts                                                                                | Probably **shown as** Guard's pick ("can't be attacked", with the reason). To check.                                                             |
| **Threat moved** from one scheme to another (`moveThreat`)                 | Tactical Prowess                                                                                  | **Open.** Threat should be seen travelling, not one pill dropping and another rising.                                                            |
| **Excess damage placed as threat** (`excessDamageAsThreat`)                | Radioactive Buildup                                                                               | **Open.** The overflow should go from the hit to Thunderball's scheme.                                                                           |
| **Status cards taken off** the villains (`removeStatus`)                   | Uncanny Resilience                                                                                | Probably **shown as** a status change. To check.                                                                                                 |
| **Discard a card at random** from hand as a cost                           | Magic Crowbar, Ball and Chain, Bulldozer's Helmet (`discardRandomFromHandCost`)                   | **Open.** The player should see which card the game picked, and that it was random.                                                              |
| Counting by **printed cost** or **different card types**                   | Headbutt, Leading the Charge (`printedCost`, `distinctCardTypes`)                                 | Words only so far, like Shock Therapy's boost-icon count. To check.                                                                              |
| A villain attack that **gains overkill**                                   | Bulldozer                                                                                         | **Shown as** overkill (Core Set, Rhino's cards). To check on Bulldozer.                                                                          |
| **Must defend with an ally**                                               | Ramming Speed (`mustDefendWithAlly`)                                                              | **Shown as** Klaw's Melter. To check.                                                                                                            |
| A villain with **Retaliate**                                               | Piledriver                                                                                        | **Shown as** the Retaliate pill and stamp (Ultron ledger, Concussion Blasters).                                                                  |
| **No modular set**                                                         | Breakout                                                                                          | **Open.** The table's deal assumes one recommended module (`VILLAINS.module`) and the Free Play tray a module slot.                              |

## Test plays (2026-12-04)

- 15 whole driven games (`BREAKOUT_FUZZ_GAMES=15`, all five heroes, every third on Expert): no crash, no stuck
  question. All lost, as the same bots lose every Green Goblin game too.
- One game played by hand as Spider-Man, rounds 1-3, Piledriver beaten with Nick Fury; and the end played through from
  `?scene=breakoutlate` (every villain on 2 HP): Wrecker, Thunderball, Piledriver and Bulldozer beaten in turn, won on
  the last ("allVillainsDefeated").
- Rules seen right: Buddy System revealing from the villain with the least threat, Distracting Taunts (+3 HP, only
  Piledriver can be attacked), Retaliate on an event attack, I've Been Waiting For This!, Clear the Road's Charge! at
  10 threat, a defeated villain's side scheme leaving the game, the active counter moving to the most threat, the win
  only after all four.
- Fixed: "nothing to do" stamped on every side scheme each time threat landed (PR 349); the other villains jumping
  places when one was beaten (a beaten villain now leaves his place empty).
- Waiting on Adam: the threat step saying "Threat" and then "+1 threat" (branch `claude/threat-said-once`).
- New, not yet on the list above:
  - With Distracting Taunts out (or one villain left), an attack goes to Piledriver with no question and no reason:
    the "can't attack other villains" rule is invisible (failure pattern 3, the game chose for the player).
  - The victory screen says "Spider-Man vs. Bulldozer / You defeated Bulldozer": it should name the scenario and all
    four.
  - Great Responsibility is offered five times every villain phase (the main scheme and each side scheme): right by the
    rules, but a lot of questions.
  - Late in the game the beaten villains' empty places leave a gap in the 2 by 2 block (for Adam to judge).
  - Seen once, to check: after the page reloaded mid-game (a code change), the restored game had paid for Mockingbird
    with Nick Fury instead of The Power of Justice.

## Playtest follow-up (2026-12-09)

- Breakout 1B now resolves after step one even when Great Responsibility replaces all the main-scheme threat.
  The regression gives Thunderball the highest-threat scheme, spends Great Responsibility, then checks all four
  schemes and the active counter before the attack.
- Pummel uses Piledriver's Tough status for the bonus on its own activation. Chaos in the Prison checks for surge
  after the upgrade discard. See the [FFG Wrecking Crew rulings](../../../../docs/rulings/rrg-1-0-to-1-4/14-wrecking-crew.md).
- The board groups the four villains in fixed slots, marks the active villain, and names the owner on each
  signature scheme's threat count. Held Hostage's lock explains its restriction on thwarting. On a 390 × 844
  portrait board the leftmost threat labels originally fell outside the viewport. The layout now keeps them in view.
- The Decks control lists every villain's remaining deck count and face-up discards. The mat uses a single physical
  stack for the active encounter deck. Dealing from a different villain's deck still uses that shared position.
- The simultaneous threshold scene (`?scene=breakoutthresholds&seed=7`) starts all four signature schemes at 9.
  End the turn and discard Spider-Tracer. All four threat pills reach 3, and the first player chooses which villain
  takes the active counter. Below 10, these four conditional effects correctly do nothing.
- In the staged Thunderball round, Radioactive Buildup converts the attack's 4 excess damage on Black Cat
  to threat on Thunderstruck. Tactical Prowess then moves 3 threat from Thunderstruck to Day of Reckoning.
  The board names the source and destination, and Day of Reckoning triggers at 10 and resets to 3.
- Get Wrecked! exposed a missing boost at the defense prompt. On Standard, deal Spider-Man seed 10, switch to
  hero form, end the turn, and decline to defend Wrecker. Piledriver attacks while Wrecker holds the counter.
  A fresh and a restored defense prompt should show Piledriver's boost on him.
- Tested all 24 elimination orders on Standard, Expert and Extreme in staged engine endgames. Extreme kept each
  villain's side scheme and its threat when moving from A to B. Free Play offers Standard and Expert.
- Free Play can switch from Breakout to Rhino and back, then deal all four villains without a modular set.
  The scenario tray now gets Breakout's scan from the same catalog as the shelf.
- Exercised 46 encounter card codes from their owners' decks in both hero and alter-ego form (92 targeted reveals).
  Mystical Link gave Thunderball +3 ATK in an extra attack. The regression checks that Wrecker gets the bonus
  and Thunderball deals only his own 1 damage. Four presentation warnings concern attribution of the boost
  discard after Mystical Link's choice.
- Played a controlled four-villain finish in Chromium, including nonactive targets. The victory screen named
  The Wrecking Crew. Three of 16 freshly dealt Captain Marvel and She-Hulk games defeated three villains and
  continued against the fourth. All 16 ended in a loss (9 knockouts, 7 main-scheme losses).
- Played 120 distinct deals with the automated 3D table player (80 Standard and 40 Expert, five starter heroes).
  All reached a loss: 82 player defeats and 38 completed main schemes, across 8,340 moves. Replayed the 12-deal
  group containing the payment failure after fixing it: 1,039 moves without a failure.
- The long run flagged an impossible One-Two Punch payment on seed 19612. A focused reproduction using two copies
  confirmed that queued events could ask for payment after resolving the first copy had readied She-Hulk, even
  when the second copy had already been spent. The fix rechecks the event before payment.
- Rechecked the reported Mockingbird payment in a fresh deal with Nick Fury and The Power of Justice in hand.
  Restoring during payment preserved the selected resource. After paying, restoring again left Nick Fury in hand.

## Open

The shared physical encounter stack and the four Mystical Link discard-attribution warnings remain. The
sweep exercised all encounter cards as reveals. It did not exercise every possible boost, standing ability,
and player response in every game state.

## Done?

- [ ] Every card in an audit, each side.
- [x] Everything new listed (this file).
- [ ] The watcher's lists empty or recorded.
- [ ] Every standing rule's three moments.
- [ ] Each failure pattern asked.
- [ ] A debug scene and a browser test for each new mechanic; one whole game played.

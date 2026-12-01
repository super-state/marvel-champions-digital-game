# The room: title screen, menus, heroes and deck building (plan)

_Adam asked for this on 2026-11-24 and said yes to it the same day, with the four assumed answers in "Adam's calls".
It is being built as separate tasks running side by side: "Who is building what" below says which task owns which
files. The session that wrote this plan keeps this document; a task reports what landed and does not edit it._

## The idea

The whole front of the game is one room. There is no menu screen: every menu choice is a place in the room, and
choosing it glides the camera there. The room is the one the campaign shelf already draws (a dim, warm games room: a
wooden table under a lamp, a shelf of game boxes on the back wall), grown to hold the other places.

![The room from above](room-map.svg)

| Stop | Menu choice      | What is there                                                                          | What you do there                                                                                 |
| ---- | ---------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| 1    | Title            | The doorway: the whole room in view, the game's name, your name and rank               | Press any button, then pick from the menu. Pointing at a choice leans the camera towards it.      |
| 2    | Campaign         | The scenario shelf on the back wall: every box with scenarios in it, then the table    | Pick a box on the road, then a hero; the box opens on the table and Play deals its next scenario. |
| 3    | Free Play        | A setup tray on the table: a slot each for scenario, module, difficulty, hero and deck | Build any game from what the road has unlocked, then Play: the pieces fly onto the mat as now.    |
| 4    | Heroes & Decks   | A bench on the left wall: a deck box per hero and a card binder                        | Pick a hero, pick or build a deck for them.                                                       |
| 5    | Trophies & Stats | A glass cabinet and a record board on the right wall                                   | See every achievement (earned ones lit, the rest in outline, each saying how) and your record.    |
| 6    | Settings         | The radio on the shelf                                                                 | Sound, music, controller, which side the card panel sits.                                         |
| -    | (Play)           | The mat                                                                                | The camera drops to the table and the game is dealt, as today.                                    |

How it behaves:

- Back (Escape, B on a pad) always goes one step back towards the doorway. Quitting a game returns to the doorway.
- The room shows your progress: stamps on beaten boxes, trophies filling the cabinet, the mat you chose lying on the
  table, a deck box for each hero you have. A new player's room looks bare; it fills up.
- Every choice is a real button laid over the 3D picture (as the shelf's are), so mouse, touch, keyboard and
  controller all work with the table's existing controller code, and a screen reader can read the menu.
- With "reduce motion" switched on, the camera fades between places instead of gliding.
- The look is our own design. The other games Adam remembers that move through a room are the pattern, not a model
  to copy.

## Campaign and Free Play

### The road (Adam, 27 Nov 2026)

The real game has no start-to-finish path through its boxes: the Core Set has no campaign, each big box since has its
own, and the small packs are one-off games. We make the thread that ties them together, and only that: inside a box,
its printed campaign is played as FFG wrote it.

- **Campaign is the road**, one long progression through the boxes in release order:
  1. **Prologue: the Core Set.** It has no printed campaign (three villains, five modules, two difficulties), so ours
     stands in: Rhino, then Klaw, then Ultron, each with its recommended module (Bomb Scare, Masters of Evil, Under
     Attack), on Standard. Beating all three opens the same path on Expert and the first chapter.
  2. **Chapters: each big box** (The Rise of Red Skull, The Galaxy's Most Wanted, The Mad Titan's Shadow and on), its
     printed campaign in its printed order, with its campaign log carrying things between games as its rulebook says
     ([docs/campaign-modes/](../campaign-modes/markdown/index.md) has every one). Finishing a chapter opens the next.
  3. **Side stories: the small packs** (The Green Goblin, The Wrecking Crew, The Once and Future Kang and the others).
     Each opens once the road reaches the box it came out after, as an optional one-off game; the road never waits
     on one.
  4. **Rewards:** finishing a chapter adds its two heroes to the bench; every scenario beaten on the road opens in Free
     Play; achievements and the record board track the long run.
- **On the shelf**, Campaign shows the road: boxes already reached are lit, later ones locked. Opening a box lists its
  scenarios in order: beaten ones ticked, the next one lit (that is what Play deals), later ones locked.
- **Free Play is earned through the road**: "build your own game" from what the road has opened, never more. Any
  scenario beaten on the road, any module and difficulty it has opened (all five Core Set modules, adding Legions of
  Hydra and The Doomsday Chair, and Expert, once the prologue is done), any hero and deck you have. A side story is in
  Free Play once it is open on the road. Replaying a beaten scenario is Free Play's job, not Campaign's.
- Free Play's slot is the **scenario**, shown with its villain's face, not the villain: the same villain can be in two
  scenarios (The Collector in Infiltrate and Escape the Museum), one scenario can have two villains (Tower Defense)
  or several (The Wrecking Crew, The Sinister Six), and Fear No Evil pairs a main scheme with a villain you choose.
- **Civil War is the odd box:** Leaders in place of a villain and a scenario you build yourself
  ([mc56](../campaign-modes/markdown/mc56_civil_war.md)). Where it sits on the road is decided when it comes in; the
  engine's scenario data assumes a villain today.
- Stringing your own villains into a campaign of your own is parked until the above is in.

Only the prologue is on the table today. The chapters need their boxes' cards, the campaign log and its carried-over
rules, which nothing on the table does yet: each chapter is a step of its own after 1.0.0, not part of this plan's
versions. The scenario shelf today lets you pick any scenario in any box; turning it into the road (locks, the lit
next scenario) is a step of its own.

The rules side can already do all of this (`coreScenario` takes `difficulty` and `modularSetIds`; the engine tests
play Expert Rhino). The 3D table can't yet: it always deals Standard with the recommended module, and has never shown the
Expert set's cards or the two other modules. Each of those needs the same card-by-card look the villains had.

## Heroes

Today the 3D table plays one hero, Spider-Man, with his Justice starter deck. The rules side already has all five
Core Set heroes and their starter decks:

| Hero           | Starter aspect | What it adds to the table's card pool               |
| -------------- | -------------- | --------------------------------------------------- |
| Spider-Man     | Justice        | In now                                              |
| Captain Marvel | Leadership     | Her 15 cards, her nemesis set, the Leadership cards |
| She-Hulk       | Aggression     | Her 15 cards, her nemesis set, the Aggression cards |
| Black Panther  | Protection     | His 15 cards, his nemesis set, the Protection cards |
| Iron Man       | Aggression     | His 15 cards, his nemesis set                       |

"A hero is in" means what it meant for Spider-Man: every card of theirs has been played on the 3D table and looks and
reads right (`deck-audit-player.test.ts` is that check for Spider-Man, 78 tests), their nemesis set too, and nothing
in the table's own code still assumes Spider-Man (the matchup title, the saved record and the deal in `model.ts`
name him today). The order above brings in a new aspect with each of the first three, so the whole Core Set card
pool is on the table after Black Panther: each starter deck holds every card of its aspect and all 11 basic cards
(checked against `starterDecks.ts` on 2026-11-24; the 44 aspect and basic cards are all in one starter or another).

The first new hero is the measure: how long Captain Marvel takes tells us how long the other three will. No estimate
before then.

## Deck building

The rules (Rules Reference v1.8, Appendix I, p. 50; checked by the rules-expert agent on 2026-11-24):

- 40 to 50 cards. The hero's own 15 cards are fixed (all of them, none swapped) and count towards the total.
- One aspect, plus basic cards.
- Up to 3 copies of a card by title, fewer where the card says so (the four "Power of" cards: 2; Energy, Genius,
  Strength: 1). No two copies of a unique card.
- How many copies come in one box is not a rule, so the builder doesn't limit by it.
- The obligation and the nemesis set are not part of the deck.

The engine already checks every one of these (`validateDeck` in `packages/engine/src/deck.ts`, with
`cardOfferedToDeck` and `copiesUpToLimit` to say what can still be added). The builder asks the engine and never
decides a rule itself. It is written new for the 3D table on top of those engine functions, not by importing the old
2D game's deck builder.

At the bench:

1. **Pick a hero**: the deck boxes stand in a row; the chosen one slides forward and opens.
2. **Pick a deck**: the starter deck, one of your saved decks, or New.
3. **Build** (redesigned 2026-11-30, Adam's yes to the deck builder design: the pool beside the deck, the hero's
   own cards apart):
   - A new deck chooses its aspect first (a tile per aspect); the aspect is then a badge beside the deck's name, and
     changing it says first how many cards it takes out.
   - Left, the pool: the aspect's cards and Basic's together, narrowed by chips for kind, cost and aspect-or-Basic,
     as big cards or a list (cost, name, kind, aspect, resources, traits, a copies picker).
   - Right, the deck: the total split ("15 Spider-Man + 25 yours"), the cost chart with the hero's cards striped,
     the hero's 15 as a locked band (with their obligation and nemesis, not in the deck), your own picks by kind, and
     a sample hand at the hero's hand size with the odds of an ally and a hero card.
   - One line at the bottom says in plain words whether the deck is legal and, if not, the one thing to fix first.
   - Controller: D-pad through the pool, A add, X take out, LB/RB kind, LT/RT cost, View cards/list, Menu sample
     hand, Y full size.
4. **Save** it under a name. It then shows as a deck box choice in Free Play and Campaign.

The builder can only offer cards the 3D table has been checked with, so it opens once all four aspects are in (after
Black Panther). Until then each hero plays their starter deck. It also makes pairings no starter deck has (Spider-Man
with Aggression), so its step ends with a few such games played through on the table.

## Achievements, stats and rewards

- **Worked out from the saved games, never stored**, the way villain unlocks already are. Nothing to farm or lose.
- **The cabinet** shows each as an object: lit when earned, an outline when not, saying how to earn it.
- **The record board** shows wins and losses by villain and by hero, fastest win, longest winning run.
- **Rewards change what you see, never how the game plays.** Mats first: the mat is drawn by code (`matPrint` in
  `table/parts.ts`), so a new mat is cheap. Later: card sleeves, tokens, things that appear in the room.
- A small "Achievement unlocked" pop-up at the table when one is earned.

A first list, Core Set only (names to be written with Adam):

| Family     | Achievements                                                                                      | Reward idea                 |
| ---------- | ------------------------------------------------------------------------------------------------- | --------------------------- |
| Villains   | Beat each villain (3); beat all three; each on Expert (3); all on Expert                          | That villain's mat          |
| Heroes     | Win with each hero (5); win with each aspect (4); every hero against every villain (15 stamps)    | That hero's mat             |
| Modules    | Win with each of the five modules                                                                 | A room decoration           |
| Decks      | Win with a deck you built; win with a 50-card deck                                                | A deck box style            |
| Feats      | Win on 1 hit point; win in 5 rounds or fewer; win without playing an ally; win without using Undo | Token styles                |
| For trying | Lose 10 games; lose in round 1; lose to the scheme 5 times                                        | Something silly in the room |

[docs/achievements.md](../achievements.md) is the old 2D game's design for the same thing: a good source of families
and names, not a plan we are bound to.

**Two things to do early, because games played before them can't count:**

1. A saved game today records hero, villain, result, reason, rounds, deck and version. Add: difficulty, modules, the
   hero's hit points and form at the end, allies played, whether Undo was used, and which card dealt the last blow.
   The old 2D game already works most of this out from the finished game (`packages/client/src/engine/game-summary.ts`,
   pure code): the table takes its own copy of what it needs, as the controller did, not a new import. The test
   site's `games` table is already live and is only created when missing, so the new facts go in one added column
   (a block of JSON) with a step that adds it to the live database, not in a changed table definition.
2. Games are only saved on the test site (its database). Adam's own table saves nothing, so his cabinet would be
   empty. Give the table one "record" with two homes: the test site's database for friends, this browser's storage
   on Adam's table. Saved decks use the same two homes.

## The order to build it, and the versions

**Changed by Adam on 2026-11-28.** Our one friend player had finished everything on the friend site, so the next
version is more to play (heroes and a new villain) rather than the room's extras. The friend site is on 0.2.10. Adam
counts these as 3, 4, 5 (the leading 0 is dropped in conversation; the version file keeps it):

| Version | What goes in                                                                                                                                                               |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.3.0   | **All five Core Set heroes, and the Green Goblin as a new villain** (his box on the shelf), with the flow that comes with it: choose your hero, then choose your scenario. |
| 0.4.0   | **Deck customization** (the deck builder and saved decks).                                                                                                                 |
| 0.5.0   | **Free Play and achievements** (the setup tray, the trophy cabinet and record board).                                                                                      |

- Between those, bug-fix versions go up on the side and bump the last number (0.3.1, 0.3.2 ...).
- Free Play, the trophies and the deck builder are already built on the main line (see "Where it has got to"). A
  version that reaches friends before their turn must keep them out of a friend's reach.
- Every friend's game is kept on the test site from 0.2.0 on, and the achievements and stamps (each hero against each
  villain) are worked out from those saved games, so achievements in 0.5.0 count games played long before it. The
  fuller facts per game (difficulty, modules, hit points, allies, Undo, the last blow) and the whole-game replay are
  kept only from the first version shipped after 0.2.10.

The order this plan first had (kept for the record, replaced by the table above):

| Version | What goes in                                                                                                                                                                                                    | Needs |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| 0.3.0   | **The room.** Title in the doorway, the camera gliding between places, Campaign on the shelf, Settings on the radio. Saved games start recording the extra facts, and Adam's own table starts keeping a record. | -     |
| 0.4.0   | **Free Play.** The setup tray; Expert; the two other modules.                                                                                                                                                   | 0.3.0 |
| 0.5.0   | **Trophies & Stats.** The cabinet, the record board, the first achievements, the pop-up, the first mats.                                                                                                        | 0.3.0 |
| 0.6.0   | **Captain Marvel**, and choosing a hero at the bench (starter decks only).                                                                                                                                      | 0.3.0 |
| 0.7.0   | **She-Hulk.**                                                                                                                                                                                                   | 0.6.0 |
| 0.8.0   | **Black Panther.** The whole Core Set card pool is now on the table.                                                                                                                                            | 0.6.0 |
| 0.9.0   | **The deck builder**, and saved decks.                                                                                                                                                                          | 0.8.0 |
| 1.0.0   | **Iron Man.** Core Set complete: five heroes, three villains, five modules, Expert, deck building.                                                                                                              | 0.6.0 |

- The heroes touch different files from the room (the heroes are mostly `model.ts`, the table's card handling and
  tests; the room is the shelf's files), so a hero and a room step can be built at the same time as separate tasks.
  Both touch the page (`page/`, split by area from `main.ts` on 30 Nov 2026): check nobody else is mid-edit on the
  same file there.
- Adam's daily fixes go on as now and bump the last number. The numbers above are what the friend site gets.
- A change to the numbering, for Adam to accept: until now the middle number went up only for a new hero or villain.
  Here the room, Free Play and Trophies each take one too, so that 1.0.0 still lands on "Core Set complete".

How the room is built (for whoever builds 0.3.0):

- Grow the shelf's own scene; don't add another renderer. `boxes/boxes.ts` (1,569 lines) already has the room, the
  lights and a camera that eases between three views (`CAM_SHELF`, `CAM_OPEN`, `CAM_GAME`). First move it, unchanged,
  into a `room/` folder split into the room itself, the camera and one file per place; then add places.
- Each place is a camera position and aim, the things standing there, and its buttons. `?room=trophies` (like
  today's `?open=klaw`) jumps straight to a place for checks and screenshots.
- Draw only what is in view, and build a place's things the first time the camera heads there, so the title appears
  fast on a phone.
- A browser test with `battle` in its name walks the room with keyboard and controller.

## Where it has got to (25 Nov 2026, after round two)

| Step  | What                    | State                                                                                                                                                              | Pull requests                          |
| ----- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| 0.3.0 | The room and title      | In: `room/`, the title in the doorway, the menu, Campaign, the radio. Every place in the room is filled.                                                           | 127, 133, 134                          |
| 0.3.0 | The record ("do early") | In: more facts per game (one added column on the test site), a record on Adam's own table too.                                                                     | 128                                    |
| 0.4.0 | Free Play               | In: difficulty and modules in the deal, Expert and the two modules audited, the tray, three games played and their fixes.                                          | 136, 137, 138, 143, 145                |
| 0.5.0 | Trophies & Stats        | In: the cabinet with all 32 achievements, the record board, a mat for each villain beaten, chosen at the cabinet.                                                  | 128, 141, 148                          |
| 0.6.0 | Captain Marvel          | In: her deal and audit (64 tests with Leadership), played against all three villains, chosen at the bench.                                                         | 125, 131, 135                          |
| 0.7.0 | She-Hulk                | In: her deal, her audit (22 tests) and the Aggression cards' (65), played against all three villains.                                                              | 144, 147                               |
| 0.9.0 | The deck builder        | In, ahead of its turn: opened at the bench, a hero's saved decks listed and dealt in Campaign and Free Play. Justice, Leadership and Aggression are open to build. | 126, 129, 132, 140, 142, 146, 149, 150 |

Still to check, by a person or a later task:

- A real controller and a real phone in the room; how fast the title appears on a phone. Only a simulated pad and a
  phone-sized window have been tried.
- A win. About a dozen whole games were played across the tasks and all were lost, by the play and not the table. Round
  three replaces "play until one is won" with a win driven by a test, for every hero.
- The whole release check (`pnpm table:check`): nothing since 0.2.2 had been through it when round two ended. Round
  three runs it first.
- That Cloudflare's database accepts the record's column check when a version is next shipped (it falls back to adding
  the column and ignoring "already there").
- The Doomsday Chair's M.O.D.O.K. never came out in a played game: checked by tests only.

Sizing: Captain Marvel took about 3 hours and She-Hulk about 2¼, because the shared audit driver, the fuzz list and the
cost-pick screen were already there. Every problem in both was in how the table shows things (abilities a deck uses
that earlier decks never did, and wording), none in the rules engine.

### Campaign's play flow (Adam, 27 Nov 2026)

Campaign is three steps, each its own place to stand: **pick a scenario** from a shelf of every box with scenarios in
it (the Core Set and campaign boxes big, scenario packs small, each with its real front where we have one), **pick a
hero** at the hero shelf, then **unbox** at the table: the scenario's box and the hero's deck box open, and Play rolls
the mat on. Built in three slices: the scenario shelf first (`room/places/scenario-shelf.ts`), then the hero step,
then the hero's deck box at the table. Back goes one step at a time. With the road (see "The road", same day), the
first step becomes picking a box: the box offers only its next scenario, and boxes not yet reached stay locked.

## Who is building what (round three, from 25 Nov 2026)

The last building round: the two heroes left, and the "still to check" list.

| Task                                                | Owns                                                                                                                                                                             | Leaves alone                                |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------- |
| Black Panther, and a driven win for every hero      | his line in `HEROES` and the fuzz list, his audit and the Protection cards', Protection in `decks/table-pool.ts`, a browser test that wins as each hero in `HEROES`              | `room/`, the Free Play tray                 |
| Iron Man                                            | his line in `HEROES` and the fuzz list, his audit, table fixes his cards need                                                                                                    | `room/`, the Free Play tray, `decks/`       |
| The release check, then the Stampede banner         | running `pnpm table:check` on the main line and fixing what fails (any file, small fixes); the reveal banner that names the wrong card's owner (`model.ts`)                      | new features                                |
| The room: everything open on Adam's table, the tray | the gate override and "see it as a friend" switch, the chosen mat on the room's table, `room/places/free-play.ts` (hero piece from `HEROES`, several modules), the record's line | `model.ts`, the hero audits, `unlockedFrom` |

- Each hero task lands its one line in `HEROES` and in the fuzz list as its own tiny pull request first, then adds to
  the shared audit driver without restructuring it.
- `model.ts` is shared and large, and so are `page/present.ts` and `table/layout.ts` (the old `main.ts` and `table.ts`
  were split by area on 30 Nov 2026): small pull requests, merged often, and the main line merged into the branch
  before each push.
- This PC (Nimbus) has 16 GB of memory and little disk: four tasks at once is the ceiling. While working, run only the
  test file being changed. Anything heavy (a push with its check, the type check, a whole test run) takes its turn
  through `bash scripts/heavy-turn.sh <command>`; `VITEST_MAX_WORKERS=3` in front of a push keeps its check inside
  the memory there is. No production builds, no kept test recordings.
- Each task previews on its own port, never 5173 (Adam's own table), and does not commit a changed
  `.claude/launch.json`.

After round three, what is left is Adam's: a look at the room on a real controller and phone, and the word to ship.
One version to the friend site would carry everything since 0.2.2; its number is his call (1.0.0 if all five heroes
are in and the release check passes).

## Adam's calls

| #   | Question                                              | This plan assumes                                                                                                                                                                                                                                                                            |
| --- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | What is "Campaign" for the Core Set?                  | The three villains in order, then again on Expert. Free Play is where you build your own game. Building your own campaign comes later. (Today the shelf's code calls each villain's box a "campaign"; here the campaign is the run of all three.)                                            |
| 2   | What does the room look like?                         | The dim, warm games room the shelf already has, our own design, filling up as you earn things.                                                                                                                                                                                               |
| 3   | Room first or heroes first?                           | The room first (0.3.0), heroes alongside from 0.6.0, the deck builder once Black Panther is in.                                                                                                                                                                                              |
| 4   | Do locks apply to Adam too?                           | Friends unlock by playing. Adam's own table has everything open, with a switch to see it as a friend does.                                                                                                                                                                                   |
| 5   | Does a Free Play or Expert win open the next villain? | Yes, as on the friend site today: any win against a villain, in any mode or difficulty, opens the next one and earns its mat. The record shows Standard and Expert apart.                                                                                                                    |
| 6   | How many modules can Free Play add?                   | Several at once, as the rules allow.                                                                                                                                                                                                                                                         |
| 7   | Is Free Play open from the start or earned?           | Decided by Adam, 27 Nov 2026: earned through the road. Campaign is one progression through the boxes in release order (the Core Set as prologue, each big box's printed campaign as a chapter, small packs as side stories); Free Play offers only what the road has opened. See "The road". |

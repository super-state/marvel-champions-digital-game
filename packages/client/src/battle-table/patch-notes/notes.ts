/**
 * The patch notes players read when the table opens on a version they haven't seen (Adam, 2026-11-25: "user friendly
 * and easy to understand"). Newest first. One entry per version in `test-site/table-version.json`: bumping that file
 * without an entry here fails `patch-notes.test.ts`.
 *
 * Written for players, not for us: what they will notice, in their words. No file names, no test or tooling changes,
 * nothing only Adam's own table has (Sound Studio, the play hook). A line or two per change; three to five changes a
 * version is plenty.
 */

export type ChangeKind = "new" | "better" | "fixed";

export interface Change {
  readonly kind: ChangeKind;
  readonly text: string;
}

export interface PatchNote {
  /** As in `table-version.json`, e.g. "0.2.6". */
  readonly version: string;
  /** A few words that sum the version up. */
  readonly title: string;
  readonly changes: readonly Change[];
}

export const PATCH_NOTES: readonly PatchNote[] = [
  {
    version: "0.5.0",
    title: "Take on The Rise of Red Skull",
    changes: [
      {
        kind: "new",
        text: "Play as Hawkeye or Spider-Woman with their starter decks, or bring a deck you built.",
      },
      {
        kind: "new",
        text: "Face Crossbones, Absorbing Man, Taskmaster, Zola and Red Skull as five standalone Free Play scenarios with their recommended encounter sets.",
      },
      {
        kind: "new",
        text: "Open Decks to see how many cards remain in scenario piles and inspect their public discards.",
      },
    ],
  },
  {
    version: "0.4.0",
    title: "Take on the Wrecking Crew",
    changes: [
      {
        kind: "new",
        text: "Choose Breakout in Free Play to face Wrecker, Thunderball, Piledriver and Bulldozer together. Defeat all four to win.",
      },
      {
        kind: "better",
        text: "Follow the active counter as it moves between villains. Each side scheme names its owner, and Decks lets you inspect each villain’s discard pile.",
      },
      {
        kind: "better",
        text: "Watch Tactical Prowess move threat between schemes and Radioactive Buildup turn excess damage into threat on Thunderstruck.",
      },
      {
        kind: "fixed",
        text: "In Heroes & Decks, picking a hero on a slow display now brings up their Play as button promptly.",
      },
      {
        kind: "fixed",
        text: "When two copies of One-Two Punch answer the same attack, the game stops asking for payment once She-Hulk is ready.",
      },
    ],
  },
  {
    version: "0.3.5",
    title: "Read any card from the controller",
    changes: [
      {
        // Four, 2026-12-04, playing on a ROG Xbox Ally.
        kind: "new",
        text: "On a controller, hold LT to see the card you are on big enough to read, with its health, threat and counters under it. Move around while you hold it to read the next card; let go and it is gone. LT with A, X, Y or B still attacks, thwarts, recovers or changes form.",
      },
      {
        // PR 337.
        kind: "fixed",
        text: "While Iron Man flies, Powered Gauntlets and Mark V Helmet say what they really do; a scheme with a crisis icon is marked as clearly as a guard minion; and Other side in the card panel works for Norman Osborn and Criminal Enterprise.",
      },
      {
        // PRs 338 to 340.
        kind: "better",
        text: "Building a deck is easier: the hero's own cards sit apart, one pool of cards with quick filters, a list to scan, and a sample hand at your hero's hand size.",
      },
      {
        // PR 341.
        kind: "fixed",
        text: "On a crowded table your piles stay in line and two rows of minions line up neatly; Green Goblin's two rows of schemes fit, and Hysteria no longer says there is nothing to do when there is.",
      },
    ],
  },
  {
    version: "0.3.4",
    title: "Pick up where you left off",
    changes: [
      {
        // PR 326.
        kind: "new",
        text: "Your game is kept as you play. Reload the page and you are straight back in it; close the tab and come back later, and Continue at the top of the menu picks it up.",
      },
      {
        // PR 329.
        kind: "new",
        text: "If the table ever breaks mid-game, a small notice offers to send a report (add a few words, or none) or to reload. Nothing is sent unless you press Send.",
      },
      {
        // PR 330.
        kind: "better",
        text: "The table opens sooner: it has less than half as much to load before the first card is dealt.",
      },
      {
        // PR 334.
        kind: "better",
        text: "Fewer short freezes during play, most of all on busy villain turns and the first time a card is played.",
      },
    ],
  },
  {
    version: "0.3.3",
    title: "Play it again",
    changes: [
      {
        // PR 323 (friends couldn't replay a beaten scenario: it pointed to Free Play, still to come).
        kind: "fixed",
        text: "Scenarios you have beaten can be played again from Campaign, as often as you like, alongside the next one on the road.",
      },
      {
        // PR 322.
        kind: "fixed",
        text: "A card's stat changes now sit beside the stat they change, so they no longer cover its DEF.",
      },
      {
        // PR 322.
        kind: "better",
        text: "When a hero gains a trait for a while (Iron Man's Rocket Boots make him Aerial), the card shows it until it wears off.",
      },
    ],
  },
  {
    version: "0.3.2",
    title: "A quicker start",
    changes: [
      {
        // PR 314.
        kind: "better",
        text: "The room is ready a little sooner: the hero boxes on the shelf are lighter to load, and a box you pick still comes up close as sharp as ever.",
      },
      {
        // PR 315.
        kind: "fixed",
        text: "When a card raises or lowers a character's hit points (Mark V Armor, Rocket Boots, The “Immortal” Klaw), the health number under the card changes as the token lands, not later.",
      },
      {
        // PR 316.
        kind: "fixed",
        text: "Iron Man's Futurist discards only the cards Tony looked at: when the deck runs out and is shuffled, nothing is discarded from the new deck.",
      },
    ],
  },
  {
    version: "0.3.1",
    title: "The room, ready when you are",
    changes: [
      {
        // PR 312 (Adam on the ROG Ally: the shelf boxes appeared seconds after the room).
        kind: "fixed",
        text: "The room no longer fills in after it appears: it waits behind a short “Loading…” until every box is on its shelf.",
      },
    ],
  },
  {
    version: "0.3.0",
    title: "Five heroes and the Green Goblin",
    changes: [
      {
        kind: "new",
        text: "Four more heroes join Spider-Man: Captain Marvel, She-Hulk, Black Panther and Iron Man, each with their own deck.",
      },
      {
        kind: "new",
        text: "The Green Goblin is here, in his own box on the shelf, with both his scenarios: Risky Business and Mutagen Formula.",
      },
      {
        kind: "new",
        text: "The game now opens in a room. Choose Campaign, take a scenario box off the shelf, then pick your hero from the shelf of deck boxes.",
      },
      {
        kind: "better",
        text: "More of what happens is shown on the table: cards that turn over really turn over, counters coming off are seen leaving, an interrupt names the card that stops something, and cards discarded one by one land on their pile.",
      },
      {
        kind: "better",
        text: "Costs show the printed resource symbols, both in the bar and on the cards that can pay them, and a boost card says “Boost effect” as it fires.",
      },
      {
        kind: "better",
        text: "The scenario and hero shelves load faster, and opening a scenario box no longer freezes for a moment.",
      },
      {
        kind: "fixed",
        text: "Cards discarded off the encounter deck now turn over showing the orange encounter back, upright, instead of a blue player back lying sideways.",
      },
      {
        kind: "new",
        text: "Free Play, Heroes & Decks and Trophies & Stats are on the menu as “Coming soon”.",
      },
    ],
  },
  {
    version: "0.2.10",
    title: "Read before you choose",
    changes: [
      {
        // Issue 215 (a player's idea): branch claude/preview-other-side.
        kind: "new",
        text: "See your hero card’s other side before you flip: point at “Change to …” in your hero’s actions, or press Other side on the card in the card panel.",
      },
      {
        // PRs 212, 213.
        kind: "better",
        text: "New versions arrive between matches, never during one: when you go back to the boxes or play again, the game picks up the latest version by itself.",
      },
      {
        // Issue 210 (a player's report): branch claude/choice-keeps-targets-sharp.
        kind: "fixed",
        text: 'When a card makes you choose (Ultron\'s "threat or a Drone"), the cards your choice would change stay in focus, so you can read the threat or health before you pick.',
      },
      {
        // Issue 217 (a player's report): branch fix/217-hand-readable-choose-one.
        kind: "fixed",
        text: "When a card asks you to spend resources or take its other choice (Android Efficiency, Sonic Boom), your hand rises clear of the dimming, so you can see what you could pay with before you choose.",
      },
      {
        // Issue 222 (a player's report): pick PR 226 (the fix), 229 (its dev scene), 234 and branch claude/swarm-no-hero-short (the "No hero" stamp).
        kind: "fixed",
        text: 'Swarm Attack only sends Drones at your hero. Revealed while you are in alter-ego form, no Drone attacks you: the top card of your deck becomes a new Drone instead, as the card says, and the card is stamped "No hero".',
      },
      {
        // Issue 210, the same branch.
        kind: "better",
        text: "Hovering a card in play shows its numbers as they are right now under its picture, as wide as the card: the threat on a scheme, the health left, and any counters.",
      },
      {
        // Branch claude/asking-card-outline.
        kind: "better",
        text: "The card asking you to choose has a violet outline, so you can tell at a glance which card is acting.",
      },
      {
        // Branch claude/no-stray-reticle.
        kind: "fixed",
        text: "An attack's target no longer appears on your hero early: it shows when the attacker actually turns on you, not while threat from the step before is still landing.",
      },
      {
        // PRs 216, 219.
        kind: "better",
        text: "A crowded table uses its space: with a lot of minions out, the encounter deck moves out to the corner of the mat, and the minions stand much bigger and closer together.",
      },
      {
        // Branch claude/dock-right-gap.
        kind: "fixed",
        text: "The bar asking you to choose no longer leaves extra space after the last choice: it sits evenly in its frame.",
      },
      {
        // PR 228.
        kind: "better",
        text: "No more empty strip of mat above the villain at the start of a game: until the first encounter card is discarded, the table sits higher and the cards are bigger.",
      },
    ],
  },
  {
    version: "0.2.9",
    title: "Paying, made plain",
    changes: [
      {
        // PRs 206, 208.
        kind: "fixed",
        text: "Paying for something like Sonic Boom now takes only the cards it asks for. Before, it let you spend six cards when it needed three.",
      },
      {
        // PR 208.
        kind: "better",
        text: "While you pay, the symbols it needs light up as you pick cards, each picked card shows the symbol it pays, and cards that can't help any more go dark.",
      },
      {
        // PR 209.
        kind: "better",
        text: "Resource symbols on the table now look exactly like the ones printed on the cards.",
      },
      {
        // PR 199.
        kind: "better",
        text: "Five threat on a scheme becomes one big 5 token, so threat is easy to count at a glance.",
      },
      {
        // PR 201.
        kind: "better",
        text: "A boost card flies straight in under the villain, even past a minion standing beside them.",
      },
      {
        // PR 130.
        kind: "fixed",
        text: "A card coming onto the table goes round a card held up in the air instead of flying straight through it.",
      },
      {
        // PR 154.
        kind: "fixed",
        text: "The banner no longer says a card was brought in by another when it was simply dealt to you.",
      },
      {
        // PR 143.
        kind: "fixed",
        text: 'An ally hurt by its own attack or thwart now "takes 1 damage" instead of dealing damage to itself, and Aunt May\'s button says what she does.',
      },
      {
        // PR 159.
        kind: "fixed",
        text: "Electric Whip Attack's question names the card and asks you to choose an upgrade to discard.",
      },
    ],
  },
  {
    version: "0.2.8",
    title: "Clearer choices",
    changes: [
      {
        // PRs 193, 195 (Adam, 2026-11-25).
        kind: "better",
        text: "When an encounter card makes you choose, like Android Efficiency's boost (pay a resource or take a Drone), it stays in front of you with its name on the question, and each choice is its own button.",
      },
      {
        // PRs 195, 202, 203, 205 (Adam, 2026-11-26).
        kind: "better",
        text: "Choosing to pay lights up everything that can pay, on the table and in your hand, and the card moves up out of the way. Back takes you to the choice again.",
      },
      {
        // PR 202 (Adam, 2026-11-26).
        kind: "fixed",
        text: "Cards you can pick are never left in the dark while the table asks you something.",
      },
      {
        // PR 196 (Adam, 2026-11-26: "lets put this into next release").
        kind: "fixed",
        text: "A side scheme now lands on the table empty and gets its threat one step at a time, as the table counts it. Before, Drone Factory landed with all its threat at once, then lost some and got it back.",
      },
    ],
  },
  {
    version: "0.2.7",
    title: "A smoother shelf",
    changes: [
      {
        kind: "better",
        text: "At the villain boxes, the camera now drifts gently after your mouse instead of jumping to it.",
      },
    ],
  },
  {
    version: "0.2.6",
    title: "Numbers you can trust",
    changes: [
      {
        kind: "fixed",
        text: "Health and threat counters always show the real number. Before, a counter could show the wrong total for a moment until the table caught up.",
      },
    ],
  },
  {
    version: "0.2.5",
    title: "Tell us what went wrong",
    changes: [
      {
        kind: "new",
        text: "Report a bug: open the menu and press Report a bug at the bottom. Say what happened in your own words; what's on the table is sent along with it.",
      },
      {
        kind: "fixed",
        text: "An Ultron Drone arriving in the middle of a move no longer counts the scheme's threat twice.",
      },
    ],
  },
  {
    version: "0.2.4",
    title: "Clearer choices",
    changes: [
      {
        kind: "better",
        text: "When Guard stops you attacking the villain, the table explains why: a minion with Guard has to be dealt with first.",
      },
      {
        kind: "new",
        text: "Cards that search your deck now lay the cards out so you can see them and pick one.",
      },
      {
        kind: "better",
        text: "When a card asks you to pick, the question uses that card's own words.",
      },
    ],
  },
  {
    version: "0.2.3",
    title: "Your hand, your way",
    changes: [
      {
        kind: "new",
        text: "Drag a card along your hand to put your cards in the order you like.",
      },
      {
        kind: "fixed",
        text: "A card you start to play and then cancel or undo goes back to the same place in your hand.",
      },
    ],
  },
  {
    version: "0.2.2",
    title: "Faster pictures",
    changes: [
      {
        kind: "better",
        text: "Card pictures start loading as the game is dealt, so cards no longer turn over blank while they download.",
      },
      {
        kind: "fixed",
        text: "Copy link works even when your browser won't let the page use the clipboard.",
      },
      {
        kind: "better",
        text: 'Shared links now say "Marvel Champions" instead of the last matchup played.',
      },
    ],
  },
  {
    version: "0.2.1",
    title: "Your own record",
    changes: [
      {
        kind: "new",
        text: "Your own player link: open it on any device and your games come with you.",
      },
      {
        kind: "new",
        text: "Every game is saved. Beat a villain to unlock the next one: Rhino, then Klaw, then Ultron.",
      },
      {
        kind: "fixed",
        text: "On MacBooks and in Safari: the card panel fits short windows, the blur behind pop-ups works, and shortcuts show Mac key names.",
      },
      {
        kind: "fixed",
        text: "Discard piles and deck counts no longer cover other cards.",
      },
    ],
  },
  {
    version: "0.2.0",
    title: "Klaw and Ultron arrive",
    changes: [
      {
        kind: "new",
        text: "Two new villains: Klaw, and Ultron with his Drones that fly off your own deck to fight for him.",
      },
      {
        kind: "new",
        text: "The villain boxes: pick a box from the table, and the mat rolls out as each piece lands on it.",
      },
      {
        kind: "better",
        text: "When a card asks you to put enemies in order, each one shows its number as you pick.",
      },
    ],
  },
  {
    version: "0.0.1",
    title: "The first game",
    changes: [
      { kind: "new", text: "Spider-Man against Rhino on a 3D table." },
      { kind: "new", text: "Sound effects for cards, hits and threat, and confetti when you win." },
    ],
  },
];

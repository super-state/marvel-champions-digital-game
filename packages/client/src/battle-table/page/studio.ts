/**
 * Sound Studio's demo scenes (dev server only, `?studio`).
 */
import { sfx, type SoundName } from "../sound.js";
import { ACTIVATION_MS, EXHAUST_MS, READY_MS } from "../table.js";
import { type Beat, endTurnButton, gameOver, sleep, type Snapshot } from "./dom.js";
import { displayedHand, state } from "./state.js";
import { present, presenting } from "./present.js";
import { clearFormHint, showPlayHint } from "./reading.js";
import { table } from "./deal.js";
import { playDrawSounds, showOutcome } from "./outcome.js";
import {
  activationRing,
  dropBoostBurst,
  flashDefeatedCard,
  showBoost,
  stampCard,
  surgeBurst,
} from "./present-effects.js";
import { render } from "./render.js";

// ── Sound Studio (dev server only, `?studio`) ─────────────────────────────────────────────────────────────────────
// The studio page (`battle/studio.html`) shows this table in a frame and asks it to act out one moment at a time, so a
// sound can be lined up with what it goes with. Each demo goes through the same code the game does (`present`'s
// beats where it can), so the sound fires at its real place; the table is put back from the game state afterwards.
export async function studioDemo(name: string): Promise<boolean> {
  if (!table || presenting) return false;
  // The Sound Studio plays made-up beats (a hit, threat) that the game never had: the numbers they move are not checked.
  studioPlaying = true;
  try {
    return await studioScene(name);
  } finally {
    studioPlaying = false;
  }
}

/** True while the Sound Studio plays a made-up moment on the table (`studioDemo`). */
export let studioPlaying = false;

async function studioScene(name: string): Promise<boolean> {
  if (!table) return false;
  const hero = state.hero.id;
  const villain = state.villain.id;
  const scheme = state.enemyCards.find((card) => card.type === "main_scheme")?.id ?? villain;
  const beat = (part: Partial<Beat>) => ({ text: "", ...part }) as Beat;
  const attack = (amount: number) => [
    beat({ attackAim: { source: villain, target: hero } } as Partial<Beat>),
    beat({ hit: { source: villain, target: hero, amount } } as Partial<Beat>),
  ];
  // A stand-in encounter card for the reveal demos: an encounter card's own picture where one is to hand.
  const looks = [...state.encounterDiscard, ...state.enemyCards].find(
    (card) => card.art && card.id !== villain && card.type !== "main_scheme" && !card.landscape,
  );
  const fake = { id: "studio-card", name: "Studio card", art: looks?.art ?? state.villain.art, landscape: false };
  switch (name) {
    case "whoosh":
    case "hit":
      await present(attack(2));
      break;
    case "hit-heavy":
      await present(attack(5));
      break;
    case "block":
      await present(attack(0));
      break;
    case "threat":
      await present([beat({ threat: { scheme, delta: 1 }, enemy: true } as Partial<Beat>)]);
      break;
    case "thwart":
      await present([beat({ threat: { scheme, delta: -1 } } as Partial<Beat>)]);
      break;
    case "phase-hero":
    case "whoosh-big":
      await present([beat({ phase: "hero" } as Partial<Beat>)]);
      break;
    case "phase-villain":
      await present([beat({ phase: "villain" } as Partial<Beat>)]);
      break;
    case "heal":
      await present([beat({ statusChange: { id: hero, name: "damage", delta: -1 } } as Partial<Beat>)]);
      break;
    case "status":
      await present([beat({ statusChange: { id: villain, name: "stunned", delta: 1 } } as Partial<Beat>)]);
      break;
    case "boom":
      await present([beat({ defeat: `${state.villain.name} defeated` } as Partial<Beat>)]);
      break;
    case "defeat":
      stampCard(villain, "Defeated");
      await flashDefeatedCard(villain);
      await sleep(900);
      break;
    case "ability":
      table.activateWhenRevealed(villain);
      sfx.play("ability");
      await sleep(ACTIVATION_MS);
      break;
    case "surge":
      stampCard(villain, "Surge!", "surge");
      await surgeBurst();
      break;
    case "boost":
      await showBoost({ id: villain, name: state.villain.name, boost: { icons: 2 } } as NonNullable<Beat["reveal"]>);
      dropBoostBurst(villain);
      break;
    case "turn": {
      const exhausted = !!state.hero.exhausted;
      table.turnCards([{ id: hero, exhausted: !exhausted }]);
      sfx.play("turn");
      await sleep(EXHAUST_MS + 500);
      table.turnCards([{ id: hero, exhausted }]);
      await sleep(READY_MS);
      break;
    }
    case "draw": {
      // Five cards drawn, as at the end of a turn: they leave the hand at once, then fly in off the deck.
      const drawn = displayedHand.slice(-5);
      if (!drawn.length) return false;
      const kept = displayedHand.slice(0, displayedHand.length - drawn.length);
      // Both in one go: anything that redraws the hand in between would put the cards straight back.
      table.showDraw(kept, [], state.deckCount + drawn.length);
      table.showDraw(
        displayedHand,
        drawn.map((card) => card.id),
        state.deckCount,
      );
      playDrawSounds(drawn.length);
      await sleep(900 + drawn.length * 180);
      break;
    }
    case "draw-land":
      return studioDemo("draw");
    case "deal":
      table.dealEncounter(fake.id);
      sfx.play("deal");
      await sleep(1300);
      table.retireEncounter(fake.id);
      await sleep(600);
      break;
    case "place":
    case "cancel":
    case "vanish":
      // A revealed card, then what happens to it: it lands by the villain, is cancelled, or is removed from the game.
      table.revealEncounter(fake);
      await sleep(1000);
      if (name === "place") {
        table.parkEncounter(fake.id);
        sfx.play("place");
        await sleep(1100);
        table.retireEncounter(fake.id);
      } else if (name === "cancel") {
        table.flickerCancelled(fake.id);
        stampCard(fake.id, "Cancelled");
        sfx.play("cancel");
        await sleep(900);
        table.retireEncounter(fake.id);
      } else {
        sfx.play("vanish");
        await sleep(table.evaporate(fake.id) || 600);
      }
      await sleep(600);
      break;
    case "play": {
      const card = displayedHand[0];
      if (!card) return false;
      table.stageEvent(card);
      sfx.play("play");
      await sleep(1200);
      break;
    }
    case "discard": {
      const cards = displayedHand.slice(0, 2).map((card) => card.id);
      if (!cards.length) return false;
      sfx.play("discard");
      await new Promise<void>((resolve) => table!.animateDiscards(cards, resolve));
      await sleep(500);
      break;
    }
    case "select":
      activationRing(villain);
      sfx.play("select");
      await sleep(700);
      break;
    case "confirm":
      endTurnButton.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(.92)" },
          { transform: "scale(1.04)" },
          { transform: "scale(1)" },
        ],
        { duration: 320, easing: "ease-out" },
      );
      sfx.play("confirm");
      await sleep(700);
      break;
    case "flip":
      table.revealEncounter(fake);
      sfx.play("flip");
      await sleep(1500);
      table.retireEncounter(fake.id);
      await sleep(700);
      break;
    case "shuffle": {
      // An empty discard pile is given a few cards first, so there is something to shuffle back in.
      if (!state.discard.length) {
        for (const card of displayedHand.slice(0, 3)) table.discardEvent(card);
        await sleep(800);
      }
      const pile = "discard";
      table.shuffleIntoDeck(pile);
      sfx.play("shuffle", { maxMs: 1400 });
      await sleep(1500);
      break;
    }
    case "win":
    case "lose":
      showOutcome({ result: name === "win" ? "win" : "loss", reason: "villainDefeated" } as Snapshot["outcome"]);
      await sleep(2600);
      gameOver.close();
      break;
    case "error": {
      const card = displayedHand[0];
      if (card) showPlayHint(card.id, "This card cannot be played now.");
      sfx.play("error");
      await sleep(1200);
      clearFormHint();
      break;
    }
    default:
      sfx.play(name as SoundName);
      await sleep(600);
      return false;
  }
  render();
  return true;
}

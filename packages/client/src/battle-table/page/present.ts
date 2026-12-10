/**
 * Presenting what happened: plays each beat of a move out on the table, in order (`present()`).
 */
import { whileStillThere } from "../beat-order.js";
import { handBetweenBeats } from "../hand-flow.js";
import { sfx } from "../sound.js";
import { icon } from "../icons.js";
import { readTraitMarker } from "../trait-marker.js";
import { DRONE_NAME } from "../model.js";
import { INTERRUPT_MS, INTERRUPT_READ_MS, EXHAUST_MS, READY_MS, HIT_CONTACT_MS } from "../table.js";
import {
  anchors,
  boardViewport,
  deckCount,
  dockTitle,
  element,
  encounterPile,
  encounterLabel,
  focusBlur,
  make,
  plural,
  previewNotes,
  reducedMotion,
  restart,
  reticle,
  sleep,
  type Snapshot,
  stage,
  undoButton,
} from "./dom.js";
import {
  answeredHeld,
  displayedHand,
  dockFocus,
  droneIds,
  firedBeforeAsking,
  heldEncounter,
  heldReveal,
  labels,
  model,
  parkedViews,
  preAnimated,
  reacting,
  releaseHeld,
  setAimTarget,
  setAnsweredHeld,
  setBeatsToCome,
  setDisplayedHand,
  setDockFocus,
  setHeldEncounter,
  setHeldReveal,
  setReacting,
  setReadingCard,
  setReleaseHeld,
  setRevealWindowHeld,
  setStaged,
  pad,
  setThreatStepCalled,
  SPOT_FADE_MS,
  staged,
  state,
  threatStepCalled,
} from "./state.js";
import {
  flyToken,
  leaveEncounter,
  pickFromHandAtRandom,
  revealedBy,
  revealFocus,
  revealMilled,
  rowFocus,
  waitToBeRead,
  whenRevealedFires,
} from "./reveal-steps.js";
import { aimFrom, clearAim, placeLabels, setSpot, spot, tagBoost, untagBoost } from "./place-labels.js";
import { inspect, onTable, paintStatusNotes, setWidePreview, showPreview } from "./reading.js";
import { table } from "./deal.js";
import { awaitsTarget, closeDecision, paymentCalledOff } from "./picking.js";
import { cards, nameOf, threatOnArrival } from "./game-view.js";
import { foundAt, isSentence, paintDock } from "./dock.js";
import { moveActivePill, synchronizeLabels, threatPill, updateHpLabel, updateThreatLabel } from "./nameplates.js";
import { checkShownNumbers, playDrawSounds, shakeStage } from "./outcome.js";
import {
  activationRing,
  dropBoostBurst,
  feedLineOf,
  flashDefeatedCard,
  floatNumber,
  narrate,
  PHASE_BANNER_MS,
  phaseIndicator,
  showBoost,
  showBoostAbility,
  stampCard,
  STATUS_STAMP,
  surgeBurst,
  sweepBanner,
  threatStep,
} from "./present-effects.js";
import { letGoOfEncounter, render } from "./render.js";

/** The enemy whose attack is under way, from its aim until the attack resolves. */
let attacker: string | null = null;
export let presenting = false;

export async function present(beats: Snapshot["beats"]) {
  presenting = true;
  closeDecision();
  if (dockFocus || (!focusBlur.hidden && !revealFocus && !rowFocus.length)) {
    // So is a question about the hand (the end-of-turn discard): answered, it goes straight into the villain phase,
    // which played out under the blur because nothing renders until it ends (Adam, 2026-11-23).
    // The question that softened the table is answered: the table comes back into focus for the answer to play out,
    // rather than staying soft with only the card that asked still sharp (Adam, 2026-11-22: Eviction Notice sat above
    // the blur, then the whole table stayed blurred once it had gone).
    setDockFocus(null);
    delete focusBlur.dataset.ready;
    focusBlur.style.clipPath = "";
    focusBlur.hidden = !rowFocus.length && !revealFocus;
  }
  const announcement = element("action-beat");
  const impact = element("impact");
  stage.dataset.resolving = "true";
  anchors.inert = true;
  undoButton.disabled = restart.disabled = true;
  const pendingDraws = new Set(beats.flatMap((beat) => beat.draw ?? []));
  // Out of a payment, the table stops dimming for it before playing on. Called off (a reaction cancelled), the hand
  // and staged card go back too; after a real payment the hand has already settled, and the final hand would open a
  // slot for a card still on its way (Black Cat's pick-up), so only the dimming goes.
  if (!state.payment) {
    boardViewport.removeAttribute("data-paying");
    if (paymentCalledOff)
      table?.endPayment(
        state.hand.filter((card) => card.id !== staged?.id && !pendingDraws.has(card.id)),
        staged,
      );
    else table?.clearPaymentDim();
  }
  let spotted = false;
  // The payment screen's stand-ins for resource abilities (Peter Parker's Scientist) are spent by now.
  setDisplayedHand(displayedHand.filter((card) => !card.id.startsWith("ability:")));
  beats = whileStillThere(beats);
  // Encounter cards dealt one after another all stay lit over the shade, not only the latest (Adam, 2026-11-23).
  let dealtLit: string[] = [];
  for (let index = 0; index < beats.length; index++) {
    const beat = beats[index]!;
    setBeatsToCome(beats.slice(index + 1));
    if (!beat.encounterDeal) dealtLit = [];
    if (spotted) {
      if (!beat.encounterDeal) setSpot(null);
      spotted = false;
    }
    if (beat.gameEnded) break;
    if (answeredHeld) {
      // The revealed card whose question was just answered: it lands beside the villain first, then fires there,
      // and only then does the answer play out (Adam, 2026-11-22: Peter exhausted while Eviction Notice was still
      // in the air).
      const id = answeredHeld;
      setAnsweredHeld(null);
      // A card whose When Revealed already fired before it asked (a search) doesn't fire a second time.
      if (!firedBeforeAsking.delete(id) && !reducedMotion() && table?.parkedEncounters().includes(id)) {
        await sleep(450);
        // Named as it was revealed: once removed from the game it is in none of the piles the final state lists.
        await whenRevealedFires(beat, { id, name: parkedViews.get(id)?.name ?? nameOf(id) }, "Resolve");
      }
    }
    if (releaseHeld) {
      // The encounter card nobody interrupted: its When Revealed fires where it stands, then it goes.
      const id = releaseHeld;
      setReleaseHeld(null);
      await whenRevealedFires(beat, {
        id,
        name: nameOf(id),
        applies: heldReveal?.id === id ? heldReveal.applies : undefined,
      });
      letGoOfEncounter(id, beats.slice(index));
      await sleep(reducedMotion() ? 150 : 450);
    }
    if (beat.draw) {
      for (const id of beat.draw) pendingDraws.delete(id);
      setDisplayedHand(handBetweenBeats(displayedHand, state.hand, beats.slice(index + 1), staged?.id ?? null));
      // A later beat still changes the piles (the deck runs out and the discard pile becomes the new deck, Black Cat
      // discards from it): until then the pile stays as it is and the deck just loses what was drawn.
      const pilesLater = beats.slice(index + 1).some((later) => later.deckReset !== undefined || later.milled);
      const deckSize = pilesLater
        ? Math.max(0, Number(deckCount.textContent) - beat.draw.length)
        : state.deckCount + pendingDraws.size;
      table?.showDraw(displayedHand, beat.draw, deckSize, pilesLater ? undefined : state.discard);
      playDrawSounds(beat.draw.length);
      deckCount.textContent = String(deckSize);
      narrate(beat, feedLineOf(beat));
      await sleep(680 + (beat.draw.length - 1) * 180);
      continue;
    }
    if (beat.handDiscard) {
      const fresh = beat.handDiscard.filter((id) => !preAnimated.has(id));
      for (const id of beat.handDiscard) preAnimated.delete(id);
      // Discarded already (a payment's resources fly off when paid): out of the hand being shown all the same.
      setDisplayedHand(displayedHand.filter((card) => fresh.includes(card.id) || !beat.handDiscard!.includes(card.id)));
      if (!fresh.length) continue;
      narrate(beat, feedLineOf(beat));
      // Discarded at random (Eviction Notice, The Vulture's Plans): the pick is seen being made first.
      if (beat.random) await pickFromHandAtRandom(beat, fresh, "Discarded at random");
      sfx.play("discard");
      await new Promise<void>((resolve) => (table ? table.animateDiscards(fresh, resolve) : resolve()));
      if (beat.random) table?.spotlightHand([]);
      setDisplayedHand(displayedHand.filter((card) => !fresh.includes(card.id)));
      await sleep(240);
      continue;
    }
    if (beat.returned) {
      narrate(beat, feedLineOf(beat));
      setDisplayedHand(handBetweenBeats(displayedHand, state.hand, beats.slice(index + 1), staged?.id ?? null));
      // From where it lies (the row turned up off the deck, the discard pile), not out of the deck like a draw.
      table?.returnToHand(displayedHand, beat.returned, beat.returnedFrom);
      sfx.play("draw");
      await sleep(620);
      continue;
    }
    if (beat.surge) {
      narrate(beat, feedLineOf(beat), { title: "Surge! One more encounter card" });
      stampCard(beat.surge, "Surge!", "surge");
      // The card says why first, then the deck answers with the extra card.
      await sleep(reducedMotion() ? 0 : 450);
      await surgeBurst();
      continue;
    }
    if (beat.tucked) {
      // Highway Robbery: a card is picked from the hand (at random: a light hops across the hand and stops on it),
      // then slides facedown under it, where its back stays showing until When Defeated gives it back.
      const { ids, host, setAside } = beat.tucked;
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "When Revealed", icon: "forced", tone: "villain" },
        title: `${plural(ids.length, "card")} ${setAside ? "from the set-aside cards" : "from your hand"} under ${nameOf(host)}`,
      });
      if (beat.random) await pickFromHandAtRandom(beat, ids, `Under ${nameOf(host)}`);
      if (setAside) {
        // Taskmaster's captive arrives facedown. Show only its back until the player frees the ally.
        table?.showInRow(setAside);
        await sleep(reducedMotion() ? 100 : 400);
      } else {
        setDisplayedHand(displayedHand.filter((card) => !ids.includes(card.id)));
      }
      table?.tuckUnder(ids, host, displayedHand, setAside);
      sfx.play("deal");
      if (beat.random) table?.spotlightHand([]);
      await sleep(reducedMotion() ? 200 : 760);
      table?.settleStash();
      table?.setUnder(host, beat.tucked.count);
      await sleep(reducedMotion() ? 100 : 300);
      continue;
    }
    if (beat.playerShuffle) {
      narrate(beat, feedLineOf(beat));
      const notice = document.createElement("span");
      notice.textContent = " Shuffling";
      deckCount.after(notice);
      sfx.play("shuffle", { maxMs: 700 });
      await sleep(reducedMotion() ? 350 : 700);
      notice.remove();
      continue;
    }
    if (beat.deckReset !== undefined) {
      // The deck ran out: the discard pile flies back in facedown as the new deck, and an encounter card follows.
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "Deck ran out", icon: "deck", tone: "villain" },
        title: "Shuffle your discard pile into a new deck",
      });
      table?.shuffleIntoDeck("discard");
      sfx.play("shuffle", { maxMs: 1400 });
      await sleep(reducedMotion() ? 300 : 1300);
      table?.settleStash({ deckCount: beat.deckReset });
      deckCount.textContent = String(beat.deckReset);
      await sleep(reducedMotion() ? 100 : 350);
      continue;
    }
    if (beat.intoEncounterDeck) {
      // Shadow of the Past: the rest of the nemesis set is shown, then shuffled into the encounter deck. That the
      // encounter deck now holds the nemesis's cards is announced across the whole table first, like a new phase.
      if (beat.nemesis) {
        sweepBanner("Nemesis cards added", "villain");
        await sleep(PHASE_BANNER_MS);
      }
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: beat.nemesis ? "Nemesis cards added" : "Encounter deck", icon: "deck", tone: "villain" },
        title: `Shuffle ${beat.intoEncounterDeck.map((card) => card.name).join(", ")} into the encounter deck`,
      });
      table?.showInRow(beat.intoEncounterDeck);
      await sleep(reducedMotion() ? 400 : 1500);
      table?.rowIntoEncounterDeck();
      sfx.play("shuffle", { maxMs: 900 });
      await sleep(reducedMotion() ? 200 : 800);
      const count = element("encounter-count");
      const total = Number(count.textContent) + beat.intoEncounterDeck.length;
      table?.settleStash({ encounterCount: total });
      count.textContent = String(total);
      continue;
    }
    if (beat.encounterReset !== undefined) {
      // The encounter deck ran out: its discard pile flies back in facedown (an acceleration token follows).
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "Encounter deck ran out", icon: "deck", tone: "villain" },
        title: "Shuffle the encounter discard pile back in",
      });
      table?.shuffleIntoDeck("encounterDiscard");
      sfx.play("shuffle", { maxMs: 1400 });
      await sleep(reducedMotion() ? 300 : 1300);
      table?.settleStash({ encounterCount: beat.encounterReset });
      element("encounter-count").textContent = String(beat.encounterReset);
      continue;
    }
    if (beat.activeCounter) {
      const { from, to } = beat.activeCounter;
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "Active villain", icon: "villain", tone: "villain" },
        title: beat.text,
      });
      activationRing(from);
      moveActivePill(from, to);
      const pile = beat.activeCounter.pile;
      if (pile) {
        table?.showEncounterPile(pile.count, pile.discard);
        element("encounter-count").textContent = String(pile.count);
        element("encounter-discard-count").textContent = String(pile.discard.length);
        encounterPile.hidden = !pile.discard.length;
        encounterLabel.title = `${nameOf(to)}’s encounter deck`;
      }
      table?.markActor(to);
      if (!reducedMotion()) await sleep(550);
      activationRing(to);
      await sleep(reducedMotion() ? 400 : 650);
      continue;
    }
    if (beat.acceleration !== undefined) {
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "Acceleration", icon: "acceleration", tone: "villain" },
        title: `+1 acceleration token on ${nameOf(beat.actor) || "the main scheme"}`,
      });
      const scheme = cards().find((card) => card.id === beat.actor);
      if (scheme) table?.setModifier(scheme, "acceleration", beat.acceleration);
      sfx.play("threat");
      if (beat.actor) stampCard(beat.actor, "+1 Acceleration", "boost");
      await sleep(reducedMotion() ? 300 : 1000);
      continue;
    }
    if (beat.overkill) {
      narrate(beat, feedLineOf(beat));
      stampCard(beat.overkill.to, "Overkill", "status");
      sfx.play("hit");
      await sleep(reducedMotion() ? 200 : 650);
      continue;
    }
    if (beat.discount) {
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: nameOf(beat.discount.source) || "Discount", icon: "action", tone: "hero" },
        title: `Your next card costs ${beat.discount.amount} less`,
      });
      stampCard(beat.discount.source ?? state.hero.id, `−${beat.discount.amount} cost`, "boost");
      await sleep(reducedMotion() ? 300 : 900);
      continue;
    }
    if (beat.nothingFound) {
      narrate(beat, feedLineOf(beat));
      if (beat.nothingFound.source) stampCard(beat.nothingFound.source, "No target", "status");
      await sleep(reducedMotion() ? 300 : 900);
      continue;
    }
    if (beat.milled || beat.encounterMilled) {
      await revealMilled(beat, beats[index + 1]);
      continue;
    }
    if (beat.leftPlay) {
      const id = beat.leftPlay;
      table?.markActor(null);
      narrate(beat, feedLineOf(beat));
      labels.get(id)?.remove();
      labels.delete(id);
      if (beat.removedFromGame) {
        // Removed from the game, it has no pile to go to: it evaporates where it stands (beside the villain, or in
        // its place in play), and nothing more happens until it has gone (Adam, 2026-11-22).
        if (!reducedMotion()) await sleep(200);
        sfx.play("vanish");
        await sleep(table?.evaporate(id) || 240);
        continue;
      }
      const encounter = state.encounterDiscard.find((card) => card.id === id);
      const discarded = encounter ?? state.discard.find((card) => card.id === id);
      // A revealed card still standing aside by the villain (an obligation whose question was just answered) leaves
      // from there to the encounter discard pile.
      if (table?.parkedEncounters().includes(id)) table.retireEncounter(id, encounter);
      else table?.discardDefeatedCard(id, discarded, encounter ? "encounterDiscard" : "discard");
      if (discarded) sfx.play("discard");
      await sleep(discarded ? 560 : 240);
      continue;
    }
    if (beat.schemeAdvance) {
      // The main scheme's stage is completed: stamped, then it turns over to the next stage, its threat starting again.
      const { scheme, from, to, threat, target } = beat.schemeAdvance;
      table?.markActor(scheme);
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: `${from} completed`, icon: "flip", tone: "villain" },
        title: `The main scheme advances: ${to}`,
      });
      stampCard(scheme, "Completed");
      await sleep(reducedMotion() ? 300 : 900);
      const face = state.enemyCards.find((card) => card.id === scheme);
      if (face) table?.turnEnemyCard({ ...face, threat });
      table?.setThreat(scheme, threat);
      sfx.play("flip");
      const counter = labels.get(scheme)?.querySelector<HTMLElement>(".scheme-threat");
      if (counter) counter.replaceWith(threatPill(threat, target, face?.threatLock));
      inspect(scheme);
      await sleep(reducedMotion() ? 300 : 1100);
      continue;
    }
    if (beat.cardFlip) {
      // A card turning over to its other side (Criminal Enterprise to State of Madness): called out, then turned over
      // on the table like the villain, not swapped in place. The counters it gets on its new side come after (their
      // own beats), so it turns over showing only what it already has.
      const id = beat.cardFlip;
      const face = state.enemyCards.find((card) => card.id === id);
      table?.markActor(id);
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "Flip", icon: "flip", tone: beat.enemy ? "villain" : "hero" },
        title: beat.text,
      });
      await sleep(reducedMotion() ? 200 : 500);
      if (face) {
        const coming = new Map<string, number>();
        for (const later of beats.slice(index + 1))
          if (later.statusChange?.id === id)
            coming.set(later.statusChange.name, (coming.get(later.statusChange.name) ?? 0) + later.statusChange.delta);
        const markers = (face.markers ?? [])
          .map((m) => ({ ...m, count: m.count - (coming.get(m.name) ?? 0) }))
          .filter((m) => m.count > 0);
        table?.turnEnemyCard({ ...face, markers });
      }
      sfx.play("flip");
      await sleep(reducedMotion() ? 300 : 700);
      synchronizeLabels();
      placeLabels();
      inspect(id);
      await sleep(reducedMotion() ? 200 : 600);
      continue;
    }
    if (beat.stayedExhausted) {
      // A card that should have readied and didn't: stamped, with the card whose rule holds it ringing, so the player
      // isn't left to find out next turn (All Tied Up; Adam, 2026-11-28).
      const { id, by } = beat.stayedExhausted;
      table?.markActor(id);
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "Can't ready", icon: "lock", tone: "villain" },
        title: beat.text,
      });
      stampCard(id, "Can't ready", "status", by.map(nameOf).filter(Boolean).join(", ") || undefined);
      for (const source of by) activationRing(source);
      sfx.play("status");
      await sleep(reducedMotion() ? 500 : 1800);
      continue;
    }
    if (beat.idle) {
      // A forced ability with nothing to do: its card is marked and stamped, briefly.
      table?.markActor(beat.idle);
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: nameOf(beat.idle), icon: "forced", tone: "villain" },
        title: beat.text,
      });
      activationRing(beat.idle);
      // Named under the stamp: an attachment is tucked under its host, so the stamp alone would read as the host's.
      stampCard(beat.idle, "Nothing to do", "status", nameOf(beat.idle) || undefined);
      await sleep(reducedMotion() ? 300 : 900);
      continue;
    }
    if (beat.again) {
      // A When Revealed about to resolve a second time: the card making it happen says so first.
      const { card, by } = beat.again;
      table?.markActor(by);
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: "Again", icon: "forced", tone: "villain" },
        title: beat.text,
      });
      // On the revealed card, where the player is looking, with the card making it happen named under it.
      activationRing(by);
      activationRing(card);
      stampCard(card, "Again", "surge", nameOf(by) || undefined);
      sfx.play("status");
      await sleep(reducedMotion() ? 500 : 1800);
      continue;
    }
    if (beat.droneIn) {
      // Ultron's Drones: the top card of the player's deck is seen leaving it, back up, and landing in the villain's
      // row as a Drone. The card that made it happen (Ultron, a scheme stage, Android Efficiency) is named above it.
      const { card, from, source, deckCount: left } = beat.droneIn;
      droneIds.add(card.id);
      const arrived = state.enemyCards.find((c) => c.id === card.id) ?? card;
      narrate(beat, feedLineOf(beat), {
        eyebrow: { text: nameOf(source) || beat.activity || "Ultron Drones", icon: "forced", tone: "villain" },
        title:
          from === "discard"
            ? "The top card of your discard pile becomes a Drone"
            : "The top card of your deck becomes a Drone",
      });
      if (source && onTable(source)) table?.markActor(source);
      table?.bringInDrone(arrived, from, left);
      if (from === "deck") deckCount.textContent = String(left);
      sfx.play("deal");
      await sleep(reducedMotion() ? 250 : 980);
      synchronizeLabels();
      placeLabels();
      stampCard(card.id, DRONE_NAME, "boost");
      await sleep(reducedMotion() ? 200 : 620);
      continue;
    }
    if (beat.entersPlay) {
      // Put into play without a reveal (the minion Klaw's main scheme finds): it comes off the encounter pile.
      const card = state.enemyCards.find((c) => c.id === beat.entersPlay);
      narrate(beat, feedLineOf(beat));
      if (card) {
        const from = reducedMotion() ? undefined : foundAt.get(card.id);
        foundAt.delete(card.id);
        table?.bringInEnemy(threatOnArrival(card), from);
        sfx.play("deal");
        await sleep(reducedMotion() ? 200 : 700);
        synchronizeLabels();
        placeLabels();
      }
      continue;
    }
    if (beat.phase) {
      announcement.hidden = true;
      phaseIndicator(beat.phase, true, beat.round);
      if (beat.phase === "hero" || beat.phase === "villain")
        sfx.play(beat.phase === "hero" ? "phase-hero" : "phase-villain", { delay: 120 });
      narrate(beat, null, { title: beat.phase === "hero" ? "Your turn" : "Villain phase", eyebrow: null });
      await sleep(PHASE_BANNER_MS);
      // The villain phase opens with threat on the main scheme. When a card can interrupt it (Great Responsibility),
      // the game stops before the threat lands: the step is still called out first, so the question that follows
      // reads as part of it rather than appearing out of nowhere.
      const pending = state.choice?.event;
      if (
        beat.phase === "villain" &&
        pending?.kind === "placeThreat" &&
        pending.before &&
        pending.subject &&
        !beats.slice(index + 1).some((later) => later.threat)
      ) {
        await threatStep(beat, pending.subject, pending.amount ?? 1);
        spotted = true;
      }
      continue;
    }
    if (beat.defeatedCard) {
      announcement.hidden = true;
      table?.markActor(null);
      const id = beat.defeatedCard;
      narrate(beat, feedLineOf(beat));
      const label = labels.get(id);
      updateHpLabel(label, 0);
      const threat = label?.querySelector<HTMLElement>(".scheme-threat");
      if (threat && threat.dataset.count !== "0") {
        updateThreatLabel(threat, 0);
        table?.setThreat(id, 0);
      }
      stampCard(id, "Defeated");
      await flashDefeatedCard(id);
      await sleep(240);
      label?.remove();
      labels.delete(id);
      const encounter = state.encounterDiscard.find((card) => card.id === id);
      const discarded = encounter ?? state.discard.find((card) => card.id === id);
      if (beat.droneWas) {
        // A defeated Drone turns over where it stands: the card it was all along is seen before it goes to the
        // player's discard pile (RRG 1.8 "Discard": faceup on its owner's pile).
        droneIds.delete(id);
        if (discarded) {
          table?.turnEnemyCard({ ...discarded, type: "minion", landscape: false, markers: [] });
          sfx.play("flip");
          paintDock({
            tone: "hero",
            asking: false,
            eyebrow: { text: `${DRONE_NAME} defeated`, icon: "defeated", tone: "hero" },
            title: `It was ${beat.droneWas}: into your discard pile`,
            help: null,
            primary: null,
          });
          await sleep(reducedMotion() ? 500 : 1150);
        }
      }
      table?.discardDefeatedCard(id, discarded, encounter ? "encounterDiscard" : "discard");
      if (discarded) await sleep(520);
      continue;
    }
    const actor = beat.actor ?? beat.hit?.source ?? beat.reveal?.id ?? null;
    table?.markActor(beat.defeat ? null : actor);
    if (actor && !beat.defeat) inspect(actor);
    const line = feedLineOf(beat);
    if (beat.defeat) {
      announcement.hidden = true;
      narrate(beat, line);
      if (actor) {
        stampCard(actor, "Defeated");
        await flashDefeatedCard(actor);
      }
      announcement.setAttribute("data-defeat", "");
      announcement.replaceChildren(icon("defeated"), make("span", "", beat.defeat));
      announcement.hidden = false;
      shakeStage("heavy");
      sfx.play("boom");
      await sleep(1450);
      announcement.removeAttribute("data-defeat");
      announcement.hidden = true;
      if (!beat.villainStage) continue;
    } else
      narrate(
        beat,
        line,
        // An interrupt says so above its line, as printed ("Forced Interrupt"), in its side's colour.
        beat.interruptBy
          ? {
              eyebrow: {
                text: beat.interruptBy.label,
                icon: "energy",
                tone: beat.interruptBy.villain ? "villain" : "hero",
              },
            }
          : {},
      );
    if (beat.villainStage || beat.villainFlip) {
      table?.showVillain(state.villain, !!(beat.defeat || beat.villainFlip));
      sfx.play("flip");
      await sleep(360);
      inspect(state.villain.id);
      const label = labels.get(state.villain.id);
      if (label) {
        const name = label.querySelector(".plate-name");
        if (name) name.textContent = state.villain.name;
        updateHpLabel(label, state.villainHp);
      }
      await sleep(460);
      continue;
    }
    if (beat.enemyActivation) {
      const outline = table?.cardOutline(beat.enemyActivation);
      if (outline?.length) {
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.classList.add("activation-outline");
        svg.setAttribute("aria-hidden", "true");
        const polygon = document.createElementNS(svg.namespaceURI, "polygon");
        polygon.setAttribute("points", outline.join(" "));
        svg.append(polygon);
        stage.append(svg);
        polygon.animate(
          reducedMotion()
            ? [{ opacity: 0.75 }, { opacity: 0 }]
            : [
                { transform: "scale(1)", opacity: 0.95 },
                { transform: "scale(1.05)", opacity: 0.8, offset: 0.35 },
                { transform: "scale(1.22)", opacity: 0 },
              ],
          { duration: 430, easing: "ease-out" },
        ).onfinish = () => svg.remove();
      }
      // Scheming is called out on the card like an encounter card dealt or threat placed; an attack has its reticle.
      // It also lifts and flashes, so every enemy taking its turn is seen to, even one that places no threat (Adam,
      // 2026-11-24); an attacker rears up for its attack instead.
      if (beat.scheming) {
        stampCard(beat.scheming, "Schemes");
        table?.activateEnemy(beat.scheming);
      }
    }
    if (beat.stunnedAttempt) {
      // It rears up to attack and strains against the stun; it never aims at the hero.
      // No stamp yet: "Stunned!" read as if it had just been stunned. The stun's removal says "Unstunned" (Adam,
      // 2026-11-23).
      table?.windUp(beat.stunnedAttempt, { strain: true });
      sfx.play("whoosh");
    }
    if (beat.attackAim) {
      const { source, target } = beat.attackAim;
      attacker = source;
      table?.windUp(source);
      sfx.play("whoosh");
      await sleep(90);
      const projected = table?.anchors();
      const from = projected?.find((a) => a.id === source);
      const to = projected?.find((a) => a.id === target);
      setAimTarget(target);
      reticle.hidden = false;
      placeLabels();
      aimFrom(from, to);
    }
    if (beat.activate) {
      const event = [staged, ...state.discard, ...displayedHand].find((c) => c?.id === beat.activate!.card);
      if (event) {
        setStaged(event);
        table?.stageEvent(event);
        sfx.play("play");
        setDisplayedHand(displayedHand.filter((c) => c.id !== event.id));
        labels.get(event.id)?.remove();
        labels.delete(event.id);
        await sleep(320);
      }
      activationRing(beat.activate.card);
      await sleep(360);
      if (awaitsTarget(beat.activate.card)) {
        // Its target is still to be picked (First Aid): it waits on the mat, on no one, until the player picks.
        table?.holdEvent(beat.activate.card);
      } else if (reacting?.card === beat.activate.card && reacting.subject !== beat.activate.hero) {
        // It goes to what the moment is happening to (a scheme, a revealed card, an enemy), not onto the hero.
        table?.channelEventTo(beat.activate.card, reacting.subject);
        await sleep(560);
      } else {
        table?.channelEvent(beat.activate.card);
        await sleep(450);
        table?.markActor(beat.activate.hero);
        activationRing(beat.activate.hero);
      }
    }
    if (beat.interrupt) {
      table?.pulseInterrupt(beat.interrupt);
      sfx.play("ability");
      // Which card interrupts, stamped on it, and the card whose moment it interrupts marked, held long enough to read
      // with the line in the bar: a forced interrupt comes with no question to warn of it (Adam, 2026-11-28).
      const by = beat.interruptBy;
      if (by) {
        stampCard(beat.interrupt, by.label, "interrupt");
        if (by.subject && by.subject !== beat.interrupt && by.subject !== heldEncounter)
          stampCard(by.subject, "Interrupted", "interrupted");
      }
      await sleep(by && !reducedMotion() ? INTERRUPT_READ_MS : INTERRUPT_MS);
      const cancelled = heldEncounter;
      if (cancelled && reacting?.card === beat.interrupt && reacting.subject === cancelled) {
        // The interrupt cancels the card it is held up over: that card flickers out, then goes to its discard pile,
        // and only after that does the event that cancelled it follow it to the player's.
        table?.flickerCancelled(cancelled);
        sfx.play("cancel");
        stampCard(cancelled, "Cancelled");
        await sleep(reducedMotion() ? 300 : 760);
        table?.holdEventHere(beat.interrupt);
        letGoOfEncounter(cancelled, []);
        setRevealWindowHeld(null);
        setHeldEncounter(null);
        await sleep(reducedMotion() ? 200 : 620);
      }
      continue;
    }
    if (beat.deflection) {
      // The attack still comes in: the attacker charges, and the damage bursts out where it would land before the
      // card knocks it away. The hero dodged, so it neither recoils nor flashes red.
      if (attacker && !reducedMotion()) {
        table?.strike(attacker, state.hero.id, { dodged: true });
        await sleep(HIT_CONTACT_MS);
        clearAim();
      }
      table?.deflectDamage(beat.deflection.card, beat.deflection.amount);
      sfx.play("block");
      floatNumber(beat.deflection.card, "blocked", "Blocked", `${beat.deflection.amount} damage`);
    }
    if (beat.discardEvent) {
      if (reacting?.card === beat.discardEvent) setReacting(null);
      const card = state.discard.find((c) => c.id === beat.discardEvent);
      if (card) {
        table?.discardEvent(card);
        sfx.play("discard");
        if (staged?.id === card.id) setStaged(null);
      }
    }
    if (beat.modifier) {
      const change = beat.modifier;
      const card = [state.hero, state.villain, ...state.inPlay, ...state.enemyCards].find((c) => c.id === change.id);
      if (card) {
        activationRing(card.id);
        table?.setModifier(card, change.name, change.count);
        // More or less HP moves the health left by as much (Mark V Armor's +6, The "Immortal" Klaw's +10, either
        // leaving): the number under the card follows the token, not the next redraw (playtest 2026-11-29: 13 drifts).
        // A card that came in during this same move (a Drone as Assault on NORAD gives Drones +1 HP) was drawn with
        // the final health already: only what the shown number doesn't hold yet is added, never the same +1 twice.
        const label = labels.get(card.id);
        if (change.name === "HP" && label?.dataset.hp) {
          const held = label.dataset.hpMod !== undefined ? Number(label.dataset.hpMod) : change.count - change.change;
          if (change.count !== held) updateHpLabel(label, Math.max(0, Number(label.dataset.hp) + change.count - held));
          label.dataset.hpMod = String(change.count);
        }
      }
    }
    if (beat.traitChange) {
      // A trait gained for now (Rocket Boots' Aerial): the card rings, its tab drops on (or lifts off as it ends), and
      // the stamp says the trait with the card giving it under it.
      const { id, marker, gained, by } = beat.traitChange;
      const trait = readTraitMarker(marker)?.trait ?? marker;
      activationRing(id);
      await sleep(reducedMotion() ? 0 : 200);
      // Gained, it is set (not added to): a card turning over in the same move (Captain Marvel back from Carol Danvers,
      // Cosmic Flight out) already wears it, and the tab waits for the flip to land (`setModifier`). Ended, it lifts off.
      const card = [state.hero, state.villain, ...state.inPlay, ...state.enemyCards].find((c) => c.id === id);
      if (gained && card) table?.setModifier(card, marker, 1);
      else if (!gained) table?.changeStatus(id, marker, -1);
      stampCard(id, gained ? trait : `No longer ${trait}`, "trait", (by && by !== id ? nameOf(by) : "") || undefined);
      sfx.play("status");
      await sleep(reducedMotion() ? 300 : 900);
    }
    if (beat.statusChange) {
      const { id, name, delta } = beat.statusChange;
      if (delta > 0) {
        activationRing(id);
        await sleep(200);
      }
      table?.changeStatus(id, name, delta);
      if (name === "damage" && delta < 0) {
        floatNumber(id, "heal", `+${-delta}`, "healed");
        sfx.play("heal");
        const label = labels.get(id);
        if (label?.dataset.hp) updateHpLabel(label, Number(label.dataset.hp) - delta);
        table?.healBurst(id);
      } else if (delta < 0 && name === "stunned") {
        stampCard(id, "Unstunned", "status");
        sfx.play("status");
      } else if (delta < 0 && !STATUS_STAMP[name]) {
        // A counter coming off (infamy, madness, a web counter spent): the card rings and says how many, rather than
        // its token's number quietly changing (Adam, 2026-11-28: the last madness counter went unseen).
        activationRing(id);
        floatNumber(id, "thwart", `−${-delta}`, name);
        sfx.play("status");
        await sleep(reducedMotion() ? 200 : 520);
      } else if (delta > 0 && STATUS_STAMP[name]) {
        const [tone, text] = STATUS_STAMP[name]!;
        // The card that gave it, when it is another card's doing (Vibranium Armor, Mockingbird), which rings.
        const giver = beat.statusBy && beat.statusBy !== id ? beat.statusBy : null;
        stampCard(id, text, tone, (giver && nameOf(giver)) || undefined);
        if (giver) activationRing(giver);
        sfx.play("status");
      }
    }
    if (beat.turned) {
      const turns = [beat.turned];
      if (!beat.turned.exhausted) {
        while (beats[index + 1]?.turned?.exhausted === false) turns.push(beats[++index]!.turned!);
        dockTitle.textContent = turns.length > 1 ? `Ready ${plural(turns.length, "card")}` : beat.text;
        dockTitle.toggleAttribute("data-long", isSentence(dockTitle.textContent));
      }
      table?.turnCards(turns);
      sfx.play("turn");
      await sleep(beat.turned.exhausted ? EXHAUST_MS : READY_MS);
      continue;
    }
    if (beat.encounterDeal) {
      table?.dealEncounter(beat.encounterDeal, beat.boostFor ?? null);
      sfx.play("deal");
      const count = element("encounter-count");
      count.textContent = String(Math.max(0, Number(count.textContent) - 1));
      if (beat.boostFor) {
        // A boost card slides facedown under its enemy carrying its boost tag, which stays until it turns up.
        tagBoost(beat.encounterDeal);
        placeLabels();
        await sleep(reducedMotion() ? 300 : 900);
        continue;
      }
      // The encounter step, called out like the others: the table darkens around the card dealt to the player.
      // The card a run-out deck costs the player says so, not "the encounter step".
      const penalty = !!beat.penalty;
      narrate(
        beat,
        {
          text: penalty ? "Deck ran out: take an encounter card facedown" : "Deal an encounter card",
          icon: "forced",
          tone: "villain",
        },
        {
          eyebrow: { text: penalty ? "Deck ran out" : "Encounter", icon: "forced", tone: "villain" },
          title: penalty ? "Take an encounter card facedown" : "Deal an encounter card",
        },
      );
      dealtLit.push(beat.encounterDeal);
      setSpot({ glow: dealtLit.map((id) => ({ id, tone: "attack" as const })), cutouts: [...dealtLit] });
      spotted = true;
      placeLabels();
      // Stamped on landing, like a boost card.
      await sleep(reducedMotion() ? 120 : 480);
      stampCard(beat.encounterDeal, "Encounter");
      await sleep(reducedMotion() ? 300 : 900);
      continue;
    }
    if (beat.reveal) {
      // Nothing is aimed while a card is revealed, and no target sits over it.
      clearAim();
      untagBoost(beat.reveal.id);
      setReadingCard(beat.reveal.boost || beat.reveal.quick ? null : beat.reveal.id);
      // A card that will wait for Continue grows to full size while it turns over, not in a jump after.
      const willHold =
        !beat.reveal.boost &&
        !beat.reveal.quick &&
        !state.outcome &&
        !(state.choice?.sourceTitle && state.choiceSource === beat.reveal.id && !state.choice.searched?.length);
      if (willHold) table?.holdReveal(true);
      table?.revealEncounter(beat.reveal);
      sfx.play("flip");
      if (!beat.reveal.boost) parkedViews.set(beat.reveal.id, beat.reveal);
      await sleep(360);
      if (beat.reveal.art) {
        showPreview(beat.reveal, !beat.reveal.boost);
        paintStatusNotes(previewNotes, null);
      }
      if (beat.reveal.boost) {
        // "+N Boost" first; a card with a "[star] Boost:" ability then flashes and says so, so what it does next (Shock
        // Therapy discarding 3 encounter cards) has a cause (Adam, 2026-11-28). No icons but a Boost ability: the
        // ability straight away, with no "+0" before it.
        if (!(beat.reveal.boostAbility && beat.reveal.boost.icons === 0)) await showBoost(beat.reveal);
        if (beat.reveal.boostAbility) await showBoostAbility(beat, beat.reveal);
        dropBoostBurst(beat.reveal.id);
        // A boost that asks a question (Android Efficiency: "spend a [energy] resource or … a Drone minion") stays up,
        // full size with the table dimmed, like a revealed card asking: the player sees why they are asked (Adam,
        // 2026-11-25). Answered, it stands by the villain until the attack is over and it goes to the discard pile.
        if (state.choice?.sourceTitle && state.choiceSource === beat.reveal.id) {
          parkedViews.set(beat.reveal.id, beat.reveal);
          setHeldReveal(beat.reveal);
          setHeldEncounter(beat.reveal.id);
          setReadingCard(null);
          continue;
        }
        table?.retireEncounter(
          beat.reveal.id,
          state.encounterDiscard.find((c) => c.id === beat.reveal!.id),
        );
        continue;
      }
      setHeldReveal(beat.reveal);
      if (state.choice?.sourceTitle && state.choiceSource === beat.reveal.id) {
        if (state.choice.searched?.length) {
          // A search fills the screen with the cards it finds, so the card it comes from is read and fires first,
          // like any other reveal, and only then is the player asked (Adam, 2026-11-25: Masters of Mayhem's panel
          // came up before the card had been seen).
          await waitToBeRead(beat, beat.reveal);
          await whenRevealedFires(beat, beat.reveal);
          firedBeforeAsking.add(beat.reveal.id);
        }
        setHeldEncounter(beat.reveal.id);
        setReadingCard(null);
        continue;
      }
      // A card can interrupt its reveal (Enhanced Spider-Sense): it stays up while the player decides, with no
      // Continue; the question is the next step.
      const revealWindow = state.choice?.event;
      if (revealWindow?.kind === "encounterCardRevealing" && revealWindow.subject === beat.reveal.id) {
        setRevealWindowHeld(beat.reveal.id);
        setHeldEncounter(beat.reveal.id);
        setReadingCard(null);
        continue;
      }
      if (state.outcome) {
        await sleep(650);
      } else if (beat.reveal.quick) {
        // Cleared first, so a second Hydra Mercenary in a row is announced again.
        const announcer = element("announcer");
        const said = `Revealed ${beat.reveal.name}`;
        announcer.textContent = "";
        setTimeout(() => (announcer.textContent = said), 60);
        // A minion with no When Revealed shows itself, then goes straight to its place: nothing to read out first.
        narrate(beat, null, {
          eyebrow: { text: revealedBy(beat.reveal), icon: "forced", tone: "villain" },
          title: beat.reveal.name,
        });
        await sleep(reducedMotion() ? 700 : beat.reveal.broughtBy ? 1900 : 1150);
      } else await waitToBeRead(beat, beat.reveal);
      setReadingCard(null);
      setWidePreview(false);
      const permanent = state.enemyCards.find((c) => c.id === beat.reveal!.id);
      if (permanent) {
        table?.landEncounter(threatOnArrival(permanent));
        sfx.play("place");
        if (beat.reveal.whenRevealed && !reducedMotion()) {
          // Lands on the mat first, then its When Revealed fires: it rises with a flash before the effect hits.
          await sleep(520);
          await whenRevealedFires(beat, beat.reveal);
        }
      } else {
        const left = leaveEncounter(beat.reveal.id, beats.slice(index + 1));
        await sleep(450);
        // Standing aside by the villain, it fires there: the attack or effect that follows is plainly its doing.
        if (left === "parked" && beat.reveal.whenRevealed && !reducedMotion())
          await whenRevealedFires(beat, beat.reveal);
      }
    }
    if (beat.encounterResolved) {
      // The treachery has done everything it does: it goes to the encounter discard pile, where it can be seen going.
      const id = beat.encounterResolved;
      if (
        table?.retireEncounter(
          id,
          state.encounterDiscard.find((c) => c.id === id),
        )
      ) {
        narrate(beat, { text: beat.text, icon: "discard", tone: "villain" });
        sfx.play("discard");
        await sleep(reducedMotion() ? 150 : 520);
      }
      continue;
    }
    if (beat.threatTransfer) {
      const { from, to, amount, kind } = beat.threatTransfer;
      spotted = true;
      setSpot({ glow: [{ id: to, tone: "threat" }], cutouts: [from, to] });
      placeLabels();
      activationRing(from);
      if (reducedMotion()) {
        stampCard(to, kind === "damage" ? "Excess damage" : "Threat moved", "boost");
        await sleep(500);
      } else {
        await flyToken(from, to, amount, kind, "threat");
      }
      activationRing(to);
    }
    if (beat.threat) {
      if (beat.enemy && beat.threat.delta > 0) {
        // The scheme's moment: the table darkens around it and its threat shows coming in before it lands.
        const scheme = beat.threat.scheme;
        spotted = true;
        // At the start of the villain phase the table darkens slowly onto the scheme, not all at once (Adam,
        // 2026-11-21: it felt too sudden), and the step waits for the fade.
        const fading = !spot && !reducedMotion();
        setSpot(
          {
            glow: [{ id: scheme, tone: "threat" }],
            cutouts: [scheme],
            mark: { id: scheme, kind: "threat", amount: beat.threat.delta },
          },
          { fade: fading },
        );
        placeLabels();
        // The villain phase's own threat step gets a longer moment than other threat, so each step reads as one; once
        // only, so after a question about it (Great Responsibility, passed) the threat just lands. No "Threat" stamp:
        // the "+1 threat" coming off the scheme already says it (Adam, 2026-12-04: "i dont think we need to say threat
        // every time twice").
        const step = beat.activity === "Place threat" && threatStepCalled !== scheme;
        setThreatStepCalled(null);
        await sleep((reducedMotion() ? 260 : step ? 900 : 620) + (fading ? SPOT_FADE_MS * 0.6 : 0));
        setSpot({ glow: [{ id: scheme, tone: "threat" }], cutouts: [scheme] });
      }
      // A scheme just revealed (Highway Robbery's starting threat) may still be flying to its place: the flash waits
      // for it there, rather than going off where it was read, over Rhino and the hero, like a targeting ring.
      for (let waited = 0; table?.flying(beat.threat.scheme) && waited < 1200; waited += 60) await sleep(60);
      activationRing(beat.threat.scheme);
      const counter = labels.get(beat.threat.scheme)?.querySelector<HTMLElement>(".scheme-threat");
      if (counter) {
        // The scheme reads what the move leaves it at after this beat (`to`), never what it showed plus the change: a
        // label redrawn mid-move then can't count the same threat twice.
        const n = beat.threat.to ?? Math.max(0, Number(counter.dataset.count) + beat.threat.delta);
        updateThreatLabel(counter, n);
        table?.setThreat(beat.threat.scheme, n);
      }
      sfx.play(beat.threat.delta > 0 ? "threat" : "thwart");
      floatNumber(
        beat.threat.scheme,
        beat.threat.delta > 0 ? "threat" : "thwart",
        `${beat.threat.delta > 0 ? "+" : "−"}${Math.abs(beat.threat.delta)}`,
        "threat",
      );
    }
    if (beat.hit?.retaliate && beat.hit.source) {
      // Retaliate hitting back: named on the card that has it (with the card giving it), before the hit lands.
      const giver = typeof beat.hit.retaliate === "string" ? beat.hit.retaliate : null;
      stampCard(beat.hit.source, "Retaliate", "guard", (giver && nameOf(giver)) || undefined);
      if (giver) activationRing(giver);
      await sleep(reducedMotion() ? 200 : 650);
    }
    if (beat.hit) {
      // The attack has landed: its target goes.
      clearAim();
      const hitSound = !beat.hit.amount ? "block" : beat.hit.amount >= 4 ? "hit-heavy" : "hit";
      if (reacting?.kind === "placeThreat" && beat.hit.source === reacting.card) {
        // The threat it stopped turns into damage at the scheme and flies to the hero.
        await flyToken(reacting.subject, beat.hit.target, beat.hit.amount, "threat", "damage");
        sfx.play(hitSound);
      } else {
        table?.strike(beat.hit.source, beat.hit.target);
        // Asked for as the strike starts: each hit's sync marker (set in the Sound Studio) lands on the contact.
        sfx.play(hitSound, { contactIn: HIT_CONTACT_MS });
        await sleep(HIT_CONTACT_MS);
      }
      if (beat.hit.tough) table?.changeStatus(beat.hit.target, "tough", -1);
      if (beat.hit.amount) {
        shakeStage(beat.hit.amount >= 4 ? "heavy" : "light");
        // A controller feels your side being hit (the hero, or an ally, there or just defeated), as the hit lands.
        const target = beat.hit.target;
        if (target === state.hero.id || [...state.inPlay, ...state.discard].some((card) => card.id === target))
          pad!.rumble(0.35 + beat.hit.amount * 0.15);
        table?.changeStatus(beat.hit.target, "damage", beat.hit.amount);
        const label = labels.get(beat.hit.target);
        if (label?.dataset.hp) {
          const remaining = Math.max(0, Number(label.dataset.hp) - beat.hit.amount);
          updateHpLabel(label, remaining);
          if (!remaining && beat.hit.target === state.hero.id && state.outcome?.reason === "allPlayersDefeated") break;
        }
      }
      const anchor = table?.anchors().find((item) => item.id === beat.hit!.target);
      if (anchor) {
        impact.replaceChildren(
          make("span", "impact-number", beat.hit.amount ? `−${beat.hit.amount}` : beat.hit.tough ? "Tough" : "Blocked"),
        );
        if (beat.hit.amount) impact.append(make("small", "", "damage"));
        impact.style.left = anchor.x + "px";
        impact.style.top = anchor.y + "px";
        impact.dataset.blocked = String(!beat.hit.amount);
        impact.style.setProperty("--burst-size", Math.min(190, Math.max(80, anchor.width * 1.15)) + "px");
        impact.hidden = false;
      }
    }
    await sleep(beat.attackAim ? 390 : beat.hit ? 760 : beat.threat ? 820 : 1000);
    impact.hidden = true;
  }
  impact.hidden = true;
  announcement.hidden = true;
  setSpot(null);
  checkShownNumbers();
  // The redraw that follows reads the game afresh: a number it would change after the hero phase banner (the heal
  // put back, above) is a drift too.
  const fresh = model.snapshot();
  if (fresh !== state) checkShownNumbers(fresh, "on the redraw after the move");
  setBeatsToCome([]);
  delete stage.dataset.resolving;
  anchors.inert = false;
  presenting = false;
  render();
}

/**
 * The questions the dock asks: trigger offers, Defend?, choices and payments, and which view is up now.
 */
import { searchQuestion } from "../search-question.js";
import { nextOfferIndex } from "../offer-queue.js";
import { pickOrder } from "../pick-order.js";
import { sfx } from "../sound.js";
import { eventLook, offerDoes } from "../spotlight.js";
import { type Choice, plural } from "./dom.js";
import {
  actionCard,
  choicePicks,
  defenderSelection,
  discardOpen,
  flying,
  model,
  parkedViews,
  setDefenderSelection,
  setReacting,
  setSearchPick,
  setTriggerChoice,
  staged,
  state,
  triggerChoice,
  viewedPile,
} from "./state.js";
import { presenting } from "./present.js";
import { inspect, onTable, setDiscardOpen, viewingEncounterDiscard } from "./reading.js";
import { start } from "./deal.js";
import {
  act,
  callOffPlay,
  canCallOffPlay,
  cancel,
  choose,
  confirmChoice,
  discarding,
  endTurn,
  selectChoice,
} from "./picking.js";
import { nameOf } from "./game-view.js";
import { capitalize, type DockView, markFound, optionIcon, paymentView, searchPicked } from "./dock.js";
import { render } from "./render.js";

export type TriggerChoice = Choice;
export function defenseQuestionDecline(choice: TriggerChoice | null) {
  if (!choice?.defense || choice === defenderSelection || !choice.options.some((option) => option.cardId)) return;
  return choice.options.find((option) => !option.cardId);
}

export let offerIndex = 0;
let acceptedOffers: string[] = [];

/**
 * Reactions the player said not to be asked about again this phase: the same card offered over and over in one phase
 * (Great Responsibility for the main scheme and each of The Wrecking Crew's four side schemes, every villain phase:
 * five questions; Wrecking Crew test plays, 2026-12-04). From its second ask in a phase the offer carries "Not this
 * phase"; pressed, it passes now and passes that card's later offers until the phase changes. The engine still asks
 * each time: the table answers for the player only what they told it to.
 */
let quietPhase = "";
const quietCards = new Set<string>();
const offeredThisPhase = new Map<string, number>();
const countedOffers = new WeakMap<TriggerChoice, Set<number>>();
const phaseKey = () => `${state.round}|${state.turn}`;
function samePhase() {
  if (quietPhase === phaseKey()) return;
  quietPhase = phaseKey();
  quietCards.clear();
  offeredThisPhase.clear();
}
/** The card's name: what "the same card" means here (two copies of Great Responsibility are one question). */
const quietName = (cardId: string) => nameOf(cardId);

function syncOffer(choice: TriggerChoice) {
  if (triggerChoice === choice) return;
  setTriggerChoice(choice);
  offerIndex = 0;
  acceptedOffers = [];
}

function answerOffer(yes: boolean, quiet = false) {
  const choice = triggerChoice;
  if (!choice?.offers || discarding || presenting) return;
  const offer = choice.offers[offerIndex]!;
  if (quiet) {
    samePhase();
    quietCards.add(quietName(offer.cardId));
  }
  if (yes) acceptedOffers.push(offer.id);
  if (yes && choice.event?.subject)
    setReacting({
      card: offer.cardId,
      subject: choice.event.subject,
      kind: choice.event.kind,
      amount: choice.event.amount ?? 1,
    });
  // One question per card: a later copy comes up again only if the engine offers the window again (`offer-queue.ts`).
  offerIndex = nextOfferIndex(
    choice.offers.map((o) => nameOf(o.cardId)),
    offerIndex,
  );
  if (offerIndex < choice.offers.length && acceptedOffers.length < choice.max) {
    render();
    return;
  }
  const picks = acceptedOffers;
  setTriggerChoice(null);
  act(() => {
    model.chooseMany(picks);
  });
}

function defend(choice: TriggerChoice) {
  const defenders = choice.options.filter((option) => option.cardId);
  if (defenders.length === 1) {
    choose(defenders[0]!.id);
    return;
  }
  setDefenderSelection(choice);
  render();
}

function choiceView(choice: Choice): DockView {
  const tone = state.turn === "enemy" ? "villain" : "hero";
  if (choice.offers?.length) {
    syncOffer(choice);
    samePhase();
    // An offer of a card the player said not to ask about again this phase is passed for them.
    if (quietCards.has(quietName(choice.offers[offerIndex]!.cardId))) {
      const passing = offerIndex;
      queueMicrotask(() => {
        if (triggerChoice === choice && offerIndex === passing) answerOffer(false);
      });
      return { tone, asking: false, title: choice.prompt };
    }
    const offer = choice.offers[offerIndex]!;
    // The second ask of the same card in one phase, and after: "Not this phase" joins Pass. Each offer is counted once,
    // however often the bar is painted while it waits.
    const name = quietName(offer.cardId);
    const counted = countedOffers.get(choice) ?? new Set<number>();
    countedOffers.set(choice, counted);
    if (!counted.has(offerIndex)) {
      counted.add(offerIndex);
      offeredThisPhase.set(name, (offeredThisPhase.get(name) ?? 0) + 1);
    }
    const repeated = (offeredThisPhase.get(name) ?? 0) > 1;
    const card = nameOf(offer.cardId);
    const interrupt = /^interrupt/i.test(offer.question);
    // "Interrupt with Spider-Sense?": the button names the ability, the eyebrow says what kind of reaction it is.
    const ability = / with ([^?]+)\?$/.exec(offer.question)?.[1] ?? card;
    const look = choice.event ? eventLook(choice.event, state) : null;
    return {
      tone,
      asking: true,
      // What is happening comes first ("The Break-In! is about to get 1 threat"); the title asks what to do about it.
      eyebrow: {
        text: choice.prompt,
        icon: look?.icon ?? (interrupt ? "energy" : "response"),
        tone: look?.glow === "threat" ? "threat" : look?.glow === "attack" ? "villain" : "reaction",
      },
      title: offer.effect ? capitalize(offerDoes(offer.effect)) + "?" : offer.question,
      secondary: { label: "Pass", onClick: () => answerOffer(false) },
      ...(repeated ? { tertiary: { label: "Not this phase", onClick: () => answerOffer(false, true) } } : {}),
      primary: {
        label: ability ? `Use ${ability}` : "Use it",
        icon: interrupt ? "energy" : "response",
        attention: true,
        onClick: () => answerOffer(true),
      },
    };
  }
  const decline = defenseQuestionDecline(choice);
  if (choice.defense) {
    const defenders = choice.options.filter((option) => option.cardId);
    const eyebrow = { text: `${choice.defense.attacker} attacks`, icon: "attack" as const, tone: "villain" as const };
    const declineOption = choice.options.find((option) => !option.cardId);
    if (decline) {
      return {
        tone: "villain",
        asking: true,
        eyebrow,
        title: defenders.length === 1 ? `Defend with ${nameOf(defenders[0]!.cardId)}?` : "Defend?",
        secondary: { label: "Don’t defend", onClick: () => choose(decline.id) },
        primary: { label: "Defend", icon: "tough", attention: true, onClick: () => defend(choice) },
      };
    }
    return {
      tone: "villain",
      asking: true,
      eyebrow,
      title: defenders.length ? "Choose a defender" : "No defender",
      secondary: declineOption
        ? { label: defenders.length ? "Don’t defend" : "Continue", onClick: () => choose(declineOption.id) }
        : null,
    };
  }
  const n = choicePicks.size;
  if (choice.indirect) {
    // Dividing indirect damage: the characters that can take it are lit; each click puts 1 on one, counted on its card.
    const left = choice.indirect.amount - n;
    const threat = choice.indirect.threat;
    const icon = threat ? "threat" : "damage";
    return {
      tone: threat ? "hero" : "villain",
      asking: true,
      eyebrow: {
        text: choice.sourceTitle?.replace(/ · When Revealed$/, "") ?? (threat ? "Remove threat" : "Indirect damage"),
        icon,
        tone: threat ? "hero" : "villain",
      },
      title: choice.prompt,
      help: threat
        ? "Pick a scheme once for each threat to remove. Pick it again after assigning all points to clear its share."
        : left
          ? `Click your hero or an ally to put 1 damage on it: ${left} left to place.`
          : "Click a character again to take its damage back.",
      primary: {
        label: threat
          ? left
            ? `${left} to assign`
            : `Remove ${n} threat`
          : left
            ? `${left} to place`
            : `Take ${choice.indirect.amount} damage`,
        icon,
        disabled: left > 0,
        attention: left === 0,
        onClick: confirmChoice,
      },
      secondary: n
        ? {
            label: "Start again",
            onClick: () => {
              choicePicks.clear();
              render();
            },
          }
        : null,
    };
  }
  if (choice.mulligan) {
    return {
      tone: "hero",
      asking: true,
      eyebrow: { text: "Mulligan", icon: "mulligan", tone: "hero" },
      title: n ? `Swap ${plural(n, "card")}` : "Keep your hand?",
      primary: {
        label: n ? `Mulligan ${n}` : "Keep hand",
        icon: n ? "mulligan" : "check",
        disabled: discarding,
        attention: true,
        onClick: confirmChoice,
      },
    };
  }
  if (choice.discardFromHand && choice.canCancel) {
    // A card's cost that discards from the hand (Alpha Flight Station): named by the card, and it can be called off.
    return {
      tone: "hero",
      asking: true,
      eyebrow: { text: choice.sourceTitle ?? "Cost", icon: "discard", tone: "hero" },
      title: choice.prompt,
      primary: {
        label: n ? `Discard ${n}` : `Pick ${choice.min}`,
        icon: "discard",
        disabled: n < choice.min || n > choice.max || discarding,
        attention: n >= choice.min,
        onClick: confirmChoice,
      },
      secondary: { label: "Cancel", onClick: cancel },
    };
  }
  if (choice.discardFromHand) {
    const forced = choice.min > 0;
    return {
      tone: "hero",
      asking: true,
      eyebrow: { text: forced ? "Hand limit" : "End of turn", icon: "discard", tone: "hero" },
      title: forced ? `Discard ${choice.min}` : "Discard any?",
      primary: {
        label: n ? `Discard ${n}` : forced ? `Pick ${choice.min}` : "Keep hand",
        icon: n || forced ? "discard" : "check",
        disabled: n < choice.min || discarding,
        attention: n >= choice.min,
        onClick: confirmChoice,
      },
    };
  }
  // A look (Jessica Drew) shows the top card without taking it. Only acknowledging the look answers the engine.
  if (choice.max === 0 && choice.canSkip) {
    return {
      tone,
      asking: true,
      title: choice.prompt,
      eyebrow: choice.sourceTitle ? { text: choice.sourceTitle, icon: "action", tone } : null,
      cards: (choice.searched ?? []).map(({ id, card, from }) => ({
        id,
        cardId: id,
        name: card.name,
        art: card.art,
        from,
        onClick: () => inspect(id),
      })),
      primary: { label: "Done", icon: "check", attention: true, onClick: () => choose(null) },
    };
  }
  const multiple = choice.max > 1;
  // Cards found in a deck or discard pile are laid out as cards in the bar, not buttons with their names.
  const searched = new Map((choice.searched ?? []).map((found) => [found.id, found]));
  const listed = choice.options.filter(
    (option) => (!onTable(option.cardId) || actionCard === option.cardId) && !searched.has(option.cardId ?? ""),
  );
  const searchCards = choice.options.filter((option) => searched.has(option.cardId ?? ""));
  const picked = searchCards.length && !multiple ? searchPicked(choice) : null;
  const source =
    choice.sourceTitle?.replace(/ · When Revealed$/, "") ??
    (nameOf(state.choiceSource) ||
      // A revealed card standing aside beside the villain while it asks (Sonic Boom) is in none of the zones.
      parkedViews.get(state.choiceSource ?? "")?.name ||
      (state.turn === "enemy" ? "Villain phase" : state.turn === "ending" ? "End of turn" : staged?.name || ""));
  // A search's question says only what to choose, and at most one plain line on where the card goes
  // (`searchQuestion`; Adam, 2026-11-25).
  const asked = choice.searched?.length ? searchQuestion(choice.prompt, choice.max) : null;
  const heading = asked?.title ?? (/^choose one[.:]?$/i.test(choice.prompt.trim()) ? "Choose one" : choice.prompt);
  // An either-or spend's second step: the cards that pay it are picked, and Back returns to its two halves.
  const spending = choice.spending === true;
  const paysSpend = model.spendPays([...choicePicks]) !== false;
  const spendMeter = spending ? model.spendMeter([...choicePicks]) : null;
  const order = pickOrder(choice, choicePicks);
  return {
    tone,
    asking: true,
    eyebrow: source
      ? {
          text: source,
          icon: state.turn === "enemy" ? "forced" : "action",
          tone: state.turn === "enemy" ? "villain" : "hero",
        }
      : null,
    title: heading,
    need: spendMeter?.need ?? null,
    // Guard keeping the villain out of reach says so under the question (`BattleChoice.guard`).
    help: choice.targetHelp ?? (choice.guard ? (choice.explanation ?? null) : (asked?.help ?? null)),
    options: listed.map((option) => ({
      id: option.id,
      label: option.label,
      icon: optionIcon(option.label),
      ...(multiple ? { pressed: choicePicks.has(option.id) } : {}),
      ...(order.has(option.id) ? { order: order.get(option.id)! } : {}),
      // A spend that can be declined, answered by one card: a card that can't pay it is no answer (it would be taken
      // as not spending). Declining is the turn bar's own button.
      ...(!multiple && model.spendPays([option.id]) === false ? { disabled: true } : {}),
      onClick: () => selectChoice(option.id),
    })),
    cards: searchCards.map((option) => {
      const found = searched.get(option.cardId!)!;
      return {
        id: option.id,
        cardId: found.id,
        name: found.card.name,
        art: found.card.art,
        from: found.from,
        pressed: multiple ? choicePicks.has(option.id) : picked === option.id,
        ...(order.has(option.id) ? { order: order.get(option.id)! } : {}),
        onClick: () => {
          sfx.play("select");
          selectChoice(option.id);
        },
      };
    }),
    primary:
      !multiple && searchCards.length
        ? {
            // One card from a search: pressing a card picks it (so it can be read first); this takes it.
            // Always "Confirm": the picked card shows itself, and the button keeps its size (Adam, 2026-11-25).
            label: "Confirm",
            icon: "check",
            disabled: !picked || discarding,
            attention: !!picked,
            onClick: () => {
              if (!picked) return;
              setSearchPick(null);
              markFound(picked);
              choose(picked);
            },
          }
        : multiple
          ? {
              // An either-or payment ("Spend 1 physical, or put the top card of the deck into play ... as a Drone
              // minion?"): the button says which half pressing it now takes, where a bare "Confirm" with nothing picked
              // hid that it means the "or".
              label: spending ? "Spend" : n ? `Confirm ${n}` : "Confirm",
              icon: "next",
              // A spend that can be declined goes through only once the picks pay it: picks that don't would be taken
              // as not spending, with the "or" happening anyway (Sonic Boom exhausting everyone, the cards kept).
              // Declining is the first step's other button, so nothing picked spends nothing here.
              disabled: n < choice.min || discarding || !paysSpend || (spending && n === 0),
              attention: n >= choice.min && paysSpend && (!spending || n > 0),
              onClick: confirmChoice,
            }
          : null,
    secondary: choice.canCancel
      ? { label: spending ? "Back" : "Cancel", onClick: cancel }
      : canCallOffPlay()
        ? { label: "Cancel", onClick: callOffPlay }
        : !multiple && choice.canSkip
          ? { label: choice.decline ?? "Skip", onClick: () => choose(null) }
          : null,
  };
}

export function dockView(): DockView {
  const villain = state.turn === "enemy";
  if (state.outcome) {
    const won = state.outcome.result === "win";
    return {
      tone: won ? "hero" : "villain",
      asking: false,
      eyebrow: null,
      title: won ? "Victory" : "Defeat",
      primary: { label: won ? "Play again" : "Try again", icon: "mulligan", onClick: start },
    };
  }
  if (discardOpen) {
    return {
      tone: villain ? "villain" : "hero",
      asking: false,
      eyebrow: null,
      title: `${viewingEncounterDiscard ? "Encounter discard" : "Discard pile"} · ${viewedPile().length}`,
      primary: { label: "Close", onClick: () => setDiscardOpen(false) },
    };
  }
  if (state.payment)
    return {
      ...paymentView(state.payment),
      question: `pay:${state.payment.subject.id}`,
    };
  if (state.choice) {
    const view = choiceView(state.choice);
    // After choiceView, which moves to the next offer: each offer, and choosing among defenders, is its own question.
    const step = state.choice.offers?.length ? offerIndex : defenderSelection === state.choice ? "defenders" : "";
    return { ...view, question: `${state.choice.id}:${step}` };
  }
  if (state.turn === "player") {
    return {
      tone: "hero",
      asking: false,
      eyebrow: null,
      title: "Your turn",
      idle: true,
      primary: {
        label: "End Turn",
        icon: "next",
        disabled: !state.canEndTurn || flying || discarding || discardOpen,
        endTurn: true,
        onClick: endTurn,
      },
    };
  }
  return {
    tone: villain ? "villain" : "hero",
    asking: false,
    title: villain ? "Villain phase" : "End of turn",
    primary: { label: "End Turn", icon: "next", disabled: true, endTurn: true, onClick: () => undefined },
  };
}

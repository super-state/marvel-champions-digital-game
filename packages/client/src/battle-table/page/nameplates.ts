/**
 * The nameplates over the cards (hit points, threat, guard, retaliate) and their badges and outlines.
 */
import { isStoredEvent } from "../hand-flow.js";
import { cardPlaces } from "../pick-order.js";
import { icon } from "../icons.js";
import { isTraitMarker, traitMarkerWords } from "../trait-marker.js";
import type { GlowTone } from "../spotlight.js";
import { BattleTable, isTuckedUpgrade } from "../table.js";
import { anchors, boardLabels, discardFan, make, plateCutouts, reducedMotion, stage } from "./dom.js";
import {
  beatsToCome,
  choicePicks,
  discardOpen,
  displayedHand,
  flying,
  guardHintAt,
  labels,
  setGuardHintAt,
  state,
  viewedPile,
} from "./state.js";
import { presenting } from "./present.js";
import { PLATE_DROP, plateShifts } from "./place-labels.js";
import { hoverCard, onTable } from "./reading.js";
import { table } from "./deal.js";
import { pick } from "./picking.js";
import { nameOf, resourcePieceId, resourcePips, resourceText, threatOnArrival } from "./game-view.js";
import { defenseQuestionDecline } from "./questions.js";
import { stampCard } from "./present-effects.js";

// ── Nameplates ────────────────────────────────────────────────────────────────────────────────────────────────────
export function hpPill(hp: number): HTMLElement {
  const pill = make("span", "stat-pill");
  pill.dataset.kind = "hp";
  pill.append(icon("heart"), make("b", "", String(hp)));
  pill.toggleAttribute("data-low", hp <= 3);
  return pill;
}

/** A guard minion's shield on its plate: while it is engaged, the villain can't be attacked. */
function guardPill(): HTMLElement {
  const pill = make("span", "stat-pill");
  pill.dataset.kind = "guard";
  pill.title = "Guard: while this minion is engaged with you, you can't attack the villain";
  pill.append(icon("guard"));
  return pill;
}

/** A side scheme's crisis icon on its plate: while it is in play, no threat comes off the main scheme. */
function crisisPill(): HTMLElement {
  const pill = make("span", "stat-pill");
  pill.dataset.kind = "crisis";
  pill.title = "Crisis: while this is in play, no threat can be removed from the main scheme";
  pill.setAttribute("aria-label", pill.title);
  pill.append(icon("crisis"));
  return pill;
}

/** Retaliate on a character's plate (`BattleCard.retaliate`): the amount, and the card giving it. */
function retaliatePill(amount: number, by: string | undefined): HTMLElement {
  const pill = make("span", "stat-pill");
  pill.dataset.kind = "retaliate";
  const giver = nameOf(by);
  pill.title = `Retaliate ${amount}: when attacked, it deals ${amount} damage to the attacker${giver ? ` (${giver})` : ""}`;
  pill.setAttribute("aria-label", pill.title);
  pill.append(icon("attack"), make("b", "", String(amount)));
  return pill;
}

/**
 * The active villain among several (The Wrecking Crew's active counter): only he activates in the villain phase, and
 * "the villain" on a card means him.
 */
function activePill(): HTMLElement {
  const pill = make("span", "stat-pill");
  pill.dataset.kind = "active";
  pill.title = "Active villain: activates during step two of the villain phase";
  pill.setAttribute("aria-label", pill.title);
  pill.append(icon("villain"), make("b", "", "Active"));
  return pill;
}

/** Move the existing badge at the instant the counter changes, including between two handoffs in one move. */
export function moveActivePill(from: string, to: string) {
  const previous = labels.get(from)?.querySelector<HTMLElement>('[data-kind="active"]');
  const start = previous?.getBoundingClientRect();
  previous?.remove();
  const recipient = labels.get(to);
  if (!recipient) return;
  const pill = recipient.querySelector<HTMLElement>('[data-kind="active"]') ?? previous ?? activePill();
  recipient.append(pill);
  if (!start || reducedMotion()) return;
  const end = pill.getBoundingClientRect();
  pill.animate(
    [
      { transform: `translate(${start.left - end.left}px, ${start.top - end.top}px)` },
      { transform: "translate(0, 0)" },
    ],
    { duration: 550, easing: "ease-in-out" },
  );
}

/** A lock on the plate of a card a rule holds down (`BattleCard.held`): pointing at it says what and which card. */
function heldPill(held: string): HTMLElement {
  const pill = make("span", "stat-pill");
  pill.dataset.kind = "held";
  pill.title = held;
  pill.setAttribute("aria-label", held);
  pill.append(icon("lock"));
  return pill;
}

/** Why the villain can't be attacked during a guard pick, in a few words: "Hydra Mercenary has Guard". */
function guardReason(): string {
  const names = (state.choice?.guard?.guards ?? []).map(nameOf);
  const villain = nameOf(state.choice?.guard?.blocked[0] ?? null) || "The villain";
  // A rule, not guard, keeps the villain out of reach (Ultron (III)): the rule's own words.
  if (state.choice?.guard?.why) return state.choice.guard.why;
  if (!names.length) return "";
  const who = names.length === 1 ? `${names[0]} has` : `${names.slice(0, -1).join(", ")} and ${names.at(-1)} have`;
  return `Can't attack ${villain}: ${who} Guard`;
}

/**
 * The player points at or clicks the villain while guard keeps it out of reach: "Guard" stamped, with its shield, on
 * the minion(s) stopping it (Adam, 2026-11-25: "it says guard over the thing with guard is enough"; no words over the
 * villain). Pointing holds the stamps until the pointer leaves him ("that should stay there while hovered over the
 * card"); a click or a tap stamps them a moment.
 */
let guardHeld: HTMLElement[] = [];
export function showGuardHint(villain: string, held = false) {
  const guard = state.choice?.guard;
  if (!guard?.blocked.includes(villain)) return;
  if (guard.why) {
    // No minion to point at: the villain itself is stamped, the rule's words on its plate and under the question.
    const now = performance.now();
    if (now - guardHintAt < 1500) return;
    setGuardHintAt(now);
    stampCard(villain, guard.forbidden ? "Can't be attacked" : "Can't be hurt", "status");
    return;
  }
  if (!held) {
    // Already held over the minions: they stay as they are.
    if (guardHeld.some((node) => node.isConnected)) return;
    const now = performance.now();
    if (now - guardHintAt < 900) return;
    setGuardHintAt(now);
    for (const id of guard.guards) stampCard(id, "Guard", "guard");
    return;
  }
  dropGuardHint();
  const anchors = table?.anchors() ?? [];
  for (const id of guard.guards) {
    const anchor = anchors.find((point) => point.id === id);
    if (!anchor) continue;
    const node = make("div", "card-stamp", "Guard");
    node.dataset.tone = "guard";
    node.dataset.card = id;
    node.prepend(icon("guard"));
    node.style.left = anchor.x + "px";
    node.style.top = anchor.y + "px";
    node.style.setProperty("--float-size", Math.round(Math.min(78, Math.max(40, anchor.width * 0.62))) + "px");
    stage.append(node);
    guardHeld.push(node);
    if (!reducedMotion())
      node.animate(
        [
          { transform: "scale(2.4)", opacity: 0 },
          { transform: "scale(.92)", opacity: 1, offset: 0.6 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 300, easing: "cubic-bezier(.2,.8,.3,1)" },
      );
  }
}

/** The held stamps go once the pointer leaves the villain, or the question they explain is over. */
export function dropGuardHint() {
  for (const node of guardHeld) node.remove();
  guardHeld = [];
}

/** Guard minions already called out: each is stamped "Guard" once as it comes onto the table. */
export const guardsCalled = new Set<string>();
export function announceGuards() {
  if (presenting || flying) return;
  const placed = new Set(table?.anchors().map((anchor) => anchor.id) ?? []);
  const now = state.enemyCards.filter((card) => card.guard).map((card) => card.id);
  for (const id of [...guardsCalled]) if (!now.includes(id)) guardsCalled.delete(id);
  for (const id of now) {
    if (guardsCalled.has(id) || !placed.has(id)) continue;
    guardsCalled.add(id);
    stampCard(id, "Guard", "guard");
  }
}

/**
 * Crisis side schemes already called out: each is stamped "Crisis" once as it comes onto the table, and the main
 * scheme it locks "Locked" under its name, as a guard minion is called out "Guard" (player report #320: "a bit like how
 * guard has a symbol to show you can't attack the villain").
 */
export const crisesCalled = new Set<string>();
export function announceCrises() {
  if (presenting || flying) return;
  const placed = new Set(table?.anchors().map((anchor) => anchor.id) ?? []);
  const now = state.enemyCards.filter((card) => card.crisis).map((card) => card.id);
  for (const id of [...crisesCalled]) if (!now.includes(id)) crisesCalled.delete(id);
  const fresh = now.filter((id) => !crisesCalled.has(id) && placed.has(id));
  if (!fresh.length) return;
  for (const id of fresh) {
    crisesCalled.add(id);
    stampCard(id, "Crisis", "crisis");
  }
  const main = state.enemyCards.find((card) => card.crisisFrom?.length);
  if (main && placed.has(main.id)) stampCard(main.id, "Locked", "crisis", `by ${nameOf(fresh[0]!)}`);
}

/**
 * The player points at (or clicks) the main scheme while a crisis icon locks it: "Crisis" stamped on the side
 * scheme(s) doing it, held while the pointer stays, as the guard minion is stamped when the villain is pointed at.
 */
let crisisHeld: HTMLElement[] = [];
let crisisHintAt = 0;
export function showCrisisHint(id: string, held = false) {
  const from = state.enemyCards.find((card) => card.id === id)?.crisisFrom;
  if (!from?.length) return;
  if (!held) {
    if (crisisHeld.some((node) => node.isConnected)) return;
    const now = performance.now();
    if (now - crisisHintAt < 900) return;
    crisisHintAt = now;
    for (const scheme of from) stampCard(scheme, "Crisis", "crisis");
    return;
  }
  dropCrisisHint();
  const anchors = table?.anchors() ?? [];
  for (const scheme of from) {
    const anchor = anchors.find((point) => point.id === scheme);
    if (!anchor) continue;
    const node = make("div", "card-stamp", "Crisis");
    node.dataset.tone = "crisis";
    node.dataset.card = scheme;
    node.prepend(icon("crisis"));
    node.style.left = anchor.x + "px";
    node.style.top = anchor.y + "px";
    node.style.setProperty("--float-size", Math.round(Math.min(78, Math.max(40, anchor.width * 0.62))) + "px");
    stage.append(node);
    crisisHeld.push(node);
    if (!reducedMotion())
      node.animate(
        [
          { transform: "scale(2.4)", opacity: 0 },
          { transform: "scale(.92)", opacity: 1, offset: 0.6 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 300, easing: "cubic-bezier(.2,.8,.3,1)" },
      );
  }
}

export function dropCrisisHint() {
  for (const node of crisisHeld) node.remove();
  crisisHeld = [];
}

export function threatPill(count: number, target: number | null, lock?: string, owner?: string): HTMLElement {
  const pill = make("span", "stat-pill scheme-threat");
  pill.dataset.kind = "threat";
  if (target != null) pill.dataset.target = String(target);
  pill.append(icon("threat"), make("b", "", ""));
  if (target != null) pill.append(make("i", "", `/${target}`));
  if (owner) pill.append(make("small", "scheme-owner", owner));
  // Threat the player can't remove (Countdown to Oblivion; the main scheme under a crisis icon) wears a lock.
  if (lock) {
    pill.dataset.locked = "";
    pill.title = lock;
    // Locked by a crisis icon: the main scheme wears the same octagon as the side scheme that locks it, so the two
    // read as one rule (player report #320); any other rule keeps the padlock.
    const crisis = lock.startsWith("Crisis:");
    if (crisis) pill.dataset.locked = "crisis";
    pill.append(icon(crisis ? "crisis" : "lock", lock));
  }
  updateThreatLabel(pill, count);
  return pill;
}

function tick(pill: Element) {
  pill.classList.remove("ticked");
  void (pill as HTMLElement).offsetWidth;
  pill.classList.add("ticked");
}

export function updateThreatLabel(counter: HTMLElement, count: number) {
  const changed = counter.dataset.count !== undefined && counter.dataset.count !== String(count);
  counter.dataset.count = String(count);
  counter.querySelector("b")!.textContent = String(count);
  const target = Number(counter.dataset.target);
  counter.toggleAttribute("data-near-limit", !!target && count > 0 && count >= target - Math.ceil(target / 4));
  if (changed) tick(counter);
}

export function updateHpLabel(label: HTMLButtonElement | undefined, hp: number) {
  if (!label?.dataset.hp) return;
  const previous = label.dataset.hp;
  label.dataset.hp = String(hp);
  const pill = label.querySelector<HTMLElement>('.stat-pill[data-kind="hp"]');
  if (pill) {
    pill.querySelector("b")!.textContent = String(hp);
    pill.toggleAttribute("data-low", hp <= 3);
    if (previous !== String(hp)) tick(pill);
  }
  const description = label.getAttribute("aria-description");
  if (description) label.setAttribute("aria-description", description.replace(`${previous} HP`, `${hp} HP`));
}

export function synchronizeLabels() {
  const visible = discardOpen
    ? viewedPile()
    : [state.hero, state.villain, ...state.enemyCards, ...displayedHand, ...state.inPlay];
  const places = cardPlaces(state.choice, choicePicks);
  // A mid-move redraw must keep the counter on its current holder until the next handoff plays.
  const active = beatsToCome.find((beat) => beat.activeCounter)?.activeCounter?.from ?? state.villain.id;
  for (const [id, label] of labels) {
    if (!visible.some((c) => c.id === id)) {
      label.remove();
      labels.delete(id);
    }
  }
  for (const card of visible) {
    let label = labels.get(card.id);
    if (!label) {
      label = make("button", "anchor");
      label.type = "button";
      label.dataset.card = card.id;
      label.onclick = () => pick(card.id);
      label.onfocus = () => {
        hoverCard(card.id);
        table?.setHovered(card.id);
      };
      label.onblur = () => {
        hoverCard(null);
        table?.setHovered(null);
      };
      label.onpointerenter = () => hoverCard(card.id);
      label.onpointerleave = () => hoverCard(null);
      labels.set(card.id, label);
    }
    const source = state.payment?.sources.find((s) => resourcePieceId(s) === card.id);
    const target = defenseQuestionDecline(state.choice)
      ? undefined
      : state.choice?.options.find((option) => option.cardId === card.id);
    const handPick = !!(state.choice?.discardFromHand || state.choice?.mulligan) && !!target;
    label.disabled = (!!state.payment && !source?.available) || (!!state.choice?.defense && !target);
    label.toggleAttribute("data-target", !!target);
    // Paying: a badge on a card that isn't paying dims with the table, like its card.
    label.toggleAttribute("data-dimmed", !!state.payment && !source && !displayedHand.some((c) => c.id === card.id));
    label.toggleAttribute(
      "data-tucked",
      (((isTuckedUpgrade(card) || isStoredEvent(card)) && state.inPlay.some((c) => c.id === card.id)) ||
        (!!card.attachedTo && state.enemyCards.some((c) => c.id === card.id))) &&
        !discardOpen &&
        !source &&
        !target,
    );
    label.dataset.spent = String(!!source?.selected);
    const picked = handPick && choicePicks.has(target!.id);
    // An ordered question (Masters of Mayhem's "Order the enemies"): the plate says each pick's place, and the card
    // itself wears it as a number (`placeOrderBadges`).
    const ordering =
      !!state.choice?.ordered &&
      !!target &&
      !handPick &&
      state.choice.options.filter((option) => option.cardId === card.id).length === 1;
    const place = ordering ? places.get(card.id) : undefined;
    if (source || handPick) label.setAttribute("aria-pressed", String(source?.selected ?? picked));
    else if (ordering) label.setAttribute("aria-pressed", String(place !== undefined));
    else label.removeAttribute("aria-pressed");
    const hero = card.id === state.hero.id;
    const enemy = card.id === state.villain.id;
    // While a move's beats are still playing, a card keeps the health it shows, as a scheme keeps its threat (below):
    // the snapshot already holds the damage the hits still to come will take off one by one.
    const shownHp = stage.dataset.resolving && label.dataset.hp !== undefined ? Number(label.dataset.hp) : undefined;
    const finalHp = hero ? state.heroHp : enemy ? state.villainHp : card.hp;
    const hp = finalHp !== undefined && shownHp !== undefined ? shownHp : finalHp;
    const inHand = !discardOpen && displayedHand.some((item) => item.id === card.id);
    label.className =
      "anchor" + (discardOpen ? " discard-card" : hero ? " identity" : enemy ? " enemy" : inHand ? " in-hand" : "");
    const layer = discardOpen ? discardFan : inHand ? anchors : boardLabels;
    const description = card.markers.map((m) =>
      isTraitMarker(m.name) ? traitMarkerWords(m.name) : `${m.name} ×${m.count}`,
    );
    if (hp !== undefined && !inHand) {
      if (card.exhausted) description.unshift("Exhausted");
      description.unshift(`${hp} HP`);
    }
    if (card.schemeOwner) description.push(`${card.schemeOwner}’s side scheme, ${card.threat} threat`);
    if (description.length && layer === boardLabels) label.setAttribute("aria-description", description.join(", "));
    else label.removeAttribute("aria-description");
    if (label.parentElement !== layer) layer.append(label);
    // While a move's beats are still playing, a scheme keeps the threat it shows: the snapshot already holds the threat
    // the beats still to come will add one by one. A Drone arriving mid-way (Ultron) redraws every label, and the
    // threat landing after it was counted twice, 8/10 showing until the move ended at the true 4/10 (a player's
    // report, 2026-11-25).
    // A scheme arriving mid-move has no count yet: it starts from what it had before the threat still to come.
    const shownThreat = stage.dataset.resolving
      ? (label.querySelector<HTMLElement>(".scheme-threat")?.dataset.count ?? threatOnArrival(card).threat ?? undefined)
      : undefined;
    label.replaceChildren();
    // Characters and schemes wear a nameplate; a support or upgrade only does while a question involves it.
    const plated = hp !== undefined || card.threat !== null || !!source || !!target;
    if (inHand || !plated) {
      if (picked) {
        const mulligan = !!state.choice?.mulligan;
        const chip = make("span", "pick-chip");
        chip.append(icon(mulligan ? "mulligan" : "discard"), make("span", "", mulligan ? "Swap" : "Discard"));
        label.append(chip);
      }
    } else {
      // A pick's plate is just the health, threat or shield: the card shows who it is and the dock asks the question
      // (Adam, 2026-11-22: "All the player needs is their health"; 2026-11-25, of whom to attack: "the heart and the
      // guard symbol are enough"). Only a card with nothing else to show (a support, an upgrade) is named.
      if ((source || target) && !handPick && !state.choice?.defense && hp === undefined && card.threat === null)
        label.append(make("span", "plate-name", card.name));
      if (!discardOpen && hp !== undefined) label.append(hpPill(hp));
      if (!discardOpen && card.guard) label.append(guardPill());
      if (!discardOpen && !inHand && card.id === active && state.villainGroup) label.append(activePill());
      if (!discardOpen && !inHand && card.held) label.append(heldPill(card.held));
      if (!discardOpen && !inHand && card.retaliate)
        label.append(retaliatePill(card.retaliate.amount, card.retaliate.by));
    }
    // Picking whom to attack while guard keeps the villain out of reach: the guard minion's shield pulses.
    label.toggleAttribute("data-guarding", !!state.choice?.guard?.guards.includes(card.id));
    // The villain guard protects stays pointable during that pick, to say why it can't be chosen.
    if (state.choice?.guard?.blocked.includes(card.id)) label.setAttribute("aria-description", guardReason());
    if (hp === undefined || discardOpen || inHand) delete label.dataset.hp;
    else label.dataset.hp = String(hp);
    // The HP modifier the health shown already holds: drawn from the game it is the final one, kept mid-move it is
    // whatever the last modifier beat left (the beat below moves the number by the difference only).
    if (hp === undefined || discardOpen || inHand) delete label.dataset.hpMod;
    else if (shownHp === undefined)
      label.dataset.hpMod = String(card.markers.find((marker) => marker.name === "HP")?.count ?? 0);
    if (card.threat !== null && onTable(card.id))
      label.append(
        threatPill(
          shownThreat !== undefined ? Number(shownThreat) : card.threat,
          card.threatTarget,
          card.threatLock,
          card.schemeOwner,
        ),
      );
    if (card.crisis && onTable(card.id) && !discardOpen) label.append(crisisPill());
    if (
      !inHand &&
      target &&
      !handPick &&
      !state.choice?.offers?.length &&
      !state.choice?.defense &&
      !state.choice?.spend &&
      target.label !== card.name &&
      !target.label.startsWith(card.name + " (")
    )
      label.append(make("span", "resource-value", target.label));
    // A hand card prints its resources in its own corner; only an ability (Peter Parker's Scientist, Web-Shooter)
    // needs the symbol of what it generates spelled out.
    if (source && source.kind === "resourceAbility") {
      const value = make("span", "resource-value");
      value.append(resourcePips(source.icons));
      label.append(value);
    }
    label.setAttribute(
      "aria-label",
      discardOpen
        ? `Inspect ${card.name}`
        : target
          ? `${handPick ? (state.choice?.mulligan ? "Swap" : "Discard") : "Choose"} ${card.name}${place !== undefined ? `, ${ordinal(place)}` : ""}`
          : source
            ? `${source.selected ? "Remove" : "Spend"} ${card.name}, ${resourceText(source.icons)}`
            : card.playable
              ? `Play ${card.name}, cost ${card.cost}`
              : `Inspect ${card.name}`,
    );
  }
}

/** The place a pick stands in an ordered question, as a gold number on its card's plate or its button. */
export function orderBadge(place: number, hidden = true) {
  const badge = make("span", "pick-order", String(place));
  if (hidden) badge.setAttribute("aria-hidden", "true");
  return badge;
}

/** 1st, 2nd, 3rd, 4th…: said with a card's name while an ordered question numbers it. */
function ordinal(n: number) {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

/** Plates the last question made pickable (gold "Choose" plates) go back to plain ones while the answer plays out. */
export function unmarkPicks() {
  for (const label of labels.values()) {
    if (!label.hasAttribute("data-target")) continue;
    label.removeAttribute("data-target");
    label.disabled = false;
    label.querySelectorAll(".plate-name, .resource-value").forEach((part) => part.remove());
  }
  for (const label of labels.values()) label.removeAttribute("data-lit");
}

export function updateOutlines(group: SVGGElement, ids: readonly string[], tones?: readonly GlowTone[]) {
  while (group.childElementCount > ids.length) group.lastElementChild!.remove();
  ids.forEach((id, i) => {
    const polygon =
      group.children[i] ?? group.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "polygon"));
    polygon.setAttribute("points", table!.cardOutline(id).join(" "));
    const tone = tones?.[i];
    if (tone && tone !== "ability") polygon.setAttribute("data-tone", tone);
    else polygon.removeAttribute("data-tone");
  });
}

/** Holes in the shade over these cards' nameplates, so their health reads at full brightness (`Spot.plates`). */
/** In the table's own coordinates, like the card outlines: a plate is centred under its card (`placeLabels`). */
export function updatePlateCutouts(ids: readonly string[], projected: ReturnType<BattleTable["anchors"]>) {
  // A plate that can't be pressed during the question (a hero who isn't a pick yet) fades; these stay at full strength.
  for (const [id, label] of labels) label.toggleAttribute("data-lit", ids.includes(id));
  const boxes = ids.flatMap((id) => {
    const label = labels.get(id);
    const anchor = projected.find((point) => point.id === id);
    if (!anchor || !label?.isConnected || label.parentElement !== boardLabels || !label.childElementCount) return [];
    const width = label.offsetWidth;
    const height = label.offsetHeight;
    const shift = plateShifts.get(id);
    return width && height
      ? [
          {
            left: anchor.x + (shift?.dx ?? 0) - width / 2,
            top: anchor.bottom + PLATE_DROP + (shift?.dy ?? 0),
            width,
            height,
          },
        ]
      : [];
  });
  while (plateCutouts.childElementCount > boxes.length) plateCutouts.lastElementChild!.remove();
  boxes.forEach((box, i) => {
    const rect =
      plateCutouts.children[i] ??
      plateCutouts.appendChild(document.createElementNS("http://www.w3.org/2000/svg", "rect"));
    const pad = 3;
    rect.setAttribute("x", String(Math.round(box.left - pad)));
    rect.setAttribute("y", String(Math.round(box.top - pad)));
    rect.setAttribute("width", String(Math.round(box.width + pad * 2)));
    rect.setAttribute("height", String(Math.round(box.height + pad * 2)));
    rect.setAttribute("rx", String(Math.round(box.height / 2 + pad)));
  });
}

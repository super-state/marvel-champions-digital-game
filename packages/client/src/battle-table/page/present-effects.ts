/**
 * The pieces `present()` plays beats with: banners, floating numbers, stamps, boost bursts, narration.
 */
import { sfx } from "../sound.js";
import { icon, type IconName } from "../icons.js";
import { DRONE_NAME } from "../model.js";
import { ACTIVATION_MS } from "../table.js";
import { type Beat, element, make, plural, reducedMotion, roundLabel, sleep, stage, turnStatus } from "./dom.js";
import { setThreatStepCalled, state } from "./state.js";
import { placeLabels, setSpot } from "./place-labels.js";
import { table } from "./deal.js";
import { nameOf } from "./game-view.js";
import { type DockView, type FeedLine, paintDock, pushFeed } from "./dock.js";

// ── Presenting what happened ─────────────────────────────────────────────────────────────────────────────────────
export const PHASE_BANNER_MS = 1500;

export function phaseIndicator(
  phase: "hero" | "villain" | "ending" | "setup",
  announce = false,
  round = state?.round ?? 1,
) {
  if (phase !== "setup") table?.setPhase(phase === "villain" ? "villain" : "hero");
  const title =
    phase === "hero"
      ? "Hero phase"
      : phase === "villain"
        ? "Villain phase"
        : phase === "ending"
          ? "End of turn"
          : "Setup";
  turnStatus.dataset.phase = phase === "villain" ? "villain" : phase === "ending" ? "ending" : "hero";
  turnStatus.replaceChildren(...(phase === "setup" ? [] : [icon(phase === "villain" ? "villain" : "hero")]), title);
  roundLabel.textContent = `Round ${round}`;
  if (announce && phase !== "setup") sweepBanner(title, phase);
}

/** A title swept across the whole table, the way a new phase is announced ("Nemesis cards added" too). */
export function sweepBanner(title: string, tone: "hero" | "villain" | "ending") {
  const banner = element("phase-banner");
  banner.dataset.phase = tone;
  const lettering = banner.querySelector("b")!;
  lettering.textContent = title;
  sfx.play("whoosh-big");
  banner.getAnimations({ subtree: true }).forEach((a) => a.cancel());
  banner.animate([{ opacity: 0 }, { opacity: 1, offset: 0.16 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], {
    duration: PHASE_BANNER_MS,
  });
  if (!reducedMotion()) {
    lettering.animate(
      [
        { transform: "translateX(-100%)", easing: "cubic-bezier(.18,.74,.28,1)" },
        { transform: "translateX(-0.6%)", offset: 0.24, easing: "linear" },
        { transform: "translateX(0.6%)", offset: 0.73, easing: "cubic-bezier(.6,.02,.9,.5)" },
        { transform: "translateX(100%)" },
      ],
      { duration: PHASE_BANNER_MS },
    );
  }
}

export function activationRing(id: string) {
  const card = table?.anchors().find((point) => point.id === id);
  if (!card) return;
  const ring = make("div", "activation-ring");
  ring.style.cssText = `left:${card.x}px;top:${card.y}px;width:${card.width}px;`;
  stage.append(ring);
  ring.addEventListener("animationend", () => ring.remove(), { once: true });
}

export async function flashDefeatedCard(id: string) {
  sfx.play("defeat");
  const outline = table?.cardOutline(id);
  if (!outline?.length) return;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.classList.add("defeat-flash");
  svg.setAttribute("aria-hidden", "true");
  const polygon = document.createElementNS(svg.namespaceURI, "polygon");
  polygon.setAttribute("points", outline.join(" "));
  svg.append(polygon);
  stage.append(svg);
  await svg.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 260, easing: "ease-out" }).finished;
  svg.remove();
}

/** Numbers and stamps that float off a card follow it while it moves. */
export const floats = new Set<HTMLElement>();
function floatOver(id: string, node: HTMLElement, duration: number, keyframes: Keyframe[]) {
  const anchor = table?.anchors().find((point) => point.id === id);
  if (!anchor) return;
  node.dataset.card = id;
  node.style.left = anchor.x + "px";
  node.style.top = anchor.y + "px";
  node.style.setProperty("--float-size", Math.round(Math.min(78, Math.max(40, anchor.width * 0.62))) + "px");
  stage.append(node);
  floats.add(node);
  const animation = node.animate(
    reducedMotion() ? [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }] : keyframes,
    { duration, easing: "cubic-bezier(.2,.8,.3,1)" },
  );
  animation.onfinish = () => {
    node.remove();
    floats.delete(node);
  };
}

export function floatNumber(
  id: string,
  kind: "damage" | "heal" | "threat" | "thwart" | "blocked",
  text: string,
  caption?: string,
) {
  const node = make("div", "float-number", text);
  node.dataset.kind = kind;
  if (caption) node.append(make("small", "", caption));
  floatOver(id, node, kind === "damage" ? 1050 : 1250, [
    { transform: "translateY(10px) scale(.3) rotate(-8deg)", opacity: 0 },
    { transform: "translateY(-6px) scale(1.18) rotate(3deg)", opacity: 1, offset: 0.14 },
    { transform: "translateY(-14px) scale(1) rotate(0deg)", opacity: 1, offset: 0.3 },
    { transform: "translateY(-44px) scale(.96)", opacity: 1, offset: 0.78 },
    { transform: "translateY(-60px) scale(.9)", opacity: 0 },
  ]);
}
export async function threatStep(beat: Beat, scheme: string, amount: number) {
  setThreatStepCalled(scheme);
  narrate(beat, null, {
    eyebrow: { text: "Place threat", icon: "threat", tone: "villain" },
    title: `${nameOf(scheme)} gains threat`,
  });
  setSpot({ glow: [{ id: scheme, tone: "threat" }], cutouts: [scheme], mark: { id: scheme, kind: "threat", amount } });
  placeLabels();
  await sleep(reducedMotion() ? 500 : 1300);
}

export function stampCard(
  id: string,
  text: string,
  tone?:
    | "status"
    | "confused"
    | "tough"
    | "surge"
    | "boost"
    | "guard"
    | "crisis"
    | "interrupt"
    | "interrupted"
    | "trait",
  /** The card whose rule it is, under the stamp's word: "Can't ready" over "All Tied Up". Such a stamp stays longer. */
  cause?: string,
) {
  const node = make("div", "card-stamp", text);
  if (tone) node.dataset.tone = tone;
  if (tone === "guard") node.prepend(icon("guard"));
  if (tone === "crisis") node.prepend(icon("crisis"));
  if (cause) node.append(make("small", "stamp-cause", cause));
  floatOver(id, node, cause ? 1700 : 1100, [
    { transform: "scale(2.4)", opacity: 0 },
    { transform: "scale(.92)", opacity: 1, offset: 0.16 },
    { transform: "scale(1)", opacity: 1, offset: 0.26 },
    { transform: "scale(1)", opacity: 1, offset: 0.8 },
    { transform: "scale(1.05)", opacity: 0 },
  ]);
}

/**
 * A turned-up boost card's "+N Boost". It stays on the card, fully shown, the whole time the card is held up, and goes
 * only as the card moves off to the discard pile, rather than fading out first (Adam, 2026-11-22).
 */
export const boostBursts = new Map<string, { node: HTMLElement }>();

export async function showBoost(reveal: NonNullable<Beat["reveal"]>) {
  const boost = reveal.boost!;
  const projected = table?.anchors();
  const card = projected?.find((p) => p.id === reveal.id);
  if (!card) return;
  dropBoostBurst(reveal.id);
  const burst = make("div", "boost-burst");
  burst.setAttribute("role", "status");
  const marks = make("span", "boost-marks");
  for (let i = 0; i < Math.min(boost.icons, 4); i++) marks.append(icon("boost"));
  burst.append(marks, make("b", "", `+${boost.icons}`), make("span", "", "Boost"));
  stage.append(burst);
  sfx.play("boost");
  boostBursts.set(reveal.id, { node: burst });
  placeBoostBurst(burst, card);
  if (!reducedMotion())
    burst.animate(
      [
        { transform: "scale(.55)", opacity: 0 },
        { transform: "scale(1.18)", opacity: 1, offset: 0.5 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 300, easing: "ease-out" },
    );
  // Held up as long as before; the label goes with the card (dropBoostBurst as it is retired).
  await sleep(reducedMotion() ? 300 : 860);
}

export function placeBoostBurst(node: HTMLElement, card: { x: number; width: number; bottom: number }) {
  node.style.left = card.x + card.width * 0.33 + "px";
  node.style.top = card.bottom - card.width * 0.25 + "px";
  // The "[star] Boost" label sits just under the "+N" one, the two read as one card's boost.
  if (node.classList.contains("boost-ability")) node.style.top = card.bottom - card.width * 0.25 + 64 + "px";
}

/**
 * A turned-up boost card's own "[star] Boost:" ability firing: the card flashes as a When Revealed does, a "[star]
 * Boost" label joins its "+N", and the bar says what the ability does in the card's words.
 */
export async function showBoostAbility(beat: Beat, reveal: NonNullable<Beat["reveal"]>) {
  const projected = table?.anchors();
  const card = projected?.find((p) => p.id === reveal.id);
  table?.activateWhenRevealed(reveal.id);
  sfx.play("ability");
  if (card) {
    const burst = make("div", "boost-burst boost-ability");
    burst.setAttribute("role", "status");
    burst.append(icon("star"), make("span", "", "Boost effect"));
    stage.append(burst);
    // Carried with the card like the "+N" (dropped with it as the card is retired).
    boostBursts.set(reveal.id + "#ability", { node: burst });
    placeBoostBurst(burst, card);
    if (!reducedMotion())
      burst.animate(
        [
          { transform: "scale(.55)", opacity: 0 },
          { transform: "scale(1.18)", opacity: 1, offset: 0.5 },
          { transform: "scale(1)", opacity: 1 },
        ],
        { duration: 300, easing: "ease-out" },
      );
  }
  const text = reveal.boostAbility!.text;
  narrate(
    beat,
    { text: `${reveal.name}: Boost${text ? " · " + text : ""}`, icon: "boost", tone: "villain" },
    {
      eyebrow: { text: "Boost ability", icon: "boost", tone: "villain" },
      title: reveal.name,
      help: text || null,
    },
  );
  await sleep(reducedMotion() ? 500 : Math.max(ACTIVATION_MS, 1500));
}

export function dropBoostBurst(id: string) {
  // The card's "[star] Boost" label goes with its "+N".
  if (!id.endsWith("#ability")) dropBoostBurst(id + "#ability");
  const burst = boostBursts.get(id);
  if (!burst) return;
  boostBursts.delete(id);
  if (reducedMotion()) return burst.node.remove();
  burst.node.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: "forwards" }).onfinish = () =>
    burst.node.remove();
}

/**
 * "+1 card" bursting off the encounter deck, so the extra deal that follows has a cause. The word "Surge" is the
 * surging card's own stamp: said once, on the card causing it, not again on the deck (Adam, 2026-11-22).
 */
export async function surgeBurst() {
  const deck = table?.encounterAnchor();
  if (!deck) return;
  const burst = make("div", "surge-burst");
  burst.setAttribute("role", "status");
  burst.append(icon("surge"), make("b", "", "+1 card"));
  sfx.play("surge");
  burst.style.left = deck.x + "px";
  burst.style.top = deck.y + "px";
  stage.append(burst);
  const animation = burst.animate(
    reducedMotion()
      ? [{ opacity: 1 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }]
      : [
          { transform: "scale(.4)", opacity: 0 },
          { transform: "scale(1.15)", opacity: 1, offset: 0.2 },
          { transform: "scale(1)", opacity: 1, offset: 0.35 },
          { transform: "scale(1)", opacity: 1, offset: 0.78 },
          { transform: "scale(1.06) translateY(-10px)", opacity: 0 },
        ],
    { duration: 1100, easing: "ease-out" },
  );
  await animation.finished;
  burst.remove();
}

export const STATUS_STAMP: Record<string, ["status" | "confused" | "tough", string]> = {
  stunned: ["status", "Stunned!"],
  confused: ["confused", "Confused!"],
  tough: ["tough", "Tough!"],
};

/** The dock line for a beat: an icon and a tone, so the feed reads at a glance. */
export function feedLineOf(beat: Beat): FeedLine | null {
  if (beat.phase || beat.turned || (beat.encounterDeal && !beat.boostFor)) return null;
  if (beat.boostFor) return { text: beat.text, icon: "boost", tone: "villain" };
  if (beat.draw) return { text: `Draw ${plural(beat.draw.length, "card")}`, icon: "draw", tone: "hero" };
  if (beat.handDiscard)
    return {
      text: `Discard ${beat.handDiscard.map(nameOf).filter(Boolean).join(", ") || plural(beat.handDiscard.length, "card")}`,
      icon: "discard",
      tone: beat.enemy ? "villain" : "hero",
    };
  if (beat.returned)
    return {
      text: `${beat.returned.map(nameOf).filter(Boolean).join(", ") || plural(beat.returned.length, "card")} to your hand`,
      icon: "draw",
      tone: "hero",
    };
  if (beat.leftPlay) return { text: beat.text, icon: "discard", tone: beat.enemy ? "villain" : "hero" };
  if (beat.surge)
    return { text: `Surge: ${nameOf(beat.surge) || "another card"} deals one more`, icon: "surge", tone: "villain" };
  if (beat.milled)
    return {
      text: `Discard ${beat.milled.map(nameOf).filter(Boolean).join(", ") || plural(beat.milled.length, "card")} from your deck`,
      icon: "discard",
      tone: "hero",
    };
  if (beat.encounterMilled)
    return {
      text: beat.offTableMill
        ? beat.text
        : `Discard ${beat.encounterMilled.map(nameOf).filter(Boolean).join(", ") || plural(beat.encounterMilled.length, "card")} from the encounter deck`,
      icon: "discard",
      tone: "villain",
    };
  if (beat.droneIn) return { text: beat.text, icon: "deck", tone: "villain" };
  if (beat.defeatedCard && beat.droneWas)
    return {
      text: `${DRONE_NAME} defeated: it was ${beat.droneWas}, now in your discard pile`,
      icon: "defeated",
      tone: "hero",
    };
  if (beat.defeatedCard)
    return { text: `${nameOf(beat.defeatedCard) || "A card"} is defeated`, icon: "defeated", tone: "hero" };
  if (beat.defeat) return { text: beat.defeat, icon: "defeated", tone: "hero" };
  if (beat.hit)
    return {
      text: beat.text,
      icon: beat.hit.tough ? "tough" : "damage",
      tone: beat.hit.amount ? "damage" : undefined,
    };
  if (beat.threat)
    return {
      text: beat.text,
      icon: beat.threat.delta > 0 ? "threat" : "thwart",
      tone: beat.threat.delta > 0 ? "threat" : "hero",
    };
  if (beat.statusChange) {
    const { name, delta } = beat.statusChange;
    if (name === "damage" && delta < 0) return { text: beat.text, icon: "heal", tone: "heal" };
    const symbol: IconName = name === "stunned" || name === "confused" || name === "tough" ? name : "forced";
    return { text: beat.text, icon: symbol, tone: beat.enemy ? "villain" : "hero" };
  }
  if (beat.reveal) return { text: beat.text, icon: beat.reveal.boost ? "boost" : "forced", tone: "villain" };
  if (beat.activate) return { text: beat.text, icon: "action", tone: "hero" };
  if (beat.interrupt) return { text: beat.text, icon: "energy", tone: beat.interruptBy?.villain ? "villain" : "hero" };
  if (beat.deflection) return { text: beat.text, icon: "tough", tone: "hero" };
  if (beat.attackAim)
    return {
      text: `${nameOf(beat.attackAim.source)} attacks ${nameOf(beat.attackAim.target)}`,
      icon: "attack",
      tone: "villain",
    };
  if (beat.villainStage || beat.villainFlip || beat.schemeAdvance)
    return { text: beat.text, icon: "flip", tone: "villain" };
  if (beat.modifier) return { text: beat.text, icon: "action", tone: beat.enemy ? "villain" : "hero" };
  return beat.text
    ? { text: beat.text, icon: beat.enemy ? "scheme" : "action", tone: beat.enemy ? "villain" : "hero" }
    : null;
}

export function narrate(beat: Beat, line: FeedLine | null, extra: Partial<DockView> = {}) {
  const villain = beat.enemy || beat.phase === "villain";
  if (line) pushFeed(line);
  paintDock({
    tone: villain ? "villain" : "hero",
    asking: false,
    eyebrow: {
      text: villain ? beat.activity || "Villain phase" : "Card effect",
      icon: villain ? "scheme" : "action",
      tone: villain ? "villain" : "hero",
    },
    title: line?.text ?? (beat.text || (villain ? "Villain phase" : "Resolving")),
    help: null,
    // Nothing to press while the table plays out a move; the bar keeps its width so it doesn't jump.
    primary: null,
    ...extra,
  });
}

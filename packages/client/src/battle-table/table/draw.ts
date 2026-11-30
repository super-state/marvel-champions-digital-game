/**
 * The draw loop: each frame's motion, flights, effects and render (`draw`).
 */
import * as THREE from "three";
import { CARD_BACKS } from "../inherited/art/art-source.js";
import { tuckPath } from "../tuck-path.js";
import { flightPose } from "../flight-route.js";
import {
  ACTIVATION_MS,
  ATTACHMENT_TURN,
  attachmentFanOffset,
  DRONE_MS,
  easeOutCubic,
  ENTER_DROP,
  EXHAUST_MS,
  FLICKER_MS,
  HIT_CONTACT_MS,
  HIT_STOP_MS,
  INTERRUPT_MS,
  PLACE_CONTACT,
  PLACE_MS,
  READY_MS,
  READY_TURN_END,
  READY_TURN_START,
  ROUTED,
  SHINE_MS,
  SIZZLE_MS,
  SPEND_MS,
  STAGGER,
  STRIKE_MS,
  TAB,
  TUCK_EULER,
  TUCK_LANDING,
  WINDUP_STRAIN_MS,
  Z_AXIS,
} from "./parts.js";
import type { BattleTable } from "../table.js";

export function draw(this: BattleTable, now: number): void {
  this._frame = 0;
  if (this._interrupt) this._interrupt.piece.root.position.y -= this._interrupt.lift;
  if (this._interrupt?.shine) {
    this._interrupt.piece.root.scale.y /= this._interrupt.shine.stretch;
    this._interrupt.shine.stretch = 1;
  }
  if (this._wave) {
    for (const [piece, lift] of this._wave.lifts) piece.root.position.y -= lift;
    this._wave.lifts.clear();
  }
  // The first frame after the table has been still counts as one ordinary frame, not the whole pause: otherwise a
  // board that starts moving then jumps more than half its way in one step and judders.
  const since = now - this._lastFrame;
  const dt = (since > 100 ? 1000 / 60 : Math.min(40, Math.max(1, since))) / 1000;
  this._lastFrame = now;
  const handSlide = this._reduced.matches ? 1 : 1 - Math.exp(-dt * 10);
  const smooth = this._reduced.matches ? 1 : 1 - Math.exp(-dt * 22);
  const settle = this._snapBoard ? 1 : smooth;
  this._snapBoard = false;
  let easingBoard = false;
  const goal = this._matGoal;
  if (goal) {
    const mat = this._mat;
    const gap =
      Math.abs(goal.x - mat.position.x) +
      Math.abs(goal.z - mat.position.z) +
      Math.abs(goal.width - mat.scale.x) +
      Math.abs(goal.depth - mat.scale.y);
    const k = gap < 0.0005 ? 1 : settle;
    mat.position.x += (goal.x - mat.position.x) * k;
    mat.position.z += (goal.z - mat.position.z) * k;
    mat.scale.x += (goal.width - mat.scale.x) * k;
    mat.scale.y += (goal.depth - mat.scale.y) * k;
    if (k < 1) easingBoard = true;
  }
  for (const [slot, target] of this._slotGoals) {
    const gap = slot.position.distanceTo(target.position) + Math.abs(slot.scale.x - target.scale);
    const k = gap < 0.0005 ? 1 : settle;
    slot.position.lerp(target.position, k);
    slot.scale.setScalar(slot.scale.x + (target.scale - slot.scale.x) * k);
    if (k < 1) easingBoard = true;
  }
  // Piles coming down in the campaign shelf's entrance (`enter`): the same drop and settle as a card's landing.
  for (const [slot, at] of this._slotEntrances) {
    easingBoard = true;
    if (now < at && !this._reduced.matches) {
      slot.visible = false;
      continue;
    }
    slot.visible = true;
    const goal = this._slotGoals.get(slot)?.position ?? slot.position;
    const progress = this._reduced.matches ? 1 : Math.min(1, (now - at) / PLACE_MS);
    const contact = Math.min(1, progress / PLACE_CONTACT);
    const settle = Math.max(0, (progress - PLACE_CONTACT) / (1 - PLACE_CONTACT));
    slot.position.copy(goal);
    slot.position.y += ENTER_DROP * (1 - contact ** 2) + Math.sin(Math.PI * settle) * (1 - settle) * 0.12;
    slot.position.z -= ENTER_DROP * 0.25 * (1 - contact ** 2);
    if (settle > 0 && slot.userData.entered !== at) {
      slot.userData.entered = at;
      const puff = goal.clone();
      puff.y += 0.05;
      this._burst(puff, 0xd9e4ff, 12, 1.9, 0.5);
    }
    if (progress === 1) this._slotEntrances.delete(slot);
  }
  const light = this._villainLight;
  const transitioning = Math.abs(light.value - this._phaseTarget) > 0.001 && !this._reduced.matches;
  light.value = transitioning ? THREE.MathUtils.damp(light.value, this._phaseTarget, 3.4, dt) : this._phaseTarget;
  let moving = transitioning || easingBoard;
  let landed: string | null = null;
  for (const [id, piece] of this._pieces) {
    if (this._press?.dragging && this._press.id === id) continue;
    const deal = this._discardDeal;
    if (piece.aura && deal?.spent.has(id)) {
      const t = this._reduced.matches ? 1 : THREE.MathUtils.clamp((now - deal.started) / SPEND_MS, 0, 1);
      const uniforms = piece.aura.material.uniforms;
      if (uniforms.spent!.value < 0) {
        uniforms.map!.value = piece.face.material.map;
        const at = piece.root.position.clone();
        at.y += 0.1;
        this._burst(at, 0xffb347, 14, 0.9, 2.2);
      }
      piece.root.children.forEach((child) => {
        child.visible = child === piece.aura;
      });
      // Rise a little towards the light and swell as it burns.
      const rise = easeOutCubic(t);
      piece.root.position.copy(piece.target.position);
      piece.root.position.y += rise * 0.28;
      piece.root.scale.setScalar(piece.target.scale * (1 + 0.07 * rise));
      uniforms.spent!.value = t;
      if (t === 1) {
        piece.root.visible = false;
        deal.spent.delete(id);
      } else moving = true;
      continue;
    }
    if (this._windup?.id === id) {
      const strain = !!this._windup.strain;
      const t = THREE.MathUtils.clamp((now - this._windup.start) / (strain ? WINDUP_STRAIN_MS : 300), 0, 1);
      // Straining, it rises, holds there shaking against the stun, and sinks back.
      const lift = strain
        ? THREE.MathUtils.smoothstep(t, 0, 0.25) - THREE.MathUtils.smoothstep(t, 0.78, 1)
        : Math.sin(Math.PI * t) ** 1.4;
      this._apply(piece, 1);
      if (strain) {
        const shake = Math.sin(Math.PI * THREE.MathUtils.clamp((t - 0.22) / 0.56, 0, 1));
        piece.root.position.x += Math.sin(now * 0.11) * piece.target.scale * 0.022 * shake;
        piece.root.rotation.z += Math.sin(now * 0.083) * 0.022 * shake;
      }
      piece.root.position.y += piece.target.scale * 0.055 * lift;
      piece.root.scale.multiplyScalar(1 + 0.045 * lift);
      piece.root.rotation.x += 0.035 * lift;
      if (t < 1) {
        moving = true;
        continue;
      }
      this._windup = null;
    }
    const strike = this._strike;
    if (strike && (strike.source === id || strike.target === id)) {
      const raw = Math.max(0, now - strike.start);
      // Hold the contact frame for HIT_STOP_MS, then play the rest of the strike on a delayed clock.
      const ms = raw < HIT_CONTACT_MS ? raw : Math.max(HIT_CONTACT_MS, raw - HIT_STOP_MS);
      const target = this._pieces.get(strike.target);
      if (target && raw < STRIKE_MS) {
        const recoverMs = STRIKE_MS - HIT_STOP_MS - HIT_CONTACT_MS - 65;
        const recovery = THREE.MathUtils.clamp((ms - HIT_CONTACT_MS - 65) / recoverMs, 0, 1);
        const pull = Math.min(1, ms / 140);
        const dash = THREE.MathUtils.clamp((ms - 140) / (HIT_CONTACT_MS - 140), 0, 1);
        if (strike.source === id) {
          const travel = ms < 140 ? -0.17 * pull : (-0.17 + 1.14 * dash ** 2) * (1 - recovery) ** 2;
          piece.root.position.lerpVectors(strike.origin, target.target.position, travel);
          piece.root.position.y += (0.7 * pull + Math.sin(Math.PI * dash) * 0.65) * (1 - recovery);
          piece.root.rotation.z = piece.target.roll + (0.16 * pull - 0.29 * dash) * (1 - recovery);
          // Coil a little on the wind-up, stretch into the dash.
          const stretch = 1 - 0.04 * pull * (1 - dash) + 0.07 * dash * (1 - recovery);
          piece.root.scale.setScalar(piece.target.scale * stretch);
        } else if (raw >= HIT_CONTACT_MS && !strike.dodged) {
          const age = ms - HIT_CONTACT_MS;
          const recoil = Math.sin(Math.min(1, age / 220) * Math.PI) * Math.exp(-age / 180);
          piece.root.position.lerpVectors(piece.target.position, strike.origin, -0.28 * recoil);
          piece.root.position.y += recoil * 0.42;
          piece.root.rotation.z = piece.target.roll + recoil * 0.19;
          // Squash on contact, then spring back with the recoil.
          const squash = Math.exp(-(raw - HIT_CONTACT_MS) / 70);
          piece.root.scale.setScalar(piece.target.scale * (1 - 0.08 * squash + 0.05 * recoil));
          // A white-hot frame first, then the red tint fades back to the card's own colour.
          if (raw - HIT_CONTACT_MS < HIT_STOP_MS + 20) piece.face.material.color.copy(this._flashColor);
          else piece.face.material.color.copy(strike.color).lerp(this._hitColor, Math.max(0, 1 - age / 330));
          if (!strike.burst) {
            strike.burst = true;
            const at = piece.root.position.clone();
            at.y += 0.25;
            this._burst(at, 0xffa040, 18, 3.2, 2.6);
            this._burst(at, 0xfff1c0, 8, 1.6, 1.4);
          }
        }
        moving = true;
        continue;
      }
    }
    // The hero is updated first. Follow its live face, including its lift and roll during a strike.
    const aside = this._powerAside;
    const shielded = id === this._power && this._powerHost && !aside ? this._pieces.get(this._powerHost) : undefined;
    if (shielded) {
      // Held up over the card it protects, overlapping its edge, so it reads as standing in front of it.
      shielded.root.updateMatrixWorld();
      const lift = Math.max(0.2, this._tokenTop(shielded) + 0.08);
      // Over a revealed card held up full size it stands off to the side, just over its edge, so the card it
      // cancels stays readable (and its flicker visible).
      const revealed = shielded.card.id === this._revealing;
      piece.target.position
        .set(revealed ? 0.86 : 0.42, revealed ? -0.12 : 0.06, lift)
        .applyMatrix4(shielded.root.matrixWorld);
      piece.target.pitch = shielded.root.rotation.x;
      piece.target.roll = shielded.root.rotation.z - 0.06;
      piece.target.scale = shielded.root.scale.x * (revealed ? 0.66 : shielded.card.landscape ? 0.8 : 0.92);
      if (!this._flights.has(id)) {
        this._apply(piece, 1);
        continue;
      }
    } else if (id === this._power && this._state && !aside) {
      const heroPiece = this._pieces.get(this._state.hero.id)!;
      const hero = heroPiece.root;
      hero.updateMatrixWorld();
      // Full size on the hero, and laid over the top of any tokens on it rather than through them.
      const above = Math.max(0.032, this._tokenTop(heroPiece) + 0.012);
      piece.target.position.set(-0.05, -0.05, above).applyMatrix4(hero.matrixWorld);
      piece.target.pitch = hero.rotation.x;
      piece.target.roll = hero.rotation.z + 0.035;
      piece.target.scale = hero.scale.x;
      if (!this._flights.has(id)) {
        this._apply(piece, 1);
        continue;
      }
    }
    const flight = this._flights.get(id);
    if (this._tucked.has(id) && (!flight || flight.kind === "equip")) continue;
    if (flight?.kind === "equip") {
      const progress = this._reduced.matches ? 1 : THREE.MathUtils.clamp((now - flight.started) / 670, 0, 1);
      this._equipPose(piece, flight.from, progress);
      if (progress === 1) this._flights.delete(id);
      else moving = true;
      continue;
    }
    if (flight?.hidden) {
      // Still out of sight, waiting for its turn to come onto the table (`enter`).
      if (now < flight.started && !this._reduced.matches) {
        piece.root.visible = false;
        moving = true;
        continue;
      }
      flight.hidden = false;
      piece.root.visible = true;
    }
    if (flight) {
      const { from, started, kind, liftOffset } = flight;
      const stashTo = kind === "stash" ? this._stashing.get(id)?.to : undefined;
      const stashedUnder = typeof stashTo === "object" ? stashTo.under : undefined;
      const exhausting = kind === "turn" && piece.card.exhausted;
      const readying = kind === "turn" && !exhausting;
      const duration =
        kind === "flip"
          ? 340
          : kind === "turn"
            ? exhausting
              ? EXHAUST_MS
              : READY_MS
            : kind === "place"
              ? PLACE_MS
              : kind === "tuck" || stashedUnder
                ? 720
                : kind === "draw"
                  ? 560
                  : kind === "drone"
                    ? DRONE_MS
                    : kind === "stash"
                      ? 540
                      : kind === "discard"
                        ? 460
                        : 310;
      const progress = this._reduced.matches ? 1 : THREE.MathUtils.clamp((now - started) / duration, 0, 1);
      const contact = Math.min(1, progress / 0.54);
      const t = readying
        ? THREE.MathUtils.smoothstep(progress, READY_TURN_START, READY_TURN_END)
        : kind === "place"
          ? contact ** 2
          : kind === "flip" || kind === "turn" || kind === "drone"
            ? progress * progress * (3 - 2 * progress)
            : // Leave fast and glide in. The curve never overshoots, so a drawn card never shows its back.
              easeOutCubic(progress);
      piece.root.position.lerpVectors(from.position, piece.target.position, t);
      // A card going under another (a boost card under its enemy's edge, a hand card under Highway Robbery).
      const underHost = kind === "tuck" ? this._encounters.get(id)?.boostFor : stashedUnder;
      const hostPiece = underHost ? this._pieces.get(underHost) : undefined;
      if (hostPiece && (kind === "tuck" || kind === "stash")) {
        // Arc over whatever stands between (a minion), land on the table just past the edge it goes under, then
        // slide in flat: it passes under that card, never over it and down through it.
        const { fly, hop, slide } = tuckPath(progress);
        // Beside the edge it goes under if that is clear, else another clear side: a minion right of the villain
        // had the boost card land on it, drop under it and slide on (Adam, 2026-11-24). A boost card goes straight
        // in by the villain's right edge, minion or not (Adam, 2026-11-26).
        const landing = this._clearLanding(piece, underHost!, TUCK_LANDING, kind === "tuck");
        if (slide > 0) piece.root.position.lerpVectors(landing, piece.target.position, slide);
        else {
          piece.root.position.lerpVectors(from.position, landing, fly);
          const distance = Math.hypot(landing.x - from.position.x, landing.z - from.position.z);
          piece.root.position.y += hop * Math.max(0.7, distance * 0.18);
        }
      } else if (kind === "place") {
        const settle = Math.max(0, (progress - 0.54) / 0.46);
        piece.root.position.y += Math.sin(Math.PI * settle) * (1 - settle) * 0.24;
        piece.rim.visible = settle > 0 && settle < 0.74;
      } else if (readying) {
        const rise = THREE.MathUtils.smoothstep(progress, 0, READY_TURN_START);
        const descent = THREE.MathUtils.smoothstep(progress, READY_TURN_END, 1);
        piece.root.position.y += (rise - descent) * (Math.max(0.58, piece.target.scale * 0.5) + liftOffset);
      } else if (kind === "drone") {
        // Off the player's deck and over the table, its back showing: it turns up only as it comes down in the row.
        piece.root.position.y += Math.sin(Math.PI * progress) * 1.5;
        piece.root.rotation.y = Math.PI * (1 - THREE.MathUtils.smoothstep(progress, 0.55, 0.94));
        if (progress > 0.9 && !flight.puffed && !this._reduced.matches) {
          flight.puffed = true;
          const at = piece.target.position.clone();
          at.y += 0.05;
          this._burst(at, 0xffa64a, 14, 1.9, 0.5);
        }
      } else piece.root.position.y += Math.sin(Math.PI * progress) * (kind === "discard" ? 0.95 : 0.46);
      // Turned facedown on the way into a deck or under a card.
      // Turned over before it lands, when it is going to slide under a card.
      if (kind === "stash")
        piece.root.rotation.y = Math.PI * THREE.MathUtils.smoothstep(progress, 0.08, stashedUnder ? 0.55 : 0.7);
      if (kind === "draw") {
        const fromDeck =
          this._state?.hand.some((card) => card.id === id) || this._deckReveal.some((card) => card.id === id);
        // Turn face-up over the first 60% of the flight, as before the ease-out curve.
        const turn = fromDeck ? THREE.MathUtils.smoothstep(progress, 0, 0.6) : t;
        piece.root.rotation.y = Math.PI * (1 - turn);
        if (fromDeck) {
          // The usual glide, then a 1% carry past its place in the direction it flew, and back.
          const fly =
            THREE.MathUtils.smoothstep(progress, 0.2, 0.9) +
            Math.sin(Math.PI * THREE.MathUtils.clamp((progress - 0.82) / 0.18, 0, 1)) * 0.01;
          piece.root.position.lerpVectors(from.position, piece.target.position, fly);
          piece.root.position.y += Math.sin(progress * Math.PI) * 1.55;
        }
      }
      piece.root.rotation.x = THREE.MathUtils.lerp(from.pitch, piece.target.pitch, t);
      piece.root.rotation.z = THREE.MathUtils.lerp(from.roll, piece.target.roll, exhausting ? progress ** 2 : t);
      piece.root.scale.setScalar(THREE.MathUtils.lerp(from.scale, piece.target.scale, t));
      // Round, over or under any card held up in the air, never through it: Vulture, brought in by Shadow of the
      // Past, flew straight through it where it stood aside beside Rhino (Adam, 2026-11-24).
      if (ROUTED.has(kind) && !hostPiece && !this._reduced.matches) {
        flight.route ??= this._routeFor(id, piece, from, kind);
        if (flight.route.kind !== "straight") {
          const pose = flightPose(flight.route, this._flightPath(kind, from, piece.target), piece.target, progress);
          piece.root.position.copy(pose.position);
          piece.root.rotation.x = pose.pitch;
          piece.root.rotation.z = pose.roll;
          piece.root.scale.setScalar(pose.scale);
        }
      }
      if (!this._reduced.matches) {
        if (kind === "play" || kind === "return" || kind === "discard") {
          // Swing into the direction of travel, levelling out as the card arrives.
          const lean = THREE.MathUtils.clamp((piece.target.position.x - from.position.x) * -0.045, -0.16, 0.16);
          piece.root.rotation.z += Math.sin(Math.PI * progress) * (1 - progress) * lean * 1.6;
        }
        if (kind === "play" || kind === "draw") {
          // A small pop as the card settles.
          const settle = THREE.MathUtils.clamp((progress - 0.7) / 0.3, 0, 1);
          piece.root.scale.multiplyScalar(1 + Math.sin(Math.PI * settle) * 0.045);
        }
        if (kind === "place") {
          const settle = Math.max(0, (progress - 0.54) / 0.46);
          piece.root.scale.multiplyScalar(1 - Math.sin(Math.PI * Math.min(1, settle * 2.2)) * 0.05 * (1 - settle));
          if (settle > 0 && !flight.puffed) {
            flight.puffed = true;
            const at = piece.target.position.clone();
            at.y += 0.05;
            this._burst(at, 0xd9e4ff, 12, 1.9, 0.5);
          }
        }
      }
      if (kind === "flip") {
        // The new side's stat changes (Heroic Intuition's +1 THW on Spider-Man) wait until it has turned up: shown at
        // once, they sat on the old side's face for the whole turn.
        piece.markers.visible = progress === 1;
        piece.root.position.y += Math.sin(Math.PI * t) * piece.root.scale.x * 0.65;
        piece.root.rotation.y = 0;
        piece.root.rotateY(Math.PI * (0.5 - 0.5 * Math.cos(Math.PI * t)));
      }
      if (progress === 1) {
        if (kind === "flip") {
          piece.face.material.map = this._texture(piece.card.art);
          piece.back.material.map = this._texture(piece.card.reverseArt ?? CARD_BACKS.encounter.url);
          piece.root.rotation.set(piece.target.pitch, 0, piece.target.roll);
        }
        this._flights.delete(id);
        if (kind === "discard" && piece.card.type === "side_scheme") this._layout();
        if (kind === "play") landed = id;
        if (kind === "discard" && this._discardDeal?.ids.includes(id)) {
          this._discardDeal.landed++;
          this._handlers.onDiscardLanded?.((this._state?.discard.length ?? 0) + this._discardDeal.landed);
        }
      } else moving = true;
    } else {
      const inHand = !!this._state?.hand.some((card) => card.id === id);
      // A hand card that rises in front of a picked neighbour would pass through it on the way. Jump it straight
      // to its new depth instead, sliding along its line of sight so it looks no different, and animate only
      // where it sits on screen; then no two hand cards can ever cut through each other.
      if (inHand) this._holdDepth(piece);
      const delta =
        piece.root.position.distanceToSquared(piece.target.position) +
        Math.abs(piece.root.scale.x - piece.target.scale) +
        Math.abs(piece.root.rotation.z - piece.target.roll) +
        Math.abs(piece.root.rotation.x - piece.target.pitch);
      if (delta > 0.00025 && smooth < 1) moving = true;
      const shifting = inHand && Math.abs(piece.target.position.x - piece.root.position.x) > 0.0005;
      this._apply(piece, delta > 0.00025 ? (shifting ? handSlide : smooth) : 1);
      if (this._underIds.has(id)) piece.root.rotation.y = Math.PI;
    }
  }
  // A hovered card under it slides out to the left a little on the mat, so more of it shows; it is not picked up.
  for (const id of [...this._fan.keys()]) if (!this._tucked.has(id)) this._fan.delete(id);
  for (const id of this._tucked.keys()) {
    const fanGoal = this._hovered === id && !this._flights.has(id) ? 1 : 0;
    const fanNow = this._fan.get(id) ?? 0;
    const fan = this._reduced.matches
      ? fanGoal
      : Math.abs(fanGoal - fanNow) < 0.004
        ? fanGoal
        : fanNow + (fanGoal - fanNow) * Math.min(1, dt * 14);
    if (fan) this._fan.set(id, fan);
    else this._fan.delete(id);
    if (fan !== fanGoal) moving = true;
  }
  // A card under an enemy that activates slides out clear of it and back (see `pulseInterrupt`).
  for (const [id, until] of this._drawnOut) {
    const goal = now < until && this._tucked.has(id) ? 1 : 0;
    const was = this._out.get(id) ?? 0;
    const out = this._reduced.matches
      ? goal
      : Math.abs(goal - was) < 0.004
        ? goal
        : was + (goal - was) * Math.min(1, dt * 9);
    if (out) this._out.set(id, out);
    else this._out.delete(id);
    if (!out && !goal) this._drawnOut.delete(id);
    else moving = true;
  }
  // Use the host's rendered pose, including the lift and roll between animation frames.
  for (const [id, { host, depth }] of this._tucked) {
    const parent = this._pieces.get(host)?.root;
    const piece = this._pieces.get(id);
    if (!parent || !piece) continue;
    const flight = this._flights.get(id);
    if (flight && flight.kind !== "equip") continue;
    // The cards further out under the same host (lower in the stack) move with a hovered one, so it never covers
    // their strips: with several attached, every title still shows.
    let fan = 0;
    for (const [other, { host: otherHost, depth: otherDepth }] of this._tucked)
      if (otherHost === host && otherDepth <= depth) fan = Math.max(fan, this._fan.get(other) ?? 0);
    // A hovered host rises on its own: what is tucked under it stays down where the host lay before the pointer
    // arrived, turned with it if the host is exhausted, and a card slid out from under it slides back into its place
    // there (Adam, 2026-11-22). Otherwise it follows the host's rendered pose, lift and roll included.
    parent.updateMatrixWorld();
    // So does one under a host turning over (changing form): followed through the turn, it came up on top of the
    // host face down, its bare stock showing (Adam, 2026-11-22: "a beige back of the card when flipped").
    const hostLifted = (this._hovered === host || this._flights.get(host)?.kind === "flip") && !flight;
    let frame = this._hostRest.get(host);
    if (!hostLifted || !frame) {
      frame = parent.matrixWorld.clone();
      this._hostRest.set(host, frame);
    }
    frame.decompose(this._framePosition, this._frameQuaternion, this._frameScale);
    // A hovered host exhausting or readying (Peter Parker healing with the pointer still on him): what is under it
    // turns with it, staying down where it lies, rather than jumping to the new angle when the pointer leaves
    // (Adam, 2026-11-23: "it just flicked into horizontal place at the end").
    if (hostLifted && this._flights.get(host)?.kind === "turn") {
      const angle = TUCK_EULER.setFromQuaternion(this._frameQuaternion);
      angle.z = parent.rotation.z;
      this._frameQuaternion.setFromEuler(angle);
      frame.compose(this._framePosition, this._frameQuaternion, this._frameScale);
    }
    const [fanX, fanY] = attachmentFanOffset(-TAB * depth, STAGGER * depth, fan);
    piece.target.position.set(fanX, fanY, -0.006 * depth).applyMatrix4(frame);
    // Drawn out, it slides flat on the mat to just past whichever edge of its host has no other card there, so it
    // never rises through the host and never passes under a neighbour's tokens (Adam, 2026-11-23: the suit slid
    // left under the scheme's threat tokens).
    const out = this._out.get(id) ?? 0;
    if (out > 0) piece.target.position.lerp(this._clearLanding(piece, host, this._drawOutSpot), out);
    piece.target.scale = this._frameScale.x;
    if (!hostLifted) {
      piece.target.pitch = parent.rotation.x;
      piece.target.roll = parent.rotation.z;
    }
    if (flight) {
      const t = this._reduced.matches ? 1 : Math.min(1, (now - flight.started) / 670);
      this._equipPose(piece, flight.from, t);
      if (t === 1) this._flights.delete(id);
      else moving = true;
    } else {
      piece.root.position.copy(piece.target.position);
      piece.root.quaternion.copy(this._frameQuaternion);
      if (fan) piece.root.quaternion.multiply(this._turn.setFromAxisAngle(Z_AXIS, ATTACHMENT_TURN * fan));
      piece.root.scale.copy(this._frameScale);
    }
  }
  if (this._strike && now - this._strike.start >= STRIKE_MS) {
    this._pieces.get(this._strike.target)?.face.material.color.copy(this._strike.color);
    this._strike = null;
  }
  const actor = this._actor && this._pieces.get(this._actor);
  if (actor) {
    actor.rim.visible = true;
    actor.rim.scale.set(1.022, 1.016, 1);
  }
  for (const [chip, sizzle] of this._sizzling) {
    const t = this._reduced.matches ? 1 : THREE.MathUtils.clamp((now - sizzle.start) / SIZZLE_MS, 0, 1);
    // It fizzes in place, jittering ever faster, throws off embers and a wisp, then shrinks away into the card.
    const fizz = (1 - t) * Math.min(1, t * 5) * 0.022;
    chip.position.x = sizzle.x + Math.sin(now * 0.09) * fizz;
    chip.position.y = sizzle.y + Math.cos(now * 0.113) * fizz;
    const shrink = THREE.MathUtils.smoothstep(t, 0.3, 1);
    chip.scale.set(1 - shrink, 1 - shrink, 1 - shrink * 0.6);
    chip.rotation.z += (this._reduced.matches ? 0 : 0.02) * (1 + shrink * 6);
    if (!sizzle.sparked && t >= 0.22) {
      sizzle.sparked = true;
      const at = chip.getWorldPosition(this._scratch).clone();
      this._burst(at, 0xff7a1f, 9, 0.45, 1.4);
      this._burst(at, 0xffd27a, 5, 0.3, 2.2);
      this._burst(at, 0x6a6058, 4, 0.12, 2.8);
    }
    if (t === 1) {
      chip.removeFromParent();
      this._sizzling.delete(chip);
    } else moving = true;
  }
  for (const [chip, merge] of this._merging) {
    const t = this._reduced.matches ? 1 : THREE.MathUtils.clamp((now - merge.start) / 240, 0, 1);
    const ease = t * t * (3 - 2 * t);
    chip.position.x = merge.x + (merge.toX - merge.x) * ease;
    chip.position.y = merge.y + (merge.toY - merge.y) * ease;
    chip.position.z = 0.03 + 0.08 * Math.sin(Math.PI * t);
    chip.scale.setScalar(1 - 0.6 * THREE.MathUtils.smoothstep(t, 0.55, 1));
    if (t === 1) {
      chip.removeFromParent();
      this._merging.delete(chip);
    } else moving = true;
  }
  for (const [chip, start] of this._liftedTokens) {
    const t = this._reduced.matches ? 1 : Math.min(1, (now - start) / 280);
    chip.position.z = 0.055 + 0.7 * t * t;
    chip.scale.setScalar(1 - t * t);
    if (t === 1) {
      chip.removeFromParent();
      this._liftedTokens.delete(chip);
    } else moving = true;
  }
  if (this._deflection) {
    const { token, start } = this._deflection;
    const t = Math.min(1, Math.max(0, (now - start) / 900));
    const fall = Math.min(1, t / 0.46);
    const rebound = Math.max(0, (t - 0.46) / 0.54);
    this._sheenMaterial.uniforms.sweep!.value = -0.4 + Math.min(1, t / 0.58) * 2.3;
    if (this._reduced.matches) {
      token.position.set(0, 0.08, 0.09);
      this._sheen.visible = false;
    } else {
      this._sheen.visible = true;
      // Bursts out of the card where the blow lands, then the Backflip knocks it away.
      token.position.set(
        1.14 * rebound,
        0.08 + 0.45 * rebound,
        0.075 + 0.32 * Math.sin(Math.PI * fall) + 0.75 * Math.sin(Math.PI * rebound),
      );
      token.rotation.z = -0.15 * (1 - fall) + rebound * 0.72;
      token.scale.setScalar(
        THREE.MathUtils.smoothstep(fall, 0, 0.45) * 1.15 * (1 - THREE.MathUtils.smoothstep(rebound, 0.68, 1)),
      );
    }
    if (t === 1) {
      token.removeFromParent();
      this._sheen.removeFromParent();
      this._deflection = null;
    } else moving = true;
  }
  for (const [chip, start] of this._drops) {
    const t = this._reduced.matches ? 1 : THREE.MathUtils.clamp((now - start) / 460, 0, 1);
    const height = t < 0.7 ? 0.9 * (1 - (t / 0.7) ** 2) : 0.12 * Math.sin((Math.PI * (t - 0.7)) / 0.3);
    // Every token is a group around one piece: the piece falls and bounces, the group stays where it was laid.
    chip.children[0]!.position.z = height;
    if (t === 1) this._drops.delete(chip);
    else moving = true;
  }
  if (this._state) {
    for (const [id, piece] of this._pieces) {
      const onEnemy = !!piece.card.attachedTo && this._state.enemyCards.some((c) => c.id === id);
      if (piece.card.type !== "upgrade" && piece.card.type !== "attachment" && !onEnemy) continue;
      // Slid out while hovered, it shows whole: the part still under its host stays hidden behind it.
      const tucked =
        this._tucked.has(id) && !this._flights.has(id) && this._state.staged?.id !== id && !this._fan.has(id);
      // Tucked, a card is drawn whole, thickness and all: its host covers the rest. Only drawing the strip down its
      // left edge cut off its top where the stack steps up past the host, and made it look narrow (Adam, 2026-11-22).
      const geometry = piece.card.landscape ? this._landscapeFace : this._face;
      piece.face.geometry = geometry;
      (piece.root.children[0] as THREE.Mesh).geometry = piece.card.landscape ? this._landscapeStock : this._stock;
      piece.back.visible = !tucked;
      piece.rim.geometry = geometry;
    }
  }
  if (this._interrupt) {
    const pulse = this._interrupt;
    const length = pulse.shine ? SHINE_MS : pulse.activation ? ACTIVATION_MS : INTERRUPT_MS;
    const t = THREE.MathUtils.clamp((now - pulse.start) / length, 0, 1);
    const rise = pulse.activation
      ? THREE.MathUtils.smoothstep(t, 0, 0.3) - THREE.MathUtils.smoothstep(t, 0.68, 1)
      : Math.sin(Math.PI * t) ** 2;
    // A revealed card already held up full size near the camera rises only a little, or it would leave the screen.
    // A card standing beside the villain (a revealed card parked there) springs only a little, like one held up to
    // be read, rather than leaping far up off the row (Adam, 2026-11-23: "a little bit too high").
    const heldUp = pulse.piece.card.id === this._revealing || this._parked.has(pulse.piece.card.id);
    const rises = pulse.activation ? (heldUp ? 0.12 : (pulse.activation.rises ?? 0.9)) : 0.12;
    pulse.lift = this._reduced.matches || pulse.shine || pulse.aside ? 0 : pulse.piece.root.scale.x * rises * rise;
    if (pulse.shine && !this._reduced.matches) {
      // Up a touch along its length and back, easing out, as the light crosses it.
      pulse.shine.stretch = 1 + 0.05 * Math.sin(Math.PI * THREE.MathUtils.smoothstep(t, 0, 0.75));
      pulse.piece.root.scale.y *= pulse.shine.stretch;
      if (!pulse.shine.flashed && t >= 0.4) {
        pulse.shine.flashed = true;
        this._burst(pulse.piece.root.position.clone(), 0xfff3d0, 10, 0.8, 0.9);
      }
    }
    pulse.piece.root.position.y += pulse.lift;
    if (pulse.activation && !pulse.activation.flashed && t >= 0.3) {
      pulse.activation.flashed = true;
      const at = pulse.piece.root.position.clone();
      this._burst(at, 0xffffff, 22, 1.5, 1.2);
      this._burst(at, 0xffe9a8, 12, 0.9, 1.8);
    }
    this._interruptPuff.material.uniforms.progress!.value = t;
    // The smoke stays on the table where the card lay as it jumps up off it, never carried up with the card (Adam,
    // 2026-11-29: "the clouds of smoke should remain under the card when it activates and jumps up").
    if (this._interruptPuff.parent === pulse.piece.root) this._puffOnTable(pulse.piece.root, pulse.lift);
    this._interruptSheen.material.uniforms.sweep!.value = -0.25 + 2 * t;
    if (t === 1) {
      this._interruptPuff.removeFromParent();
      this._interruptSheen.removeFromParent();
      this._interrupt = null;
    } else moving = true;
  }
  if (this._vapours.length && this._evaporateStep(now)) moving = true;
  if (this._flicker) {
    const age = now - this._flicker.start;
    // Out and back four times, the gaps shortening, then it stays.
    const done = age >= FLICKER_MS;
    this._flicker.piece.root.visible = done || Math.floor((age / FLICKER_MS) ** 0.8 * 8) % 2 === 0;
    if (done) this._flicker = null;
    else moving = true;
  }
  if (this._wave && now - this._wave.start >= 380 + (this._state?.hand.length ?? 0) * 65) this._wave = null;
  if (this._wave) {
    const wave = this._wave;
    const elapsed = now - wave.start;
    const hand = this._state?.hand ?? [];
    hand.forEach((card, i) => {
      const piece = this._pieces.get(card.id);
      if (!piece || this._flights.has(card.id)) return;
      const t = THREE.MathUtils.clamp((elapsed - i * 65) / 380, 0, 1);
      const lift = piece.root.scale.x * 0.14 * Math.sin(Math.PI * t);
      if (lift <= 0) return;
      piece.root.position.y += lift;
      wave.lifts.set(piece, lift);
    });
    moving = true;
  }
  for (let i = this._sparks.length - 1; i >= 0; i--) {
    const spark = this._sparks[i]!;
    const age = now - spark.born;
    if (age >= spark.life || this._reduced.matches) {
      spark.sprite.removeFromParent();
      spark.sprite.material.dispose();
      this._sparks.splice(i, 1);
      continue;
    }
    if (!spark.drifts) spark.velocity.y -= 9 * dt;
    spark.velocity.multiplyScalar(1 - (spark.drifts ? 1.3 : 2.4) * dt);
    spark.sprite.position.addScaledVector(spark.velocity, dt);
    const fade = 1 - age / spark.life;
    spark.sprite.material.opacity = fade;
    spark.sprite.scale.setScalar(spark.size * (0.4 + 0.6 * fade));
    moving = true;
  }
  if (this._tiltHand(dt)) moving = true;
  this._render();
  this._handlers.onDraw?.();
  if (moving) this._requestFrame();
  if (landed) this._handlers.onLanded(landed);
  if (this._discardDeal && !this._discardDeal.spent.size && this._discardDeal.landed === this._discardDeal.ids.length)
    this._finishDiscards();
}

/**
 * The 3D table (`BattleTable`): the three.js scene, its cards, piles, camera and drawing. The class keeps its fields,
 * constructor and small methods; each large method lives in `table/<area>.ts` as `function name(this: BattleTable)`
 * and the class calls it. Members spelled `_name` are the table's own (they were `#name`): use them only from
 * `table/`.
 */
import * as THREE from "three";
import { CARD_BACKS } from "./inherited/art/art-source.js";
import { cardRadius } from "./inherited/art/card-shape.js";
import "./inherited/art/tabletop/rooftop.webp?url";
import type { TableBox } from "./board-fit.js";
import "./board-fit.js";
import "./picture-retry.js";
import type { ScreenBox } from "./dock-spot.js";
import "./dock-spot.js";
import { TokenKit } from "./tokens3d.js";
import "./mats.js";
import "./tuck-path.js";
import { perfOn, perfRender, perfTime } from "./perf.js";
import type { HandSlots } from "./hand-order.js";
import "./hand-order.js";
import type { FlightPose, FlightRoute } from "./flight-route.js";
import "./flight-route.js";
import {
  chipValue,
  contactShadow,
  faceGeometry,
  type Flight,
  FRONT_LAYER,
  type HandLayout,
  type Handlers,
  HEIGHT,
  matPrint,
  type Piece,
  type Pose,
  roundedRect,
  type Spark,
  sparkTexture,
  type TableCard,
  type TableCards,
  type Vapour,
} from "./table/parts.js";
import { dropPiece, setCards, startFlight, shadeTokens, spendSymbolTexture, lightCards } from "./table/cards.js";
import {
  animateDiscards,
  stageEvent,
  discardEvent,
  setModifier,
  updateMarkers,
  puffOnTable,
  pulseInterrupt,
  activateEnemy,
  shinePlayed,
  landStaged,
  deflectDamage,
  holdEventHere,
  holdEvent,
  channelEventTo,
  channelEvent,
  dealEncounter,
} from "./table/events.js";
import {
  revealFromDeck,
  offDeck,
  millToPile,
  discardFromReveal,
  returnToHand,
  newGame,
  enter,
  showInRow,
  stash,
  settleStash,
  addUnder,
  revealEncounter,
  turnEnemyCard,
  bringInEnemy,
  bringInDrone,
  parkEncounter,
  retireEncounter,
} from "./table/reveals.js";
import {
  evaporate,
  evaporateStep,
  mote,
  releaseVapour,
  discardDefeatedCard,
  landEncounter,
  markActor,
  turnCards,
  changeStatus,
  setMarkers,
  setThreat,
} from "./table/markers.js";
import {
  preload,
  texture,
  cardOutline,
  matOutline,
  foregroundCardClips,
  anchor,
  setHovered,
  resize,
  screenBox,
  tablePose,
} from "./table/anchors.js";
import { fitTable, layout } from "./table/layout.js";
import { fanDiscard, equipPose, flightPath, routeFor, clearLanding, holdDepth, tiltHand } from "./table/flights.js";
import { draw } from "./table/draw.js";
import { frontCards, warmUp, keepPrograms, renderNow, finishDiscards } from "./table/render.js";
import { hit, notifyHover, move, overPlayArea, down, up, abort, loseContext } from "./table/pointer.js";
export {
  isTuckedUpgrade,
  SHINE_MS,
  INTERRUPT_MS,
  INTERRUPT_READ_MS,
  WINDUP_STRAIN_MS,
  ACTIVATION_MS,
  HIT_CONTACT_MS,
  EXHAUST_MS,
  READY_MS,
  matPrint,
  SPEND_GLYPH,
} from "./table/parts.js";
export type { TableCard, TableCards, HandLayout } from "./table/parts.js";

export class BattleTable {
  readonly _viewport: HTMLElement;
  readonly _handlers: Handlers;
  readonly _scene = new THREE.Scene();
  readonly _camera = new THREE.PerspectiveCamera(36, 1, 0.05, 120);
  readonly _renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "low-power" });
  readonly _ray = new THREE.Raycaster();
  readonly _ndc = new THREE.Vector2();
  readonly _scratch = new THREE.Vector3();
  readonly _layoutCard = new THREE.Group();
  readonly _floor = new THREE.Plane(new THREE.Vector3(0, 1, 0));
  readonly _tucked = new Map<string, { host: string; depth: number }>();
  readonly _turn = new THREE.Quaternion();
  /** Where each host last lay before being hovered and lifted: its tucked cards stay in that frame meanwhile. */
  readonly _hostRest = new Map<string, THREE.Matrix4>();
  readonly _framePosition = new THREE.Vector3();
  readonly _frameQuaternion = new THREE.Quaternion();
  readonly _frameScale = new THREE.Vector3();
  /** How far each attached card has slid out from under its host while hovered (0 to 1). */
  readonly _fan = new Map<string, number>();
  /** The cards lying facedown under another card (`TableCards.under`), as laid out: kept facedown every frame. */
  readonly _underIds = new Set<string>();
  readonly _pieces = new Map<string, Piece>();
  readonly _textures = new Map<string, THREE.Texture>();
  readonly _images = new THREE.ImageLoader();
  /**
   * Card pictures, fetched and decoded off the main thread into bitmaps where the browser can. Handed over as an <img>,
   * each was decoded inside the frame that first showed its card, 8 to 13 ms apiece on a fast PC, so a villain phase
   * bringing out a dozen new cards froze the table for 150 ms and more; a bitmap goes to the GPU in under 1 ms
   * (measured 2026-11-30, `?perf`).
   */
  readonly _bitmaps =
    typeof createImageBitmap === "function"
      ? new THREE.ImageBitmapLoader().setOptions({ imageOrientation: "flipY", premultiplyAlpha: "none" })
      : null;
  readonly _cardShape = roundedRect(1, HEIGHT, cardRadius(1, HEIGHT));
  readonly _outline = this._cardShape.getPoints(5);
  readonly _face = faceGeometry(this._cardShape, 1, HEIGHT);
  readonly _stock = new THREE.ExtrudeGeometry(this._cardShape, { depth: 0.018, bevelEnabled: false, curveSegments: 8 });
  readonly _landscapeShape = roundedRect(HEIGHT, 1, cardRadius(HEIGHT, 1));
  readonly _landscapeOutline = this._landscapeShape.getPoints(5);
  readonly _landscapeFace = faceGeometry(this._landscapeShape, HEIGHT, 1);
  readonly _landscapeStock = new THREE.ExtrudeGeometry(this._landscapeShape, {
    depth: 0.018,
    bevelEnabled: false,
    curveSegments: 8,
  });
  readonly _heroShadow = contactShadow();
  readonly _villainShadow = this._heroShadow.clone();
  readonly _actionShadow = new THREE.Mesh(
    this._heroShadow.geometry,
    new THREE.MeshBasicMaterial({
      map: this._heroShadow.material.map,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
    }),
  );
  readonly _stockMaterial = new THREE.MeshStandardMaterial({ color: 0xb7b2a2, roughness: 0.87 });
  readonly _auraPlane = new THREE.PlaneGeometry(1.3, HEIGHT + 0.3);
  readonly _glow = new THREE.MeshBasicMaterial({ color: 0xffc66c });
  readonly _mat = new THREE.Group();
  _reshapeMat: ((aspect: number) => void) | null = null;
  /** How far the piles stand from the middle on a quiet table (#layout), and whether that second pass is running. */
  _pileSpread: number | null = null;
  _fittingPiles = false;
  /** Extra room (layout pixels) under the encounter deck and discard pile for their counts, and whether that pass runs. */
  _pileRoom = { deck: 0, discard: 0 };
  _roomingPiles = false;
  /** How far (layout pixels) the hero's row and the player's piles step down below a third row of schemes (#layout). */
  _heroDrop = 0;
  _droppingHero = false;
  readonly _villainLight = { value: 0 };
  _phaseTarget = 0;

  /** Pixels at the bottom of the table that the turn bar covers; the hand sits just above them. */
  _bottomReserve = 0;
  /** Where the mat is easing to: it moves with the cards when the fit changes. */
  _matGoal: { x: number; z: number; width: number; depth: number } | null = null;
  /** Where the pile slots are easing to. */
  readonly _slotGoals = new Map<THREE.Object3D, { position: THREE.Vector3; scale: number }>();
  /** Piles coming onto the table in the campaign shelf's entrance, and when each starts down (`enter`). */
  readonly _slotEntrances = new Map<THREE.Object3D, number>();
  /** Jump the mat and the slots to their goals on the next frame (first layout, a resize). */
  _snapBoard = true;
  /** The resting pose of a hovered table card, for its footprint once the fit has placed it. */
  _hoverRest: { center: THREE.Vector3; scale: number } | null = null;
  _hand: HandLayout = { sunk: false };
  setHandLayout(layout: HandLayout): void {
    if (this._hand.sunk === layout.sunk) return;
    this._hand = layout;
    this._layout();
    this._requestFrame();
  }
  _handTop = { resting: 0, hovered: null as number | null };
  /**
   * Viewport pixels from the top of the table to the top of the hand: `resting` allows for the lift a hovered card
   * gets, `hovered` is the top of the hovered card, if one is.
   */
  get handTop(): { readonly resting: number; readonly hovered: number | null } {
    return this._handTop;
  }
  setBottomReserve(px: number): void {
    const reserve = Math.round(px);
    if (Math.abs(reserve - this._bottomReserve) < 2) return;
    this._bottomReserve = reserve;
    this._layout();
    this._requestFrame();
  }

  setPhase(phase: "hero" | "villain"): void {
    const target = phase === "villain" ? 1 : 0;
    if (target === this._phaseTarget) return;
    this._phaseTarget = target;
    this._requestFrame();
  }

  readonly _cloth = new THREE.MeshStandardMaterial({ roughness: 0.98 });
  readonly _discardSlot = new THREE.Group();
  readonly _deckSlot = new THREE.Group();
  readonly _deckStock = new THREE.Mesh(this._stock, this._stockMaterial);
  readonly _deckBack = new THREE.Mesh(this._face, new THREE.MeshBasicMaterial({ toneMapped: false }));
  readonly _encounterDiscardSlot = new THREE.Group();
  readonly _encounterSlot = new THREE.Group();
  /** The minions in the row as encounter cards were dealt, while any still wait to be revealed (null otherwise). */
  _rowBeforeWaiting: Set<string> | null = null;
  readonly _encounterStock = new THREE.Mesh(this._stock, this._stockMaterial);
  readonly _encounterBack = new THREE.Mesh(this._face, new THREE.MeshBasicMaterial({ toneMapped: false }));
  readonly _encounters = new Map<string, TableCard>();
  _revealing: string | null = null;
  /**
   * A revealed card still resolving after it was read (Assault while the attack it calls plays out): it stands
   * beside the villain, small and out of the way, until its beat sends it to the encounter discard pile.
   */
  readonly _parked = new Set<string>();
  /** Where a revealed card stands aside for its question's picks (`revealAside`), held for that question. */
  _aside: { key: string; x: number; y: number; scale: number } | null = null;
  /** Where the card being paid for waits, and every card that could pay for it or be picked so far (see #layout). */
  _stagedSpot: { id: string; sources: Set<string>; spot: [number, number] | null; key: string } | null = null;
  _actor: string | null = null;
  _power: string | null = null;
  /** Damage discs, counters, status tiles, stat pills and threat chips. */
  readonly _kit = new TokenKit(Math.min(8, this._renderer.capabilities.getMaxAnisotropy()), () => this._requestFrame());
  readonly _liftedTokens = new Map<THREE.Group, number>();
  /** Threat chips taken off a card, sizzling out where they lay: when each started and whether it has sparked yet. */
  readonly _sizzling = new Map<THREE.Group, { start: number; x: number; y: number; sparked: boolean }>();
  readonly _drops = new Map<THREE.Group, number>();
  /** Single threat chips gathering into the five-chip that replaces them, then gone. */
  readonly _merging = new Map<THREE.Group, { start: number; x: number; y: number; toX: number; toY: number }>();
  readonly _observer: ResizeObserver;
  readonly _reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  _state: TableCards | null = null;
  _hovered: string | null = null;
  /** The card the `onHover` handler last heard about. */
  _reported: string | null = null;
  _hoverFootprint: { x: number; y: number; width: number } | null = null;
  /** The hand card shown full size under the pointer, and the top of the resting hand (viewport pixels): over the
   * hand itself, the pointer moves on to the neighbour underneath rather than staying on the big card. */
  _zoom: { id: string; handTop: number } | null = null;
  readonly _hitColor = new THREE.Color(0xff302a);
  readonly _flashColor = new THREE.Color(1.9, 1.9, 1.9);
  readonly _sparkMap = sparkTexture();
  readonly _sparks: Spark[] = [];
  _pointer: { x: number; y: number } | null = null;
  _windup: { id: string; start: number; strain?: boolean } | null = null;
  /** The attacker rears up before it strikes; `strain`: it is held back (stunned), and shakes instead. */
  windUp(id: string, options: { strain?: boolean } = {}): void {
    if (this._reduced.matches) return;
    this._windup = { id, start: performance.now(), strain: !!options.strain };
    this._requestFrame();
  }

  _strike: {
    source: string;
    target: string;
    start: number;
    origin: THREE.Vector3;
    color: THREE.Color;
    burst?: boolean;
    /** The target got out of the way (Backflip): it neither recoils nor flashes red. */
    dodged?: boolean;
  } | null = null;

  /** A spark's or a vapour mote's own material (each fades on its own). */
  _sparkMaterial(color: number): THREE.SpriteMaterial {
    return new THREE.SpriteMaterial({
      map: this._sparkMap,
      color,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
  }

  /** Throw a burst of additive sparks from a point; they fly, fall and fade inside the frame loop. */
  _burst(at: THREE.Vector3, color: number, count: number, speed: number, rise: number): void {
    if (this._reduced.matches) return;
    const now = performance.now();
    for (let i = 0; i < count; i++) {
      const sprite = new THREE.Sprite(this._sparkMaterial(color));
      sprite.renderOrder = 10;
      // Sparks fly over everything, the cards drawn on top included (see #render).
      sprite.layers.set(FRONT_LAYER);
      sprite.position.copy(at);
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const v = speed * (0.55 + Math.random() * 0.7);
      const size = 0.07 + Math.random() * 0.11;
      sprite.scale.setScalar(size);
      this._scene.add(sprite);
      this._sparks.push({
        sprite,
        velocity: new THREE.Vector3(Math.cos(angle) * v, rise * (0.6 + Math.random() * 0.8), Math.sin(angle) * v),
        born: now,
        life: 320 + Math.random() * 260,
        size,
      });
    }
    this._requestFrame();
  }

  /** Green motes rising off a healed card. */
  healBurst(id: string): void {
    const piece = this._pieces.get(id);
    if (!piece) return;
    const at = piece.root.position.clone();
    at.y += 0.15;
    this._burst(at, 0x5dffa0, 16, 0.7, 2.4);
    this._burst(at, 0xe8fff0, 6, 0.4, 1.6);
  }

  strike(source: string | null, target: string, options: { dodged?: boolean } = {}): void {
    const piece = source && this._pieces.get(source);
    if (!source || source === target || !piece || !this._pieces.has(target) || this._reduced.matches) return;
    this._strike = {
      source,
      target,
      start: performance.now(),
      origin: piece.root.position.clone(),
      color: this._pieces.get(target)!.face.material.color.clone(),
      dodged: !!options.dodged,
    };
    this._requestFrame();
  }

  _frame = 0;
  _lastFrame = 0;
  _paymentEdge = 0;
  get paymentEdge(): number {
    return this._paymentEdge + this._extension;
  }
  /** True once every card in the hand has landed: none flying in, none still easing into place. */
  /** The campaign shelf's entrance (`enter`) is still bringing pieces onto the table. */
  get entering(): boolean {
    if (this._slotEntrances.size) return true;
    for (const flight of this._flights.values()) if (flight.entrance) return true;
    return false;
  }

  get handSettled(): boolean {
    return (this._state?.hand ?? []).every((card) => {
      const piece = this._pieces.get(card.id);
      return !this._flights.has(card.id) && (!piece || piece.root.position.distanceTo(piece.target.position) < 0.02);
    });
  }
  _width = 1;
  _height = 1;
  _extension = 0;
  get _canvasHeight(): number {
    return this._height + this._extension;
  }
  _disposed = false;
  _contextLost = false;
  readonly _flights = new Map<string, Flight>();
  _discardDeal: { ids: string[]; spent: Set<string>; started: number; landed: number; done(): void } | null = null;
  _press: { id: string; pointer: number; x: number; y: number; dragging: boolean } | null = null;
  /** The player's own order for the hand (`hand-order.ts`), cards out of the hand for now included. */
  _handOrder: string[] = [];
  /** Where the hand's slots stood at the last layout, for finding the slot under a dragged card. */
  _handSlots: HandSlots | null = null;
  /** The slot a hand card dragged along the hand would be filed in: the rest of the hand opens a gap there. */
  _dropSlot: number | null = null;

  constructor(host: HTMLElement, viewport: HTMLElement, handlers: Handlers) {
    this._viewport = viewport;
    this._handlers = handlers;
    const canvas = this._renderer.domElement;
    canvas.setAttribute("aria-hidden", "true");
    host.append(canvas);
    this._renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this._renderer.shadowMap.enabled = true;
    this._renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this._scene.background = new THREE.Color(0x0b111b);
    this._camera.position.set(0, 10.8, 8.3);
    this._camera.lookAt(0, 0, 0);
    this._camera.updateMatrixWorld();
    const sky = new THREE.HemisphereLight(0xf0f4ff, 0x364351, 1.9);
    sky.layers.enable(FRONT_LAYER);
    this._scene.add(sky);
    const light = new THREE.DirectionalLight(0xfff2dd, 2.05);
    light.layers.enable(FRONT_LAYER);
    light.position.set(-4, 10, -3);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    Object.assign(light.shadow.camera, { left: -12, right: 12, top: 9, bottom: -9, near: 0.1, far: 35 });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.normalBias = 0.01;
    light.shadow.bias = -0.0003;
    this._scene.add(light);

    const surface = roundedRect(1, 1, 0.023);
    const binding = new THREE.Mesh(
      new THREE.ExtrudeGeometry(surface, { depth: 0.1, bevelEnabled: false }),
      new THREE.MeshStandardMaterial({ color: 0x152032, roughness: 0.8 }),
    );
    binding.position.z = -0.105;
    const { texture: print, reshape } = matPrint(this._requestFrame, this._viewport);
    this._reshapeMat = reshape;
    print.anisotropy = Math.min(4, this._renderer.capabilities.getMaxAnisotropy());
    this._cloth.map = print;
    this._cloth.onBeforeCompile = (shader) => {
      shader.uniforms.villainLight = this._villainLight;
      shader.fragmentShader =
        "uniform float villainLight;\n" +
        shader.fragmentShader.replace(
          "#include <map_fragment>",
          `#include <map_fragment>
        vec2 heroDistance = (vMapUv - vec2(0.5, 0.06)) * vec2(1.55, 2.70);
        vec2 enemyDistance = (vMapUv - vec2(0.5, 0.88)) * vec2(1.55, 3.25);
        vec3 heroLight = vec3(0.001, 0.009, 0.027) * exp(-dot(heroDistance, heroDistance));
        vec3 enemyLight = vec3(0.030, 0.002, 0.002) * exp(-dot(enemyDistance, enemyDistance));
        diffuseColor.rgb += diffuse * mix(heroLight, enemyLight, villainLight);`,
        );
    };
    const cloth = new THREE.Mesh(faceGeometry(surface, 1, 1), this._cloth);
    cloth.receiveShadow = true;
    this._mat.rotation.x = -Math.PI / 2;
    this._mat.add(binding, cloth);
    this._scene.add(this._mat);
    const slotShape = roundedRect(1.07, HEIGHT + 0.07, 0.055);
    slotShape.holes.push(roundedRect(1.042, HEIGHT + 0.042, 0.044));
    const border = new THREE.Mesh(
      new THREE.ShapeGeometry(slotShape, 8),
      new THREE.MeshBasicMaterial({ color: 0x869897, transparent: true, opacity: 0.72 }),
    );
    const well = new THREE.Mesh(
      this._face,
      new THREE.MeshBasicMaterial({ color: 0x101a24, transparent: true, opacity: 0.45 }),
    );
    this._discardSlot.rotation.x = -Math.PI / 2;
    this._discardSlot.add(well, border);
    this._scene.add(this._discardSlot);
    this._deckSlot.rotation.copy(this._discardSlot.rotation);
    this._deckBack.material.map = this._texture(CARD_BACKS.player.url);
    this._deckSlot.add(well.clone(), border.clone(), this._deckStock, this._deckBack);
    this._scene.add(this._deckSlot);
    this._encounterSlot.rotation.copy(this._deckSlot.rotation);
    this._encounterBack.material.map = this._texture(CARD_BACKS.encounter.url);
    this._encounterSlot.add(well.clone(), border.clone(), this._encounterStock, this._encounterBack);

    this._encounterDiscardSlot.rotation.copy(this._deckSlot.rotation);
    this._encounterDiscardSlot.add(well.clone(), border.clone());
    this._scene.add(this._encounterSlot, this._encounterDiscardSlot);
    this._observer = new ResizeObserver(this._resize);
    this._observer.observe(viewport);
    this._resize();
    canvas.addEventListener("pointermove", this._move);
    canvas.addEventListener("pointerdown", this._down);
    canvas.addEventListener("pointerup", this._up);
    canvas.addEventListener("pointercancel", this._abort);
    canvas.addEventListener("pointerleave", this._leave);
    canvas.addEventListener("webglcontextlost", this._loseContext);
    canvas.addEventListener("webglcontextrestored", this._restoreContext);
  }

  /** Its own back (an identity, the villain, a card that has turned over), not one of the deck backs it may share. */
  _ownsBack(piece: Piece): boolean {
    return piece.back.material !== this._deckBack.material && piece.back.material !== this._encounterBack.material;
  }

  _dropPiece(id: string): void {
    return dropPiece.call(this, id);
  }

  setCards(state: TableCards): void {
    return setCards.call(this, state);
  }

  showEncounterPile(count: number, discard: readonly TableCard[]): void {
    if (this._state) this.setCards({ ...this._state, encounterCount: count, encounterDiscard: discard });
  }

  showDraw(hand: readonly TableCard[], drawn: string[], deckCount: number, discard?: readonly TableCard[]): void {
    if (this._state)
      this.setCards({ ...this._state, hand, drawn, deckCount, discard: discard ?? this._state.discard, selected: [] });
  }

  _startFlight(...args: Parameters<typeof startFlight>): void {
    return startFlight.apply(this, args);
  }

  _viewedPile(state: TableCards) {
    return state.viewingEncounterDiscard ? state.encounterDiscard : state.discard;
  }

  /** Paying: true for a card that isn't paying, so it and its tokens sit back in the dim with the table. */
  _dimFor(id: string): boolean {
    return !!this._state?.paymentSources && !this._state.paymentSources.includes(id);
  }

  readonly _dimMaterials = new Map<THREE.Material, THREE.Material>();
  _shadeTokens(piece: Piece, dim: boolean): void {
    return shadeTokens.call(this, piece, dim);
  }

  /** The printed resource symbols drawn on cards picked for a spend (`TableCards.spendMarks`), one texture a type. */
  readonly _spendSymbolTextures = new Map<string, THREE.CanvasTexture>();
  readonly _spendSymbolPlane = new THREE.PlaneGeometry(0.62, 0.62);
  _spendSymbolTexture(type: string): THREE.CanvasTexture {
    return spendSymbolTexture.call(this, type);
  }

  _lightCards(state: TableCards): void {
    return lightCards.call(this, state);
  }

  animateDiscards(cards: readonly string[], done: () => void): void {
    return animateDiscards.call(this, cards, done);
  }

  /**
   * A payment ended without the screen being redrawn (it was called off and the game played on): the table stops
   * dimming everything but the resources, and the hand and staged card are set to what they are now.
   */
  endPayment(hand: readonly TableCard[], staged: TableCard | null): void {
    const s = this._state;
    if (!s?.paymentSources) return;
    this.setCards({ ...s, paymentSources: null, selected: [], hand, staged });
  }

  /**
   * A spend answered: the tint, symbols, glow and dimming come off at once, before the cards it spent fly to the
   * discard pile, so none of them lands there still coloured (Adam, 2026-11-26).
   */
  clearSpendMarks(): void {
    const s = this._state;
    if (s?.spendMarks || s?.paymentSources)
      this.setCards({ ...s, spendMarks: undefined, paymentSources: null, selected: [], targets: [] });
  }

  /** Paid: the table stops dimming for the payment (a payment with no hand cards to fly off never got there). */
  clearPaymentDim(): void {
    const s = this._state;
    if (s?.paymentSources) this.setCards({ ...s, paymentSources: null, selected: [] });
  }

  stageEvent(card: TableCard): void {
    return stageEvent.call(this, card);
  }

  discardEvent(card: TableCard): void {
    return discardEvent.call(this, card);
  }

  setModifier(card: TableCard, name: string, count: number): void {
    return setModifier.call(this, card, name, count);
  }

  _updateMarkers(piece: Piece, markers: NonNullable<TableCard["markers"]>): void {
    return updateMarkers.call(this, piece, markers);
  }

  // In card space the sheen and the point of impact follow the card throughout the effect.
  readonly _sheenMaterial = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { sweep: { value: 0 } },
    vertexShader: `varying vec2 faceUv;
      void main(){ faceUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `uniform float sweep; varying vec2 faceUv;
      void main(){ float band = (faceUv.x + 0.48 * faceUv.y - sweep) / 0.11;
        gl_FragColor=vec4(0.78,0.94,1.0,0.64*exp(-band*band)); }`,
  });
  readonly _sheen = new THREE.Mesh(this._face, this._sheenMaterial);
  readonly _interruptSheen = new THREE.Mesh(this._face, this._sheenMaterial.clone());
  readonly _interruptPuff = new THREE.Mesh(
    new THREE.PlaneGeometry(2.75, 2.75),
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { progress: { value: 0 } },
      vertexShader: `varying vec2 puffUv;
        void main(){ puffUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `uniform float progress; varying vec2 puffUv;
        void main() {
          vec2 pos = (puffUv - 0.5) * 2.75;
          float travel = 1.0 - pow(1.0-progress, 2.6);
          float cloud = 0.0;
          for (int i=0; i<13; i++) {
            float seed = float(i);
            float angle = seed * 0.48332 + 0.065 * sin(seed * 7.1);
            vec2 dir = vec2(cos(angle), sin(angle));
            float edge = min(0.48/max(abs(dir.x),0.01), 0.66/max(abs(dir.y),0.01));
            vec2 center = dir * (edge + travel * (0.28 + 0.1*sin(seed*3.4)));
            float radius = (0.09 + 0.095*travel) * (1.0 + 0.22*cos(seed*2.9));
            float body = 1.0-smoothstep(0.38,1.0,length(pos-center)/radius);
            vec2 curl = center + vec2(-dir.y,dir.x) * radius * 0.67;
            body = max(body,1.0-smoothstep(0.25,1.0,length(pos-curl)/(radius*0.72)));
            cloud = max(cloud,body);
          }
          float fade = smoothstep(0.0,0.09,progress)*(1.0-smoothstep(0.2,1.0,progress));
          gl_FragColor = vec4(mix(vec3(0.55,0.70,0.79),vec3(0.93,0.97,1.0),cloud),cloud*fade*0.72);
        }`,
    }),
  );
  /** Cards under an enemy drawn out to its side, until when, and how far out they are now (0 to 1). */
  readonly _drawnOut = new Map<string, number>();
  readonly _out = new Map<string, number>();
  readonly _drawOutSpot = new THREE.Vector3();
  _interrupt: {
    piece: Piece;
    start: number;
    lift: number;
    /** `rises`: how far it comes up, in card widths (a When Revealed card 0.9, an enemy scheming less). */
    activation?: { flashed: boolean; rises?: number };
    /** A card under an enemy, drawn out to the side to shine: no rise and no smoke. */
    aside?: boolean;
    /** A card just played (`shinePlayed`): no rise and no smoke, a stretch it is put back from each frame. */
    shine?: { flashed: boolean; stretch: number };
  } | null = null;
  _wave: { start: number; lifts: Map<Piece, number> } | null = null;

  /** A ripple through the hand, each card hopping in turn: a question about the hand points at it. */
  waveHand(): void {
    if (this._reduced.matches || !this._state?.hand.length) return;
    this._wave ??= { start: 0, lifts: new Map() };
    this._wave.start = performance.now();
    this._requestFrame();
  }
  _puffOnTable(root: THREE.Object3D, lift: number): void {
    return puffOnTable.call(this, root, lift);
  }
  readonly _puffAt = new THREE.Vector3();
  readonly _puffRise = new THREE.Vector3();
  readonly _puffDrop = new THREE.Vector3();

  pulseInterrupt(id: string): void {
    return pulseInterrupt.call(this, id);
  }

  /** The card is held up in the air rather than lying on the table. */
  _heldUp(id: string): boolean {
    const s = this._state;
    return (
      id === this._revealing || this._parked.has(id) || s?.staged?.id === id || !!s?.hand.some((card) => card.id === id)
    );
  }

  /** A card whose effect was cancelled (Enhanced Spider-Sense) flickers out and back, like a signal cut. */
  _flicker: { piece: Piece; start: number } | null = null;
  flickerCancelled(id: string): void {
    const piece = this._pieces.get(id);
    if (!piece || this._reduced.matches) return;
    if (this._flicker) this._flicker.piece.root.visible = true;
    this._flicker = { piece, start: performance.now() };
    this._requestFrame();
  }

  /**
   * A When Revealed firing: the card rises toward the player, flashes white with a burst of light, and settles back,
   * so its effect reads as the card's own and not an ordinary attack.
   */
  activateWhenRevealed(id: string): void {
    this.pulseInterrupt(id);
    if (this._interrupt?.piece === this._pieces.get(id)) this._interrupt!.activation = { flashed: false };
  }
  activateEnemy(id: string): void {
    return activateEnemy.call(this, id);
  }
  shinePlayed(id: string): void {
    return shinePlayed.call(this, id);
  }
  landStaged(id: string): boolean {
    return landStaged.call(this, id);
  }

  _deflection: { token: THREE.Group; start: number } | null = null;

  /** How high above its face a card's tokens reach, in the card's own units (0 with none). */
  _tokenTop(piece: Piece): number {
    let top = 0;
    for (const token of [...piece.markers.children, ...piece.tokens.children])
      top = Math.max(top, token.position.z + 0.085 * token.scale.z);
    return top;
  }

  deflectDamage(id: string, amount: number): void {
    return deflectDamage.call(this, id, amount);
  }

  /** The card a played event goes to when it is not the hero: the scheme Great Responsibility shields, say. */
  _powerHost: string | null = null;

  /**
   * An event that still needs its target picked (First Aid) waits beside the row like a card being paid for, clear of
   * every card, until `channelEvent` or `channelEventTo` sends it onto the one picked.
   */
  _powerWaiting = false;
  get _powerAside(): boolean {
    return !!this._power && this._powerWaiting;
  }
  holdEventHere(id: string): void {
    return holdEventHere.call(this, id);
  }
  _pinnedEvent: { id: string; pose: Pose } | null = null;

  holdEvent(id: string): void {
    return holdEvent.call(this, id);
  }
  channelEventTo(id: string, host: string): void {
    return channelEventTo.call(this, id, host);
  }

  channelEvent(id: string): void {
    return channelEvent.call(this, id);
  }

  dealEncounter(...args: Parameters<typeof dealEncounter>): void {
    return dealEncounter.apply(this, args);
  }

  _question = false;
  /**
   * A question is up in the turn bar just above the hand: the table eases up to make room for it, and a hovered hand
   * card lifts a small step instead of growing, so it never comes up over the buttons.
   */
  setQuestion(up: boolean): void {
    if (this._question === up) return;
    this._question = up;
    this._layout();
    this._requestFrame();
  }

  _revealHeld = false;
  /** The picks on offer when the revealed card came up (see revealEncounter). */
  _revealStartTargets = "";
  /** The revealed card waits to be read before Continue: it stands full size in the middle of the table. */
  /** Cards turned up off the top of the player's deck (Black Cat's discard), standing in a row in the middle. */
  _deckReveal: TableCard[] = [];
  /** Of those, the ones the effect keeps for the hand: they rise and glow. */
  readonly _deckPicks = new Set<string>();
  revealFromDeck(...args: Parameters<typeof revealFromDeck>): void {
    return revealFromDeck.apply(this, args);
  }
  _offDeck(piece: Piece, card: TableCard, deck: "encounter" | "player"): void {
    return offDeck.call(this, piece, card, deck);
  }
  millToPile(...args: Parameters<typeof millToPile>): void {
    return millToPile.apply(this, args);
  }

  /** The revealed cards the effect keeps rise out of the row and glow. */
  pickFromReveal(ids: readonly string[]): void {
    for (const id of ids) if (this._deckReveal.some((card) => card.id === id)) this._deckPicks.add(id);
    if (this._state) this.setCards(this._state);
  }
  discardFromReveal(...args: Parameters<typeof discardFromReveal>): void {
    return discardFromReveal.apply(this, args);
  }
  returnToHand(hand: readonly TableCard[], ids: readonly string[], from?: string): void {
    return returnToHand.call(this, hand, ids, from);
  }
  newGame(): void {
    return newGame.call(this);
  }
  enter(...args: Parameters<typeof enter>): number {
    return enter.apply(this, args);
  }

  /** Cards on their way facedown into a deck or under a card: they fly there, turning over, and are then gone. */
  readonly _stashing = new Map<string, { card: TableCard; to: "deck" | "encounterDeck" | { under: string } }>();
  showInRow(cards: readonly TableCard[]): void {
    return showInRow.call(this, cards);
  }

  _stash(cards: readonly TableCard[], to: "deck" | "encounterDeck" | { under: string }, next: TableCards): void {
    return stash.call(this, cards, to, next);
  }

  /** A pile shuffled back into its deck (a deck that ran out): every card flies in facedown. */
  shuffleIntoDeck(pile: "discard" | "encounterDiscard"): void {
    const s = this._state;
    if (!s) return;
    const cards = [...s[pile]].reverse();
    this._stash(cards, pile === "discard" ? "deck" : "encounterDeck", { ...s, [pile]: [] });
  }

  /** The cards standing in the middle go facedown into the encounter deck (Shadow of the Past). */
  rowIntoEncounterDeck(): void {
    const s = this._state;
    if (!s) return;
    this._stash([...this._deckReveal], "encounterDeck", s);
  }

  /** Move cards from the hand or the set-aside reveal row facedown beneath their host. */
  tuckUnder(ids: readonly string[], host: string, hand: readonly TableCard[], setAside?: readonly TableCard[]): void {
    const s = this._state;
    if (!s) return;
    const cards = setAside ?? s.hand.filter((card) => ids.includes(card.id));
    this._stash(cards, { under: host }, { ...s, hand, selected: [] });
  }
  settleStash(...args: Parameters<typeof settleStash>): void {
    return settleStash.apply(this, args);
  }

  /** True while `id` is still on its way somewhere (landing in its place after being read). */
  flying(id: string): boolean {
    return this._flights.has(id);
  }

  /**
   * What `id` is doing and showing now, for the browser tests: its flight's kind ("flip" while it turns over) and the
   * art on its face, so a test can tell a card turning over from one whose picture swaps in place.
   */
  pieceNow(id: string): { flight: string | null; art: string | null } {
    return { flight: this._flights.get(id)?.kind ?? null, art: this._pieces.get(id)?.card.art ?? null };
  }

  /** How many threat chips lie on `id` now (the browser tests count them as a move plays out). */
  threatChips(id: string): number {
    return (this._pieces.get(id)?.tokens?.children ?? []).reduce((sum, chip) => sum + chipValue(chip), 0);
  }

  /**
   * Hand cards an effect is picking from light up (`ids`), the hand raised so every card shows; none to put it back.
   * The random pick (Highway Robbery, Eviction Notice) hops this light across the hand before it stops.
   */
  spotlightHand(ids: readonly string[]): void {
    const s = this._state;
    if (!s) return;
    this.setCards({ ...s, selected: [...ids], handPick: ids.length > 0 });
  }

  /** How many facedown cards lie under `host` now (Highway Robbery's stolen cards). */
  setUnder(host: string, count: number): void {
    const piece = this._pieces.get(host);
    const current = piece?.card.markers?.find((m) => m.name === "tucked")?.count ?? 0;
    if (piece) this._addUnder(host, count - current);
  }
  _addUnder(host: string, delta: number): void {
    return addUnder.call(this, host, delta);
  }

  holdReveal(held: boolean): void {
    if (this._revealHeld === held) return;
    this._revealHeld = held;
    this._layout();
    this._requestFrame();
  }

  revealEncounter(card: { id: string; name: string; art: string; landscape: boolean }): void {
    return revealEncounter.call(this, card);
  }

  showVillain(card: TableCard, flip: boolean): void {
    if (this._state) {
      this.setCards({ ...this._state, villain: flip ? { ...card, reverseArt: this._state.villain.art } : card });
    }
  }
  turnEnemyCard(card: TableCard): void {
    return turnEnemyCard.call(this, card);
  }
  bringInEnemy(card: TableCard, from?: { left: number; top: number; width: number; height: number }): void {
    return bringInEnemy.call(this, card, from);
  }
  bringInDrone(card: TableCard, from: "deck" | "discard", deckCount: number): void {
    return bringInDrone.call(this, card, from, deckCount);
  }
  parkEncounter(id: string): void {
    return parkEncounter.call(this, id);
  }

  /** The cards standing aside while they resolve (`parkEncounter`). */
  parkedEncounters(): string[] {
    return [...this._parked];
  }
  retireEncounter(id: string, discarded?: TableCard): boolean {
    return retireEncounter.call(this, id, discarded);
  }

  _withoutInPlay(state: TableCards, id: string): TableCards {
    const stays = (card: TableCard) => card.id !== id;
    return { ...state, enemyCards: state.enemyCards.filter(stays), inPlay: state.inPlay.filter(stays) };
  }
  evaporate(id: string): number {
    return evaporate.call(this, id);
  }

  readonly _vapours: Vapour[] = [];
  _evaporateStep(now: number): boolean {
    return evaporateStep.call(this, now);
  }
  _mote(at: THREE.Vector3, scale: number): void {
    return mote.call(this, at, scale);
  }
  _releaseVapour(...args: Parameters<typeof releaseVapour>): void {
    return releaseVapour.apply(this, args);
  }

  discardDefeatedCard(id: string, discarded: TableCard | undefined, pile: "discard" | "encounterDiscard"): void {
    return discardDefeatedCard.call(this, id, discarded, pile);
  }

  landEncounter(card: TableCard): void {
    return landEncounter.call(this, card);
  }

  reconcileEncounters(retain: readonly string[]): void {
    for (const id of this._encounters.keys()) if (!retain.includes(id)) this._encounters.delete(id);
    for (const id of this._parked) if (!this._encounters.has(id)) this._parked.delete(id);
    if (this._revealing && !this._encounters.has(this._revealing)) this._revealing = null;
  }

  markActor(id: string | null): void {
    return markActor.call(this, id);
  }

  turnCards(turns: readonly { id: string; exhausted: boolean }[]): void {
    return turnCards.call(this, turns);
  }

  changeStatus(id: string, name: string, delta: number): void {
    return changeStatus.call(this, id, name, delta);
  }

  _setMarkers(piece: Piece, markers: NonNullable<TableCard["markers"]>, tucked: boolean): void {
    return setMarkers.call(this, piece, markers, tucked);
  }

  setThreat(id: string, total: number): void {
    return setThreat.call(this, id, total);
  }

  encounterDiscardAnchor() {
    return this._anchor(this._encounterDiscardSlot);
  }

  encounterAnchor() {
    return this._anchor(this._encounterSlot);
  }
  preload(urls: readonly string[]): void {
    return preload.call(this, urls);
  }

  _texture(url: string): THREE.Texture | null {
    return texture.call(this, url);
  }

  /** Stage-relative CSS pixel positions for DOM controls, including cards in flight. */
  anchors() {
    return Array.from(this._pieces, ([id, { root, card }]) => ({ id, ...this._anchor(root, card.landscape) }));
  }

  cardOutline(id: string): string[] {
    return cardOutline.call(this, id);
  }
  matOutline(): string[] {
    return matOutline.call(this);
  }

  /** The table card lifted under the pointer (or by its open menu), if any. */
  get liftedCard(): string | null {
    return this._hovered;
  }
  foregroundCardClips(...args: Parameters<typeof foregroundCardClips>): string[] {
    return foregroundCardClips.apply(this, args);
  }

  discardAnchor(): { x: number; y: number; bottom: number } {
    return this._anchor(this._discardSlot);
  }

  deckAnchor(): { x: number; top: number; bottom: number; left: number; right: number } {
    return this._anchor(this._deckSlot);
  }

  _anchor(...args: Parameters<typeof anchor>): ReturnType<typeof anchor> {
    return anchor.apply(this, args);
  }

  setHovered(id: string | null): void {
    return setHovered.call(this, id);
  }

  _point(x: number, y: number, elevation: number): THREE.Vector3 {
    this._ndc.set((2 * x) / this._width - 1, 1 - (2 * (y + this._extension)) / this._canvasHeight);
    this._ray.setFromCamera(this._ndc, this._camera);
    this._floor.constant = -elevation;
    return this._ray.ray.intersectPlane(this._floor, new THREE.Vector3())!;
  }

  _resizeCanvas(): void {
    // Extend the frustum above the board so the existing play area keeps its scale.
    this._camera.setViewOffset(this._width, this._height, 0, -this._extension, this._width, this._canvasHeight);
    this._renderer.setSize(this._width, this._canvasHeight, false);
  }

  readonly _resize = (): void => resize.call(this);

  /** Before any cards: the mat fills the screen. */
  _defaultMat(): void {
    const far = this._point(this._width / 2, this._height * 0.045, 0);
    const near = this._point(this._width * 0.985, this._height * 0.98, 0);
    this._matGoal = { x: 0, z: (near.z + far.z) / 2, width: near.x * 2, depth: near.z - far.z };
  }
  _screenBox(id: string): ScreenBox | null {
    return screenBox.call(this, id);
  }

  /** Screen pixels of a world point. */
  readonly _project = (x: number, y: number, z: number): { x: number; y: number } => {
    this._scratch.set(x, y, z).project(this._camera);
    return { x: ((this._scratch.x + 1) / 2) * this._width, y: ((1 - this._scratch.y) / 2) * this._height };
  };

  _pose(id: string, x: number, y: number, width: number, elevation: number, pitch: number, roll = 0): void {
    const piece = this._pieces.get(id);
    if (!piece) return;
    const center = this._point(x, y, elevation);
    const widthPoint = this._point(x + width, y, elevation);
    piece.target = { position: center, scale: widthPoint.x - center.x, pitch, roll };
  }
  _tablePose(
    id: string,
    x: number,
    y: number,
    width: number,
    elevation: number,
    pitch: number,
  ): { center: THREE.Vector3; scale: number } {
    return tablePose.call(this, id, x, y, width, elevation, pitch);
  }
  _fitTable(
    onBoard: ReadonlySet<string>,
    rests: readonly TableBox[],
    slots: readonly (readonly [THREE.Object3D, { position: THREE.Vector3; scale: number }])[],
  ): void {
    return fitTable.call(this, onBoard, rests, slots);
  }

  _layout(): void {
    return layout.call(this);
  }

  _fanDiscard(cards: readonly TableCard[]): void {
    return fanDiscard.call(this, cards);
  }

  _equipPose(piece: Piece, from: Pose, progress: number): void {
    return equipPose.call(this, piece, from, progress);
  }
  _flightPath(kind: Flight["kind"], from: Pose, target: Pose): (progress: number) => FlightPose {
    return flightPath.call(this, kind, from, target);
  }
  _routeFor(id: string, piece: Piece, from: Pose, kind: Flight["kind"]): FlightRoute {
    return routeFor.call(this, id, piece, from, kind);
  }

  /** Half a card's face across and up, before its scale (a landscape card is the wider). */
  _halfSize(piece: Piece): { halfWidth: number; halfHeight: number } {
    const geometry = piece.face.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    return { halfWidth: (box.max.x - box.min.x) / 2, halfHeight: (box.max.y - box.min.y) / 2 };
  }
  _clearLanding(...args: Parameters<typeof clearLanding>): THREE.Vector3 {
    return clearLanding.apply(this, args);
  }

  readonly _forward = new THREE.Vector3();
  readonly _goal = new THREE.Vector3();
  _holdDepth(piece: Piece): void {
    return holdDepth.call(this, piece);
  }

  _apply(piece: Piece, t: number): void {
    const { root, target } = piece;
    root.position.lerp(target.position, t);
    root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, target.pitch, t);
    root.rotation.z = THREE.MathUtils.lerp(root.rotation.z, target.roll, t);
    root.scale.setScalar(THREE.MathUtils.lerp(root.scale.x, target.scale, t));
  }
  _tiltHand(dt: number): boolean {
    return tiltHand.call(this, dt);
  }

  readonly _requestFrame = (): void => {
    if (!this._frame && !this._disposed && !this._contextLost)
      this._frame = requestAnimationFrame(perfOn ? this._timedDraw : this._draw);
  };

  /** The frame-time recorder's view of a frame (`?perf`, dev only). */
  readonly _timedDraw = (now: number): void => perfTime("table.draw", () => this._draw(now));

  readonly _draw = (now: number): void => draw.call(this, now);

  /** Every object put on the front layer last frame, so each frame starts from none (the sheen moves between cards). */
  readonly _onFront = new Set<THREE.Object3D>();
  /** The cards drawn on top last frame (`#frontCards`): the pointer finds them first, as the player sees them. */
  _frontIds = new Set<string>();
  /** The same, less cards only settling back after being let go, which must not catch the pointer again. */
  _frontPick = new Set<string>();
  _frontCards(): Set<THREE.Object3D> {
    return frontCards.call(this);
  }

  /**
   * Draw the table, then the front cards over it: the table pass leaves out their see-through parts (sheen, glow) so
   * nothing is drawn twice, the depth is cleared, and the front pass draws them whole, lit the same, with the shadows
   * the table pass already cast.
   */
  _render(): void {
    const warming = this._warm.length ? null : this._warmUp();
    if (perfOn) perfRender(this._renderer, () => this._renderNow());
    else this._renderNow();
    warming?.removeFromParent();
    this._keepPrograms();
  }

  /** What `#warmUp` drew, kept so its materials (and so their shaders) are never let go. */
  readonly _warm: THREE.Object3D[] = [];
  /** The materials `#warmUp` made for itself (the others are the table's own), let go with the table. */
  readonly _warmMaterials: THREE.Material[] = [];
  _warmUp(): THREE.Object3D {
    return warmUp.call(this);
  }

  /** The shader programs compiled so far, each kept for the life of the table (`#keepPrograms`). */
  readonly _keptPrograms = new Set<THREE.WebGLProgram>();
  _keepPrograms(): void {
    return keepPrograms.call(this);
  }

  _renderNow(): void {
    return renderNow.call(this);
  }

  _finishDiscards(): void {
    return finishDiscards.call(this);
  }

  cardAt(event: PointerEvent): string | null {
    return this._hit(event);
  }
  _hit(...args: Parameters<typeof hit>): string | null {
    return hit.apply(this, args);
  }

  _notifyHover(id: string | null): void {
    return notifyHover.call(this, id);
  }

  readonly _move = (event: PointerEvent): void => move.call(this, event);
  _overPlayArea(event: PointerEvent): boolean {
    return overPlayArea.call(this, event);
  }

  readonly _down = (event: PointerEvent): void => down.call(this, event);

  readonly _up = (event: PointerEvent): void => up.call(this, event);

  readonly _abort = (event: PointerEvent): void => abort.call(this, event);

  readonly _leave = (): void => {
    this._pointer = null;
    if (!this._press) this._notifyHover(null);
  };
  readonly _loseContext = (event: Event): void => loseContext.call(this, event);
  readonly _restoreContext = (): void => {
    this._contextLost = false;
    this._requestFrame();
  };

  dispose(): void {
    this._disposed = true;
    for (const vapour of this._vapours.splice(0)) this._releaseVapour(vapour);
    for (const material of this._dimMaterials.values()) material.dispose();
    for (const spark of this._sparks) spark.sprite.material.dispose();
    for (const material of this._warmMaterials) material.dispose();
    this._sparks.length = 0;
    this._sparkMap.dispose();
    this._observer.disconnect();
    cancelAnimationFrame(this._frame);
    const canvas = this._renderer.domElement;
    canvas.removeEventListener("pointermove", this._move);
    canvas.removeEventListener("pointerdown", this._down);
    canvas.removeEventListener("pointerup", this._up);
    canvas.removeEventListener("pointercancel", this._abort);
    canvas.removeEventListener("pointerleave", this._leave);
    canvas.removeEventListener("webglcontextlost", this._loseContext);
    canvas.removeEventListener("webglcontextrestored", this._restoreContext);
    const geometries = new Set<THREE.BufferGeometry>([
      this._auraPlane,
      this._interruptPuff.geometry,
      this._face,
      this._stock,
      this._landscapeFace,
      this._landscapeStock,
    ]);
    const materials = new Set<THREE.Material>([
      this._sheenMaterial,
      this._interruptSheen.material,
      this._interruptPuff.material,
      this._actionShadow.material,
      this._stockMaterial,
      this._glow,
    ]);
    this._scene.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        geometries.add(object.geometry);
        materials.add(object.material);
        if (object.material.map instanceof THREE.CanvasTexture) object.material.map.dispose();
      }
      if (object instanceof THREE.DirectionalLight) object.shadow.dispose();
    });
    geometries.forEach((geometry) => geometry.dispose());
    this._kit.dispose();
    materials.forEach((material) => material.dispose());
    this._textures.forEach((texture) => {
      texture.dispose();
      if (typeof ImageBitmap !== "undefined" && texture.image instanceof ImageBitmap) texture.image.close();
    });
    this._renderer.dispose();
    canvas.remove();
  }
}

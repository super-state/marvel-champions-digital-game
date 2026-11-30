import * as THREE from "three";
import { CARD_BACKS } from "./inherited/art/art-source.js";
import { cardRadius } from "./inherited/art/card-shape.js";
import rooftop from "./inherited/art/tabletop/rooftop.webp?url";
import { fitBoard, fitToBox, type BoardFit, type TableBox } from "./board-fit.js";
import { loadWithRetry } from "./picture-retry.js";
import { revealAside, type ScreenBox } from "./dock-spot.js";
import { TokenKit, placeTokens } from "./tokens3d.js";
import { currentMat, MAT_CHANGED, matLook, type MatId, type MatLook } from "./mats.js";
import { tuckPath } from "./tuck-path.js";
import { perfOn, perfRender, perfTime } from "./perf.js";
import { arrangeHand, moveInHand, rememberOrder, slotAt, type HandSlots } from "./hand-order.js";
import { type CardRect, type FlightPose, type FlightRoute, flightPose, routeFlight } from "./flight-route.js";

export interface TableCard {
  readonly attachedTo?: string | null;
  /** A facedown boost card: the enemy it was dealt to. */
  readonly boostFor?: string | null;
  readonly id: string;
  readonly name: string;
  readonly art: string;
  readonly landscape: boolean;
  readonly exhausted: boolean;
  readonly markers?: readonly { name: string; count: number }[];
  readonly playable?: boolean;
  readonly resourceAbility?: boolean;
  readonly showAsFullCard?: boolean;
  readonly reverseArt: string | null;
  readonly threat: number | null;
  readonly type: string;
  /** Lying facedown under this card (Highway Robbery's stolen card): only its back shows, peeking out. */
  readonly under?: string;
  /** A player's card in play facedown as a Drone minion (Ultron's): it flies from the deck straight to its row. */
  readonly drone?: true;
}

export function isTuckedUpgrade(card: Pick<TableCard, "type" | "showAsFullCard">): boolean {
  return card.type === "upgrade" && !card.showAsFullCard;
}

export interface TableCards {
  readonly hand: readonly TableCard[];
  readonly hero: TableCard;
  readonly villain: TableCard;
  readonly enemyCards: readonly TableCard[];
  readonly inPlay: readonly TableCard[];
  /** In engine order, ending with the visible top card. */
  readonly discard: readonly TableCard[];
  readonly drawn: readonly string[];
  readonly targets: readonly string[];
  /**
   * The cards a revealed card asking for picks stands clear of, when not the cards glowing (`targets`): a spend's
   * every payer, so the card stays put while payers go dark as their symbol is paid. Defaults to `targets`.
   */
  readonly asideFor?: readonly string[];
  readonly encounterCount: number;
  readonly encounterDiscard: readonly TableCard[];
  readonly viewingEncounterDiscard: boolean;
  readonly deckCount: number;
  readonly discardOpen: boolean;
  readonly staged: TableCard | null;
  /** The staged card is an attachment waiting for its host: it hovers over the villain's side, not the hero's. */
  readonly stagedOverEnemies?: boolean;
  readonly selected: readonly string[];
  readonly defending: boolean;
  readonly menuCard: string | null;
  readonly paymentSources: readonly string[] | null;
  /**
   * Cards picked for a spend and the resource each pays (`energy`, `mental`, `physical`, `wild`): the card is tinted in
   * that resource's colour with its printed symbol on it, drawn on the card itself so a card in front covers it as it
   * covers the card (Adam, 2026-11-26).
   */
  readonly spendMarks?: Readonly<Record<string, string>> | undefined;
  /** Cards are being picked from the hand (a mulligan, the hand limit): a sunk hand rises so every card shows. */
  readonly handPick?: boolean;
  /**
   * The hand only needs reading (an either-or's "Choose one": what could pay its spend): a sunk hand rises as for a
   * pick, but nothing in it is lit, picked or played by it.
   */
  readonly handUp?: boolean;
  /** Cards lying facedown under an enemy card, each naming it in `under`. */
  readonly under?: readonly TableCard[];
}

interface Handlers {
  onPick(id: string): void;
  onHover(id: string | null): void;
  onLanded(id: string): void;
  onDismissDiscard(): void;
  onDiscardLanded?(count: number): void;
  onDraw?(): void;
}

interface Pose {
  position: THREE.Vector3;
  pitch: number;
  roll: number;
  scale: number;
}

interface Piece {
  card: TableCard;
  root: THREE.Group;
  face: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>;
  back: THREE.Mesh<THREE.ShapeGeometry, THREE.MeshBasicMaterial>;
  tokens: THREE.Group;
  markers: THREE.Group;
  rim: THREE.Mesh;
  aura: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial> | undefined;
  target: Pose;
}

/** A Drone's flight from the player's deck to the villain's row. */
const DRONE_MS = 900;

interface Flight {
  from: Pose;
  started: number;
  liftOffset: number;
  kind: "play" | "return" | "discard" | "draw" | "place" | "equip" | "flip" | "turn" | "tuck" | "stash" | "drone";
  /** Set once the landing puff for this flight has been thrown. */
  puffed?: boolean;
  /** Out of sight until it starts: a card coming onto the table in the campaign shelf's entrance (`enter`). */
  hidden?: boolean;
  /** Part of that entrance, start to landing. */
  entrance?: boolean;
  /** Its way round, over or under the cards held up in the air, worked out as it sets off (`flight-route.ts`). */
  route?: FlightRoute;
}

/** The flights that go round the cards held up in the air rather than through them. */
const ROUTED: ReadonlySet<Flight["kind"]> = new Set(["place", "play", "return", "discard"]);

interface Spark {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  born: number;
  life: number;
  size: number;
  /** A mote of vapour: it floats up and slows, instead of falling back like a spark. */
  drifts?: boolean;
}

/** A card removed from the game, dissolving where it stood (`evaporate`). */
interface Vapour {
  piece: Piece;
  start: number;
  rise: number;
  scale: number;
  dissolve: { value: number };
  /** Its own copies of materials it shared with other cards, disposed with it. */
  owned: THREE.Material[];
  motes: number;
}

const EVAPORATE_MS = 1250;
/** The campaign shelf's entrance (`enter`): how high a piece starts above its place, and the gap between pieces. */
const ENTER_DROP = 2.6;
const ENTER_GAP_MS = 190;
/** A landing ("place"): its length, and the share of it spent coming down before the settle. */
const PLACE_MS = 440;
const PLACE_CONTACT = 0.54;
const VAPOUR_COLOR = 0xbfe4ff;
const VAPOUR_MOTES = 30;

/**
 * The card's picture breaks up from its edges inward in soft noisy patches, each patch glowing pale blue just before
 * it goes, while `dissolve` runs from 0 to 1. What is gone is cut away, not faded, so the card stays opaque.
 */
function dissolving(material: THREE.MeshBasicMaterial, dissolve: { value: number }): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.dissolve = dissolve;
    shader.uniforms.vapourColor = { value: new THREE.Color(VAPOUR_COLOR) };
    shader.fragmentShader =
      `uniform float dissolve;
      uniform vec3 vapourColor;
      float vapourHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float vapourNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(vapourHash(i), vapourHash(i + vec2(1.0, 0.0)), f.x),
          mix(vapourHash(i + vec2(0.0, 1.0)), vapourHash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
` +
      shader.fragmentShader.replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        #ifdef USE_MAP
          float vapourEdge = min(min(vMapUv.x, 1.0 - vMapUv.x), min(vMapUv.y, 1.0 - vMapUv.y));
          float vapourField = (vapourNoise(vMapUv * vec2(7.0, 10.0)) * 0.6 + vapourNoise(vMapUv * vec2(21.0, 29.0)) * 0.4)
            * 0.72 + smoothstep(0.0, 0.5, vapourEdge) * 0.28;
          float vapourCut = dissolve * 1.16 - 0.08;
          if (vapourField < vapourCut) discard;
          float vapourGlow = (1.0 - smoothstep(0.0, 0.08, vapourField - vapourCut)) * step(0.001, dissolve);
          diffuseColor.rgb += vapourColor * 0.22 * sin(3.14159 * min(1.0, dissolve * 1.6));
          diffuseColor.rgb = mix(diffuseColor.rgb, vapourColor * 1.35, vapourGlow);
        #endif`,
      );
  };
  material.needsUpdate = true;
}

/** How much of a sunk hand's cards shows above the bottom edge, in card widths: all but the bottom seventh. */
const SUNK_SHOWS = 1.2;
/** Room a sunk hand's raised question needs over the hand: the turn bar, its gap and a margin. */
const QUESTION_ROOM = 64 + 12 + 8;
const FLICKER_MS = 560;
/** A card just played shining as it starts its ability (Black Cat's Forced Response). */
export const SHINE_MS = 760;
/** How the hand meets the bottom of the table (`BattleTable.setHandLayout`). */
export interface HandLayout {
  /**
   * The hand sits low, partly off the bottom edge, and the turn bar floats over the table only while it has something
   * to say. Off (a phone): the hand stands above the turn bar, which spans the bottom of the table.
   */
  readonly sunk: boolean;
}
export const INTERRUPT_MS = 440;
/** An interrupt with its stamp and line up: long enough to read which card interrupted what. */
export const INTERRUPT_READ_MS = 1150;
/** A stunned attacker straining against the stun before it is discarded. */
export const WINDUP_STRAIN_MS = 900;
/** How long a card under an enemy stays drawn out to its side when it activates, its damage landing on it. */
const DRAWN_OUT_MS = 2600;
/** Its shine waits this long, for it to come out from under first. */
const DRAW_OUT_LEAD_MS = 260;
/** A When Revealed firing: rise, flash, hold, settle. */
export const ACTIVATION_MS = 1000;
export const HIT_CONTACT_MS = 235;
export const EXHAUST_MS = 240;
export const READY_MS = 520;
/** A short freeze at the moment of contact sells the weight of a hit (the strike still ends at STRIKE_MS). */
const HIT_STOP_MS = 50;
const STRIKE_MS = 700;
/** How long a spent resource card (a Peter Parker style ability) takes to burn away. */
const SPEND_MS = 760;
const READY_TURN_START = 0.22;
const READY_TURN_END = 0.78;
const HEIGHT = 1.407;
/** The layer of cards drawn over everything else, whatever their depth (see #render). */
const FRONT_LAYER = 1;
const TAB = 0.18;
/**
 * A hovered attachment slides out to the left from under its host a little (in card widths) and turns very slightly
 * about its bottom-left corner, its top tipping left (Adam, 2026-11-22: move less, pivot from the bottom-left corner).
 */
const ATTACHMENT_FAN = 0.07;
const ATTACHMENT_TURN = 0.07;
/** How long a threat chip taken off a card takes to sizzle out. */
const SIZZLE_MS = 620;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** Scratch vectors for a boost card's path under its enemy. */
const TUCK_LANDING = new THREE.Vector3();
/** Scratch angle for a tucked card turning with its hovered host. */
const TUCK_EULER = new THREE.Euler();
/** Each card tucked under another sits a little higher than the one above it, so the stack steps up (card widths). */
const STAGGER = 0.035;

/**
 * Where a tucked attachment's centre sits in its host's own frame (card widths), `fan` of the way out: slid left and
 * turned about its own bottom-left corner, which stays put but for the slide.
 */
function attachmentFanOffset(x: number, y: number, fan: number): [number, number] {
  const turn = ATTACHMENT_TURN * fan;
  const cornerX = x - 0.5 - ATTACHMENT_FAN * fan;
  const cornerY = y - HEIGHT / 2;
  // The centre is half a card right of and half a card up from the corner; turning carries it round.
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  return [cornerX + 0.5 * cos - (HEIGHT / 2) * sin, cornerY + 0.5 * sin + (HEIGHT / 2) * cos];
}

/** Where the first encounter card dealt and waiting to be revealed lies, across the screen (the rest fan right). */
/** An upright card standing among the schemes, as a share of a scheme's short side. */
const UPRIGHT_AMONG_SCHEMES = 0.8;
const WAITING_X = 0.67;

/** An encounter card dealt and waiting to be revealed, lying facedown in the villain's row. */
function waitingCardWidth(w: number, h: number) {
  return Math.min(h * 0.125, w * 0.105);
}

/** A facedown boost card beside its enemy: smaller than the enemy, never bigger than a waiting encounter card. */
function boostCardWidth(hostWidth: number, w: number, h: number) {
  return Math.min(hostWidth * 0.62, waitingCardWidth(w, h));
}

// Draw the halo in card space so it follows the hand fan and its rounded corners.
function resourceAura(geometry: THREE.PlaneGeometry) {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { spent: { value: -1 }, map: { value: null as THREE.Texture | null } },
    vertexShader: `varying vec2 card;
      void main() {
        card = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    // Once spent, the aura also draws the card itself and burns it away from the bottom up, with an ember edge.
    fragmentShader: `varying vec2 card;
      uniform float spent;
      uniform sampler2D map;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1)), f.x), f.y);
      }
      vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
      void main() {
        vec2 edge = abs(card) - vec2(.46, .6635);
        float distanceToCard = length(max(edge, 0.)) + min(max(edge.x, edge.y), 0.) - .04;
        float halo = exp(-max(0., distanceToCard) * 44.);
        vec4 glow = vec4(1., .74, .25, .85 * halo);
        if (spent < 0.) {
          gl_FragColor = glow;
          return;
        }
        float n = .62 * noise(card * 9.) + .38 * noise(card * 27.);
        // 0 at the bottom edge, 1 at the top, roughened by the noise so the front is ragged.
        float key = .62 * (card.y / ${HEIGHT.toFixed(4)} + .5) + .38 * n;
        float front = spent * 1.22 - .08;
        float alive = smoothstep(front, front + .015, key);
        float ember = smoothstep(front + .085, front + .015, key) * alive;
        float inside = 1. - smoothstep(-.004, .004, distanceToCard);
        vec2 uv = vec2(card.x + .5, card.y / ${HEIGHT.toFixed(4)} + .5);
        vec3 face = toSRGB(texture2D(map, uv).rgb);
        // Warm the print as the heat climbs, then let the edge glow white-hot to orange.
        face = mix(face, face * vec3(1.15, .95, .75), clamp(spent * 1.4, 0., 1.));
        vec3 emberColor = mix(vec3(1., .42, .08), vec3(1., .95, .7), ember * ember);
        vec3 color = mix(face, emberColor, ember);
        float cardAlpha = inside * alive;
        float haloAlpha = glow.a * alive * (1. - spent);
        float alpha = max(cardAlpha, haloAlpha);
        gl_FragColor = vec4(mix(glow.rgb, color, cardAlpha), alpha);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.z = 0.008;
  return mesh;
}

function contactShadow() {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 256;
  const ctx = canvas.getContext("2d")!;
  ctx.shadowColor = "#000";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = -3;
  ctx.shadowOffsetY = 2;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  ctx.roundRect(10, 10, 172, 236, 9);
  ctx.fill();
  const texture = new THREE.CanvasTexture(canvas);
  return new THREE.Mesh(
    new THREE.PlaneGeometry(1.12, HEIGHT * 1.085),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, opacity: 0.72, depthWrite: false }),
  );
}
function sparkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "#fff");
  glow.addColorStop(0.25, "#ffffffcc");
  glow.addColorStop(1, "#fff0");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

const corners = [
  [-0.5, -HEIGHT / 2],
  [0.5, -HEIGHT / 2],
  [-0.5, HEIGHT / 2],
  [0.5, HEIGHT / 2],
] as const;

function roundedRect(width: number, height: number, radius: number): THREE.Shape {
  const x = width / 2,
    y = height / 2;
  const shape = new THREE.Shape();
  shape.moveTo(-x + radius, -y);
  shape.lineTo(x - radius, -y);
  shape.quadraticCurveTo(x, -y, x, -y + radius);
  shape.lineTo(x, y - radius);
  shape.quadraticCurveTo(x, y, x - radius, y);
  shape.lineTo(-x + radius, y);
  shape.quadraticCurveTo(-x, y, -x, y - radius);
  shape.lineTo(-x, -y + radius);
  shape.quadraticCurveTo(-x, -y, -x + radius, -y);
  return shape;
}

function faceGeometry(shape: THREE.Shape, width: number, height: number): THREE.ShapeGeometry {
  const geometry = new THREE.ShapeGeometry(shape, 8);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position!.count; i++) {
    uv!.setXY(i, position!.getX(i) / width + 0.5, position!.getY(i) / height + 0.5);
  }
  return geometry;
}

/** A villain mat's own pattern, faint, drawn in fractions of the cloth so any shape of mat gets the same look. */
function matPattern(ctx: CanvasRenderingContext2D, look: MatLook, width: number, height: number) {
  if (look.pattern === "none") return;
  let seed = look.id.length * 977 + 13;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const unit = Math.min(width, height);
  ctx.save();
  ctx.strokeStyle = look.ink;
  ctx.fillStyle = look.ink;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (look.pattern === "cracks") {
    // Rhino: cracked concrete, the cracks running down from the villain's edge and thinning out.
    ctx.lineWidth = unit * 0.004;
    for (let i = 0; i < 16; i++) {
      let x = rand() * width;
      let y = rand() * height * 0.35;
      let angle = Math.PI / 2 + (rand() - 0.5) * 1.4;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const steps = 8 + Math.floor(rand() * 10);
      for (let step = 0; step < steps; step++) {
        angle += (rand() - 0.5) * 0.9;
        x += Math.cos(angle) * unit * 0.035;
        y += Math.sin(angle) * unit * 0.035;
        ctx.lineTo(x, y);
        if (rand() < 0.2) {
          ctx.moveTo(x, y);
          ctx.lineTo(x + Math.cos(angle + 1) * unit * 0.04, y + Math.sin(angle + 1) * unit * 0.04);
          ctx.moveTo(x, y);
        }
      }
      ctx.stroke();
    }
  } else if (look.pattern === "waves") {
    // Klaw: sound rippling out from the villain's edge.
    for (let i = 1; i < 16; i++) {
      ctx.lineWidth = unit * (i % 3 === 0 ? 0.006 : 0.0025);
      ctx.setLineDash(i % 2 ? [] : [unit * 0.02, unit * 0.012]);
      ctx.beginPath();
      ctx.ellipse(width / 2, -height * 0.08, unit * 0.075 * i * 1.6, unit * 0.075 * i, 0, 0, Math.PI);
      ctx.stroke();
    }
    ctx.setLineDash([]);
  } else {
    // Ultron: circuit traces, thicker towards the villain's edge, each ending in a pad.
    const grid = unit * 0.045;
    ctx.lineWidth = unit * 0.003;
    for (let i = 0; i < 60; i++) {
      let x = Math.round((rand() * width) / grid) * grid;
      let y = Math.round((rand() * rand() * height * 0.8) / grid) * grid;
      ctx.beginPath();
      ctx.arc(x, y, grid * 0.18, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let leg = 0; leg < 3; leg++) {
        const run = grid * (1 + Math.floor(rand() * 4));
        if (rand() < 0.5) x += rand() < 0.5 ? run : -run;
        else y += run;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, grid * 0.14, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * The mat's print, drawn at the mat's own proportions (`reshape`, whenever the table settles on a new shape): the
 * rooftop art fills it, cropped rather than stretched, and the stitched border always runs round its edge (Adam,
 * 2026-11-23: the mat "would stretch and fit, keeping its image ... not skewed").
 *
 * It is the mat chosen on this device (`mats.ts`): today's night city, or a villain's mat once it is earned, and it is
 * drawn again when the choice changes (until `stop`). `mark` gets the drawn mat's id as `data-mat`, for checks.
 */
export function matPrint(
  redraw: () => void,
  mark?: HTMLElement,
): { texture: THREE.CanvasTexture; reshape: (aspect: number) => void; stop: () => void } {
  const canvas = document.createElement("canvas");
  canvas.width = 1536;
  canvas.height = 976;
  const ctx = canvas.getContext("2d")!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  let loaded: HTMLImageElement | undefined;
  let drawn: MatId | null = null;
  function paint(art: HTMLImageElement | undefined = loaded) {
    const { width, height } = canvas;
    const look = matLook(currentMat());
    drawn = look.id;
    ctx.fillStyle = look.base;
    ctx.fillRect(0, 0, width, height);
    if (art) {
      ctx.save();
      ctx.globalAlpha = look.art;
      const scale = Math.max(width / art.width, height / art.height);
      ctx.drawImage(
        art,
        (width - art.width * scale) / 2,
        (height - art.height * scale) / 2,
        art.width * scale,
        art.height * scale,
      );
      ctx.restore();
      if (look.dye) {
        // The picture dyed the villain's colour.
        ctx.save();
        ctx.globalCompositeOperation = "color";
        ctx.globalAlpha = look.dyeStrength;
        ctx.fillStyle = look.dye;
        ctx.fillRect(0, 0, width, height);
        ctx.restore();
      }
    }
    matPattern(ctx, look, width, height);
    const wash = ctx.createLinearGradient(0, 0, 0, height);
    wash.addColorStop(0, look.wash[0]);
    wash.addColorStop(0.58, look.wash[1]);
    wash.addColorStop(1, look.wash[2]);
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, width, height);
    ctx.lineWidth = 1;
    ctx.strokeStyle = look.weave;
    ctx.beginPath();
    for (let y = 0; y < height; y += 4) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
    ctx.lineWidth = 4;
    ctx.strokeStyle = "rgba(6, 13, 23, .9)";
    ctx.beginPath();
    ctx.roundRect(11, 11, width - 22, height - 22, 17);
    ctx.stroke();
    ctx.lineWidth = 1.8;
    ctx.strokeStyle = look.stitch;
    ctx.setLineDash([3, 5]);
    ctx.stroke();
    ctx.setLineDash([]);
    texture.needsUpdate = true;
    if (mark) mark.dataset.mat = look.id;
    redraw();
  }
  paint();
  const img = new Image();
  img.onload = () => {
    loaded = img;
    paint(img);
  };
  img.src = rooftop;
  const reshape = (aspect: number) => {
    // About two megapixels whatever the shape; repainted only for a real change of shape.
    const width = Math.round(Math.sqrt(1536 * 976 * Math.min(4, Math.max(0.5, aspect))));
    const height = Math.round(width / Math.min(4, Math.max(0.5, aspect)));
    if (Math.abs(width - canvas.width) < 24 && Math.abs(height - canvas.height) < 24) return;
    canvas.width = width;
    canvas.height = height;
    // A canvas of a new size needs a new texture upload of that size.
    texture.dispose();
    paint();
  };
  const changed = () => {
    if (currentMat() !== drawn) paint();
  };
  addEventListener(MAT_CHANGED, changed);
  return { texture, reshape, stop: () => removeEventListener(MAT_CHANGED, changed) };
}

/** The scene presents engine state. Only the UI can decide what picking a particular card does. */
/** What a threat chip counts for: 5 for the big five-chip, else 1 (`TokenKit.threatChip`). */
function chipValue(chip: THREE.Object3D): number {
  return chip.userData.value === 5 ? 5 : 1;
}

/**
 * Where the `i`th chip of its kind lies on a scheme, in the card's own units (a scheme lies landscape, 1.4 wide): the
 * fives in a row across the lower right, the ones in a row beneath them; a fourth five stacks on the first.
 */
function chipSpot(value: 1 | 5, i: number): { x: number; y: number; z: number } {
  if (value === 5) return { x: 0.46 - (i % 3) * 0.4, y: -0.1, z: 0.03 + Math.floor(i / 3) * 0.07 };
  return { x: 0.52 - i * 0.25, y: -0.35, z: 0.03 };
}

/** The community Champions icon font (`src/fonts/champions-icons.css`): the game's printed symbols as letters. */
const SYMBOL_FONT = "Champions Icons";
/** Each resource's letter in that font (as `view/removal-cost-icons.ts` has them). */
export const SPEND_GLYPH: Readonly<Record<string, string>> = { energy: "e", mental: "m", physical: "p", wild: "w" };
/** A card picked for a spend, washed in its resource's colour (the face's colour multiplies its picture). */
const SPEND_TINT: Readonly<Record<string, number>> = {
  energy: 0xffd25a,
  mental: 0x6fa8ff,
  physical: 0xff7a6e,
  wild: 0x6fe0a8,
};
const SPEND_SYMBOL_COLOR: Readonly<Record<string, string>> = {
  energy: "#ffc935",
  mental: "#4a93ff",
  physical: "#ef4a3c",
  wild: "#34d08b",
};

/** A resource's printed symbol, white with a glow of its colour, on a clear square. */
function paintSpendSymbol(canvas: HTMLCanvasElement, type: string): void {
  const ctx = canvas.getContext("2d")!;
  const size = canvas.width;
  ctx.clearRect(0, 0, size, size);
  ctx.font = `${Math.round(size * 0.72)}px "${SYMBOL_FONT}"`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const glyph = SPEND_GLYPH[type] ?? "";
  // White with a glow of its colour, and no dark outline (Adam, 2026-11-26).
  ctx.shadowColor = SPEND_SYMBOL_COLOR[type] ?? "#ffffff";
  ctx.shadowBlur = size * 0.09;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(glyph, size / 2, size / 2);
  ctx.shadowBlur = size * 0.03;
  ctx.fillText(glyph, size / 2, size / 2);
}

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
    const piece = this._pieces.get(id);
    if (!piece) return;
    this._scene.remove(piece.root);
    for (const token of piece.tokens.children) this._drops.delete(token as THREE.Group);
    if (this._ownsBack(piece)) piece.back.material.dispose();
    piece.aura?.material.dispose();
    piece.face.material.dispose();
    this._pieces.delete(id);
    this._flights.delete(id);
  }

  setCards(state: TableCards): void {
    // The hand is shown in the player's own order, if they have dragged it into one.
    state = { ...state, hand: arrangeHand(state.hand, this._handOrder) };
    this._handOrder = rememberOrder(
      this._handOrder,
      state.hand.map((card) => card.id),
    );
    const previous = this._state?.staged?.id;
    if (this._state?.discardOpen !== state.discardOpen) this._hovered = null;
    const previousHand = this._state?.hand;
    const newDraw = this._state?.drawn !== state.drawn;
    if (this._power !== state.staged?.id) {
      this._power = null;
      this._powerHost = null;
      this._powerWaiting = false;
      this._actionShadow.removeFromParent();
    }
    if (state.menuCard || this._state?.menuCard) this._hovered = state.menuCard;
    this._state = state;
    const cards = [
      state.hero,
      state.villain,
      ...state.enemyCards,
      ...state.inPlay,
      ...state.hand,
      ...state.discard,
      ...state.encounterDiscard,
      ...(state.under ?? []),
    ];
    for (const card of this._encounters.values()) if (!cards.some((c) => c.id === card.id)) cards.push(card);
    for (const card of this._deckReveal) if (!cards.some((c) => c.id === card.id)) cards.push(card);
    for (const { card } of this._stashing.values()) if (!cards.some((c) => c.id === card.id)) cards.push(card);
    if (state.staged) cards.push(state.staged);
    const live = new Set(cards.map((card) => card.id));
    for (const id of [...this._pieces.keys()]) if (!live.has(id)) this._dropPiece(id);
    const fresh = new Set<string>();
    const turnStart = performance.now();
    let readyIndex = 0;
    for (const card of cards) {
      let piece = this._pieces.get(card.id);
      if (!piece) {
        const root = new THREE.Group();
        root.name = card.name;
        const surface = card.landscape ? this._landscapeFace : this._face;
        const stock = new THREE.Mesh(card.landscape ? this._landscapeStock : this._stock, this._stockMaterial);
        stock.castShadow = true;
        const face = new THREE.Mesh(surface, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
        face.position.z = 0.019;
        const rim = new THREE.Mesh(surface, this._glow);
        rim.scale.set(1.042, 1.03, 1);
        rim.position.z = 0.009;
        const back = new THREE.Mesh(
          this._face,
          card.reverseArt || card.type === "villain"
            ? new THREE.MeshBasicMaterial({
                map: this._texture(card.reverseArt ?? CARD_BACKS.encounter.url),
                toneMapped: false,
              })
            : this._encounters.has(card.id)
              ? this._encounterBack.material
              : this._deckBack.material,
        );
        if (card.landscape) back.rotation.z = Math.PI / 2;
        back.rotation.y = Math.PI;
        back.position.z = -0.001;
        const tokens = new THREE.Group();
        const markers = new THREE.Group();
        root.add(stock, rim, face, back, tokens, markers);
        const aura = card.resourceAbility ? resourceAura(this._auraPlane) : undefined;
        if (aura) root.add(aura);
        if (card.id === state.hero.id) {
          this._heroShadow.position.z = -0.003;
          root.add(this._heroShadow);
        }
        if (card.id === state.villain.id) {
          this._villainShadow.position.z = -0.003;
          root.add(this._villainShadow);
        }
        this._scene.add(root);
        piece = {
          card,
          root,
          face,
          back,
          tokens,
          markers,
          rim,
          aura,
          target: { position: new THREE.Vector3(), pitch: 0, roll: 0, scale: 1 },
        };
        this._pieces.set(card.id, piece);
        fresh.add(card.id);
      }
      if (!fresh.has(card.id) && card.reverseArt && card.art !== piece.card.art) {
        // A card made without a back of its own shares the deck's or the encounter deck's (Klaw's main scheme, which
        // turns over when it advances): it gets its own before the new face is painted on, or the deck wears it.
        if (piece.back.material === this._deckBack.material || piece.back.material === this._encounterBack.material)
          piece.back.material = new THREE.MeshBasicMaterial({ toneMapped: false });
        piece.back.material.map = this._texture(card.art);
        this._startFlight(card.id, "flip");
      } else if (fresh.has(card.id) || card.art !== piece.card.art) {
        piece.face.material.map = this._texture(card.art);
        piece.face.material.needsUpdate = true;
      }
      if (
        !fresh.has(card.id) &&
        piece.card.exhausted !== card.exhausted &&
        this._flights.get(card.id)?.kind !== "flip"
      ) {
        // Give simultaneously readying cards separate heights if their corners cross in the air.
        const liftOffset = card.exhausted ? 0 : readyIndex++ * 0.07;
        this._startFlight(card.id, "turn", turnStart, liftOffset);
      }
      piece.card = card;
      const tucked =
        (!!card.attachedTo && state.enemyCards.some((c) => c.id === card.id)) ||
        (isTuckedUpgrade(card) && state.inPlay.some((item) => item.id === card.id));
      const onBoard =
        card.id === state.hero.id ||
        card.id === state.villain.id ||
        state.inPlay.some((item) => item.id === card.id) ||
        state.enemyCards.some((item) => item.id === card.id);
      this._setMarkers(piece, onBoard ? (card.markers ?? []) : [], tucked);
      if (card.threat !== null) this.setThreat(card.id, card.threat);
      piece.rim.visible =
        state.selected.includes(card.id) || state.targets.includes(card.id) || this._deckPicks.has(card.id);
    }
    this._lightCards(state);
    if (previous !== state.staged?.id) {
      const permanent = state.inPlay.find((card) => card.id === previous);
      if (previous) this._flights.delete(previous);
      if (state.staged) {
        this._startFlight(state.staged.id, "play");
      } else if (previous && state.hand.some((card) => card.id === previous)) {
        this._startFlight(previous, "return");
      } else if (previous && state.enemyCards.some((card) => card.id === previous && !!card.attachedTo)) {
        this._startFlight(previous, "equip");
      } else if (permanent) {
        this._startFlight(permanent.id, isTuckedUpgrade(permanent) ? "equip" : "place");
      } else if (previous && state.discard.some((card) => card.id === previous)) {
        this._startFlight(previous, "discard");
      }
    }
    for (const card of [...state.enemyCards, ...state.inPlay]) {
      if (!card.attachedTo || !previousHand?.some((held) => held.id === card.id)) continue;
      const tucked = isTuckedUpgrade(card) || state.enemyCards.some((enemy) => enemy.id === card.id);
      this._startFlight(card.id, tucked ? "equip" : "place");
    }
    this._layout();
    for (const id of fresh) {
      this._apply(this._pieces.get(id)!, 1);
      if (this._underIds.has(id)) this._pieces.get(id)!.root.rotation.y = Math.PI;
    }
    if (newDraw) {
      const start = performance.now();
      state.drawn
        .filter((id) => state.hand.some((card) => card.id === id) && !previousHand?.some((card) => card.id === id))
        .forEach((id, index) => {
          const root = this._pieces.get(id)!.root;
          root.position.copy(this._deckSlot.position);
          root.position.y += this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
          root.scale.copy(this._deckSlot.scale);
          root.rotation.set(-Math.PI / 2, Math.PI, 0);
          this._startFlight(id, "draw", start + 120 + index * 180);
        });
    }
    this._requestFrame();
  }

  showDraw(hand: readonly TableCard[], drawn: string[], deckCount: number, discard?: readonly TableCard[]): void {
    if (this._state)
      this.setCards({ ...this._state, hand, drawn, deckCount, discard: discard ?? this._state.discard, selected: [] });
  }

  _startFlight(id: string, kind: Flight["kind"], started = performance.now(), liftOffset = 0): void {
    const { position, rotation, scale } = this._pieces.get(id)!.root;
    if (kind !== "draw" && kind !== "drone") rotation.y = 0;
    this._flights.set(id, {
      kind,
      started,
      liftOffset,
      from: { position: position.clone(), scale: scale.x, pitch: rotation.x, roll: rotation.z },
    });
  }

  _viewedPile(state: TableCards) {
    return state.viewingEncounterDiscard ? state.encounterDiscard : state.discard;
  }

  /** Paying: true for a card that isn't paying, so it and its tokens sit back in the dim with the table. */
  _dimFor(id: string): boolean {
    return !!this._state?.paymentSources && !this._state.paymentSources.includes(id);
  }

  readonly _dimMaterials = new Map<THREE.Material, THREE.Material>();
  /** Swap a card's tokens to darkened copies of their materials (shared with every other token), or back. */
  _shadeTokens(piece: Piece, dim: boolean): void {
    for (const group of [piece.tokens, piece.markers])
      group.traverse((node) => {
        const mesh = node as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        const lit: THREE.Material = mesh.userData.lit ?? mesh.material;
        if (!dim) {
          mesh.material = lit;
          delete mesh.userData.lit;
          return;
        }
        let dark = this._dimMaterials.get(lit);
        if (!dark) {
          dark = lit.clone();
          (dark as THREE.MeshBasicMaterial).color?.multiplyScalar(0.36);
          this._dimMaterials.set(lit, dark);
        }
        mesh.userData.lit = lit;
        mesh.material = dark;
      });
  }

  /** The printed resource symbols drawn on cards picked for a spend (`TableCards.spendMarks`), one texture a type. */
  readonly _spendSymbolTextures = new Map<string, THREE.CanvasTexture>();
  readonly _spendSymbolPlane = new THREE.PlaneGeometry(0.62, 0.62);
  _spendSymbolTexture(type: string): THREE.CanvasTexture {
    let texture = this._spendSymbolTextures.get(type);
    if (!texture) {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 256;
      const made = new THREE.CanvasTexture(canvas);
      made.colorSpace = THREE.SRGBColorSpace;
      this._spendSymbolTextures.set(type, made);
      texture = made;
      paintSpendSymbol(canvas, type);
      // The icon font may still be loading: paint again once it has.
      void document.fonts?.load(`200px "${SYMBOL_FONT}"`).then(() => {
        paintSpendSymbol(canvas, type);
        made.needsUpdate = true;
        this._requestFrame();
      });
    }
    return texture;
  }

  _lightCards(state: TableCards): void {
    this._cloth.color.setHex(state.paymentSources ? 0x3d444e : 0xffffff);
    this._deckBack.material.color.setHex(state.paymentSources ? 0x51545b : 0xffffff);
    this._encounterBack.material.color.setHex(state.paymentSources ? 0x51545b : 0xffffff);
    this._stockMaterial.color.setHex(state.paymentSources ? 0x3f3e39 : 0xb7b2a2);
    for (const [id, piece] of this._pieces) {
      const color =
        state.paymentSources && !state.paymentSources.includes(id)
          ? id === state.staged?.id
            ? 0xa5a5a5
            : 0x51545b
          : state.discardOpen && !this._viewedPile(state).some((card) => card.id === id)
            ? 0x848993
            : 0xffffff;
      const mark = state.spendMarks?.[id];
      piece.face.material.color.setHex(mark ? (SPEND_TINT[mark] ?? color) : color);
      this._shadeTokens(piece, !!state.paymentSources && !state.paymentSources.includes(id));
      let symbol = piece.root.getObjectByName("spend-symbol") as
        | THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
        | undefined;
      if (mark && SPEND_GLYPH[mark]) {
        if (!symbol) {
          symbol = new THREE.Mesh(
            this._spendSymbolPlane,
            new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false }),
          );
          symbol.name = "spend-symbol";
          symbol.position.z = 0.0205;
          piece.root.add(symbol);
        }
        const texture = this._spendSymbolTexture(mark);
        if (symbol.material.map !== texture) {
          symbol.material.map = texture;
          symbol.material.needsUpdate = true;
        }
      } else if (symbol) {
        symbol.removeFromParent();
        symbol.material.dispose();
      }
    }
  }

  animateDiscards(cards: readonly string[], done: () => void): void {
    const visible = cards.filter((id) => this._pieces.has(id));
    const spent = new Set(this._state?.selected.filter((id) => this._pieces.get(id)?.aura));
    if ((!visible.length && !spent.size) || this._contextLost || this._disposed) {
      done();
      return;
    }
    if (this._state) {
      this._state = { ...this._state, paymentSources: null, spendMarks: undefined };
      this._lightCards(this._state);
    }
    const started = performance.now();
    this._discardDeal = { ids: visible, spent, started, landed: 0, done };
    visible.forEach((id, index) => {
      const piece = this._pieces.get(id)!;
      piece.rim.visible = false;
      this._startFlight(id, "discard", started + index * 155);
    });
    this._layout();
    this._requestFrame();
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
    const s = this._state;
    if (!s || s.staged?.id === card.id) return;
    this._pinnedEvent = null;
    this.setCards({
      ...s,
      staged: card,
      hand: s.hand.filter((c) => c.id !== card.id),
      discard: s.discard.filter((c) => c.id !== card.id),
      selected: [],
      paymentSources: null,
    });
  }

  discardEvent(card: TableCard): void {
    const s = this._state;
    if (!s) return;
    if (this._pinnedEvent?.id === card.id) this._pinnedEvent = null;
    this.setCards({
      ...s,
      staged: null,
      hand: s.hand.filter((c) => c.id !== card.id),
      discard: [...s.discard.filter((c) => c.id !== card.id), card],
    });
  }

  setModifier(card: TableCard, name: string, count: number): void {
    const s = this._state;
    if (!s) return;
    // A newly played ally must land before its continuous bonuses can land on it.
    if (s.staged?.id === card.id && card.type === "ally")
      this.setCards({
        ...s,
        staged: null,
        inPlay: [...s.inPlay.filter((c) => c.id !== card.id), { ...card, markers: [] }],
      });
    const piece = this._pieces.get(card.id);
    if (!piece) return;
    const markers = (piece.card.markers ?? []).filter((m) => m.name !== name);
    if (count) markers.push({ name, count });
    this._updateMarkers(piece, markers);
    // The change comes with a form change still to play (Heroic Intuition's +1 THW as Peter becomes Spider-Man): hidden
    // until the card has turned over and landed, so it never sits on the old side (Adam, 2026-11-23). The flip shows
    // it again when it ends.
    const flipping = this._flights.get(card.id)?.kind === "flip";
    if (flipping || (card.reverseArt && card.art !== piece.card.art)) piece.markers.visible = false;
  }

  _updateMarkers(piece: Piece, markers: NonNullable<TableCard["markers"]>): void {
    const s = this._state;
    if (!s) return;
    const updated = { ...piece.card, markers };
    const replace = (c: TableCard) => (c.id === updated.id ? updated : c);
    piece.card = updated;
    this._state = {
      ...s,
      hero: replace(s.hero),
      villain: replace(s.villain),
      inPlay: s.inPlay.map(replace),
      enemyCards: s.enemyCards.map(replace),
      staged: s.staged && replace(s.staged),
    };
    this._setMarkers(
      piece,
      markers,
      (!!updated.attachedTo && s.enemyCards.some((card) => card.id === updated.id)) ||
        (isTuckedUpgrade(updated) && s.inPlay.some((card) => card.id === updated.id)),
    );
    this._requestFrame();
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

  /** Places the smoke, which rides on the card's root, where it lay before it rose `lift` off the table. */
  _puffOnTable(root: THREE.Object3D, lift: number): void {
    const at = this._puffAt.set(0, 0, 0.035);
    if (lift && root.parent) {
      root.updateMatrixWorld();
      root.localToWorld(at);
      // The rise in the world, as the card's parent turns and scales it.
      const up = root.parent.localToWorld(this._puffRise.copy(root.position));
      const down = root.parent.localToWorld(this._puffDrop.copy(root.position).setY(root.position.y - lift));
      at.add(down.sub(up));
      root.worldToLocal(at);
    }
    this._interruptPuff.position.copy(at);
  }
  readonly _puffAt = new THREE.Vector3();
  readonly _puffRise = new THREE.Vector3();
  readonly _puffDrop = new THREE.Vector3();

  pulseInterrupt(id: string): void {
    const piece = this._pieces.get(id);
    if (!piece) return;
    if (this._interrupt) this._interrupt.piece.root.position.y -= this._interrupt.lift;
    // A card under an enemy (Armored Rhino Suit taking Rhino's damage) can't rise or smoke: it came up through the
    // villain. It slides out to the side clear of him, shines there and stays out while what it does lands (the damage
    // goes onto it), then slides back under (Adam, 2026-11-23: "we don't want things to pop up through them").
    const underEnemy = this._tucked.has(id) && !!this._state?.enemyCards.some((card) => card.id === id);
    if (underEnemy) {
      this._drawnOut.set(id, performance.now() + DRAWN_OUT_MS);
      this._interruptSheen.geometry = piece.face.geometry;
      this._interruptSheen.position.z = 0.028;
      piece.root.add(this._interruptSheen);
      this._interruptPuff.removeFromParent();
      this._interrupt = { piece, start: performance.now() + DRAW_OUT_LEAD_MS, lift: 0, aside: true };
      this._requestFrame();
      return;
    }
    this._interruptSheen.geometry = piece.face.geometry;
    this._interruptSheen.position.z = 0.028;
    piece.root.add(this._interruptSheen);
    // Smoke rises off a card lying on the table. A card held up in the air (a revealed encounter card being read or
    // standing aside, a card being played or still in hand) only shines and grows a little (Adam, 2026-11-22).
    if (!this._reduced.matches && !this._heldUp(id)) {
      this._interruptPuff.position.z = 0.035;
      this._interruptPuff.material.uniforms.progress!.value = 0;
      piece.root.add(this._interruptPuff);
    } else {
      this._interruptPuff.removeFromParent();
    }
    this._interrupt = { piece, start: performance.now(), lift: 0 };
    this._requestFrame();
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

  /**
   * An enemy activating to scheme: it lifts off the mat, the light sweeps across it and it flashes, then settles, the
   * same moment whatever threat it places (Adam, 2026-11-24: a minion scheming for 0 looked as if it had been missed).
   * No smoke: nothing fires off it, it is just its turn.
   */
  activateEnemy(id: string): void {
    const piece = this._pieces.get(id);
    if (!piece || this._tucked.has(id)) return;
    this.pulseInterrupt(id);
    if (this._interrupt?.piece !== piece) return;
    this._interruptPuff.removeFromParent();
    this._interrupt.activation = { flashed: false, rises: 0.35 };
  }

  /**
   * A card just played that starts an ability as it lands (Black Cat's Forced Response): a light sweeps across it as it
   * stretches a touch and settles, with a small glint. Not the smoke and rise of an ability on a card already in play.
   */
  shinePlayed(id: string): void {
    const piece = this._pieces.get(id);
    if (!piece) return;
    this.pulseInterrupt(id);
    if (this._interrupt?.piece !== piece) return;
    this._interruptPuff.removeFromParent();
    this._interrupt.shine = { flashed: false, stretch: 1 };
  }

  /**
   * The staged card `id` goes down in its place on the table now, before the move ends, so an ability it starts on
   * entering play fires once it is down. False when it isn't a card that stands on the hero's side.
   */
  landStaged(id: string): boolean {
    const s = this._state;
    const card = s?.staged;
    if (!s || card?.id !== id || s.stagedOverEnemies || !["ally", "support", "upgrade"].includes(card.type))
      return false;
    this.setCards({ ...s, staged: null, inPlay: [...s.inPlay.filter((c) => c.id !== id), card] });
    return true;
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
    const piece = this._pieces.get(id);
    if (!piece) return;
    this._deflection?.token.removeFromParent();
    const token = this._kit.build("damage", amount);
    piece.root.add(token, this._sheen);
    this._sheen.position.z = 0.025;
    this._deflection = { token, start: performance.now() };
    this._requestFrame();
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

  /** A played event waits for its target to be picked, on the mat clear of every card, nothing under it. */
  /**
   * The event that just cancelled a revealed card (Enhanced Spider-Sense) waits exactly where it stands, beside where
   * that card was, until it goes to the discard pile: sent back to the spot it was paid for in, it flew left across
   * the table and then right again to the pile (Adam, 2026-11-24).
   */
  holdEventHere(id: string): void {
    const piece = this._pieces.get(id);
    if (!piece) return;
    piece.root.updateMatrixWorld();
    this._pinnedEvent = {
      id,
      pose: {
        position: piece.root.position.clone(),
        pitch: piece.root.rotation.x,
        roll: piece.root.rotation.z,
        scale: piece.root.scale.x,
      },
    };
    this.holdEvent(id);
  }
  _pinnedEvent: { id: string; pose: Pose } | null = null;

  holdEvent(id: string): void {
    if (!this._pieces.has(id)) return;
    this._power = id;
    this._powerHost = null;
    this._powerWaiting = true;
    this._actionShadow.removeFromParent();
    this._layout();
    this._requestFrame();
  }

  /** A played event goes over to the card it acts on (a scheme it shields) instead of onto the hero. */
  channelEventTo(id: string, host: string): void {
    if (!this._pieces.has(id) || !this._pieces.has(host) || host === this._state?.hero.id) return this.channelEvent(id);
    this._power = id;
    this._powerHost = host;
    this._powerWaiting = false;
    this._actionShadow.removeFromParent();
    this._layout();
    this._startFlight(id, "place");
    this._requestFrame();
  }

  channelEvent(id: string): void {
    if (!this._pieces.has(id)) return;
    this._power = id;
    this._powerHost = null;
    this._powerWaiting = false;
    const hero = this._state && this._pieces.get(this._state.hero.id);
    if (hero) {
      // Project the shadow onto the receiving face, with a small offset beyond the action card's edge.
      this._actionShadow.position.set(-0.04, -0.06, 0.023);
      this._actionShadow.scale.setScalar(1);
      this._actionShadow.rotation.z = 0.035;
      hero.root.add(this._actionShadow);
    }
    this._layout();
    this._startFlight(id, "place");
    this._requestFrame();
  }

  dealEncounter(id: string, boostFor: string | null = null): void {
    if (!this._state || this._encounters.has(id)) return;
    this._encounters.set(id, {
      id,
      boostFor,
      name: boostFor ? "Boost card" : "Encounter card",
      art: CARD_BACKS.encounter.url,
      type: "facedown",
      landscape: false,
      exhausted: false,
      reverseArt: null,
      threat: null,
    });
    this.setCards(this._state);
    const root = this._pieces.get(id)!.root;
    root.position.copy(this._encounterSlot.position);
    root.position.y += 0.15;
    root.scale.copy(this._encounterSlot.scale);
    root.rotation.copy(this._encounterSlot.rotation);
    this._startFlight(id, boostFor ? "tuck" : "place");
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

  /**
   * Turn `cards` up off the top of the deck (or the encounter deck: Masterplan's discards), one after another, into a
   * row in the middle of the table.
   */
  revealFromDeck(cards: readonly TableCard[], from: "deck" | "encounterDeck" = "deck"): void {
    if (!this._state || !cards.length) return;
    this._deckReveal = [...cards];
    this._deckPicks.clear();
    this.setCards(this._state);
    const start = performance.now();
    const slot = from === "deck" ? this._deckSlot : this._encounterSlot;
    const lift = from === "deck" ? this._deckBack.position.z * this._deckSlot.scale.x + 0.03 : 0.15;
    cards.forEach((card, index) => {
      const piece = this._pieces.get(card.id);
      if (!piece) return;
      this._offDeck(piece, card, from === "deck" ? "player" : "encounter");
      piece.root.position.copy(slot.position);
      piece.root.position.y += lift;
      piece.root.scale.copy(slot.scale);
      this._startFlight(card.id, "draw", start + index * 180);
    });
  }

  /**
   * A card about to turn up off the top of a deck shows that deck's back, lying square on it. Cards off the encounter
   * deck showed the player's blue back (only cards dealt from it were made with the orange one), and a side scheme lay
   * across the deck, its back sideways, until it landed (Adam, 2026-11-29: "they go sideways and they aren't orange,
   * they are player cards"). A card with its own printed back keeps it.
   */
  _offDeck(piece: Piece, card: TableCard, deck: "encounter" | "player"): void {
    if (!this._ownsBack(piece)) {
      piece.back.material = deck === "encounter" ? this._encounterBack.material : this._deckBack.material;
      // Turned with the card (below), the deck's back reads the right way up, as on the deck itself.
      if (card.landscape) piece.back.rotation.z = -Math.PI / 2;
    }
    // A landscape card turns a quarter to sit square on the deck. It lands on the pile still upright, the way that pile
    // holds side schemes, or turns to lie wide as it comes up into the row.
    piece.root.rotation.set(-Math.PI / 2, Math.PI, card.landscape ? -Math.PI / 2 : 0);
  }

  /**
   * Cards discarded off the top of a deck one after another ("until a minion is discarded", "the top 10 cards"): each
   * turns up off that deck as it flies straight onto its own discard pile, `gap` ms after the one before, the last on top.
   * A long run is never laid out across the table (Adam, 2026-11-28: forty cards in a row, tiny, off both edges).
   */
  millToPile(cards: readonly TableCard[], gap: number, deck: "encounter" | "player" = "encounter"): void {
    const s = this._state;
    if (!s || !cards.length) return;
    const ids = new Set(cards.map((card) => card.id));
    this._deckReveal = this._deckReveal.filter((card) => !ids.has(card.id));
    const pile = deck === "encounter" ? "encounterDiscard" : "discard";
    this.setCards({
      ...s,
      [pile]: [...s[pile].filter((card) => !ids.has(card.id)), ...cards],
      enemyCards: s.enemyCards.filter((card) => !ids.has(card.id)),
      hand: s.hand.filter((card) => !ids.has(card.id)),
    });
    const slot = deck === "encounter" ? this._encounterSlot : this._deckSlot;
    const lift = deck === "encounter" ? 0.15 : this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
    const start = performance.now();
    cards.forEach((card, index) => {
      const piece = this._pieces.get(card.id);
      if (!piece) return;
      this._offDeck(piece, card, deck);
      piece.root.position.copy(slot.position);
      piece.root.position.y += lift;
      piece.root.scale.copy(slot.scale);
      this._startFlight(card.id, "draw", start + index * gap);
    });
    this._requestFrame();
  }

  /** The revealed cards the effect keeps rise out of the row and glow. */
  pickFromReveal(ids: readonly string[]): void {
    for (const id of ids) if (this._deckReveal.some((card) => card.id === id)) this._deckPicks.add(id);
    if (this._state) this.setCards(this._state);
  }

  /**
   * Revealed cards the effect doesn't keep go to the discard pile (the encounter discard pile, for cards off the
   * encounter deck), the last one on top (the pile's last entry).
   */
  discardFromReveal(ids: readonly string[], pile: "discard" | "encounterDiscard" = "discard"): void {
    const s = this._state;
    const going = this._deckReveal.filter((card) => ids.includes(card.id));
    if (!s || !going.length) return;
    this._deckReveal = this._deckReveal.filter((card) => !ids.includes(card.id));
    for (const id of ids) this._deckPicks.delete(id);
    const left = s[pile].filter((card) => !ids.includes(card.id));
    this.setCards({ ...s, [pile]: [...left, ...going] });
    for (const card of going) this._startFlight(card.id, "discard");
  }

  /**
   * Cards put back in the hand from where they lie (a revealed card Black Cat keeps, a card returned from the discard
   * pile) fly there from that spot, not out of the deck like a draw.
   */
  returnToHand(hand: readonly TableCard[], ids: readonly string[], from?: string): void {
    const s = this._state;
    if (!s) return;
    const lying = new Set(ids.filter((id) => this._pieces.has(id)));
    const fromUnder = new Set(ids.filter((id) => this._underIds.has(id)));
    this._deckReveal = this._deckReveal.filter((card) => !ids.includes(card.id));
    for (const id of ids) this._deckPicks.delete(id);
    this.setCards({
      ...s,
      hand,
      discard: s.discard.filter((card) => !ids.includes(card.id)),
      under: (s.under ?? []).filter((card) => !ids.includes(card.id)),
      selected: [],
    });
    // Cards that lay facedown under a card (Highway Robbery's) slide out from under it and turn up on the way.
    const host = from ? this._pieces.get(from) : undefined;
    const start = performance.now();
    ids.forEach((id, index) => {
      // A card lying facedown under another slides out from there and turns up as it flies, like a draw.
      if (fromUnder.has(id)) return this._startFlight(id, "draw", start + index * 160);
      if (lying.has(id)) return this._startFlight(id, "return");
      const root = this._pieces.get(id)?.root;
      if (!root || !host) return;
      root.position.copy(host.root.position);
      root.position.y -= 0.01;
      root.scale.setScalar(host.root.scale.x * 0.92);
      root.rotation.set(host.root.rotation.x, Math.PI, 0);
      this._startFlight(id, "draw", start + index * 160);
    });
    if (host) this._addUnder(from!, -ids.length);
  }

  /**
   * A new game: every card from the last one leaves the table, including any still standing aside (an Advance that lost
   * the game while the villain schemed), standing revealed off a deck, or on its way somewhere. Card ids repeat from
   * game to game, so nothing is kept to be reused: the next `setCards` deals the table afresh.
   */
  newGame(): void {
    this._deckReveal = [];
    this._deckPicks.clear();
    this._stashing.clear();
    this._encounters.clear();
    this._parked.clear();
    this._tucked.clear();
    this._underIds.clear();
    this._revealing = this._aside = this._actor = this._power = this._powerHost = null;
    this._powerWaiting = this._revealHeld = false;
    this._actionShadow.removeFromParent();
    this._hovered = this._zoom = this._press = this._discardDeal = this._dropSlot = null;
    this._handOrder = [];
    this._windup = this._strike = this._interrupt = this._wave = this._flicker = this._deflection = null;
    for (const id of [...this._pieces.keys()]) this._dropPiece(id);
    for (const vapour of this._vapours.splice(0)) this._releaseVapour(vapour);
    this._liftedTokens.clear();
    this._sizzling.clear();
    this._merging.clear();
    this._hostRest.clear();
    this._drops.clear();
    for (const slot of this._slotEntrances.keys()) slot.visible = true;
    this._slotEntrances.clear();
    this._state = null;
    this._requestFrame();
  }

  /**
   * The campaign shelf's way onto the table (`room/`): a game just dealt comes in piece by piece, with the
   * table's own cards and its own landing, instead of all at once. Everything stays out of sight until `at` (a
   * `performance.now()` time); then the villain, the other enemy cards (the main scheme), the encounter deck, the hero
   * and the player's deck come down onto the mat one after another, and the opening hand is dealt from the deck.
   * Reduced motion leaves the table as it is. Returns when the last card of the hand will have landed.
   */
  enter(at: number, gap = ENTER_GAP_MS): number {
    const state = this._state;
    if (!state || this._reduced.matches) return at;
    const drop = (id: string, when: number) => {
      const piece = this._pieces.get(id);
      if (!piece) return;
      this._apply(piece, 1);
      piece.root.position.y += ENTER_DROP;
      piece.root.position.z -= ENTER_DROP * 0.25;
      this._startFlight(id, "place", when);
      Object.assign(this._flights.get(id)!, { hidden: true, entrance: true });
      piece.root.visible = false;
    };
    let when = at;
    drop(state.villain.id, when);
    for (const card of state.enemyCards)
      if (card.id !== state.villain.id && !card.attachedTo) drop(card.id, (when += gap));
    this._slotEntrances.set(this._encounterSlot, (when += gap));
    this._encounterSlot.visible = false;
    drop(state.hero.id, (when += gap));
    for (const card of state.inPlay) if (!card.attachedTo) drop(card.id, (when += gap));
    this._slotEntrances.set(this._deckSlot, (when += gap));
    this._deckSlot.visible = false;
    // The opening hand, dealt from the deck once it is down, the way a draw is dealt.
    const deal = when + PLACE_MS * PLACE_CONTACT + 120;
    state.hand.forEach((card, index) => {
      const root = this._pieces.get(card.id)?.root;
      if (!root) return;
      root.position.copy(this._deckSlot.position);
      root.position.y += this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
      root.scale.copy(this._deckSlot.scale);
      root.rotation.set(-Math.PI / 2, Math.PI, 0);
      this._startFlight(card.id, "draw", deal + index * 150);
      Object.assign(this._flights.get(card.id)!, { hidden: true, entrance: true });
      root.visible = false;
    });
    this._requestFrame();
    return deal + Math.max(0, state.hand.length - 1) * 150 + 560;
  }

  /** Cards on their way facedown into a deck or under a card: they fly there, turning over, and are then gone. */
  readonly _stashing = new Map<string, { card: TableCard; to: "deck" | "encounterDeck" | { under: string } }>();

  /** Set-aside cards shown in the middle a moment (Shadow of the Past's nemesis set) before they go somewhere. */
  showInRow(cards: readonly TableCard[]): void {
    if (!this._state || !cards.length) return;
    this._deckReveal = [...cards];
    this._deckPicks.clear();
    this.setCards(this._state);
    const start = performance.now();
    cards.forEach((card, index) => {
      const root = this._pieces.get(card.id)?.root;
      if (!root) return;
      root.scale.multiplyScalar(0.2);
      this._startFlight(card.id, "place", start + index * 120);
    });
  }

  _stash(cards: readonly TableCard[], to: "deck" | "encounterDeck" | { under: string }, next: TableCards): void {
    const ids = new Set(cards.map((card) => card.id));
    for (const card of cards) this._stashing.set(card.id, { card, to });
    this._deckReveal = this._deckReveal.filter((card) => !ids.has(card.id));
    for (const id of ids) this._deckPicks.delete(id);
    this.setCards(next);
    const start = performance.now();
    const step = Math.min(60, 700 / Math.max(1, cards.length));
    cards.forEach((card, index) => {
      const piece = this._pieces.get(card.id);
      if (!piece) return;
      // A card with its own printed back (a villain, a double-sided card) keeps it: that material is its own.
      if (!this._ownsBack(piece)) {
        piece.back.material = to === "encounterDeck" ? this._encounterBack.material : this._deckBack.material;
      }
      this._startFlight(card.id, "stash", start + index * step);
    });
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

  /** Cards from the hand go facedown under `host` (Highway Robbery's When Revealed). */
  tuckUnder(ids: readonly string[], host: string, hand: readonly TableCard[]): void {
    const s = this._state;
    if (!s) return;
    const cards = s.hand.filter((card) => ids.includes(card.id));
    this._stash(cards, { under: host }, { ...s, hand, selected: [] });
  }

  /** The stashed cards are in place: they go, a deck shows its new count, and a card shows what lies under it. */
  settleStash(counts: { deckCount?: number; encounterCount?: number } = {}): void {
    const s = this._state;
    if (!s) return;
    // A card that went under another stays there, its back peeking out, until an effect takes it back.
    const under = [...(s.under ?? [])];
    for (const { card, to } of this._stashing.values())
      if (typeof to === "object" && !under.some((other) => other.id === card.id))
        under.push({ ...card, under: to.under });
    this._stashing.clear();
    this.setCards({ ...s, ...counts, under });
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

  /** The count of facedown cards lying under `host`, up or down by `delta`. */
  _addUnder(host: string, delta: number): void {
    const piece = this._pieces.get(host);
    if (!piece) return;
    const markers = (piece.card.markers ?? []).filter((m) => m.name !== "tucked");
    const count = Math.max(0, (piece.card.markers?.find((m) => m.name === "tucked")?.count ?? 0) + delta);
    if (count) markers.push({ name: "tucked", count });
    this._updateMarkers(piece, markers);
  }

  holdReveal(held: boolean): void {
    if (this._revealHeld === held) return;
    this._revealHeld = held;
    this._layout();
    this._requestFrame();
  }

  revealEncounter(card: { id: string; name: string; art: string; landscape: boolean }): void {
    if (!this._state) return;
    if (!this._encounters.has(card.id)) this.dealEncounter(card.id);
    // The picks already on offer as it comes up (the player's attack targets, when Rhino's second stage brings in
    // Breakin' & Takin' mid-attack) are not its question: it steps aside only for picks that come after it.
    if (this._revealing !== card.id) this._revealStartTargets = (this._state?.targets ?? []).join(",");
    this._revealing = card.id;
    this._encounters.set(card.id, { ...this._encounters.get(card.id)!, ...card, type: "revealed" });
    this.setCards(this._state);
    const piece = this._pieces.get(card.id)!;
    if (card.landscape) {
      piece.face.geometry = this._landscapeFace;
      piece.rim.geometry = this._landscapeFace;
      const stock = piece.root.children[0] as THREE.Mesh;
      stock.geometry = this._landscapeStock;
      piece.back.rotation.z = Math.PI / 2;
    }
    piece.root.rotation.y = Math.PI;
    this._startFlight(card.id, "draw");
    this.markActor(card.id);
  }

  showVillain(card: TableCard, flip: boolean): void {
    if (this._state) {
      this.setCards({ ...this._state, villain: flip ? { ...card, reverseArt: this._state.villain.art } : card });
    }
  }

  /** A card on the villain's side turns over to a new face: the main scheme advancing to its next stage. */
  turnEnemyCard(card: TableCard): void {
    const state = this._state;
    if (!state) return;
    const shown = state.enemyCards.find((c) => c.id === card.id);
    if (!shown) return;
    const turned = { ...card, reverseArt: shown.art };
    this.setCards({ ...state, enemyCards: state.enemyCards.map((c) => (c.id === card.id ? turned : c)) });
  }

  /**
   * A minion put into play without being revealed (Klaw's main scheme discards until it finds one): it comes off the
   * encounter discard pile, where the search left it, to its place on the table. `from`: where the player picked it on
   * screen (a search's panel), so it flies from the card they chose onto the table instead.
   */
  bringInEnemy(card: TableCard, from?: { left: number; top: number; width: number; height: number }): void {
    const state = this._state;
    if (!state || state.enemyCards.some((c) => c.id === card.id)) return;
    // Found off the encounter deck and still held up in the middle (revealFromDeck): it goes from there.
    const held = this._deckReveal.some((c) => c.id === card.id);
    this._deckReveal = this._deckReveal.filter((c) => c.id !== card.id);
    this._deckPicks.delete(card.id);
    this.setCards({
      ...state,
      enemyCards: [...state.enemyCards, card],
      encounterDiscard: state.encounterDiscard.filter((c) => c.id !== card.id),
    });
    const root = this._pieces.get(card.id)?.root;
    if (!root) return;
    if (held) {
      // Where it stands.
    } else if (from) {
      // Held up facing the player, exactly over the card picked in the panel, as raised as a revealed card.
      const view = this._viewport.getBoundingClientRect();
      const x = from.left + from.width / 2 - view.left;
      const y = from.top + from.height / 2 - view.top;
      const center = this._point(x, y, 1.75);
      root.position.copy(center);
      root.scale.setScalar(this._point(x + from.width, y, 1.75).x - center.x);
      root.rotation.set(this._camera.rotation.x, 0, 0);
    } else {
      root.position.copy(this._encounterDiscardSlot.position);
      root.position.y += 0.15;
      root.scale.copy(this._encounterDiscardSlot.scale);
      root.rotation.copy(this._encounterDiscardSlot.rotation);
    }
    this._startFlight(card.id, "place");
    this._requestFrame();
  }

  /**
   * The top card of the player's deck put into play facedown as a Drone minion (Ultron Drones): it slides off the deck
   * showing its back, crosses the table to the villain's row and turns up there as a Drone. From the discard pile
   * (other scenarios), the card is already faceup there and simply flies across.
   */
  bringInDrone(card: TableCard, from: "deck" | "discard", deckCount: number): void {
    const state = this._state;
    if (!state || state.enemyCards.some((c) => c.id === card.id)) return;
    this.setCards({
      ...state,
      enemyCards: [...state.enemyCards, card],
      discard: state.discard.filter((c) => c.id !== card.id),
      deckCount,
    });
    const root = this._pieces.get(card.id)?.root;
    if (!root) return;
    if (from === "deck") {
      root.position.copy(this._deckSlot.position);
      root.position.y += this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
      root.scale.copy(this._deckSlot.scale);
      root.rotation.set(-Math.PI / 2, Math.PI, 0);
      this._startFlight(card.id, "drone");
    } else this._startFlight(card.id, "place");
    this._requestFrame();
  }

  /**
   * The revealed card `id` steps aside while its effect plays out: it goes from the middle of the table to stand beside
   * the villain, still face up, so the attack or question it causes is seen and the card is still there to see after.
   */
  parkEncounter(id: string): void {
    if (!this._state || !this._encounters.has(id)) return;
    if (this._revealing === id) this._revealing = null;
    this._parked.add(id);
    this.markActor(null);
    this.setCards(this._state);
    this._startFlight(id, "place");
    this._requestFrame();
  }

  /** The cards standing aside while they resolve (`parkEncounter`). */
  parkedEncounters(): string[] {
    return [...this._parked];
  }

  /** False when `id` was not on the table to retire (already gone). */
  retireEncounter(id: string, discarded?: TableCard): boolean {
    const piece = this._pieces.get(id);
    this._parked.delete(id);
    if (!piece || !this._encounters.delete(id)) return false;
    if (this._revealing === id) this._revealing = null;
    this.markActor(null);
    if (!this._state) return true;
    // An obligation was given to the player while it asked its question, so the last cards the table was shown may
    // still list it in their play area: it leaves that too, or it would stay drawn there until the next redraw.
    const state = this._withoutInPlay(this._state, id);
    if (!discarded) {
      // Nowhere to fly to: it goes from the table now rather than being left where it stood.
      this.setCards(state);
      return true;
    }
    this.setCards({
      ...state,
      encounterDiscard: [...state.encounterDiscard.filter((c) => c.id !== id), discarded],
    });
    this._startFlight(id, "place");
    this._requestFrame();
    return true;
  }

  _withoutInPlay(state: TableCards, id: string): TableCards {
    const stays = (card: TableCard) => card.id !== id;
    return { ...state, enemyCards: state.enemyCards.filter(stays), inPlay: state.inPlay.filter(stays) };
  }

  /**
   * A card removed from the game has no pile to go to: it evaporates where it stands, rising a little as its picture
   * breaks up into pale motes that float away (Eviction Notice, when Peter Parker exhausts for it). It leaves the
   * table's lists at once; the piece stays only until it has gone. Returns how long that takes, 0 when it went at once.
   */
  evaporate(id: string): number {
    const piece = this._pieces.get(id);
    this._parked.delete(id);
    this._encounters.delete(id);
    if (this._revealing === id) this._revealing = null;
    if (this._actor === id) this.markActor(null);
    if (this._interrupt?.piece === piece) this._interrupt = null;
    if (this._flicker?.piece === piece) this._flicker = null;
    // Out of the pieces first, so laying the table out again neither moves it nor drops it.
    this._pieces.delete(id);
    this._flights.delete(id);
    if (this._state) this.setCards(this._withoutInPlay(this._state, id));
    if (!piece) return 0;
    if (this._reduced.matches || this._contextLost || this._disposed) {
      this._releaseVapour({ piece, start: 0, rise: 0, scale: 1, dissolve: { value: 1 }, owned: [], motes: 0 });
      return 0;
    }
    const dissolve = { value: 0 };
    const owned: THREE.Material[] = [];
    piece.rim.visible = piece.tokens.visible = piece.markers.visible = false;
    if (piece.aura) piece.aura.visible = false;
    // The card's body is a material every card shares, and it would show dark through the holes: it goes at once,
    // leaving the picture on both sides to break up.
    (piece.root.children[0] as THREE.Mesh).visible = false;
    dissolving(piece.face.material, dissolve);
    if (piece.back.material === this._deckBack.material || piece.back.material === this._encounterBack.material) {
      const back = piece.back.material.clone();
      owned.push(back);
      piece.back.material = back;
    }
    dissolving(piece.back.material, dissolve);
    this._vapours.push({
      piece,
      start: performance.now(),
      rise: piece.root.position.y,
      scale: piece.root.scale.x,
      dissolve,
      owned,
      motes: 0,
    });
    this._requestFrame();
    return EVAPORATE_MS;
  }

  readonly _vapours: Vapour[] = [];

  /** Each evaporating card one frame on: false once none is left. */
  _evaporateStep(now: number): boolean {
    for (let i = this._vapours.length - 1; i >= 0; i--) {
      const vapour = this._vapours[i]!;
      const { piece } = vapour;
      const progress = THREE.MathUtils.clamp((now - vapour.start) / EVAPORATE_MS, 0, 1);
      if (progress === 1) {
        this._vapours.splice(i, 1);
        this._releaseVapour(vapour);
        continue;
      }
      vapour.dissolve.value = THREE.MathUtils.smoothstep(progress, 0.06, 0.94);
      piece.root.position.y = vapour.rise + easeOutCubic(progress) * 0.42 * vapour.scale;
      piece.root.scale.setScalar(vapour.scale * (1 + 0.05 * progress));
      // Motes come off the card as its picture goes, most in the middle of it.
      const due = Math.round(VAPOUR_MOTES * THREE.MathUtils.smoothstep(progress, 0.04, 0.85));
      if (due > vapour.motes) piece.root.updateMatrixWorld();
      const [width, height] = piece.card.landscape ? [HEIGHT, 1] : [1, HEIGHT];
      for (; vapour.motes < due; vapour.motes++) {
        const at = new THREE.Vector3((Math.random() - 0.5) * width, (Math.random() - 0.5) * height, 0.03).applyMatrix4(
          piece.root.matrixWorld,
        );
        this._mote(at, vapour.scale);
      }
    }
    return this._vapours.length > 0;
  }

  /** One pale mote of vapour drifting up off an evaporating card. */
  _mote(at: THREE.Vector3, scale: number): void {
    const sprite = new THREE.Sprite(this._sparkMaterial(Math.random() < 0.3 ? 0xffffff : VAPOUR_COLOR));
    sprite.renderOrder = 10;
    sprite.layers.set(FRONT_LAYER);
    sprite.position.copy(at);
    const size = (0.06 + Math.random() * 0.09) * Math.max(0.6, scale);
    sprite.scale.setScalar(size);
    this._scene.add(sprite);
    this._sparks.push({
      sprite,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 0.35,
        0.7 + Math.random() * 0.8,
        (Math.random() - 0.5) * 0.35,
      ),
      born: performance.now(),
      life: 650 + Math.random() * 500,
      size,
      drifts: true,
    });
  }

  /** The evaporated card leaves the scene for good. */
  _releaseVapour({ piece, owned }: Vapour): void {
    this._scene.remove(piece.root);
    for (const token of piece.tokens.children) this._drops.delete(token as THREE.Group);
    if (this._ownsBack(piece)) piece.back.material.dispose();
    for (const material of owned) material.dispose();
    piece.aura?.material.dispose();
    piece.face.material.dispose();
  }

  discardDefeatedCard(id: string, discarded: TableCard | undefined, pile: "discard" | "encounterDiscard"): void {
    const state = this._state;
    if (!state || !this._pieces.has(id)) return;
    // Only the defeated card leaves here: anything attached to it keeps its place until its own beat discards it.
    const stillInPlay = (card: TableCard) => card.id !== id;
    // A defeated Drone turned up to show the card it was, which left the Drone picture on its back: in the player's
    // discard pile it is one of the deck's cards again, with the deck's back (it is shuffled back in facedown).
    const piece = this._pieces.get(id)!;
    if (pile === "discard" && discarded && !discarded.reverseArt && this._ownsBack(piece)) {
      piece.back.material.dispose();
      piece.back.material = this._deckBack.material;
    }
    if (discarded) this._startFlight(id, "discard");
    this.setCards({
      ...state,
      enemyCards: state.enemyCards.filter(stillInPlay),
      inPlay: state.inPlay.filter(stillInPlay),
      [pile]: discarded ? [...state[pile].filter((card) => card.id !== id), discarded] : state[pile],
    });
  }

  landEncounter(card: TableCard): void {
    if (!this._state) return;
    this._parked.delete(card.id);
    this._encounters.delete(card.id);
    this._revealing = null;
    this.setCards({ ...this._state, enemyCards: [...this._state.enemyCards.filter((c) => c.id !== card.id), card] });
    this._startFlight(card.id, card.attachedTo ? "equip" : "place");
  }

  reconcileEncounters(retain: readonly string[]): void {
    for (const id of this._encounters.keys()) if (!retain.includes(id)) this._encounters.delete(id);
    for (const id of this._parked) if (!this._encounters.has(id)) this._parked.delete(id);
    if (this._revealing && !this._encounters.has(this._revealing)) this._revealing = null;
  }

  markActor(id: string | null): void {
    const previous = this._actor && this._pieces.get(this._actor);
    if (previous) {
      previous.rim.visible =
        this._state?.targets.includes(previous.card.id) || this._state?.selected.includes(previous.card.id) || false;
      previous.rim.scale.set(1.042, 1.03, 1);
    }
    const changed = this._actor !== id;
    this._actor = id;
    // The revealed card steps aside only while it is the one asking (see revealAside in #layout).
    if (changed && this._revealing) this._layout();
    this._requestFrame();
  }

  turnCards(turns: readonly { id: string; exhausted: boolean }[]): void {
    const state = this._state;
    if (!state) return;
    // Set every landing pose in a single layout before the group takes off.
    const exhaustedByCard = new Map(turns.map(({ id, exhausted }) => [id, exhausted]));
    const turn = (card: TableCard) => {
      const exhausted = exhaustedByCard.get(card.id);
      return exhausted === undefined ? card : { ...card, exhausted };
    };
    this.setCards({
      ...state,
      hero: turn(state.hero),
      villain: turn(state.villain),
      enemyCards: state.enemyCards.map(turn),
      inPlay: state.inPlay.map(turn),
      staged: state.staged && turn(state.staged),
    });
  }

  changeStatus(id: string, name: string, delta: number): void {
    const piece = this._pieces.get(id);
    if (!piece) return;
    const old = piece.card.markers ?? [];
    const count = Math.max(0, (old.find((m) => m.name === name)?.count ?? 0) + delta);
    // A status card discarded (tough used up, a stun or confusion shed) lifts off the card and fades away, and so does
    // a counter token when its last counter comes off (the last infamy on Criminal Enterprise).
    if ((name === "tough" || !count) && delta < 0) {
      const token = piece.markers.children.find((child) => child.name === name) as THREE.Group | undefined;
      if (token) {
        this._drops.delete(token);
        piece.root.attach(token);
        this._liftedTokens.set(token, performance.now());
      }
    }
    const markers = old.filter((m) => m.name !== name);
    if (count) markers.push({ name, count });
    this._updateMarkers(piece, markers);
  }

  _setMarkers(piece: Piece, markers: NonNullable<TableCard["markers"]>, tucked: boolean): void {
    const group = piece.markers;
    const key = JSON.stringify([tucked, markers]);
    if (group.name === key) return;
    group.name = key;
    const prior = new Map(
      group.children.map((token) => [
        token.name,
        { count: token.userData.count, drop: this._drops.get(token as THREE.Group) },
      ]),
    );
    for (const token of group.children) this._drops.delete(token as THREE.Group);
    group.clear();
    const places = placeTokens(markers, piece.card.landscape, piece.card.type);
    markers.forEach(({ name, count }, i) => {
      const token = this._kit.build(name, count);
      const old = prior.get(name);
      // A new token, or one whose number changed, drops onto the card; an unchanged one stays put.
      const drop = old?.count === count ? old.drop : performance.now() + i * 55;
      if (drop !== undefined) this._drops.set(token, drop);
      if (tucked) {
        // On an upgrade or attachment tab: a short column along the exposed edge.
        token.scale.setScalar(0.62);
        token.position.set(-0.41, -0.42 + i * 0.27, 0.04);
      } else {
        const place = places[i]!;
        token.position.set(place.x, place.y, 0.03);
        token.rotation.z = place.rotation;
        token.scale.setScalar(place.scale);
      }
      group.add(token);
    });
    this._shadeTokens(piece, this._dimFor(piece.card.id));
  }

  setThreat(id: string, total: number): void {
    const piece = this._pieces.get(id);
    const group = piece?.tokens;
    if (!piece || !group) return;
    // Remember the new count on the card too. A later redraw in the same move (a deal, a reveal, a discard) rebuilds
    // every card's chips from its card; with the old count there it would take the new chips straight back off.
    if (piece.card.threat !== total && this._state) {
      const updated = { ...piece.card, threat: total };
      const replace = (c: TableCard) => (c.id === id ? updated : c);
      piece.card = updated;
      const s = this._state;
      this._state = {
        ...s,
        hero: replace(s.hero),
        villain: replace(s.villain),
        inPlay: s.inPlay.map(replace),
        enemyCards: s.enemyCards.map(replace),
        staged: s.staged && replace(s.staged),
      };
    }
    // Threat lies as fives and ones, like the printed game's tokens: 7 threat is a big 5 chip and two single chips.
    const fives = Math.floor(total / 5);
    const ones = total % 5;
    const chips = group.children as THREE.Group[];
    const haveFives = chips.filter((chip) => chipValue(chip) === 5);
    const haveOnes = chips.filter((chip) => chipValue(chip) === 1);
    const now = performance.now();
    // Threat taken off sizzles out where it lay rather than lifting away (Adam, 2026-11-22).
    const sizzle = (token: THREE.Group) => {
      this._drops.delete(token);
      group.parent?.add(token);
      this._sizzling.set(token, {
        start: now + this._sizzling.size * 70,
        x: token.position.x,
        y: token.position.y,
        sparked: false,
      });
    };
    let delay = 0;
    if (haveFives.length < fives) {
      // Reaching a five: the single chips slide together into it, and the five drops where they met.
      const at = chipSpot(5, haveFives.length);
      for (const token of haveOnes) {
        this._drops.delete(token);
        group.parent?.add(token);
        this._merging.set(token, { start: now, x: token.position.x, y: token.position.y, toX: at.x, toY: at.y });
      }
      haveOnes.length = 0;
      delay = this._reduced.matches ? 0 : 220;
    }
    while (haveFives.length > fives) sizzle(haveFives.pop()!);
    while (haveOnes.length > ones) sizzle(haveOnes.pop()!);
    const lay = (value: 1 | 5, i: number, wait: number) => {
      const token = this._kit.threatChip(value);
      const spot = chipSpot(value, i);
      token.position.set(spot.x, spot.y, spot.z);
      token.rotation.z = value === 5 ? ((i * 0.37) % 0.24) - 0.12 : ((i * 0.61) % 0.5) - 0.25;
      group.add(token);
      this._drops.set(token, now + wait);
      return token;
    };
    for (let i = haveFives.length; i < fives; i++) haveFives.push(lay(5, i, delay + (i - haveFives.length) * 60));
    for (let i = haveOnes.length; i < ones; i++) haveOnes.push(lay(1, i, delay + Math.min(i, 4) * 45));
    this._shadeTokens(piece, this._dimFor(id));
    this._requestFrame();
  }

  encounterDiscardAnchor() {
    return this._anchor(this._encounterDiscardSlot);
  }

  encounterAnchor() {
    return this._anchor(this._encounterSlot);
  }

  /**
   * Starts loading these pictures, a few at a time once the table has drawn, so a card that turns over later shows its
   * face at once rather than black while its picture downloads (the test site, 2026-11-24). Each lands in the same
   * texture a card asks for (`#texture`), so nothing loads twice.
   */
  preload(urls: readonly string[]): void {
    const queue = urls.filter((url) => url && !this._textures.has(url));
    const step = () => {
      if (this._disposed) return;
      for (const url of queue.splice(0, 6)) this._texture(url);
      if (queue.length) window.setTimeout(step, 250);
    };
    window.setTimeout(step, 1200);
  }

  _texture(url: string): THREE.Texture | null {
    if (!url) return null;
    let texture = this._textures.get(url);
    if (!texture) {
      const made = new THREE.Texture();
      made.colorSpace = THREE.SRGBColorSpace;
      made.anisotropy = Math.min(8, this._renderer.capabilities.getMaxAnisotropy());
      const show = (picture: HTMLImageElement | ImageBitmap) => {
        if (this._disposed) return;
        made.image = picture;
        // A bitmap comes decoded upside down already (`#bitmaps`); an <img> is turned over on the way to the GPU.
        made.flipY = !this._bitmaps;
        made.needsUpdate = true;
        this._requestFrame();
      };
      // A picture that fails is asked for again a little later, rather than leaving the card black all game.
      loadWithRetry(
        url,
        (attemptUrl, onError) =>
          this._bitmaps
            ? this._bitmaps.load(attemptUrl, show, undefined, onError)
            : this._images.load(attemptUrl, show, undefined, onError),
        () => !this._disposed,
      );
      this._textures.set(url, made);
      texture = made;
    }
    return texture;
  }

  /** Stage-relative CSS pixel positions for DOM controls, including cards in flight. */
  anchors() {
    return Array.from(this._pieces, ([id, { root, card }]) => ({ id, ...this._anchor(root, card.landscape) }));
  }

  cardOutline(id: string): string[] {
    const piece = this._pieces.get(id);
    if (!piece?.root.visible) return [];
    piece.root.updateMatrixWorld();
    return (piece.card.landscape ? this._landscapeOutline : this._outline).map(({ x, y }) => {
      this._scratch.set(x, y, 0.019).applyMatrix4(piece.root.matrixWorld).project(this._camera);
      return `${(((1 + this._scratch.x) * this._width) / 2).toFixed(1)} ${(((1 - this._scratch.y) * this._canvasHeight) / 2).toFixed(1)}`;
    });
  }

  /** The playmat's corners on screen (far left, far right, near right, near left): the campaign boxes page rolls its
   * own mat out onto exactly this spot before handing over to the table. */
  matOutline(): string[] {
    this._mat.updateMatrixWorld();
    return [
      [-0.5, 0.5],
      [0.5, 0.5],
      [0.5, -0.5],
      [-0.5, -0.5],
    ].map(([x, y]) => {
      this._scratch.set(x!, y!, 0).applyMatrix4(this._mat.matrixWorld).project(this._camera);
      return `${(((1 + this._scratch.x) * this._width) / 2).toFixed(1)} ${(((1 - this._scratch.y) * this._canvasHeight) / 2).toFixed(1)}`;
    });
  }

  /** The table card lifted under the pointer (or by its open menu), if any. */
  get liftedCard(): string | null {
    return this._hovered;
  }

  /**
   * `extra`: cards the caller knows are held up in front (a revealed card being read). `except`: a card left out, for a
   * mark that sits on that card's own corner (its share of divided damage), so the card it belongs to never cuts it.
   */
  foregroundCardClips(extra: readonly (string | null)[] = [], except: string | null = null): string[] {
    if (!this._state) return [];
    const ids = new Set(this._state.hand.map((card) => card.id));
    for (const id of extra) if (id) ids.add(id);
    if (this._flights.get(this._state.hero.id)?.kind === "flip") ids.add(this._state.hero.id);
    if (this._flights.get(this._state.villain.id)?.kind === "flip") ids.add(this._state.villain.id);
    if (this._revealing) ids.add(this._revealing);
    if (this._state.staged) ids.add(this._state.staged.id);
    // Anything raised off the table or moving over it sits in front of the labels, so it hides any it covers: a card
    // dealt or revealed from the encounter deck, a card in flight, an event at work, a card lifted by its ability.
    for (const [id, card] of this._encounters) if (!("boostFor" in card && card.boostFor)) ids.add(id);
    for (const [id, flight] of this._flights) if (flight.kind !== "tuck") ids.add(id);
    if (this._power) ids.add(this._power);
    // A table card lifted under the pointer rises over the plate of the card beside it (Melter rising over Vibro's
    // health and guard shield; Adam, 2026-11-28): the lifted card hides the part of that plate it covers.
    if (this._hovered) ids.add(this._hovered);
    if (this._interrupt) ids.add(this._interrupt.piece.card.id);
    for (const card of this._deckReveal) ids.add(card.id);
    if (this._state.discardOpen) for (const card of this._viewedPile(this._state)) ids.add(card.id);
    if (except) ids.delete(except);
    const clips: string[] = [];
    for (const id of ids) {
      const piece = this._pieces.get(id);
      if (!piece?.root.visible) continue;
      const outline = this.cardOutline(id);
      clips.push(`path(evenodd, "M0 0 H${this._width} V${this._canvasHeight} H0 Z M${outline.join(" L")} Z")`);
    }
    return clips;
  }

  discardAnchor(): { x: number; y: number; bottom: number } {
    return this._anchor(this._discardSlot);
  }

  deckAnchor(): { x: number; top: number; bottom: number; left: number; right: number } {
    return this._anchor(this._deckSlot);
  }

  _anchor(root: THREE.Group, landscape = false) {
    root.updateMatrixWorld();
    this._scratch.copy(root.position).project(this._camera);
    const x = (0.5 + this._scratch.x / 2) * this._width;
    const y = (0.5 - this._scratch.y / 2) * this._canvasHeight;
    let bottom = y,
      top = y;
    let left = x,
      right = x;
    for (const [cx, cy] of corners) {
      this._scratch
        .set(landscape ? cy : cx, landscape ? cx : cy, 0.02)
        .applyMatrix4(root.matrixWorld)
        .project(this._camera);
      const cornerX = (0.5 + this._scratch.x / 2) * this._width;
      left = Math.min(left, cornerX);
      right = Math.max(right, cornerX);
      const cornerY = (0.5 - this._scratch.y / 2) * this._canvasHeight;
      top = Math.min(top, cornerY);
      bottom = Math.max(bottom, cornerY);
    }
    return { x, y, top, bottom, left, right, width: right - left };
  }

  setHovered(id: string | null): void {
    if (this._state?.menuCard) id = this._state.menuCard;
    if (this._hovered === id) return;
    const previous = this._hovered;
    this._hovered = id;
    this._layout();
    if (previous && !this._flights.has(previous) && !(this._press?.dragging && this._press.id === previous)) {
      const piece = this._pieces.get(previous);
      if (piece) {
        this._apply(piece, 1);
        piece.root.updateMatrixWorld();
      }
    }
    this._requestFrame();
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

  readonly _resize = (): void => {
    this._width = Math.max(1, this._viewport.clientWidth);
    this._height = Math.max(1, this._viewport.clientHeight);
    this._resizeCanvas();
    this._snapBoard = true;
    if (!this._state) this._defaultMat();
    this._layout();
    for (const [id, piece] of this._pieces) {
      if (!this._flights.has(id)) this._apply(piece, 1);
    }
    // Drawn now, in the same frame: resizing the canvas wipes it, and left for the next frame it showed blank for a
    // frame. The card panel folding or opening resizes it every frame for a quarter of a second, so the table flashed
    // as if the page were reloading (Adam, 2026-11-23: "seamless ... without having to reload the main screen").
    this._render();
    this._requestFrame();
  };

  /** Before any cards: the mat fills the screen. */
  _defaultMat(): void {
    const far = this._point(this._width / 2, this._height * 0.045, 0);
    const near = this._point(this._width * 0.985, this._height * 0.98, 0);
    this._matGoal = { x: 0, z: (near.z + far.z) / 2, width: near.x * 2, depth: near.z - far.z };
  }

  /** Where a card will rest on screen once it gets there (its target pose), lying on the table. */
  _screenBox(id: string): ScreenBox | null {
    const piece = this._pieces.get(id);
    if (!piece) return null;
    const { position, scale, roll } = piece.target;
    const sideways = piece.card.landscape !== Math.abs(Math.sin(roll)) > 0.7;
    const halfX = (scale * (sideways ? HEIGHT : 1)) / 2;
    const halfZ = (scale * (sideways ? 1 : HEIGHT)) / 2;
    const corners = [-1, 1].flatMap((sx) =>
      [-1, 1].map((sz) => this._project(position.x + sx * halfX, position.y, position.z + sz * halfZ)),
    );
    return {
      left: Math.min(...corners.map((c) => c.x)),
      right: Math.max(...corners.map((c) => c.x)),
      top: Math.min(...corners.map((c) => c.y)),
      bottom: Math.max(...corners.map((c) => c.y)),
    };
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

  /** Pose a card on the table, lifted while hovered or picked; returns where it rests, for fitting the table. */
  _tablePose(
    id: string,
    x: number,
    y: number,
    width: number,
    elevation: number,
    pitch: number,
  ): { center: THREE.Vector3; scale: number } {
    const center = this._point(x, y, elevation);
    const rest = { center, scale: this._point(x + width, y, elevation).x - center.x };
    const hovered = this._hovered === id;
    if ((hovered || this._state?.selected.includes(id)) && !this._flights.has(id)) {
      if (hovered) this._hoverRest = rest;
      this._pose(id, x, y - width * 0.09, width * 1.065, elevation + 0.35, pitch + 0.07);
    } else {
      this._pose(id, x, y, width, elevation, pitch);
    }
    return rest;
  }

  /**
   * Scale and slide the table's cards so they fill the room between the top of the screen and the hand: a busy board
   * shrinks instead of scrolling, a quiet one grows. Only lasting cards decide the fit (`rests`), and the room is
   * measured from a hand of any size and a turn bar of one line, so hovering, picking, a dealt card or a long question
   * never rescale the table. The mat is sized around the fitted cards and reaches under the hand.
   */
  _fitTable(
    onBoard: ReadonlySet<string>,
    rests: readonly TableBox[],
    slots: readonly (readonly [THREE.Object3D, { position: THREE.Vector3; scale: number }])[],
  ): void {
    const w = this._width,
      h = this._height;
    if (!rests.length) return;
    const box: TableBox = {
      x0: Math.min(...rests.map((r) => r.x0)),
      x1: Math.max(...rests.map((r) => r.x1)),
      z0: Math.min(...rests.map((r) => r.z0)),
      z1: Math.max(...rests.map((r) => r.z1)),
    };
    // The villain always stays in the middle of the screen (Adam, 2026-11-22): the box is widened to the same reach
    // on both sides of the centre line it stands on, so a long row of schemes on one side never slides it over.
    const middle = this._point(w * 0.5, h * 0.237, 0).x;
    const reach = Math.max(middle - box.x0, box.x1 - middle);
    box.x0 = middle - reach;
    box.x1 = middle + reach;
    const handCard = Math.min(h * 0.215, (h * (w < 740 ? 0.4 : 0.36) - 50) / 1.5, w * 0.245);
    // A phone's turn bar spans the screen and wraps its buttons under the question, so it stands taller.
    const bar = w < 740 ? 92 : 50;
    const room = {
      left: 6,
      right: w - 6,
      top: 6,
      // A sunk hand shows the top of its cards (`SUNK_SHOWS`); the table comes down to just above them. Paying or
      // picking from it raises the hand whole; a question in the turn bar sits just above the hand, and the table
      // eases up to make room for it.
      bottom: !this._hand.sunk
        ? h - bar - handCard * 1.48 - 26
        : this._state?.paymentSources || this._state?.handPick || this._state?.handUp
          ? h - 12 - handCard * 1.64 - QUESTION_ROOM
          : this._question
            ? h - handCard * (SUNK_SHOWS + 0.24) - QUESTION_ROOM
            : h - handCard * SUNK_SHOWS - 20,
    };
    // The table fills the room above the hand: a quiet board grows up into empty space at the top (up to a quarter
    // bigger), a busy one (a tall stack of side schemes) shrinks until it fits. The hero's row keeps its edge where
    // the layout put it, over the top of the hand, and the villain stays in the middle.
    const corners = [box.x0, box.x1].flatMap((x) => [box.z0, box.z1].map((z) => this._project(x, 0.06, z)));
    const lowest = Math.max(...corners.map((p) => p.y));
    const fitFrom = (top: number): BoardFit =>
      fitBoard(
        box,
        this._project,
        { ...room, top, bottom: Math.max(room.bottom, lowest) },
        // A quiet board (the first turn: Rhino, the main scheme, the hero) zooms in further, so its cards are bigger
        // rather than sitting in a sea of empty mat (Adam, 2026-11-23: "we should get some benefit from it").
        { maxScale: 1.6 },
        // Each card kept on screen, not the corners of the box round them all (see `fitBoard`).
        rests,
      );
    // The mat's margin past the cards, in table units, and how wide it shows on screen beside the piles halfway down
    // the table. The far edge is seen at a slant, so the same margin there would look half as wide.
    const matMargin = (at: BoardFit) =>
      (fitToBox(at, { x: 0.32, y: 0, z: 0 }).x - fitToBox(at, { x: 0, y: 0, z: 0 }).x) * 0.8;
    const sidePad = (at: BoardFit) => {
      const right = fitToBox(at, { x: box.x1, y: 0, z: (box.z0 + box.z1) / 2 });
      return this._project(right.x + matMargin(at), 0, right.z).x - this._project(right.x, 0, right.z).x;
    };
    // The mat shows as much of itself above the top cards (Rhino) as beside the piles at its sides (Adam, 2026-11-24:
    // "a little bit of padding around the top of Rhino"): the cards come down, a touch smaller if need be, so that
    // margin still fits under the turn bar.
    let fit: BoardFit = fitFrom(46);
    if (14 + sidePad(fit) > 46) fit = fitFrom(14 + sidePad(fit));
    const place = (p: THREE.Vector3) => {
      const q = fitToBox(fit, p);
      return p.set(q.x, q.y, q.z);
    };
    for (const id of onBoard) {
      const target = this._pieces.get(id)?.target;
      if (!target) continue;
      place(target.position);
      target.scale *= fit.scale;
    }
    for (const [slot, goal] of slots) {
      place(goal.position);
      goal.scale *= fit.scale;
      // A pile's first place is taken at once; after that it eases with the cards.
      if (!this._slotGoals.has(slot)) {
        slot.position.copy(goal.position);
        slot.scale.setScalar(goal.scale);
      }
      this._slotGoals.set(slot, goal);
    }
    if (this._hoverRest) {
      const center = place(this._hoverRest.center.clone());
      const at = this._project(center.x, center.y, center.z);
      const edge = this._project(center.x + this._hoverRest.scale * fit.scale, center.y, center.z);
      this._hoverFootprint = { x: at.x, y: at.y, width: edge.x - at.x };
    }
    // The mat reaches a margin past the cards and piles on every side, the image never stretched (its pattern is laid
    // at a fixed size), so a quiet board shows no bare mat beyond what it needs (Adam, 2026-11-23).
    const far = fitToBox(fit, { x: box.x0, y: 0, z: box.z0 });
    const near = fitToBox(fit, { x: box.x1, y: 0, z: box.z1 });
    const margin = matMargin(fit);
    const screenNear = this._point(w * 0.985, h * 0.98, 0);
    const halfWidth = Math.max(-(far.x - margin), near.x + margin);
    // The mat's far edge follows the cards, no bare strip of mat above the villain's row, but stands as far above
    // them on screen as its sides stand out from the piles.
    const edgeY = this._project(0, 0, far.z).y - sidePad(fit);
    let lo = far.z - margin * 8,
      hi = far.z - margin;
    for (let i = 0; i < 32; i++) {
      const mid = (lo + hi) / 2;
      if (this._project(0, 0, mid).y < edgeY) lo = mid;
      else hi = mid;
    }
    const top = lo;
    const front = Math.max(screenNear.z, near.z + margin);
    this._matGoal = { x: 0, z: (top + front) / 2, width: halfWidth * 2, depth: front - top };
    this._reshapeMat?.((halfWidth * 2) / Math.max(1e-6, front - top));
  }

  _layout(): void {
    const state = this._state;
    if (!state) return;
    const w = this._width,
      h = this._height;
    const boardWidth = Math.min(w * 0.2, h * 0.22);
    const flat = -Math.PI / 2;
    // Piles sit out at the mat's edges, leaving the middle to the cards in play. On a very wide screen they stop short
    // of the edges, so the table keeps together rather than spreading out with the room (Adam, 2026-11-22).
    // A quiet table brings them in, to just past its widest row (worked out below, then laid out again), so the
    // fit can zoom in on fewer cards instead of keeping room for the piles at the screen's edges (Adam, 2026-11-23:
    // "it doesn't even need to be that wide ... we should get some benefit").
    if (!this._fittingPiles) this._pileSpread = null;
    const pileSpread = this._pileSpread ?? Math.min(w * 0.385, h * 0.75);
    const pileX = w * 0.5 + pileSpread;
    const pileY = h * 0.505;
    const base = this._point(pileX, pileY, 0.025);
    // The encounter deck and its discard pile are full size, like the player's. Until anything has been discarded the
    // deck stands level with the villain's row, in line with the minions; once there is a discard pile the deck steps
    // down the right towards the player's discard pile and the discard pile stands above it (Adam, 2026-11-24: "I'd
    // expect the encounter deck to be in line with the minions and the same size"). They shrink only when that gives
    // the minions a row they would not otherwise have (worked out with the minions' row, below), and keep their place
    // down the right rather than going up to the top corner.
    const discarded = state.encounterDiscard.length > 0;
    // Where a point on the table shows on screen, before the table is fitted to it (the layout's own coordinates).
    const screenAt = (x: number, elevation: number, z: number) =>
      (1 - this._scratch.set(x, elevation, z).project(this._camera).y) * this._canvasHeight * 0.5 - this._extension;
    // The player's piles are always full size. The discard pile stands taller than its well, a little more with
    // every card, so its top card reaches up the screen towards the encounter deck above it. Room is kept for it eight
    // cards at a time, so the table moves at most once every eight discards rather than a little with each one.
    const playerPileWidth = Math.min(w * 0.125, h * 0.125);
    const playerPileScale = this._point(pileX + playerPileWidth, pileY, 0.025).x - base.x;
    const discardRoomFor = Math.ceil(state.discard.length / 8) * 8;
    const discardTop = screenAt(
      base.x,
      0.025 + playerPileScale * (0.06 + Math.max(0, discardRoomFor - 1) * 0.023),
      base.z - (playerPileScale * HEIGHT) / 2,
    );
    // Extra room under each encounter pile for its count, found short once the table was fitted (below).
    if (!this._roomingPiles) this._pileRoom = { deck: 0, discard: 0 };
    const pileRoom = this._pileRoom;
    const pilesOf = (full: boolean, out = false) => {
      const width = full ? playerPileWidth : Math.min(w * 0.088, h * 0.088);
      // One pile's height on screen (a card lying on the mat, seen from the camera's angle) plus its label and a gap.
      const label = h * 0.045;
      const step = width * 1.11 + label;
      // The encounter deck's count stands under it, clear of the top of the player's discard pile however tall that
      // grows. Shrunk, the piles once came down so far that the count lay on the player's discard pile (found playing
      // Ultron, 2026-11-24).
      const deckY = Math.min(pileY - step, discardTop - label - pileRoom.deck - width * 0.555);
      return { width, deckY: discarded ? deckY : h * 0.242, discardY: deckY - step - pileRoom.discard, out };
    };
    let piles = pilesOf(true);
    const encounterPile = (y: number, width = piles.width, out = piles.out) => {
      const position = this._point(pileX, y, 0.025);
      const scale = this._point(pileX + width, y, 0.025).x - position.x;
      // The piles stand in line with the player's discard pile on the table. When the minions' row needs more room
      // they line up with it on screen instead: further back the table narrows on screen, so that stands them out in
      // the far corner of the mat, which widens with them (Adam, 2026-11-26: "space where the mat could go left and
      // right"), and only then: a table with room to spare keeps its usual size ("it should shrink to normal when not
      // at that capacity"). The table is fitted card by card, so standing out there never shrinks it.
      if (!out) position.x = base.x;
      return { position, scale };
    };
    const encounterWidth = piles.width;
    let encounterGoal = encounterPile(piles.deckY);
    this._hoverFootprint = null;
    this._hoverRest = null;
    this._tucked.clear();
    // The cards lying on the table (fitted to the screen at the end) and where the lasting ones rest.
    const onBoard = new Set<string>();
    const rests: TableBox[] = [];
    const rest = (center: THREE.Vector3, scale: number, wide: boolean) => {
      const halfX = (wide ? HEIGHT : 1) * scale * 0.5;
      const halfZ = (wide ? 1 : HEIGHT) * scale * 0.5;
      // A little room under each card for its hit points, threat or count.
      rests.push({
        x0: center.x - halfX,
        x1: center.x + halfX,
        z0: center.z - halfZ,
        z1: center.z + halfZ + scale * 0.3,
      });
    };
    const enemies = state.enemyCards.filter((c) => !c.attachedTo);
    const enemyPoses = new Map<string, { x: number; y: number; width: number }>();
    const poseEnemy = (host: TableCard, x: number, y: number, width: number) => {
      enemyPoses.set(host.id, { x, y, width });
      const attachments = state.enemyCards.filter((c) => c.attachedTo === host.id);
      attachments.forEach((card, i) => {
        this._tucked.set(card.id, { host: host.id, depth: attachments.length - i });
        const depth = attachments.length - i;
        this._pose(card.id, x - width * TAB * depth, y - width * STAGGER * depth, width, 0.045 + i * 0.035, flat);
        onBoard.add(card.id);
        const target = this._pieces.get(card.id)?.target;
        if (target) rest(target.position, target.scale, false);
      });
      const resting = this._tablePose(host.id, x, y, width, 0.05 + attachments.length * 0.035, flat);
      onBoard.add(host.id);
      rest(resting.center, resting.scale, host.landscape);
    };
    const villainTabs = state.enemyCards.filter((c) => c.attachedTo === state.villain.id).length;
    this._villainShadow.visible = villainTabs > 0;
    // Under the whole stack, not just the host: drawn above the cards tucked beneath, it darkened their bottom edges
    // as if they sank into the mat (Adam, 2026-11-22).
    this._villainShadow.position.z = -0.006 * villainTabs - 0.004;
    const villainWidth = Math.min(boardWidth, (w * 0.3) / (1 + 2 * TAB * villainTabs));
    poseEnemy(state.villain, w * 0.5, h * 0.237, villainWidth);
    const isScheme = (card: TableCard) => card.type === "main_scheme" || card.type === "side_scheme";
    // An environment (Ultron Drones) is no minion: it stands with the schemes on the villain's other side, after
    // them, with anything attached to it tucked under it (Upgraded Drones), so the block beside the villain is the
    // minions' alone. In among six Drones it stood too small to read, its attachment out of sight under it (found
    // playing Ultron, 2026-11-24).
    const isScenarioCard = (card: TableCard) => card.type === "environment";
    const schemes = [...enemies.filter(isScheme), ...enemies.filter(isScenarioCard)];
    const otherEnemies = enemies.filter((card) => !isScheme(card) && !isScenarioCard(card));
    const enemyRow = h * 0.242;
    const enemyCardWidth = Math.min(w * 0.117, h * 0.145);
    // The schemes stand a set gap left of the villain (and any cards under it), however wide the screen.
    const villainLeft = w * 0.5 - villainWidth * (0.5 + TAB * villainTabs);
    // One gap between neighbours in the villain's row, schemes and minions alike, upright or sideways (Adam,
    // 2026-11-23: "every card, when placed on a row, has the same gap regardless of what it is").
    const rowGap = enemyCardWidth * 0.25;
    const schemeX = Math.max(w * 0.255, villainLeft - rowGap - (enemyCardWidth * HEIGHT) / 2);
    const schemeElevation = 0.05;
    const schemeOrigin = this._point(schemeX, enemyRow, schemeElevation);
    const schemeScale = this._point(schemeX + enemyCardWidth, enemyRow, schemeElevation).x - schemeOrigin.x;
    // Rows of schemes a little more than a card's depth apart: room below each for its threat label and a small gap,
    // no more (Adam, 2026-11-23: "the schemes could be a little closer together").
    const schemeStep = schemeScale * 1.42;
    // The main scheme stands nearest the villain; the side schemes fill leftwards across the free mat first, a card's
    // width and a gap apart, and only stack upwards once a row has no more room (Adam, 2026-11-22: use the space).
    const schemeColumn = schemeScale * (HEIGHT + 0.3);
    // No further left than the table reaches on the right (the encounter deck), so the villain stays in the middle
    // without the whole table shrinking; and in a block of two rows rather than one long line (Adam, 2026-11-22).
    const leftEdge = Math.max(w * 0.035, w * 0.5 - pileSpread - encounterWidth * 0.75);
    const leftmost = this._point(leftEdge, enemyRow, schemeElevation).x + (schemeScale * HEIGHT) / 2;
    const roomFor = Math.max(1, Math.floor((schemeOrigin.x - leftmost) / schemeColumn) + 1);
    // Three or more always make a block of two columns, even where that reaches past the left edge above: the table
    // widens a little to fit them, rather than standing them in one tall column (Adam, 2026-11-23: "extend the map a
    // little bit ... and create two rows").
    const schemeColumns = Math.min(
      Math.max(roomFor, schemes.length >= 3 ? 2 : 1),
      Math.max(1, Math.ceil(schemes.length / 2)),
    );
    // Two or more rows stand as a block centred on the villain's middle, the gap between them level with it, rather
    // than one row at his middle and the rest up the mat (Adam, 2026-11-23).
    const schemeRows = Math.ceil(schemes.length / schemeColumns);
    const schemeDrop = ((schemeRows - 1) * schemeStep) / 2;
    schemes.forEach((card, i) => {
      const position = schemeOrigin.clone();
      position.x -= (i % schemeColumns) * schemeColumn;
      position.z += schemeDrop - Math.floor(i / schemeColumns) * schemeStep;
      const projected = this._scratch.copy(position).project(this._camera);
      const x = (projected.x + 1) * w * 0.5;
      const y = (1 - projected.y) * this._canvasHeight * 0.5 - this._extension;
      position.x += schemeScale;
      const right = (position.project(this._camera).x + 1) * w * 0.5;
      // An upright card among the schemes (the environment) stands a little smaller, so it is no taller than a row.
      poseEnemy(card, x, y, (right - x) * (card.landscape ? 1 : UPRIGHT_AMONG_SCHEMES));
    });
    // Encounter cards dealt and still waiting to be revealed lie facedown at the right end of the minions' row (below).
    // A minion that comes out while some still wait (Sandman off the first of several) would land on top of them, so it
    // stands aside in the open space below them until they have all been revealed, then slides into the row (Adam,
    // 2026-11-21). Minions already in the row when the cards were dealt stay where they are.
    const waitingCards = [...this._encounters.values()].some(
      (card) => card.id !== this._revealing && !this._parked.has(card.id) && !card.boostFor,
    );
    if (!waitingCards) this._rowBeforeWaiting = null;
    else this._rowBeforeWaiting ??= new Set(otherEnemies.map((card) => card.id));
    const rowBeforeWaiting = this._rowBeforeWaiting;
    // A Drone is the exception: it comes off the player's deck in the middle of things, several at a time, and is
    // seen flying to its place among the minions. Standing aside, it landed on the player's own cards and under the
    // turn bar (found playing Ultron, 2026-11-24); the waiting cards find a clear spot around the row it joins.
    const asideEnemies = rowBeforeWaiting
      ? otherEnemies.filter((card) => !rowBeforeWaiting.has(card.id) && !card.drone)
      : [];
    const rowEnemies = otherEnemies.filter((card) => !asideEnemies.includes(card));
    if (rowEnemies.length) {
      const bounds = (card: TableCard, x: number, y: number, width: number, tabs: number) => {
        const elevation = 0.05 + tabs * 0.035;
        const root = this._layoutCard;
        root.position.copy(this._point(x, y, elevation));
        root.scale.setScalar(this._point(x + width, y, elevation).x - root.position.x);
        root.rotation.x = flat;
        return this._anchor(root, card.landscape);
      };
      const villainBoosts = [...this._encounters.values()].filter(
        (card) => card.boostFor === state.villain.id && card.id !== this._revealing,
      ).length;
      const boostWidth = boostCardWidth(villainWidth, w, h);
      const left =
        bounds(state.villain, w * 0.5, h * 0.237, villainWidth, villainTabs).right +
        (villainBoosts ? boostWidth * (0.7 + (villainBoosts - 1) * 0.3) : 0);
      const minionStep = schemeScale * (HEIGHT + 0.36);
      // The row ends at the encounter piles' edge, taken as far back as a pile or a second row of minions stands: the
      // further back, the further in that edge comes on screen (Klaw's fourth Master of Evil slid under the discard).
      const rightOf = (of: typeof piles) => {
        const deck = encounterPile(of.deckY, of.width, of.out);
        const depths = [deck.position.z, schemeOrigin.z - minionStep / 2];
        if (discarded) depths.push(encounterPile(of.discardY, of.width, of.out).position.z);
        return Math.min(...depths.map((z) => this._project(deck.position.x - deck.scale * 0.5, 0.025, z).x));
      };
      const footprintOf = (card: TableCard) => {
        const tabs = state.enemyCards.filter((c) => c.attachedTo === card.id).length;
        return { tabs, footprint: (card.landscape ? HEIGHT : 1) + TAB * tabs };
      };
      const fullRoom = (cards: readonly TableCard[]) =>
        cards.reduce((total, card) => total + enemyCardWidth * footprintOf(card).footprint, 0) +
        rowGap * (cards.length + 1);
      const screenY = (z: number) =>
        (1 - this._scratch.set(schemeOrigin.x, schemeElevation, z).project(this._camera).y) * this._canvasHeight * 0.5 -
        this._extension;
      // One too many for the row at full size: it stands on the villain's other side instead, past the schemes, where
      // the mat is free, so the minions stay one row (Adam, 2026-11-24: "don't be afraid to use the other side ...
      // like a real player would on the table"). The table reaches as far left as the encounter piles reach right, so
      // a card there never makes it smaller.
      const schemesLeft = Math.min(
        ...Array.from(
          { length: schemeRows },
          (_, row) =>
            this._project(
              schemeOrigin.x - (schemeColumns - 1) * schemeColumn - (schemeScale * HEIGHT) / 2,
              schemeElevation,
              schemeOrigin.z + schemeDrop - row * schemeStep,
            ).x,
        ),
      );
      const villainLine = this._point(w * 0.5, h * 0.237, 0).x;
      // How far left the table reaches: as far as the encounter piles reach right.
      const farLeft = (of: typeof piles) => {
        const deck = encounterPile(of.deckY, of.width, of.out);
        return this._project(2 * villainLine - (deck.position.x + deck.scale * 0.5), schemeElevation, schemeOrigin.z).x;
      };
      const roomPastSchemes = (card: TableCard, of: typeof piles) =>
        schemesLeft - farLeft(of) >= enemyCardWidth * footprintOf(card).footprint + rowGap * 1.5;
      const standPastSchemes = (card: TableCard) => {
        const { tabs, footprint } = footprintOf(card);
        const x = schemesLeft - rowGap - (enemyCardWidth * footprint) / 2 + (enemyCardWidth * TAB * tabs) / 2;
        const { left: cardLeft, right: cardRight } = bounds(card, x, enemyRow, enemyCardWidth, tabs);
        poseEnemy(card, x - ((cardLeft + cardRight) / 2 - x), enemyRow, enemyCardWidth);
      };
      const row = rowEnemies;
      const lastOne = row[row.length - 1]!;
      const oneRow = (of: typeof piles) => row.length < 2 || fullRoom(row) <= rightOf(of) - left;
      const leftFits = (of: typeof piles) =>
        fullRoom(row.slice(0, -1)) <= rightOf(of) - left && roomPastSchemes(lastOne, of);
      // A row too long for the room first stands the piles out in the corner (above), full size; failing that they
      // shrink in place if that makes room for the row, or stay as they are while one minion stands past the schemes.
      // Only minions that need two rows anyway have the piles both shrink and stand out, for the most room.
      if (!oneRow(piles)) {
        const out = pilesOf(true, true);
        const small = pilesOf(false);
        if (oneRow(out)) piles = out;
        else if (oneRow(small)) piles = small;
        else if (!leftFits(piles)) piles = pilesOf(false, true);
        encounterGoal = encounterPile(piles.deckY);
      }
      const right = rightOf(piles);
      const overflow = !oneRow(piles);
      const toLeft = overflow && leftFits(piles);
      // More than that: a block of two rows, centred on the villain's middle like a block of schemes on his other side,
      // before any of them shrinks (Adam, 2026-11-24: "they should be almost the same as ... when we've got 4
      // schemes"). The rows are a minion's height apart, with room for its health below.
      const twoRows = overflow && !toLeft;
      const inRow = toLeft ? row.slice(0, -1) : row;
      const near = twoRows ? inRow.slice(0, Math.ceil(inRow.length / 2)) : inRow;
      const far = twoRows ? inRow.slice(near.length) : [];
      if (toLeft) standPastSchemes(lastOne);
      const sizeRow = (row: readonly TableCard[], rowY: number) => {
        // Each minion stands full size with the row's gap either side, the same gap as the schemes keep on the
        // villain's other side. A crowded row shrinks its cards and its gaps together, so they stay as close as
        // full-size ones: shrinking the cards alone left small minions standing far apart (Adam, 2026-11-26: "it
        // makes the minions really small").
        const sized = row.map((card) => {
          const { tabs, footprint } = footprintOf(card);
          return { card, tabs, footprint, width: enemyCardWidth, across: enemyCardWidth * footprint };
        });
        const cards = sized.reduce((total, { across }) => total + across, 0);
        const shrink = Math.min(1, (right - left) / (cards + rowGap * (sized.length + 1)));
        for (const one of sized) {
          one.width *= shrink;
          one.across *= shrink;
        }
        // How wide a minion with nothing under it stands in this row, in table units: the rows of a block share the
        // smaller of the two (below).
        const perPixel = (this._point(right, rowY, 0.05).x - this._point(left, rowY, 0.05).x) / (right - left);
        return { rowY, sized, perPixel, plain: enemyCardWidth * shrink * perPixel };
      };
      const layRow = ({ rowY, sized }: ReturnType<typeof sizeRow>, gap: number) => {
        let cursor = left + gap;
        sized.forEach(({ card, tabs, width, across }) => {
          const center = cursor + across / 2;
          cursor += across + gap;
          const x = center + (width * TAB * tabs) / 2;
          const { left: cardLeft, right: cardRight } = bounds(card, x, rowY, width, tabs);
          const perspectiveOffset = (cardLeft + cardRight) / 2 - x;
          poseEnemy(card, x - perspectiveOffset, rowY, width);
        });
      };
      // A block of two rows keeps its minions one size: the row with fewer cards (or further back, where the same
      // screen width is a bigger card) would otherwise come out bigger than the crowded one (Adam, 2026-11-24: Armored
      // Guard alone in the back row stood far bigger than the two minions in front of it).
      const block = (step: number) => {
        const nearRow = twoRows ? screenY(schemeOrigin.z + step / 2) : enemyRow;
        const rows = [
          sizeRow(near, nearRow),
          ...(far.length ? [sizeRow(far, screenY(schemeOrigin.z - step / 2))] : []),
        ];
        return { rows, shared: Math.min(...rows.map((row) => row.plain)) };
      };
      let minions = block(minionStep);
      // The rows stand as far apart as their own minions need, a minion's height and its health below, not a full-size
      // card's: shrunk to fit, they left a band of bare mat between the rows (Adam, 2026-11-26). The health label is
      // a fixed size on screen, so its room is kept whole however small the minions (a phone's are tiny).
      if (twoRows) {
        const label = Math.max(schemeScale * 0.36, 32 * minions.rows[minions.rows.length - 1]!.perPixel);
        const height = schemeScale * HEIGHT * Math.min(1, minions.shared / schemeScale);
        minions = block(Math.min(minionStep, height + label));
      }
      for (const row of minions.rows) {
        const size = Math.min(1, minions.shared / (enemyCardWidth * row.perPixel));
        for (const one of row.sized) {
          one.width = Math.min(one.width, minions.shared / row.perPixel);
          one.across = one.width * one.footprint;
        }
        layRow(row, rowGap * size);
      }
    }
    // Encounter cards dealt facedown before the villain phase lie right of the middle, on the open mat. Where cards in
    // play already stand there (a row of minions), they lie in the first clear spot further down instead, never on
    // top of or inside a card (Adam, 2026-11-23: "just play it in a nearby space").
    const waitingCount = [...this._encounters.values()].filter(
      (card) => card.id !== this._revealing && !this._parked.has(card.id) && !card.boostFor,
    ).length;
    const waitingWidth = waitingCardWidth(w, h);
    const standing = [state.villain, ...schemes, ...rowEnemies].flatMap((card) => {
      const pose = enemyPoses.get(card.id);
      if (!pose) return [];
      const across = pose.width * (card.landscape ? HEIGHT : 1);
      const tall = pose.width * (card.landscape ? 1 : HEIGHT) * 0.85;
      // With room below for its health label.
      return [
        { left: pose.x - across / 2, right: pose.x + across / 2, top: pose.y - tall / 2, bottom: pose.y + tall * 0.75 },
      ];
    });
    // The player's own row is laid out further down, but where it will stand follows from its cards alone: a waiting
    // encounter card keeps off it as well as off the minions (it lay across Interrogation Room, 2026-11-24).
    let playerRowLeft = w / 2;
    {
      const permanents = state.inPlay.filter((c) => c.id !== state.staged?.id);
      const shown = [state.hero, ...permanents.filter((card) => card.type !== "upgrade" || card.showAsFullCard)];
      const footprints = shown.map((card) => (card.exhausted !== card.landscape ? HEIGHT : 1));
      const tabs = permanents.filter(isTuckedUpgrade).length * TAB * (state.hero.exhausted ? 1 / HEIGHT : 1);
      const gap = shown.length > 5 ? 0.16 : 0.28;
      const across = tabs + footprints.reduce((total, width) => total + width, 0) + gap * (shown.length - 1);
      const playWidth = Math.min(w * 0.1134, h * 0.133, (w * 0.62) / across);
      const half = (across * playWidth) / 2;
      playerRowLeft = w / 2 - half;
      standing.push({
        left: w / 2 - half,
        right: w / 2 + half,
        top: h * 0.532 - playWidth * HEIGHT * 0.5,
        bottom: h * 0.532 + playWidth * HEIGHT * 0.62,
      });
    }
    // The piles at the mat's sides, each with its count below it: the player's deck and discard pile, and the
    // encounter deck and discard pile. A waiting card that fell back to the left of the player's row lay over the
    // right edge of the player's deck (found playing Ultron, 2026-11-24).
    const pileHalf = playerPileWidth * 0.555;
    const pileLabel = h * 0.045;
    const playerDeckRight = w * 0.5 - pileSpread + playerPileWidth / 2;
    standing.push(
      {
        left: w * 0.5 - pileSpread - playerPileWidth / 2,
        right: playerDeckRight,
        top: pileY - pileHalf - playerPileWidth * 0.1,
        bottom: pileY + pileHalf + pileLabel,
      },
      { left: pileX - playerPileWidth / 2, right: w, top: discardTop, bottom: pileY + pileHalf + pileLabel },
      ...[piles.deckY, ...(discarded ? [piles.discardY] : [])].map((y) => ({
        left: pileX - piles.width / 2,
        right: w,
        top: y - piles.width * 0.555,
        bottom: y + piles.width * 0.555 + pileLabel,
      })),
    );
    const fanned = Math.max(0, Math.min(3, waitingCount) - 1);
    // Lying raised over the table, the cards show a little bigger once it is fitted: room is kept for that.
    const waitingAt = ({ x, y, fan }: { x: number; y: number; fan: number }) => ({
      left: x - waitingWidth * 0.6,
      right: x + fanned * fan + waitingWidth * 0.6,
      top: y - waitingWidth * HEIGHT * 0.55,
      bottom: y + waitingWidth * HEIGHT * 0.55,
    });
    // Left of the player's row, the cards lie in the middle of the open mat between it and the player's deck, fanned
    // closer if need be so they all fit there.
    const leftRoom = playerRowLeft - playerDeckRight - waitingWidth * 0.24;
    const leftFan = Math.max(waitingWidth * 0.12, Math.min(w * 0.034, fanned ? (leftRoom - waitingWidth) / fanned : 0));
    const leftX = (playerDeckRight + playerRowLeft) / 2 - (fanned * leftFan) / 2;
    const overlap = (a: ReturnType<typeof waitingAt>) =>
      standing.reduce(
        (total, b) =>
          total +
          Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
            Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)),
        0,
      );
    // Right of the middle first, going down the mat; with minions in two rows above and a full row of the player's
    // cards below, the open mat left of the player's row (between it and the player's deck) is the nearest clear spot.
    const waitingSpot = !waitingCount
      ? { x: w * WAITING_X, y: h * 0.26, fan: w * 0.034 }
      : [
          ...[0.26, 0.34, 0.42, 0.5].map((share) => ({ x: w * WAITING_X, y: h * share, fan: w * 0.034 })),
          ...[0.5, 0.56].map((share) => ({ x: leftX, y: h * share, fan: leftFan })),
          // Failing those (a phone, where the player's deck stands right against the row), any open patch of mat
          // between the villain's row and the player's, nearest the middle first.
          ...[0.36, 0.4, 0.32].flatMap((share) =>
            [0.5, 0.4, 0.6, 0.3, 0.7].map((x) => ({
              x: w * x - (fanned * waitingWidth * 0.3) / 2,
              y: h * share,
              fan: waitingWidth * 0.3,
            })),
          ),
        ].reduce((best, spot) => (overlap(waitingAt(spot)) < overlap(waitingAt(best)) ? spot : best));
    const waitingY = waitingSpot.y;
    const waitingIds: string[] = [];
    // A minion that comes out while they wait stands just below them.
    asideEnemies.forEach((card, i) => {
      const width = enemyCardWidth * 0.85;
      poseEnemy(card, waitingSpot.x + width * (0.2 + i * 1.2), waitingY + h * 0.14, width);
    });
    let waiting = 0;
    // Where the revealed card stands on screen while it is held up, so a card being paid for keeps clear of it.
    let revealRect: { x: number; y: number; halfWidth: number; halfHeight: number } | null = null;
    let revealPose: { id: string; y: number; width: number; across: number } | null = null;
    const boosts = new Map<string, number>();
    for (const card of this._encounters.values()) {
      const host = card.boostFor ? enemyPoses.get(card.boostFor) : undefined;
      // Facedown cards come and go each villain phase: they lie on the table but never move the fit.
      if (card.id !== this._revealing) onBoard.add(card.id);
      if (card.id === this._revealing) {
        // One size for every reveal (Adam, 2026-11-21: the held one was too big, the one with a question too small),
        // whether it waits to be read, asks a question or just plays out: readable, never crowding the table. It ends
        // a little above the turn bar's room over the hand, so a question never presses up against it.
        // On a phone the turn bar sits below the table, not over the hand: there the card keeps its usual height.
        const floor = w >= 741 ? this._handTop.resting - QUESTION_ROOM - 28 : 0;
        let width = Math.min(h * 0.32, w * 0.27);
        const half = card.landscape ? 0.5 : 0.7;
        if (floor > 0) width = Math.max(h * 0.2, Math.min(width, (floor - 16) / (half * 2)));
        let y = Math.max(h * (w < 550 ? 0.3 : 0.38), 16 + width * half);
        if (floor > 0) y = Math.max(16 + width * half, Math.min(y, floor - width * half));
        this._pose(card.id, w * 0.5, y, width, 1.75, this._camera.rotation.x);
        revealPose = { id: card.id, y, width, across: card.landscape ? HEIGHT : 1 };
        revealRect = {
          x: w * 0.5,
          y,
          halfWidth: (width * (card.landscape ? HEIGHT : 1)) / 2,
          halfHeight: (width * (card.landscape ? 1 : HEIGHT)) / 2,
        };
      } else if (this._parked.has(card.id)) {
        // Standing just right of the villain (past any boost card tucked under its edge), turned to the player like
        // a held card but small, raised over anything in that row so the labels it covers hide behind it.
        const villain = enemyPoses.get(state.villain.id)!;
        const width = Math.min(villain.width * 0.6, h * 0.2);
        // Klaw's attacks fan two boost cards out from under him, each 0.3 of a card further right: clear them all.
        const boostsOut = [...this._encounters.values()].filter((other) => other.boostFor === state.villain.id).length;
        const boostReach = boostsOut ? boostCardWidth(villain.width, w, h) * (0.55 + (boostsOut - 1) * 0.3) : 0;
        const x = Math.min(w - 12 - width * 0.5, villain.x + villain.width * 0.5 + boostReach + width * 0.62);
        this._pose(card.id, x, villain.y + width * 0.12, width, 1.2, this._camera.rotation.x, -0.05);
      } else if (card.boostFor && host) {
        // A boost card waits facedown beside the enemy it was dealt to, tucked under its right edge, until the
        // activation turns it up.
        const stacked = boosts.get(card.boostFor) ?? 0;
        boosts.set(card.boostFor, stacked + 1);
        const width = boostCardWidth(host.width, w, h);
        this._pose(
          card.id,
          host.x + host.width * 0.5 + width * (0.14 + stacked * 0.3),
          host.y + host.width * 0.2,
          width,
          0.02 + stacked * 0.008,
          flat,
          -0.13,
        );
      } else {
        waitingIds.push(card.id);
        this._pose(
          card.id,
          waitingSpot.x + (waiting++ % 3) * waitingSpot.fan,
          waitingY,
          waitingCardWidth(w, h),
          // Above anything it lands over, a token on a card included: it only waits there for a moment (Adam,
          // 2026-11-24: it went under a player card's token).
          0.42 + waiting * 0.045,
          flat,
        );
      }
    }
    // Cards turned up off the deck stand in a row in the middle, above the hand; the ones being kept rise a little.
    if (this._deckReveal.length) {
      const count = this._deckReveal.length;
      const floor = this._handTop.resting - 24;
      let width = Math.min(h * 0.3, (w * 0.8) / (count * 1.22));
      if (floor > 0) width = Math.max(h * 0.12, Math.min(width, (floor - 16) / 1.6));
      let y = Math.max(16 + width * 0.8, h * 0.42);
      if (floor > 0) y = Math.min(y, floor - width * 0.7);
      this._deckReveal.forEach((card, index) => {
        const x = w * 0.5 + (index - (count - 1) / 2) * width * 1.22;
        const rise = this._deckPicks.has(card.id) ? width * 0.1 : 0;
        this._pose(card.id, x, y - rise, width, 1.75 + index * 0.01, this._camera.rotation.x);
      });
    }
    // Cards lying facedown under an enemy card (Highway Robbery's) show a strip of their back past its left edge.
    this._underIds.clear();
    const underCount = new Map<string, number>();
    // The `index`th card under `hostId`: shoved under its left edge so a strip of its back shows, turned to lie the
    // way the host lies, a little below it.
    const poseUnder = (id: string, hostId: string, index: number) => {
      const host = enemyPoses.get(hostId);
      const landscape = !!state.enemyCards.find((card) => card.id === hostId)?.landscape;
      if (!host) return;
      // Fitted to the screen with the rest of the table, so it stays where its host ends up.
      onBoard.add(id);
      const across = (landscape ? HEIGHT : 1) * host.width;
      this._pose(
        id,
        host.x - across * (0.2 + index * 0.08),
        host.y,
        host.width * 0.97,
        0.02 - index * 0.004,
        flat,
        (landscape ? Math.PI / 2 : 0) + 0.025 + index * 0.03,
      );
    };
    for (const card of state.under ?? []) {
      const piece = this._pieces.get(card.id);
      if (!card.under || !enemyPoses.has(card.under) || !piece || this._stashing.has(card.id)) continue;
      this._underIds.add(card.id);
      const index = underCount.get(card.under) ?? 0;
      underCount.set(card.under, index + 1);
      if (this._flights.get(card.id)?.kind !== "draw") poseUnder(card.id, card.under, index);
    }
    // Cards on their way facedown into a deck rest on its top; cards going under a card lie just beneath it.
    for (const [id, { to }] of this._stashing) {
      const piece = this._pieces.get(id);
      if (!piece) continue;
      if (typeof to === "object") {
        if (!enemyPoses.has(to.under)) continue;
        poseUnder(id, to.under, underCount.get(to.under) ?? 0);
        underCount.set(to.under, (underCount.get(to.under) ?? 0) + 1);
      } else {
        const slot = to === "deck" ? this._deckSlot : this._encounterSlot;
        const back = to === "deck" ? this._deckBack : this._encounterBack;
        const position = slot.position.clone();
        position.y += back.position.z * slot.scale.x + 0.03;
        piece.target = { position, scale: slot.scale.x, pitch: slot.rotation.x, roll: 0 };
      }
    }
    const permanents = state.inPlay.filter((c) => c.id !== state.staged?.id);
    if (state.staged && !state.stagedOverEnemies && ["ally", "support", "upgrade"].includes(state.staged.type))
      permanents.push(state.staged);
    // An upgrade on an ally (Inspired) is tucked under that ally, as the hero's are under the hero.
    const onAlly = (card: TableCard) =>
      !!card.attachedTo && card.attachedTo !== state.hero.id && permanents.some((host) => host.id === card.attachedTo);
    // An encounter attachment on the player's own cards (All Tied Up, Media Coverage on the hero) is tucked under its
    // host the same way, its tab showing: it has no enemy to stand under.
    const onYours = state.enemyCards.filter(
      (card) => card.attachedTo === state.hero.id || permanents.some((host) => host.id === card.attachedTo),
    );
    const upgrades = [
      ...permanents.filter((card) => isTuckedUpgrade(card) && !onAlly(card)),
      ...onYours.filter((card) => card.attachedTo === state.hero.id),
    ];
    const allyUpgrades = new Map<string, TableCard[]>();
    for (const card of [...permanents.filter((each) => isTuckedUpgrade(each) && onAlly(each)), ...onYours])
      if (card.attachedTo !== state.hero.id)
        allyUpgrades.set(card.attachedTo!, [...(allyUpgrades.get(card.attachedTo!) ?? []), card]);
    const visibleUpgrades = permanents.filter((card) => card.type === "upgrade" && card.showAsFullCard);
    const row = [state.hero, ...visibleUpgrades, ...permanents.filter((card) => card.type !== "upgrade")];
    const tabsOf = (card: TableCard) =>
      (allyUpgrades.get(card.id)?.length ?? 0) * TAB * (card.exhausted ? 1 / HEIGHT : 1);
    const allyTabs = row.reduce((total, card) => total + tabsOf(card), 0);
    this._heroShadow.visible = upgrades.some((card) => card.id !== state.staged?.id);
    this._heroShadow.position.z = -0.006 * upgrades.length - 0.004;
    // Airborne cards can sweep over their neighbours. Space the row for their settled poses.
    const footprints = row.map((card) => (card.exhausted !== card.landscape ? HEIGHT : 1));
    const tabScale = state.hero.exhausted ? 1 / HEIGHT : 1;
    // A busy row closes up before its cards shrink.
    const gap = row.length > 5 ? 0.16 : 0.28;
    const rowWidth =
      upgrades.length * TAB * tabScale +
      allyTabs +
      footprints.reduce((total, width) => total + width, 0) +
      gap * (row.length - 1);
    const playWidth = Math.min(w * 0.1134, h * 0.133, (w * 0.62) / rowWidth);
    let left = (w - rowWidth * playWidth) / 2 + upgrades.length * TAB * tabScale * playWidth;
    const centers = footprints.map((width, i) => {
      // Room on its left for the tabs of anything tucked under it.
      left += tabsOf(row[i]!) * playWidth;
      const center = left + (width * playWidth) / 2;
      left += (width + gap) * playWidth;
      return center;
    });
    const first = centers[0]!;
    const rowY = h * 0.532;
    const posePermanent = (card: TableCard, x: number, elevation: number) => {
      onBoard.add(card.id);
      if (card.id === state.staged?.id) {
        this._pose(card.id, x, rowY - playWidth * 0.3, playWidth * 1.12, 1.15, flat + 0.12);
        // Where it will land, so the table is already fitted for it.
        const center = this._point(x, rowY, elevation);
        rest(center, this._point(x + playWidth, rowY, elevation).x - center.x, card.landscape);
      } else {
        const resting = this._tablePose(card.id, x, rowY, playWidth, elevation, flat);
        // Counted upright: turning sideways to exhaust, and back to ready, never moves a fitted table.
        rest(resting.center, resting.scale, card.landscape);
        if (card.exhausted) this._pieces.get(card.id)!.target.roll = -Math.PI / 2;
      }
    };
    const heroHalf = (playWidth * (state.hero.exhausted ? HEIGHT : 1)) / 2;
    upgrades.forEach((card, i) => {
      const width = playWidth * tabScale;
      const x = first - heroHalf + width * 0.5 - width * TAB * (upgrades.length - i);
      if (card.id === state.staged?.id) posePermanent(card, x, 0.05);
      else {
        this._tucked.set(card.id, { host: state.hero.id, depth: upgrades.length - i });
        this._pose(card.id, x, rowY - width * STAGGER * (upgrades.length - i), width, 0.045 + i * 0.035, flat);
        onBoard.add(card.id);
        const target = this._pieces.get(card.id)!.target;
        rest(target.position, target.scale, false);
      }
    });
    row.forEach((card, i) => {
      const under = i === 0 ? upgrades.length : (allyUpgrades.get(card.id)?.length ?? 0);
      posePermanent(card, centers[i]!, 0.08 + under * 0.035);
      const tucked = allyUpgrades.get(card.id);
      if (!tucked || i === 0) return;
      const half = (playWidth * (card.exhausted ? HEIGHT : 1)) / 2;
      const width = playWidth * (card.exhausted ? 1 / HEIGHT : 1);
      tucked.forEach((upgrade, j) => {
        const depth = tucked.length - j;
        const x = centers[i]! - half + width * 0.5 - width * TAB * depth;
        // Still being paid for: it waits lifted where it will go, as the hero's upgrades do.
        if (upgrade.id === state.staged?.id) return posePermanent(upgrade, x, 0.05);
        this._tucked.set(upgrade.id, { host: card.id, depth });
        this._pose(upgrade.id, x, rowY - width * STAGGER * depth, width, 0.045 + j * 0.035, flat);
        onBoard.add(upgrade.id);
        const target = this._pieces.get(upgrade.id)!.target;
        rest(target.position, target.scale, false);
      });
    });
    const held = state.hand.filter((card) => card.id !== state.staged?.id);
    // A card being dragged along the hand: the others make room for it at the slot under it.
    const dragged = this._press?.dragging && this._dropSlot !== null ? this._press.id : null;
    const hand = dragged ? moveInHand(held, dragged, this._dropSlot!) : held;
    const handLeft = 14;
    // A phone's hand overlaps more so each card stays big enough to read; a hovered card lifts clear.
    const spread = w < 550 ? 0.6 : 1.03;
    // The hand is centred on the whole table and sized for its full width; the turn corner sits over its end.
    const { sunk } = this._hand;
    // A sunk hand keeps the card size it had over a turn bar (the bar and its gap, 86px); otherwise the turn bar spans
    // the bottom under the hand, so keep its strip of the table clear, measured from the bar itself.
    const bottomMargin = sunk ? 86 : Math.max(40, this._bottomReserve + 10);
    const cardWidth = Math.min(
      Math.min(h * 0.215, (h * (w < 740 ? 0.4 : 0.36) - bottomMargin) / 1.5),
      (w - handLeft - 14) / (1 + Math.max(0, hand.length - 1) * spread),
      w * 0.245,
    );
    const center = (hand.length - 1) / 2;
    // Paying or picking from the hand lifts a sunk hand whole, so every card's resource icons and title show; so does
    // an either-or's "Choose one", where the player reads what could pay (`handUp`).
    const lifted = sunk && (!!state.paymentSources || !!state.handPick || !!state.handUp);
    const baseline = !sunk
      ? h - bottomMargin - cardWidth * 0.78
      : lifted
        ? h - 12 - cardWidth * 0.7
        : h - cardWidth * (SUNK_SHOWS - 0.7);
    // A hovered card lifts by the same small step wherever the hand sits.
    const lift = cardWidth * 0.17;
    // A raised card is drawn 1.09 times its size: its top sits 0.77 card widths over its centre.
    this._handTop = { resting: baseline - lift - cardWidth * 0.77, hovered: null };
    // Reserve room for a fully raised card, independently of hover or selection.
    this._paymentEdge = sunk ? baseline - lift - cardWidth * 0.77 - 8 : baseline - cardWidth * 1.0 - 8;
    const restPitch = this._camera.rotation.x + 0.1;
    const normal = new THREE.Vector3(0, -Math.sin(restPitch), Math.cos(restPitch));
    const eye = this._camera.position;
    const planeDistance = this._point(w * 0.5, baseline, 1.34)
      .sub(eye)
      .dot(normal);
    // Raised cards face the camera, so they get layers along its view instead: the hovered card nearest, then each
    // picked card a card's thickness behind the last, so neighbours never cut through each other.
    const forward = this._camera.getWorldDirection(new THREE.Vector3());
    const raisedDepth = this._point(w * 0.5, baseline - lift, 2.06)
      .sub(eye)
      .dot(forward);
    // A picked card keeps its layer when hovered: popping in front of a picked neighbour looks like the two clip.
    // The last one picked is in front, as it was while hovered when it was picked (Adam, 2026-11-26: a card picked
    // last went behind the one picked before it): `selected` comes in the order picked.
    const picked = state.selected.filter((id) => hand.some((card) => card.id === id));
    const pickedBehind = (id: string) => picked.length - 1 - picked.indexOf(id);
    // Hovering a sunk hand card shows it full size where it is, standing on the bottom edge, so it reads without the
    // card panel. Not while paying or picking from the hand, where the whole hand is up and a card only lifts a step.
    const zoomWidth = cardWidth * 1.45;
    this._zoom = null;
    const handCenter = Math.max(w * 0.5, handLeft + cardWidth * (0.5 + center * spread));
    this._handSlots = { center: handCenter, count: hand.length, step: cardWidth * spread };
    hand.forEach((card, i) => {
      const offset = i - center;
      const outward = center ? offset / center : 0;
      const hovered = this._hovered === card.id && !this._press?.dragging;
      const raised = hovered || state.selected.includes(card.id);
      const zoomed = hovered && sunk && !lifted && !this._question && !state.selected.includes(card.id);
      const restX = handCenter + offset * cardWidth * spread;
      const restY = baseline + outward ** 2 * cardWidth * 0.045;
      // Grown from its slot but kept on screen.
      const x = zoomed ? Math.min(Math.max(restX, zoomWidth / 2 + 8), w - zoomWidth / 2 - 8) : restX;
      const y = zoomed ? h - 8 - zoomWidth * 0.7 : restY - (raised ? lift : 0);
      const width = zoomed ? zoomWidth : cardWidth * (raised ? 1.09 : 1);
      if (hovered) {
        this._hoverFootprint = { x: restX, y: restY, width: cardWidth };
        this._handTop = { ...this._handTop, hovered: y - width * 0.7 };
      }
      if (zoomed) this._zoom = { id: card.id, handTop: baseline - cardWidth * 0.7 };
      this._pose(
        card.id,
        x,
        y,
        width,
        1.34 + i * 0.012 + (raised ? 0.72 : 0),
        // Keep a little perspective in the resting fan; lift the print square to the camera for reading.
        raised ? this._camera.rotation.x : restPitch,
        raised ? 0 : -outward * 0.066,
      );
      // Parallel layers along the camera ray keep every projected corner in place.
      const pose = this._pieces.get(card.id)!.target;
      const ray = pose.position.clone().sub(eye);
      const ratio = raised
        ? (raisedDepth + (picked.includes(card.id) ? pickedBehind(card.id) * 0.026 : -0.16) * pose.scale) /
          ray.dot(forward)
        : (planeDistance + i * 0.12 * pose.scale) / ray.dot(normal);
      pose.position.copy(eye).addScaledVector(ray, ratio);
      pose.scale *= ratio;
    });
    if (state.staged && state.stagedOverEnemies) {
      // Out of the hand and held up over the villain's side, in the open space beside the minions, until its host is chosen.
      onBoard.add(state.staged.id);
      this._pose(state.staged.id, w * 0.71, h * 0.5, playWidth * 1.1, 1.18, flat + 0.12);
    } else if (
      state.staged &&
      (this._power !== state.staged.id || this._powerAside) &&
      !permanents.includes(state.staged)
    ) {
      onBoard.add(state.staged.id);
      // Held up beside the hero while it is paid for, but never over a card that could pay for it (Web-Shooter):
      // right of the hero if that is clear, else left of the row, else up in the gap above the row.
      // Nor over a card the player must pick next (First Aid's target, the hero included).
      // Worked out once, when the card comes out of the hand, and kept until it is played: what could pay for it is
      // only known a moment after it is staged, and narrows to the cards picked once the cost is met, so choosing
      // afresh each time sent it to the middle, then left, then back to the middle as the bar filled (Adam,
      // 2026-11-23: "just go straight to the left"). Until the payment is known, any card in the row might pay.
      if (this._stagedSpot?.id !== state.staged.id)
        this._stagedSpot = { id: state.staged.id, sources: new Set(), spot: null, key: "" };
      const held = this._stagedSpot;
      if (!state.paymentSources) for (const card of row) if (card.id !== state.hero.id) held.sources.add(card.id);
      for (const id of [...(state.paymentSources ?? []), ...state.targets]) held.sources.add(id);
      const sources = held.sources;
      const stagedHalf = (playWidth * 1.12) / 2;
      // Nor under a revealed card held up full size (Enhanced Spider-Sense paid for while Shadow of the Past waits to
      // be cancelled, Adam 2026-11-21): the card being read stays on top and whole, the paid card waits beside it.
      const underReveal = (x: number, y: number) =>
        !!revealRect &&
        Math.abs(revealRect.x - x) < revealRect.halfWidth + stagedHalf + 10 &&
        Math.abs(revealRect.y - y) < revealRect.halfHeight + stagedHalf * HEIGHT;
      const covers = (x: number, y: number) =>
        underReveal(x, y) ||
        row.some((card, i) => {
          if (!sources.has(card.id) && !card.resourceAbility) return false;
          const half = (footprints[i]! * playWidth) / 2;
          return Math.abs(centers[i]! - x) < half + playWidth * 0.62 && Math.abs(rowY - y) < playWidth * 1.45;
        });
      const rowLeft = first - heroHalf - upgrades.length * TAB * tabScale * playWidth;
      const spots: [number, number][] = [
        [first + playWidth * 0.92, rowY - playWidth * 0.48],
        [rowLeft - playWidth * 0.75, rowY - playWidth * 0.48],
        [first, rowY - playWidth * 1.5],
      ];
      if (revealRect) {
        // Beside the revealed card, level with its lower half, on whichever side has room.
        const beside = revealRect.halfWidth + stagedHalf + 24;
        const y = revealRect.y + revealRect.halfHeight * 0.25;
        spots.push([revealRect.x + beside, y], [revealRect.x - beside, y]);
      }
      const onScreen = (x: number) => x - stagedHalf > 8 && x + stagedHalf < w - 8;
      // With no clear spot (a narrow screen) it stands beside the revealed card as far as the screen allows, partly
      // behind it: the revealed card is drawn on top either way (#render).
      const fallback: [number, number] = revealRect
        ? [Math.min(spots[3]![0], w - stagedHalf - 8), spots[3]![1]]
        : spots[2]!;
      // The same screen and the same revealed card: it stays where it went, unless it now covers a card to pick.
      // A revealed card coming up moves it beside that card; that card going away (cancelled by the card waiting here,
      // Enhanced Spider-Sense) leaves it where it is, so it flies from there to its discard pile rather than back
      // across the table first (Adam, 2026-11-24).
      const reveal = revealRect ? `${revealRect.x},${revealRect.y}` : "";
      const key = `${w}x${h}|${rowY}|${first}|${reveal}`;
      const sameScreen = held.key.slice(0, held.key.lastIndexOf("|")) === key.slice(0, key.lastIndexOf("|"));
      const kept =
        held.spot && sameScreen && (held.key === key || !reveal) && !covers(held.spot[0], held.spot[1])
          ? held.spot
          : null;
      const [x, y] =
        kept ??
        spots.find(([sx, sy], i) => (i !== 1 || sx > playWidth * 0.7) && onScreen(sx) && !covers(sx, sy)) ??
        fallback;
      held.spot = [x, y];
      held.key = key;
      const pinned = this._pinnedEvent?.id === state.staged.id ? this._pinnedEvent.pose : null;
      if (pinned) {
        const piece = this._pieces.get(state.staged.id);
        if (piece) piece.target = { ...pinned, position: pinned.position.clone() };
      } else this._pose(state.staged.id, x, y, playWidth * 1.12, 1.18, flat + 0.12);
    }
    const pileWidth = Math.min(w * 0.125, h * 0.125);
    const discardGoal = { position: base.clone(), scale: this._point(pileX + pileWidth, pileY, 0.025).x - base.x };
    const deckX = w * 0.5 - pileSpread,
      deckY = h * 0.505;
    const deckCenter = this._point(deckX, deckY, 0.025);
    const deckGoal = {
      position: deckCenter,
      scale: this._point(deckX + Math.min(w * 0.125, h * 0.125), deckY, 0.025).x - deckCenter.x,
    };
    const encounterDiscardGoal = encounterPile(piles.discardY);
    this._encounterDiscardSlot.visible = state.encounterDiscard.length > 0;
    // The piles are part of the table too. The encounter discard pile counts only once it holds a card: it stands
    // above the encounter deck, further back than the villain, and kept empty it held the whole table lower and
    // smaller under a band of bare mat (Adam, 2026-11-26: "if there is nothing there yet then no reason for it to
    // extend the mat"). The table eases down once, at the first encounter discard.
    if (!this._fittingPiles && rests.length) {
      // How far the cards reach either side of the villain's line, and where a pile just past that would stand.
      const middle = this._point(w * 0.5, h * 0.237, 0).x;
      const reach = Math.max(...rests.map((r) => Math.max(middle - r.x0, r.x1 - middle)));
      const pileHalf = (discardGoal.scale * 1.0) / 2;
      const wanted = this._project(middle + reach + discardGoal.scale * 0.45 + pileHalf, 0.025, base.z).x - w * 0.5;
      if (wanted < pileSpread - 8) {
        this._pileSpread = Math.max(w * 0.2, wanted);
        this._fittingPiles = true;
        try {
          this._layout();
        } finally {
          this._fittingPiles = false;
        }
        return;
      }
    }
    // A discard pile stands taller than its well (each card a little above the last), so its top card reaches further
    // up the screen: room is kept for that, so the mat's edge stays clear above it.
    const stackRoom = (count: number, scale: number) => scale * Math.min(0.3, 0.05 + 0.012 * count);
    rest(discardGoal.position, discardGoal.scale, false);
    rests[rests.length - 1]!.z0 -= stackRoom(state.discard.length, discardGoal.scale);
    rest(deckGoal.position, deckGoal.scale, false);
    rest(encounterGoal.position, encounterGoal.scale, false);
    if (state.encounterDiscard.length) {
      rest(encounterDiscardGoal.position, encounterDiscardGoal.scale, false);
      rests[rests.length - 1]!.z0 -= stackRoom(state.encounterDiscard.length, encounterDiscardGoal.scale);
    }
    this._fitTable(onBoard, rests, [
      [this._discardSlot, discardGoal],
      [this._deckSlot, deckGoal],
      [this._encounterSlot, encounterGoal],
      [this._encounterDiscardSlot, encounterDiscardGoal],
    ]);
    // The counts under the encounter piles are a fixed size on screen, while the room left for them grows and shrinks
    // with the table: on a phone, fitted smaller, the encounter deck's count still touched the player's discard pile.
    // Measured where everything now stands, a count short of room has the piles laid out once more with that much
    // extra above it.
    if (discarded && !this._roomingPiles) {
      const stageY = (x: number, y: number, z: number) =>
        (0.5 - this._scratch.set(x, y, z).project(this._camera).y / 2) * this._canvasHeight;
      const nearEdge = (goal: { position: THREE.Vector3; scale: number }) =>
        stageY(goal.position.x, goal.position.y, goal.position.z + (goal.scale * HEIGHT) / 2);
      const farEdge = (goal: { position: THREE.Vector3; scale: number }, rise: number) =>
        stageY(goal.position.x, goal.position.y + rise * goal.scale, goal.position.z - (goal.scale * HEIGHT) / 2);
      // The count's offset under its pile, its height and a little air (`placeLabels` in main.ts).
      const COUNT_ROOM = 4 + 22 + 5;
      const discardStack = 0.012 + Math.max(0, discardRoomFor - 1) * 0.023 + 0.025;
      const deckStock = 0.018 * Math.min(7, Math.max(1, state.encounterCount * 0.25)) + 0.002;
      const short = {
        deck: nearEdge(encounterGoal) + COUNT_ROOM - farEdge(discardGoal, discardStack),
        discard: nearEdge(encounterDiscardGoal) + COUNT_ROOM - farEdge(encounterGoal, deckStock),
      };
      // Screen pixels per layout pixel here: the encounter deck's width on screen over its width in the layout.
      const perPixel =
        (this._project(
          encounterGoal.position.x + encounterGoal.scale,
          encounterGoal.position.y,
          encounterGoal.position.z,
        ).x -
          this._project(encounterGoal.position.x, encounterGoal.position.y, encounterGoal.position.z).x) /
        piles.width;
      // A little over, as the piles standing further up make the table a touch smaller again.
      const wanted = (shortBy: number) => (shortBy > 0.5 ? (shortBy / perPixel) * 1.2 + 1 : 0);
      if (perPixel > 0 && (short.deck > 0.5 || short.discard > 0.5)) {
        this._pileRoom = { deck: wanted(short.deck), discard: wanted(short.discard) };
        this._roomingPiles = true;
        try {
          this._layout();
        } finally {
          this._roomingPiles = false;
        }
        return;
      }
    }
    // Cards waiting left of the player's row lie raised over the table, so once it is fitted they come out bigger
    // beside the deck and the row than the layout reckoned: measured where they now lie, they are centred in the open
    // mat between the player's deck and the row, fanned closer if that is what keeps them clear of both.
    if (waitingIds.length && waitingSpot.x === leftX) {
      const across = (target: { position: THREE.Vector3; scale: number }, scale = target.scale) => {
        const xs = [-0.5, 0.5].flatMap((dx) =>
          [-HEIGHT / 2, HEIGHT / 2].map(
            (dz) => this._project(target.position.x + dx * scale, target.position.y, target.position.z + dz * scale).x,
          ),
        );
        return { left: Math.min(...xs), right: Math.max(...xs) };
      };
      const targets = waitingIds.flatMap((id) => {
        const target = this._pieces.get(id)?.target;
        return target ? [target] : [];
      });
      const rowTargets = [...upgrades, ...row].flatMap((card) => {
        const target = this._pieces.get(card.id)?.target;
        return target && card.id !== state.staged?.id ? [target] : [];
      });
      if (targets.length && rowTargets.length) {
        const boxes = targets.map((target) => across(target));
        const cardWidth = boxes[0]!.right - boxes[0]!.left;
        const air = cardWidth * 0.08;
        const from = across(deckGoal).right + air;
        const to = Math.min(...rowTargets.map((target) => across(target).left)) - air;
        const n = targets.length;
        const fan =
          n > 1
            ? Math.max(
                cardWidth * 0.12,
                Math.min((boxes[n - 1]!.left - boxes[0]!.left) / (n - 1), (to - from - cardWidth) / (n - 1)),
              )
            : 0;
        const start = (from + to) / 2 - (cardWidth + fan * (n - 1)) / 2;
        targets.forEach((target, i) => {
          const { x, y, z } = target.position;
          const pixelsPerUnit = this._project(x + 0.1, y, z).x * 10 - this._project(x, y, z).x * 10;
          if (pixelsPerUnit > 0) target.position.x += (start + i * fan - boxes[i]!.left) / pixelsPerUnit;
        });
      }
    }
    // A revealed card asking the player to pick cards on the table steps aside, clear of them (`revealAside`).
    // Worked out once per question and screen size, then held: a pick lifted under the pointer grows a little, and
    // the card must not twitch with it.
    // Not while it only waits to be read: Breakin' & Takin', brought in by Rhino's second stage in the hero phase,
    // stood off to the left for the cards the player could pick before it came up (Adam, 2026-11-23). But always when
    // the revealed card itself asks for the pick (Caught Off Guard: "discard an upgrade or support"), so every card to
    // choose from shows clear of it (Adam, 2026-11-23: "you have to always be able to see what you're choosing").
    // The revealed card asking itself (Caught Off Guard, marked as the actor), or a question that came up after it
    // did; never the picks left over from before it (Adam, 2026-11-24: Breakin' & Takin' kept going left).
    const clearOf = state.asideFor ?? state.targets;
    const asking = this._actor === revealPose?.id || clearOf.join(",") !== this._revealStartTargets;
    if (revealPose && revealRect && clearOf.length && asking) {
      const key = `${revealPose.id}|${clearOf.join(",")}|${w}x${h}|${this._question}|${this._hand.sunk}`;
      const reveal = revealRect as { x: number; y: number; halfWidth: number; halfHeight: number };
      if (this._aside?.key !== key) {
        const picks = clearOf.flatMap((id) => {
          const box = id === revealPose!.id ? null : this._screenBox(id);
          return box ? [box] : [];
        });
        this._aside = {
          key,
          ...revealAside(
            {
              left: reveal.x - reveal.halfWidth,
              right: reveal.x + reveal.halfWidth,
              top: reveal.y - reveal.halfHeight,
              bottom: reveal.y + reveal.halfHeight,
            },
            picks,
            w,
          ),
        };
      }
      const aside = this._aside!;
      if (aside.x !== reveal.x || aside.y !== reveal.y || aside.scale !== 1)
        this._pose(revealPose.id, aside.x, aside.y, revealPose.width * aside.scale, 1.75, this._camera.rotation.x);
    }
    const base2 = discardGoal.position;
    const scale = discardGoal.scale;
    const encounterScale = encounterDiscardGoal.scale;
    state.encounterDiscard.forEach((card, index) => {
      const piece = this._pieces.get(card.id);
      if (!piece || this._encounters.has(card.id)) return;
      piece.target = {
        position: encounterDiscardGoal.position.clone(),
        pitch: flat,
        roll: card.landscape ? -Math.PI / 2 : 0,
        scale: encounterScale,
      };
      piece.target.position.y += encounterScale * (0.016 + 0.009 * index);
    });
    const encounterThickness = Math.min(7, Math.max(1, state.encounterCount * 0.25));
    this._encounterStock.visible = this._encounterBack.visible = state.encounterCount > 0;
    this._encounterStock.scale.z = encounterThickness;
    this._encounterBack.position.z = 0.018 * encounterThickness + 0.002;
    const thickness = Math.min(7, Math.max(1, state.deckCount * 0.22));
    this._deckStock.visible = this._deckBack.visible = state.deckCount > 0;
    this._deckStock.scale.z = thickness;
    this._deckBack.position.z = 0.018 * thickness + 0.002;
    if (state.discardOpen && this._viewedPile(state).length) {
      this._fanDiscard(this._viewedPile(state));
      return;
    }
    const pileIds = state.discard.map((card) => card.id).concat(this._discardDeal?.ids ?? []);
    pileIds.forEach((id, i) => {
      const piece = this._pieces.get(id);
      if (!piece) return;
      const position = base2.clone();
      position.y += (0.012 + i * 0.023) * scale;
      position.x += Math.min(i, 8) * scale * 0.008;
      piece.target = { position, pitch: flat, roll: 0, scale };
    });
    for (const id of pileIds) {
      const piece = this._pieces.get(id);
      if (piece) piece.rim.visible = !this._discardDeal && id === pileIds.at(-1) && this._hovered === id;
    }
    const top = pileIds.at(-1);
    if (!this._discardDeal && top && this._hovered === top && !this._flights.has(top)) {
      this._pieces.get(top)!.target.position.y += scale * 0.025;
    }
  }

  _fanDiscard(cards: readonly TableCard[]): void {
    const w = this._width,
      h = this._height;
    const columns = Math.min(cards.length, Math.max(3, Math.floor((w * 0.88) / 125)));
    const rows = Math.ceil(cards.length / columns);
    const width = Math.min(
      190,
      h * 0.285,
      (w * 0.86) / (1 + (columns - 1) * 0.88),
      Math.max(1, (h * 0.84) / rows - 24) / 1.72,
    );
    const rowStep = width * 1.72 + 22;
    cards.forEach((card, index) => {
      const row = Math.floor(index / columns);
      const rowSize = Math.min(columns, cards.length - row * columns);
      const offset = (index % columns) - (rowSize - 1) / 2;
      const outward = rowSize > 1 ? (2 * offset) / (rowSize - 1) : 0;
      const raised = this._hovered === card.id;
      const x = w * 0.5 + offset * width * 0.88;
      const y = h * 0.46 + (row - (rows - 1) / 2) * rowStep + outward ** 2 * width * 0.13;
      if (raised) this._hoverFootprint = { x, y, width };
      this._pose(
        card.id,
        x,
        y - (raised ? width * 0.07 : 0),
        width * (raised ? 1.045 : 1),
        2.6 + (index % columns) * 0.075 + (raised ? 0.6 : 0),
        this._camera.rotation.x,
        raised ? 0 : -outward * 0.11,
      );
    });
  }

  _equipPose(piece: Piece, from: Pose, progress: number): void {
    const { root, target } = piece;
    const enemyHost =
      piece.card.attachedTo && this._state!.enemyCards.some((c) => c.id === piece.card.id)
        ? this._pieces.get(piece.card.attachedTo)
        : undefined;
    if (enemyHost) {
      // An attachment going under the villain (Armored Rhino Suit): one arc from where it was revealed to the table
      // just past the villain's left edge, then a flat slide in under him, like a boost card. Swept round the side
      // and dropped there, it crossed in front of him and seemed to slip through him (Adam, 2026-11-23).
      const { fly, hop, slide } = tuckPath(progress);
      const landing = this._clearLanding(piece, piece.card.attachedTo!, TUCK_LANDING);
      if (slide > 0) root.position.lerpVectors(landing, target.position, slide);
      else {
        root.position.lerpVectors(from.position, landing, fly);
        const distance = Math.hypot(landing.x - from.position.x, landing.z - from.position.z);
        root.position.y += hop * Math.max(0.7, distance * 0.18);
      }
      root.rotation.set(
        THREE.MathUtils.lerp(from.pitch, target.pitch, fly),
        0,
        THREE.MathUtils.lerp(from.roll, target.roll, fly),
      );
      root.scale.setScalar(THREE.MathUtils.lerp(from.scale, target.scale, fly));
      return;
    }
    const sweep = THREE.MathUtils.smoothstep(progress, 0, 0.43);
    const lower = THREE.MathUtils.smoothstep(progress, 0.38, 0.68);
    const slide = THREE.MathUtils.smoothstep(progress, 0.68, 1);
    const tabs =
      piece.card.attachedTo && this._state!.enemyCards.some((c) => c.id === piece.card.id)
        ? this._state!.enemyCards.filter((card) => card.attachedTo === piece.card.attachedTo).length
        : this._state!.inPlay.filter(isTuckedUpgrade).length;
    // Clear even the outermost existing tab before descending to the stack's height.
    const clearance = Math.max(from.scale, target.scale) * (1.12 + tabs * TAB);
    const outsideX = target.position.x - clearance;
    root.position.set(
      THREE.MathUtils.lerp(from.position.x, outsideX, sweep) + clearance * slide,
      THREE.MathUtils.lerp(from.position.y, target.position.y, lower) + Math.sin(sweep * Math.PI) * target.scale * 0.16,
      THREE.MathUtils.lerp(from.position.z, target.position.z, lower) - Math.sin(sweep * Math.PI) * target.scale * 0.22,
    );
    root.rotation.set(
      THREE.MathUtils.lerp(from.pitch, target.pitch, sweep),
      0,
      THREE.MathUtils.lerp(from.roll, target.roll, sweep) + Math.sin(sweep * Math.PI) * 0.08,
    );
    root.scale.setScalar(THREE.MathUtils.lerp(from.scale, target.scale, sweep));
  }

  /** The usual path of a flight of `kind` from `from` to `target` (as the flight loop moves it), moment by moment. */
  _flightPath(kind: Flight["kind"], from: Pose, target: Pose): (progress: number) => FlightPose {
    return (progress) => {
      const t = kind === "place" ? Math.min(1, progress / PLACE_CONTACT) ** 2 : easeOutCubic(progress);
      const position = new THREE.Vector3().lerpVectors(from.position, target.position, t);
      if (kind === "place") {
        const settle = Math.max(0, (progress - PLACE_CONTACT) / (1 - PLACE_CONTACT));
        position.y += Math.sin(Math.PI * settle) * (1 - settle) * 0.24;
      } else position.y += Math.sin(Math.PI * progress) * (kind === "discard" ? 0.95 : 0.46);
      return {
        position,
        pitch: THREE.MathUtils.lerp(from.pitch, target.pitch, t),
        roll: THREE.MathUtils.lerp(from.roll, target.roll, t),
        scale: THREE.MathUtils.lerp(from.scale, target.scale, t),
      };
    };
  }

  /** The way for `piece`, setting off from `from`, round the cards held up in the air (`flight-route.ts`). */
  _routeFor(id: string, piece: Piece, from: Pose, kind: Flight["kind"]): FlightRoute {
    const held: CardRect[] = [];
    const ids = new Set([...this._parked, this._revealing, ...this._deckReveal.map((card) => card.id)]);
    for (const other of ids) {
      const holder = other && other !== id ? this._pieces.get(other) : undefined;
      if (!holder?.root.visible) continue;
      held.push({ ...holder.target, ...this._halfSize(holder) });
    }
    const { halfWidth, halfHeight } = this._halfSize(piece);
    return routeFlight(this._flightPath(kind, from, piece.target), piece.target, halfWidth, halfHeight, held);
  }

  /** Half a card's face across and up, before its scale (a landscape card is the wider). */
  _halfSize(piece: Piece): { halfWidth: number; halfHeight: number } {
    const geometry = piece.face.geometry;
    if (!geometry.boundingBox) geometry.computeBoundingBox();
    const box = geometry.boundingBox!;
    return { halfWidth: (box.max.x - box.min.x) / 2, halfHeight: (box.max.y - box.min.y) / 2 };
  }

  /**
   * Where a card going under `hostId` lands on the mat before sliding in: just past one of the host's edges, the left
   * first, then in front, the right and behind, whichever has no other card lying there. Landing just left of a minion
   * put it on the villain beside it, and it slid through him on its way in (Adam, 2026-11-23: "make sure that things
   * that are sliding like this don't go through the thing that they're passing over").
   *
   * `straight`: the side it goes in by, clear or not. A boost card only waits a moment before it is turned up, so it
   * flies from the encounter deck straight to the villain's right edge and slides under, overlapping a minion standing
   * there if need be, rather than going round to another side (Adam, 2026-11-26). It lies low, so it slides under that
   * minion as it does under the villain.
   */
  _clearLanding(piece: Piece, hostId: string, out: THREE.Vector3, straight = false): THREE.Vector3 {
    const { target } = piece;
    const host = this._pieces.get(hostId)?.target;
    out.copy(target.position);
    if (!host) return out;
    const footprint = (pose: Pose) => {
      const sideways = Math.abs(Math.sin(pose.roll)) > 0.7;
      return { across: pose.scale * (sideways ? HEIGHT : 1), deep: pose.scale * (sideways ? 1 : HEIGHT) };
    };
    const own = footprint(target);
    const room = footprint(host);
    const margin = target.scale * 0.08;
    const others: { x: number; z: number; across: number; deep: number }[] = [];
    for (const [id, other] of this._pieces) {
      if (other === piece || id === hostId || this._tucked.get(id)?.host === hostId) continue;
      // Only cards lying on the mat: not the hand or a card held up in the air.
      if (!other.root.visible || other.target.position.y > 0.6) continue;
      others.push({ x: other.target.position.x, z: other.target.position.z, ...footprint(other.target) });
    }
    const overlap = (x: number, z: number) =>
      others.reduce(
        (total, o) =>
          total +
          Math.max(
            0,
            Math.min(x + own.across / 2, o.x + o.across / 2) - Math.max(x - own.across / 2, o.x - o.across / 2),
          ) *
            Math.max(0, Math.min(z + own.deep / 2, o.z + o.deep / 2) - Math.max(z - own.deep / 2, o.z - o.deep / 2)),
        0,
      );
    const sideX = (room.across + own.across) / 2 + margin;
    const sideZ = (room.deep + own.deep) / 2 + margin;
    const spots: [number, number][] = [
      [Math.min(target.position.x, host.position.x - sideX), target.position.z],
      [target.position.x, Math.max(target.position.z, host.position.z + sideZ)],
      [Math.max(target.position.x, host.position.x + sideX), target.position.z],
      [target.position.x, Math.min(target.position.z, host.position.z - sideZ)],
    ];
    // A card going under the right-hand edge (a boost card) tries the right side first.
    if (target.position.x > host.position.x) [spots[0], spots[2]] = [spots[2]!, spots[0]!];
    if (straight) {
      out.x = spots[0]![0];
      out.z = spots[0]![1];
      return out;
    }
    let best = spots[0]!;
    let least = Infinity;
    for (const spot of spots) {
      const amount = overlap(spot[0], spot[1]);
      if (amount < least - 1e-6) {
        least = amount;
        best = spot;
      }
      if (amount === 0) break;
    }
    out.x = best[0];
    out.z = best[1];
    return out;
  }

  readonly _forward = new THREE.Vector3();
  readonly _goal = new THREE.Vector3();

  /** Slide a card along its line of sight to its target's depth: unchanged on screen, but already in its layer. */
  _holdDepth(piece: Piece): void {
    const eye = this._camera.position;
    const forward = this._camera.getWorldDirection(this._forward);
    const goal = this._goal.copy(piece.target.position).sub(eye).dot(forward);
    const ray = this._scratch.copy(piece.root.position).sub(eye);
    const depth = ray.dot(forward);
    if (depth <= 0.001 || Math.abs(goal - depth) < 1e-5) return;
    const ratio = goal / depth;
    piece.root.position.copy(eye).addScaledVector(ray, ratio);
    piece.root.scale.multiplyScalar(ratio);
  }

  _apply(piece: Piece, t: number): void {
    const { root, target } = piece;
    root.position.lerp(target.position, t);
    root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, target.pitch, t);
    root.rotation.z = THREE.MathUtils.lerp(root.rotation.z, target.roll, t);
    root.scale.setScalar(THREE.MathUtils.lerp(root.scale.x, target.scale, t));
  }

  /** Lean the hovered hand card towards the pointer, like a card held up to the light. True while easing. */
  _tiltHand(dt: number): boolean {
    let easing = false;
    const footprint = this._hoverFootprint;
    for (const card of this._state?.hand ?? []) {
      const piece = this._pieces.get(card.id);
      if (!piece || this._flights.has(card.id) || (this._press?.dragging && this._press.id === card.id)) continue;
      let goal = 0;
      // A picked card sits a card's thickness from its picked neighbours, so leaning it would cut through them.
      const picked = this._state?.selected.includes(card.id);
      if (card.id === this._hovered && !picked && footprint && this._pointer && !this._reduced.matches)
        goal = THREE.MathUtils.clamp((this._pointer.x - footprint.x) / footprint.width, -0.5, 0.5) * 0.32;
      // The lean eases in under the pointer but drops at once when the card is let go, so a card settling back
      // into the fan never swings through its neighbour.
      if (card.id !== this._hovered) {
        piece.root.rotation.y = 0;
        continue;
      }
      const y = this._reduced.matches ? goal : THREE.MathUtils.damp(piece.root.rotation.y, goal, 14, dt);
      piece.root.rotation.y = Math.abs(y - goal) < 0.0008 ? goal : y;
      if (piece.root.rotation.y !== goal) easing = true;
    }
    return easing;
  }

  readonly _requestFrame = (): void => {
    if (!this._frame && !this._disposed && !this._contextLost)
      this._frame = requestAnimationFrame(perfOn ? this._timedDraw : this._draw);
  };

  /** The frame-time recorder's view of a frame (`?perf`, dev only). */
  readonly _timedDraw = (now: number): void => perfTime("table.draw", () => this._draw(now));

  readonly _draw = (now: number): void => {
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
  };

  /** Every object put on the front layer last frame, so each frame starts from none (the sheen moves between cards). */
  readonly _onFront = new Set<THREE.Object3D>();
  /** The cards drawn on top last frame (`#frontCards`): the pointer finds them first, as the player sees them. */
  _frontIds = new Set<string>();
  /** The same, less cards only settling back after being let go, which must not catch the pointer again. */
  _frontPick = new Set<string>();

  /**
   * The cards the player must see whole: a revealed card held up to be read (and the card cancelling it, standing over
   * its edge), cards turned up off a deck, and the hand card under the pointer. In 3D a card resting or flying nearer
   * the camera can cut through them (Enhanced Spider-Sense paid for beside the hero went into Shadow of the Past; the
   * rightmost hand card cut through its hovered neighbour; Adam, 2026-11-21), so they are drawn over everything else.
   */
  _frontCards(): Set<THREE.Object3D> {
    const roots = new Set<THREE.Object3D>();
    const state = this._state;
    if (!state) {
      this._frontIds.clear();
      this._frontPick.clear();
      return roots;
    }
    const ids = new Set<string>();
    const add = (id: string | null | undefined) => {
      if (id && this._pieces.has(id)) ids.add(id);
    };
    add(this._revealing);
    for (const card of this._deckReveal) add(card.id);
    if (this._power && this._powerHost && !this._powerAside && this._powerHost === this._revealing) add(this._power);
    // A picked hand card keeps its own layer among the picked (see the hand layout), hovered or not.
    const held = this._press?.dragging ? this._press.id : this._hovered;
    if (held && state.hand.some((card) => card.id === held) && !state.selected.includes(held)) add(held);
    this._frontPick = new Set(ids);
    // A card let go stays in front until it is back in its place, so it never cuts through a neighbour on the way.
    // Not one going under another card (Armored Rhino Suit): drawn over everything, it covered the villain all the way
    // in, then vanished under him (Adam, 2026-11-23: "clips through him").
    for (const id of this._frontIds) {
      const piece = this._pieces.get(id);
      if (this._tucked.has(id)) continue;
      // Nor one going round a card held up in the air (Vulture, in under Shadow of the Past): drawn over everything,
      // it was painted over that card all the way in and then dropped behind it.
      const route = this._flights.get(id)?.route;
      if (route && route.kind !== "straight") continue;
      if (!ids.has(id) && piece && piece.root.position.distanceTo(piece.target.position) > piece.target.scale * 0.01)
        ids.add(id);
    }
    this._frontIds = ids;
    for (const id of ids) roots.add(this._pieces.get(id)!.root);
    return roots;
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

  /**
   * Draws, in the table's first frame, the shaders the table only uses later: the sparks and vapour, a hand card's
   * aura, the sheen on a card played, the sheen and puff of an interrupt. Each is drawn once at no size at all, so
   * nothing shows; compiled the first time one showed, each froze the table for 130 to 270 ms on this PC, mid-move.
   * Only compiling them is not enough: the browser (ANGLE, on Windows) does the real work at the first draw, which
   * still froze the first card played for 130 ms (2026-11-30, `?perf`). Made by the same code the table uses, so each
   * is the very shader it will ask for. Returns what to take off the table again once the frame is drawn.
   */
  _warmUp(): THREE.Object3D {
    const spark = new THREE.Sprite(this._sparkMaterial(0xffffff));
    const aura = resourceAura(this._auraPlane);
    this._warmMaterials.push(spark.material, aura.material);
    this._warm.push(spark, aura, this._sheen.clone(), this._interruptSheen.clone(), this._interruptPuff.clone());
    const group = new THREE.Group();
    group.scale.setScalar(0);
    for (const object of this._warm) object.frustumCulled = false;
    group.add(...this._warm);
    this._scene.add(group);
    return group;
  }

  /** The shader programs compiled so far, each kept for the life of the table (`#keepPrograms`). */
  readonly _keptPrograms = new Set<THREE.WebGLProgram>();

  /**
   * three.js throws a shader program away when the last material using it is disposed, and compiles it again for the
   * next one. Sparks and vapour motes are made and disposed in every burst, so each burst compiled the same sprite
   * shader again: 130 to 270 ms with the picture frozen, about ten times in an Ultron villain phase (measured
   * 2026-11-30, `?perf`). Holding one more use of every program keeps it compiled; there are only a few dozen.
   */
  _keepPrograms(): void {
    const programs = this._renderer.info.programs;
    if (!programs || programs.length === this._keptPrograms.size) return;
    for (const program of programs) {
      if (this._keptPrograms.has(program)) continue;
      this._keptPrograms.add(program);
      program.usedTimes++;
    }
  }

  _renderNow(): void {
    for (const object of this._onFront) object.layers.disable(FRONT_LAYER);
    this._onFront.clear();
    const front = this._frontCards();
    const camera = this._camera;
    if (!front.size) {
      camera.layers.enableAll();
      this._renderer.render(this._scene, camera);
      return;
    }
    const hidden: THREE.Object3D[] = [];
    for (const root of front)
      root.traverse((object) => {
        object.layers.enable(FRONT_LAYER);
        this._onFront.add(object);
        const material = (object as THREE.Mesh).material as THREE.Material | undefined;
        if (object.visible && material && !Array.isArray(material) && material.transparent) {
          object.visible = false;
          hidden.push(object);
        }
      });
    camera.layers.set(0);
    this._renderer.render(this._scene, camera);
    for (const object of hidden) object.visible = true;
    const renderer = this._renderer;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.clearDepth();
    camera.layers.set(FRONT_LAYER);
    // A colour background always clears the picture first, whatever autoClear says: leave it out of the front pass.
    const background = this._scene.background;
    this._scene.background = null;
    renderer.render(this._scene, camera);
    this._scene.background = background;
    renderer.shadowMap.autoUpdate = true;
    renderer.autoClear = true;
    camera.layers.enableAll();
  }

  _finishDiscards(): void {
    const deal = this._discardDeal;
    if (!deal) return;
    this._discardDeal = null;
    for (const id of deal.ids) this._flights.delete(id);
    const state = this._state;
    if (state) {
      // Effect and attack animations can run before the next engine snapshot reaches the table.
      // Their layouts must already see the paid cards in the pile.
      const landed = deal.ids.map((id) => this._pieces.get(id)!.card);
      this.setCards({
        ...state,
        hand: state.hand.filter((card) => !card.resourceAbility && !deal.ids.includes(card.id)),
        discard: [...state.discard, ...landed],
        selected: [],
      });
    }
    deal.done();
  }

  cardAt(event: PointerEvent): string | null {
    return this._hit(event);
  }

  /** `hovering`: only for showing what the pointer is over, so the card being paid for can be read too. */
  _hit(event: PointerEvent, hovering = false): string | null {
    const rect = this._renderer.domElement.getBoundingClientRect();
    this._ndc.set(
      (2 * (event.clientX - rect.left)) / rect.width - 1,
      1 - (2 * (event.clientY - rect.top)) / rect.height,
    );
    this._ray.setFromCamera(this._ndc, this._camera);
    let nearest = Infinity;
    let id: string | null = null;
    // A card drawn on top of the rest (#render) is what the pointer is over, even where another is nearer in depth.
    let front: { id: string; distance: number } | null = null;
    let underZoom: { id: string; distance: number } | null = null;
    const handIds = new Set(this._state?.hand.map((card) => card.id));
    for (const piece of this._pieces.values()) {
      if (this._state?.defending && !this._state.targets.includes(piece.card.id)) continue;
      // While paying, only the resources can be picked; the card being paid for can still be pointed at to read it
      // (Adam, 2026-11-23: "what does that card do?").
      if (
        this._state?.paymentSources &&
        !this._state.paymentSources.includes(piece.card.id) &&
        !(hovering && piece.card.id === this._state.staged?.id)
      )
        continue;
      if (this._state?.discardOpen && !this._viewedPile(this._state).some((card) => card.id === piece.card.id))
        continue;
      const [hit] = this._ray.intersectObjects(piece.card.reverseArt ? [piece.face, piece.back] : [piece.face], false);
      if (hit && piece.card.id !== this._zoom?.id && handIds.has(piece.card.id))
        if (!underZoom || hit.distance < underZoom.distance) underZoom = { id: piece.card.id, distance: hit.distance };
      if (hit && hit.distance < nearest) {
        nearest = hit.distance;
        id = piece.card.id;
      }
      if (hit && this._frontPick.has(piece.card.id) && (!front || hit.distance < front.distance))
        front = { id: piece.card.id, distance: hit.distance };
    }
    if (front) id = front.id;
    // Over the hand, the full-size card gives way to the hand card under the pointer, so the hand can be swept.
    if (id && id === this._zoom?.id && underZoom && event.clientY - rect.top - this._extension > this._zoom.handTop)
      return underZoom.id;
    // The bottom edge rises away from the pointer. Keep its resting footprint active until the user leaves it.
    const footprint = this._hoverFootprint;
    if (
      !id &&
      footprint &&
      Math.abs(event.clientX - rect.left - footprint.x) < footprint.width / 2 &&
      Math.abs(event.clientY - rect.top - this._extension - footprint.y) < footprint.width * 0.72
    )
      return this._hovered;
    return id;
  }

  _notifyHover(id: string | null): void {
    this._renderer.domElement.style.cursor = id ? "var(--cursor-hand)" : "var(--cursor-arrow)";
    // The table sometimes marks a card hovered by itself (the card whose menu is open), so the handler is told about
    // every change from what it last heard, not from what the table shows.
    if (this._hovered !== id) this.setHovered(id);
    if (this._reported === id) return;
    this._reported = id;
    this._handlers.onHover(id);
  }

  readonly _move = (event: PointerEvent): void => {
    if (this._discardDeal) return;
    const press = this._press;
    if (!press) {
      if (event.pointerType !== "touch") {
        const rect = this._renderer.domElement.getBoundingClientRect();
        this._pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top - this._extension };
        this._notifyHover(this._hit(event, true));
        if (this._hovered && this._state?.hand.some((card) => card.id === this._hovered)) this._requestFrame();
      }
      return;
    }
    if (
      event.pointerId !== press.pointer ||
      this._state?.staged ||
      !this._state?.hand.some((card) => card.id === press.id)
    )
      return;
    if (!press.dragging && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 9) return;
    const piece = this._pieces.get(press.id);
    if (!piece) return;
    press.dragging = true;
    const rect = this._renderer.domElement.getBoundingClientRect();
    // Any card can be dragged along the hand to file it in a new slot, even one that can't be played now; only a
    // playable one goes up towards the table (and an unplayable one held above the hand stays at the hand's top).
    const over = this._overPlayArea(event);
    const slot = over || !this._handSlots ? null : slotAt(event.clientX - rect.left, this._handSlots);
    if (slot !== this._dropSlot) {
      this._dropSlot = slot;
      this._layout();
    }
    const canPlay = piece.card.playable !== false || !!this._state?.paymentSources;
    const y = event.clientY - rect.top - this._extension;
    const top = this._handTop.resting;
    piece.root.position.copy(this._point(event.clientX - rect.left, canPlay ? y : Math.max(y, top), 1.9));
    piece.root.rotation.set(this._camera.rotation.x, 0, 0);
    this._renderer.domElement.style.cursor = "var(--cursor-held)";
    this._requestFrame();
  };

  /**
   * Over the table rather than the hand: a hand card let go here is played, not filed in a new slot. The table ends
   * at two thirds of the way down, or at the top of the hand where the hand stands higher (a phone, a raised hand).
   */
  _overPlayArea(event: PointerEvent): boolean {
    const rect = this._renderer.domElement.getBoundingClientRect();
    const edge = Math.min(this._height * 0.68, this._handTop.resting - 12);
    return (
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY < rect.top + this._extension + edge
    );
  }

  readonly _down = (event: PointerEvent): void => {
    // A touch has no hover, so don't let an old mouse position aim the hand tilt.
    if (event.pointerType === "touch") this._pointer = null;
    if (event.button !== 0 || !event.isPrimary || this._press || this._discardDeal) return;
    const id = this._hit(event);
    if (!id) {
      if (this._state?.discardOpen) this._handlers.onDismissDiscard();
      return;
    }
    this._notifyHover(id);
    this._press = { id, pointer: event.pointerId, x: event.clientX, y: event.clientY, dragging: false };
    this._renderer.domElement.setPointerCapture(event.pointerId);
  };

  readonly _up = (event: PointerEvent): void => {
    const press = this._press;
    if (!press || press.pointer !== event.pointerId) return;
    const playArea = this._overPlayArea(event);
    const activate = press.dragging
      ? playArea
      : Math.hypot(event.clientX - press.x, event.clientY - press.y) < 9 || this._hit(event) === press.id;
    // Let go along the hand: the card stays in the slot the hand opened for it.
    const state = this._state;
    if (press.dragging && !playArea && this._dropSlot !== null && state?.hand.some((card) => card.id === press.id)) {
      const others = state.hand.filter((card) => card.id !== state.staged?.id);
      const shown = moveInHand(others, press.id, this._dropSlot);
      // Cards not shown in the hand row (one being paid for) keep their places around it.
      const hand = arrangeHand(
        state.hand,
        shown.map((card) => card.id),
      );
      this._handOrder = rememberOrder(
        this._handOrder.filter((id) => id !== press.id),
        hand.map((card) => card.id),
      );
      this._state = { ...state, hand };
    }
    this._abort(event);
    if (activate) this._handlers.onPick(press.id);
    if (event.pointerType === "touch") this._notifyHover(null);
  };

  readonly _abort = (event: PointerEvent): void => {
    if (this._press?.pointer !== event.pointerId) return;
    this._press = null;
    this._dropSlot = null;
    const canvas = this._renderer.domElement;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    canvas.style.cursor = this._hovered ? "var(--cursor-hand)" : "var(--cursor-arrow)";
    this._layout();
    this._requestFrame();
  };

  readonly _leave = (): void => {
    this._pointer = null;
    if (!this._press) this._notifyHover(null);
  };
  readonly _loseContext = (event: Event): void => {
    event.preventDefault();
    this._contextLost = true;
    cancelAnimationFrame(this._frame);
    this._frame = 0;
    this._finishDiscards();
    for (const vapour of this._vapours.splice(0)) this._releaseVapour(vapour);
  };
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

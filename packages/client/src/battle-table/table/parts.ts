/**
 * The table's building blocks: card and flight types, timings, card shapes, shaders, the mat's print, spend symbols.
 */
import * as THREE from "three";
import rooftop from "../inherited/art/tabletop/rooftop.webp?url";
import { currentMat, MAT_CHANGED, matLook, type MatId, type MatLook } from "../mats.js";
import type { FlightRoute } from "../flight-route.js";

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
  /** Every villain in play, in order, when there is more than one: one row of one size, `villain` the active one. */
  readonly villainGroup?: readonly string[];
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

export interface Handlers {
  onPick(id: string): void;
  onHover(id: string | null): void;
  onLanded(id: string): void;
  onDismissDiscard(): void;
  onDiscardLanded?(count: number): void;
  onDraw?(): void;
}

export interface Pose {
  position: THREE.Vector3;
  pitch: number;
  roll: number;
  scale: number;
}

export interface Piece {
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
export const DRONE_MS = 900;

export interface Flight {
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
export const ROUTED: ReadonlySet<Flight["kind"]> = new Set(["place", "play", "return", "discard"]);

export interface Spark {
  sprite: THREE.Sprite;
  velocity: THREE.Vector3;
  born: number;
  life: number;
  size: number;
  /** A mote of vapour: it floats up and slows, instead of falling back like a spark. */
  drifts?: boolean;
}

/** A card removed from the game, dissolving where it stood (`evaporate`). */
export interface Vapour {
  piece: Piece;
  start: number;
  rise: number;
  scale: number;
  dissolve: { value: number };
  /** Its own copies of materials it shared with other cards, disposed with it. */
  owned: THREE.Material[];
  motes: number;
}

export const EVAPORATE_MS = 1250;
/** The campaign shelf's entrance (`enter`): how high a piece starts above its place, and the gap between pieces. */
export const ENTER_DROP = 2.6;
export const ENTER_GAP_MS = 190;
/** A landing ("place"): its length, and the share of it spent coming down before the settle. */
export const PLACE_MS = 440;
export const PLACE_CONTACT = 0.54;
export const VAPOUR_COLOR = 0xbfe4ff;
export const VAPOUR_MOTES = 30;

/**
 * The card's picture breaks up from its edges inward in soft noisy patches, each patch glowing pale blue just before
 * it goes, while `dissolve` runs from 0 to 1. What is gone is cut away, not faded, so the card stays opaque.
 */
export function dissolving(material: THREE.MeshBasicMaterial, dissolve: { value: number }): void {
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
export const SUNK_SHOWS = 1.2;
/** Room a sunk hand's raised question needs over the hand: the turn bar, its gap and a margin. */
export const QUESTION_ROOM = 64 + 12 + 8;
export const FLICKER_MS = 560;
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
export const DRAWN_OUT_MS = 2600;
/** Its shine waits this long, for it to come out from under first. */
export const DRAW_OUT_LEAD_MS = 260;
/** A When Revealed firing: rise, flash, hold, settle. */
export const ACTIVATION_MS = 1000;
export const HIT_CONTACT_MS = 235;
export const EXHAUST_MS = 240;
export const READY_MS = 520;
/** A short freeze at the moment of contact sells the weight of a hit (the strike still ends at STRIKE_MS). */
export const HIT_STOP_MS = 50;
export const STRIKE_MS = 700;
/** How long a spent resource card (a Peter Parker style ability) takes to burn away. */
export const SPEND_MS = 760;
export const READY_TURN_START = 0.22;
export const READY_TURN_END = 0.78;
export const HEIGHT = 1.407;
/** The layer of cards drawn over everything else, whatever their depth (see #render). */
export const FRONT_LAYER = 1;
export const TAB = 0.18;
/**
 * A hovered attachment slides out to the left from under its host a little (in card widths) and turns very slightly
 * about its bottom-left corner, its top tipping left (Adam, 2026-11-22: move less, pivot from the bottom-left corner).
 */
export const ATTACHMENT_FAN = 0.07;
export const ATTACHMENT_TURN = 0.07;
/** How long a threat chip taken off a card takes to sizzle out. */
export const SIZZLE_MS = 620;
export const Z_AXIS = new THREE.Vector3(0, 0, 1);
/** Scratch vectors for a boost card's path under its enemy. */
export const TUCK_LANDING = new THREE.Vector3();
/** Scratch angle for a tucked card turning with its hovered host. */
export const TUCK_EULER = new THREE.Euler();
/** Each card tucked under another sits a little higher than the one above it, so the stack steps up (card widths). */
export const STAGGER = 0.035;

/**
 * Where a tucked attachment's centre sits in its host's own frame (card widths), `fan` of the way out: slid left and
 * turned about its own bottom-left corner, which stays put but for the slide.
 */
export function attachmentFanOffset(x: number, y: number, fan: number): [number, number] {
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
export const UPRIGHT_AMONG_SCHEMES = 0.8;
/** A villain among several standing side by side (The Wrecking Crew's four): as a share of a minion's width. */
export const GROUP_VILLAIN = 1.15;
export const WAITING_X = 0.67;

/** An encounter card dealt and waiting to be revealed, lying facedown in the villain's row. */
export function waitingCardWidth(w: number, h: number) {
  return Math.min(h * 0.125, w * 0.105);
}

/** A facedown boost card beside its enemy: smaller than the enemy, never bigger than a waiting encounter card. */
export function boostCardWidth(hostWidth: number, w: number, h: number) {
  return Math.min(hostWidth * 0.62, waitingCardWidth(w, h));
}

// Draw the halo in card space so it follows the hand fan and its rounded corners.
export function resourceAura(geometry: THREE.PlaneGeometry) {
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

export function contactShadow() {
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
export function sparkTexture(): THREE.CanvasTexture {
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

export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

export const corners = [
  [-0.5, -HEIGHT / 2],
  [0.5, -HEIGHT / 2],
  [-0.5, HEIGHT / 2],
  [0.5, HEIGHT / 2],
] as const;

export function roundedRect(width: number, height: number, radius: number): THREE.Shape {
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

export function faceGeometry(shape: THREE.Shape, width: number, height: number): THREE.ShapeGeometry {
  const geometry = new THREE.ShapeGeometry(shape, 8);
  const { position, uv } = geometry.attributes;
  for (let i = 0; i < position!.count; i++) {
    uv!.setXY(i, position!.getX(i) / width + 0.5, position!.getY(i) / height + 0.5);
  }
  return geometry;
}

/** A villain mat's own pattern, faint, drawn in fractions of the cloth so any shape of mat gets the same look. */
export function matPattern(ctx: CanvasRenderingContext2D, look: MatLook, width: number, height: number) {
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
export function chipValue(chip: THREE.Object3D): number {
  return chip.userData.value === 5 ? 5 : 1;
}

/**
 * Where the `i`th chip of its kind lies on a scheme, in the card's own units (a scheme lies landscape, 1.4 wide): the
 * fives in a row across the lower right, the ones in a row beneath them; a fourth five stacks on the first.
 */
export function chipSpot(value: 1 | 5, i: number): { x: number; y: number; z: number } {
  if (value === 5) return { x: 0.46 - (i % 3) * 0.4, y: -0.1, z: 0.03 + Math.floor(i / 3) * 0.07 };
  return { x: 0.52 - i * 0.25, y: -0.35, z: 0.03 };
}

/** The community Champions icon font (`src/fonts/champions-icons.css`): the game's printed symbols as letters. */
export const SYMBOL_FONT = "Champions Icons";
/** Each resource's letter in that font (as `view/removal-cost-icons.ts` has them). */
export const SPEND_GLYPH: Readonly<Record<string, string>> = { energy: "e", mental: "m", physical: "p", wild: "w" };
/** A card picked for a spend, washed in its resource's colour (the face's colour multiplies its picture). */
export const SPEND_TINT: Readonly<Record<string, number>> = {
  energy: 0xffd25a,
  mental: 0x6fa8ff,
  physical: 0xff7a6e,
  wild: 0x6fe0a8,
};
export const SPEND_SYMBOL_COLOR: Readonly<Record<string, string>> = {
  energy: "#ffc935",
  mental: "#4a93ff",
  physical: "#ef4a3c",
  wild: "#34d08b",
};

/** A resource's printed symbol, white with a glow of its colour, on a clear square. */
export function paintSpendSymbol(canvas: HTMLCanvasElement, type: string): void {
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

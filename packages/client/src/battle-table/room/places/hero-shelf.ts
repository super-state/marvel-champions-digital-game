/**
 * The hero shelf: a bookcase standing on the bench (`decks.ts`) with a deck box for every hero in the game
 * (`hero-catalogue.ts`). The heroes the table can deal are lit; the rest stand among them faded, to show the whole
 * game the room is growing towards. Where each box stands, and in what order, is `hero-shelf-layout.ts`.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { CARD_ART_ROUTE } from "../../decks/card-art.js";
import { canvas, greyOut, loadImage, nextFrame, texture } from "../canvas.js";
import { ROOM } from "../room.js";
import { SHELF_HEROES, type ShelfHero } from "./hero-catalogue.js";
import { heroColours } from "./hero-colours.js";
import { BOARD, CASE_SPAN, boxSize, type BoxSize, type ShelfFrame, type ShelfLook } from "./hero-shelf-layout.js";

export { SHELF_LOOK } from "./hero-shelf-layout.js";

/** Where the bookcase stands: its back to the left wall. */
export const CASE = { ...CASE_SPAN, back: -ROOM.HALF_WIDTH + 0.05 };

// ── The bookcase ──────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The bookcase: dark wood sides, top and shelves, a warmer back, and a strip of warm light under the front of each
 * shelf, the way a collector lights a cabinet, and a warm wash over the whole.
 */
export function buildCase(group: THREE.Group, layout: ShelfFrame) {
  const wood = new THREE.MeshStandardMaterial({ color: 0x3a2818, roughness: 0.55 });
  const back = new THREE.MeshStandardMaterial({ color: 0x2a1b11, roughness: 0.85 });
  const strip = new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffc27a, emissiveIntensity: 2.2 });
  const { back: x0, z, width, depth } = CASE;
  const height = layout.top - layout.bottom;
  const midX = x0 + depth / 2;
  const add = (mesh: THREE.Mesh, shadows = true) => {
    mesh.castShadow = mesh.receiveShadow = shadows;
    group.add(mesh);
  };
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.08, height, width + 0.5), back);
  panel.position.set(x0 + 0.04, layout.bottom + height / 2, z);
  add(panel);
  for (const side of [-1, 1]) {
    const end = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.1, height + 0.2, 0.28), wood);
    end.position.set(midX + 0.05, layout.bottom + (height + 0.2) / 2, z + side * (width / 2 + 0.14));
    add(end);
  }
  const lid = new THREE.Mesh(new THREE.BoxGeometry(depth + 0.3, 0.26, width + 1.0), wood);
  lid.position.set(midX + 0.1, layout.top + 0.13, z);
  add(lid);
  // The top of each shelf's opening: the board above it, or the lid. A light strip runs under its front edge.
  const ceilings = layout.floors.map((_, i) => (i ? layout.floors[i - 1]! - BOARD : layout.top));
  layout.floors.forEach((floor, i) => {
    const board = new THREE.Mesh(new THREE.BoxGeometry(depth, BOARD, width), wood);
    board.position.set(midX, floor - BOARD / 2, z);
    add(board);
    const light = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.035, width - 0.3), strip);
    light.position.set(x0 + depth - 0.22, ceilings[i]! - 0.02, z);
    add(light, false);
  });
  // A warm wash over the whole bookcase, and a softer light along its top.
  const glow = new THREE.PointLight(0xffd6a0, 14, 10, 1.6);
  glow.position.set(x0 + depth + 1.2, ceilings[0]! - 0.6, z);
  const wash = new THREE.SpotLight(0xffcf96, 240, 0, 0.62, 0.7, 1.6);
  wash.position.set(x0 + 11, layout.top + 6, z);
  wash.target.position.set(x0, (layout.top + layout.bottom) / 2, z);
  group.add(glow, wash, wash.target);
}

// ── The boxes ─────────────────────────────────────────────────────────────────────────────────────────────────────

const hex = (colour: number) => `#${colour.toString(16).padStart(6, "0")}`;

/** The hero's main colour (`hero-colours.ts`): the frame, the sides, the lid's top. */
const mainColour = (hero: ShelfHero) => heroColours(hero.code)[0];
/** The hero's second colour: the band along the foot, the rule under "Hero deck", the stripes on the sides. */
const accentColour = (hero: ShelfHero) => heroColours(hero.code)[1];

/**
 * The box's surface, over a print: a fine grain, as on a premium deck box's skin, and a soft fall of light from above
 * (lighter at the top, a touch darker at the foot). Shading only: the colours stay the hero's two (Adam, 2026-12-01:
 * the flat colours looked "like a Amiga computer", not a box).
 */
function finish(g: CanvasRenderingContext2D, width: number, height: number) {
  g.save();
  g.globalCompositeOperation = "overlay";
  g.globalAlpha = 0.5;
  g.fillStyle = g.createPattern(grainTile(), "repeat")!;
  g.fillRect(0, 0, width, height);
  g.restore();
  const light = g.createLinearGradient(0, 0, 0, height);
  light.addColorStop(0, "rgba(255, 255, 255, 0.10)");
  light.addColorStop(0.35, "rgba(255, 255, 255, 0)");
  light.addColorStop(1, "rgba(0, 0, 0, 0.22)");
  g.fillStyle = light;
  g.fillRect(0, 0, width, height);
}

/**
 * The lid's seam on a print of the box (front or side): a soft shadow just under where the lid's edge sits (`LID`, the
 * same share of the height on every face), as a real lid's rim throws on the box below it.
 */
function seam(g: CanvasRenderingContext2D, width: number, height: number) {
  const at = height * (LID / FACE_TALL);
  // The lid's own rim, the last strip of the print it carries: a catch of light along its folded edge.
  const rim = height * 0.008;
  g.fillStyle = "rgba(255, 255, 255, 0.16)";
  g.fillRect(0, at - rim, width, rim);
  // The shadow the lid throws on the box below it (Adam, 2026-12-01: "more kind of obvious that it's the lid").
  const fall = g.createLinearGradient(0, at, 0, at + height * 0.035);
  fall.addColorStop(0, "rgba(0, 0, 0, 0.65)");
  fall.addColorStop(1, "rgba(0, 0, 0, 0)");
  g.fillStyle = fall;
  g.fillRect(0, at, width, height * 0.035);
}

let grain: HTMLCanvasElement | null = null;
/** A tile of fine grey grain, made once. */
function grainTile(): HTMLCanvasElement {
  if (grain) return grain;
  const [cv, g] = canvas(128, 128);
  const pixels = g.createImageData(128, 128);
  // A fixed sequence, so every box (and every run) gets the same grain.
  let seed = 1234567;
  for (let i = 0; i < pixels.data.length; i += 4) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    const v = 128 + ((seed >> 8) % 61) - 30;
    pixels.data[i] = pixels.data[i + 1] = pixels.data[i + 2] = v;
    pixels.data[i + 3] = 255;
  }
  g.putImageData(pixels, 0, 0);
  return (grain = cv);
}

let bump: THREE.Texture | null = null;
/**
 * The box's leatherette skin as a bump map: the grain softened into a fine pebble, as on a premium deck box (Adam,
 * 2026-12-01: "not felt ... not spongy ... not plastic ... soft but sturdy"). Shared by every box.
 */
function skin(): THREE.Texture {
  if (bump) return bump;
  const [cv, g] = canvas(256, 256);
  g.filter = "blur(1.2px)";
  g.imageSmoothingEnabled = true;
  for (const x of [0, 128]) for (const y of [0, 128]) g.drawImage(grainTile(), x, y);
  bump = new THREE.CanvasTexture(cv);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(5, 7);
  return bump;
}

/** How light a colour looks, 0 (black) to 1 (white). */
function luminance(colour: number) {
  return (0.2126 * ((colour >> 16) & 255) + 0.7152 * ((colour >> 8) & 255) + 0.0722 * (colour & 255)) / 255;
}

/**
 * Where the art window's crop starts down a hero's card, as a share of its height: just under the title, which leaves
 * the foot of the card's dark title bar along the window's top. For a hero listed here, the crop starts below that bar
 * instead (Adam, 2026-12-01, trying it on Spider-Man first: "remove it somehow, but still have his web coming out").
 * Not for every hero: on some (Iron Man) the figure is drawn over the bar, and starting below it cuts the figure.
 */
const ART_BELOW_BAR: Readonly<Record<string, number>> = {
  "01001a": 0.132, // Spider-Man
  "01019a": 0.128, // She-Hulk
  "01029a": 0.129, // Iron Man
  "01040a": 0.125, // Black Panther
};
const artTop = (hero: ShelfHero) => ART_BELOW_BAR[hero.code] ?? 0.1;

/**
 * Heroes whose figure is drawn over the card's title bar, so the crop can't start below it (`ART_BELOW_BAR`, the rest of
 * the five the table deals): the bar is painted out instead (Adam, 2026-12-02). The bar's rows as shares of the card's
 * height, whether a figure is over the bar (Captain Marvel's hair) and must be kept, and how much to soften the painted
 * strip. On those rows
 * each pixel (each that isn't the figure) is painted with the background just below the bar in its column, then the
 * strip is blurred so it reads as more of the background; a strip with a figure over it more, so the join is soft.
 */
const BAR_PAINT: Readonly<Record<string, { rows: readonly [number, number]; figure: boolean; blur: number }>> = {
  "01010a": { rows: [0.09, 0.128], figure: true, blur: 3 }, // Captain Marvel: her hair is over the bar
};

/** Light, warm, yellow-leaning: hair and skin drawn over the bar, not the bar's black, white or stripe. */
const figureLike = (r: number, g: number, b: number) => r > 150 && g > 110 && r - b > 50 && g - b > 25;

const clearedScans = new Map<string, HTMLCanvasElement>();
/** The hero's card with the title bar painted out (`BAR_PAINT`), or the card as it is. */
function artOf(hero: ShelfHero, scan: HTMLImageElement): HTMLImageElement | HTMLCanvasElement {
  const paint = BAR_PAINT[hero.code];
  if (!paint) return scan;
  const done = clearedScans.get(hero.code);
  if (done) return done;
  const w = scan.naturalWidth || scan.width;
  const h = scan.naturalHeight || scan.height;
  const [cv, g] = canvas(w, h);
  g.drawImage(scan, 0, 0);
  const y0 = Math.floor(h * paint.rows[0]);
  const y1 = Math.ceil(h * paint.rows[1]);
  const rows = y1 - y0;
  const band = g.getImageData(0, y0, w, rows + 2);
  const px = band.data;
  const original = px.slice();
  const at = (x: number, y: number) => (y * w + x) * 4;
  // The figure's pixels on the bar's rows, widened by one so its own outline stays with it, and only where the figure
  // carries on below the bar (the bar's own yellow stripe isn't the figure).
  const figure = new Uint8Array(w * rows);
  if (paint.figure) {
    const goesOn = (x: number) => {
      for (let dx = -4; dx <= 4; dx++) {
        const i = at(Math.min(w - 1, Math.max(0, x + dx)), rows + 1);
        if (figureLike(px[i]!, px[i + 1]!, px[i + 2]!)) return true;
      }
      return false;
    };
    for (let x = 0; x < w; x++) {
      if (!goesOn(x)) continue;
      for (let y = 0; y < rows; y++) {
        const i = at(x, y);
        if (!figureLike(px[i]!, px[i + 1]!, px[i + 2]!)) continue;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const yy = y + dy;
            const xx = x + dx;
            if (yy >= 0 && yy < rows && xx >= 0 && xx < w) figure[yy * w + xx] = 1;
          }
      }
    }
  }
  for (let x = 0; x < w; x++) {
    const below = at(x, rows + 1);
    for (let y = 0; y < rows; y++) {
      if (figure[y * w + x]) continue;
      const i = at(x, y);
      px[i] = px[below]!;
      px[i + 1] = px[below + 1]!;
      px[i + 2] = px[below + 2]!;
    }
  }
  g.putImageData(band, 0, y0);
  // Soften the painted strip (and a few rows into the art, so there's no edge), then put the figure back sharp.
  const [soft, sg] = canvas(w, rows + 12);
  sg.filter = `blur(${paint.blur}px)`;
  sg.drawImage(cv, 0, y0 - 2, w, rows + 12, 0, 0, w, rows + 12);
  g.drawImage(soft, 0, 2, w, rows + 4, 0, y0, w, rows + 4);
  if (paint.figure) {
    const after = g.getImageData(0, y0, w, rows);
    for (let k = 0; k < figure.length; k++) {
      if (!figure[k]) continue;
      for (let c = 0; c < 3; c++) after.data[k * 4 + c] = original[k * 4 + c]!;
    }
    g.putImageData(after, 0, y0);
  }
  clearedScans.set(hero.code, cv);
  return cv;
}

/** A box lying flat: its spine reads straight across, the hero's colours at its left end. */
function flatPrint(hero: ShelfHero, lit: boolean): HTMLCanvasElement {
  const [cv, g] = canvas(288, 96);
  g.fillStyle = "#15110d";
  g.fillRect(0, 0, 288, 96);
  g.fillStyle = hex(mainColour(hero));
  g.fillRect(0, 0, 18, 96);
  g.fillStyle = hex(accentColour(hero));
  g.fillRect(18, 0, 6, 96);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#f3eee3";
  const name = hero.name.toUpperCase();
  let size = 34;
  g.font = `900 ${size}px 'Public Sans', sans-serif`;
  while (size > 16 && g.measureText(name).width > 250) g.font = `900 ${--size}px 'Public Sans', sans-serif`;
  const twoLines = hero.alterEgo !== hero.name;
  g.fillText(name, 153, twoLines ? 38 : 48);
  if (twoLines) {
    g.fillStyle = "#b7ad9c";
    g.font = "700 18px 'Public Sans', sans-serif";
    g.fillText(hero.alterEgo, 153, 70, 250);
  }
  if (!lit) greyOut(cv);
  return cv;
}

/** Fits a line of text to a width by stepping its size down. */
function fit(g: CanvasRenderingContext2D, text: string, weight: number, size: number, width: number) {
  g.font = `${weight} ${size}px 'Public Sans', sans-serif`;
  while (size > 12 && g.measureText(text).width > width) g.font = `${weight} ${--size}px 'Public Sans', sans-serif`;
}

/**
 * A deck box's front, printed as a fan's folded card deck box is (Adam, 2026-12-01, with photos of them): the hero's
 * main colour edge to edge under comic halftone dots, "Hero deck" across the lid, the hero's art (cut from their card)
 * in a window under the lid edged in their second colour (`hero-colours.ts`), and their name and
 * alter ego below it. Everything that reaches the front's edges is the main colour, as on the sides, so the card reads
 * as one sheet folded round the box. No aspect on the box: a hero's decks can be any aspect.
 */
function frontPrint(hero: ShelfHero, scan: HTMLImageElement | null, lit: boolean, scale = 1): HTMLCanvasElement {
  const [cv, g] = canvas(Math.round(400 * scale), Math.round(560 * scale));
  g.scale(scale, scale);
  ground(g, hero, 400, 560);
  // The first boxes' black label, set on the hero's coloured, printed card (Adam, 2026-12-01: "taking the backgrounds
  // of the now and then reapplying the style of the black labeling"): a dark panel inside a frame of the box's colour,
  // ending where the first boxes' foot band began, the box's colour below it.
  const inner = g.createLinearGradient(0, 0, 0, 488);
  inner.addColorStop(0, "#1d1712");
  inner.addColorStop(1, "#0c0906");
  g.fillStyle = inner;
  g.fillRect(12, 12, 376, 476);
  // "Hero deck" in white (Adam, 2026-12-01: a colour on the black didn't always read), the rule under it in the hero's
  // second colour (their main colour where the second is black).
  const accentRaw = accentColour(hero);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = "#e9e2d4";
  g.font = "800 22px 'Public Sans', sans-serif";
  g.fillText("H E R O   D E C K", 200, 48);
  g.fillStyle = hex(luminance(accentRaw) < 0.12 ? mainColour(hero) : accentRaw);
  g.fillRect(40, 74, 320, 3);
  // The art window: the top of the hero's card, in a frame of the box's colour, as the first boxes had it.
  g.fillStyle = hex(mainColour(hero));
  g.fillRect(22, 92, 356, 252);
  if (scan) {
    const w = scan.naturalWidth || scan.width;
    const h = scan.naturalHeight || scan.height;
    // Clear of the stat badges down its left side and the title above.
    g.drawImage(artOf(hero, scan), w * 0.2, h * artTop(hero), w * 0.78, h * 0.39, 26, 96, 348, 244);
  } else {
    g.fillStyle = "#2a221a";
    g.fillRect(26, 96, 348, 244);
  }
  // The name and the alter ego, in the first boxes' lettering and colours.
  g.fillStyle = "#f3eee3";
  const name = hero.name.toUpperCase();
  fit(g, name, 900, 46, 350);
  g.fillText(name, 200, 392);
  if (hero.alterEgo !== hero.name) {
    g.fillStyle = "#b7ad9c";
    fit(g, hero.alterEgo, 700, 24, 340);
    g.fillText(hero.alterEgo, 200, 436);
  }
  folds(g, 400, 560);
  seam(g, 400, 560);
  finish(g, 400, 560);
  if (!lit) greyOut(cv);
  return cv;
}

/** A deck box's side: the front's ground carried round the fold, and "Marvel Champions" pressed into it. */
function sidePrint(hero: ShelfHero, lit: boolean, scale = 1): HTMLCanvasElement {
  const H = 416;
  const [cv, g] = canvas(Math.round(140 * scale), Math.round(H * scale));
  g.scale(scale, scale);
  ground(g, hero, 140, H);
  // "Marvel Champions" pressed small into the card, in the box's own colour (Adam, 2026-12-01: the hero's name in white
  // was busy; "almost like a embossed press"): a darker fill with a shadow on its upper edge and a catch of light on
  // its lower, set in the middle of the box under the lid.
  const base = mainColour(hero);
  const shade = (k: number) => `rgb(${[16, 8, 0].map((shift) => Math.round(((base >> shift) & 255) * k)).join(", ")})`;
  const light = luminance(base) > 0.6;
  g.save();
  g.translate(70, (H * (LID / FACE_TALL) + H) / 2);
  g.rotate(-Math.PI / 2);
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.font = "600 17px 'Public Sans', sans-serif";
  g.letterSpacing = "5px";
  const words = "MARVEL CHAMPIONS";
  g.fillStyle = light ? "rgba(0, 0, 0, 0.22)" : "rgba(0, 0, 0, 0.4)";
  g.fillText(words, 0, -1.2);
  g.fillStyle = light ? "rgba(255, 255, 255, 0.7)" : "rgba(255, 255, 255, 0.22)";
  g.fillText(words, 0, 1.2);
  g.fillStyle = shade(light ? 0.86 : 0.8);
  g.fillText(words, 0, 0);
  g.restore();
  folds(g, 140, H);
  seam(g, 140, H);
  finish(g, 140, H);
  if (!lit) greyOut(cv);
  return cv;
}

/** The printed card's ground: the hero's main colour, under the comic halftone dots of a printed card. */
function ground(g: CanvasRenderingContext2D, hero: ShelfHero, width: number, height: number) {
  g.fillStyle = hex(mainColour(hero));
  g.fillRect(0, 0, width, height);
  g.fillStyle = g.createPattern(halftoneTile(), "repeat")!;
  g.fillRect(0, 0, width, height);
}

let halftone: HTMLCanvasElement | null = null;
/** A tile of comic halftone dots, made once. */
function halftoneTile(): HTMLCanvasElement {
  if (halftone) return halftone;
  const [cv, g] = canvas(14, 14);
  g.fillStyle = "rgba(0, 0, 0, 0.16)";
  for (const [x, y] of [
    [3.5, 3.5],
    [10.5, 10.5],
  ] as const) {
    g.beginPath();
    g.arc(x, y, 2.3, 0, Math.PI * 2);
    g.fill();
  }
  return (halftone = cv);
}

/** Where the card folds round the box's edges: the crease's whitened ridge, and the slight shadow beside it. */
function folds(g: CanvasRenderingContext2D, width: number, height: number) {
  g.fillStyle = "rgba(255, 255, 255, 0.22)";
  g.fillRect(0, 0, 2, height);
  g.fillRect(width - 2, 0, 2, height);
  g.fillStyle = "rgba(0, 0, 0, 0.18)";
  g.fillRect(2, 0, 3, height);
  g.fillRect(width - 5, 0, 3, height);
}

/** The hero's card, as `cardArtUrl` finds an identity's scan (the catalogue holds the code, not the card). */
/**
 * The prints of the boxes standing on the shelf, at this share of full size: small on screen from the doorway and the
 * bench, they look the same, and the room's first frame (every print handed to the graphics card at once) is about half
 * a second quicker (measured 2026-11-29, Adam: "nothing you can do to reduce loading?"). A box picked to come up close
 * is printed again at full size first (`ShelfBox.sharpen`).
 */
const SHELF_PRINT = 0.5;

const scanOf = (hero: ShelfHero) => `${CARD_ART_ROUTE}bundles/cards/${hero.code}.png`;

/** The pictures the hero shelf's boxes are printed from, to start loading before it is built. */
export const shelfPictures = (): string[] => SHELF_HEROES.map(scanOf);

/** The gold sticker on a favourite's box. */
function starPrint(): HTMLCanvasElement {
  const [cv, g] = canvas(96, 96);
  g.fillStyle = "#f2c230";
  g.beginPath();
  g.arc(48, 48, 46, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#3a2608";
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 14 : 34;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    g.lineTo(48 + r * Math.cos(a), 50 + r * Math.sin(a));
  }
  g.fill();
  return cv;
}

export interface ShelfBox {
  readonly hero: ShelfHero;
  /** The table deals this hero. */
  readonly lit: boolean;
  readonly size: BoxSize;
  /** The box, standing at its middle; it moves when the shelf is sorted (`decks.ts`). */
  readonly mesh: THREE.Group;
  /** The favourite's sticker, shown on a favourite's box. */
  readonly star: THREE.Mesh;
  /** Prints the box at full size, for coming up close (the shelf's are smaller, `SHELF_PRINT`). Once; later calls do nothing. */
  readonly sharpen: () => void;
}

/**
 * How tall a face-out deck box's lid is: it sits over the top of the box, a touch bigger, so its seam shows. The seam
 * runs just above the art window (`frontPrint`: the window starts 92 of the print's 560 down), never through it.
 */
const LID = 0.44;
/** A face-out box's height, for where the lid's seam falls on its prints. */
const FACE_TALL = boxSize("faces").tall;
/**
 * How far the lid stands proud of the box all round and above it: a clear rim, so it reads as a lid that lifts off
 * (Adam, 2026-12-01: it "looks like it just comes out from the actual box itself").
 */
const LIP = 0.03;

/** How round a face-out box's edges are: card folded round them, so a tight round that still catches the light. */
const EDGE = 0.035;

/** The top of a print, for the lid that sits over it. */
function lidCrop(map: THREE.Texture, size: BoxSize): THREE.Texture {
  const part = map.clone();
  part.repeat.set(1, LID / size.tall);
  part.offset.set(0, 1 - LID / size.tall);
  part.needsUpdate = true;
  return part;
}

/** Puts new prints on a face-out deck box made by `deckBox` (its front and sides, and the lid's), freeing the old. */
function reprint(body: THREE.Mesh, lid: THREE.Mesh, size: BoxSize, front: THREE.Texture, side: THREE.Texture) {
  const swap = (material: THREE.Material | undefined, map: THREE.Texture) => {
    const printed = material as THREE.MeshStandardMaterial | undefined;
    if (!printed?.map) return;
    const old = printed.map;
    printed.map = map;
    if (printed.emissiveMap) printed.emissiveMap = map;
    printed.needsUpdate = true;
    old.dispose();
  };
  const bodyFaces = body.material as THREE.Material[];
  const lidFaces = lid.material as THREE.Material[];
  swap(bodyFaces[0], front);
  swap(bodyFaces[4], side);
  swap(lidFaces[0], lidCrop(front, size));
  swap(lidFaces[4], lidCrop(side, size));
}

/** A face-out deck box: the box, and its lid over the top, both printed. Every part answers the pointer as box `i`. */
function deckBox(size: BoxSize, front: THREE.Texture, side: THREE.Texture, lit: boolean, colour: number, i: number) {
  const shade = lit ? 0xffffff : 0x7a7a7a;
  // A little glow keeps the lit boxes bright on the dark shelf; more flattened them, so the box's light and shade (its
  // rounded edges, its sheen) come from the room's lights.
  const glow = (map: THREE.Texture) =>
    lit ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.14 } : ({} as Record<string, never>);
  // Soft-touch leatherette, as on a premium deck box: matte, a fine pebble grain, and the soft sheen such a skin has
  // where the light skims it (Adam, 2026-12-01: "soft but sturdy").
  const coat = (rough: number) => ({
    roughness: lit ? rough : 0.9,
    sheen: lit ? 0.6 : 0,
    sheenRoughness: 0.55,
    sheenColor: 0xffffff,
    bumpMap: skin(),
    bumpScale: 0.9,
  });
  const print = (map: THREE.Texture) =>
    new THREE.MeshPhysicalMaterial({ map, color: shade, ...coat(0.68), ...glow(map) });
  // The box's own plastic, where nothing is printed (its back, its foot, the lid's rim underneath): the hero's main
  // colour, never a black line round the box (Adam, 2026-12-01: "like cartoon boxes").
  const stock = new THREE.MeshPhysicalMaterial({ color: lit ? colour : 0x3b3936, ...coat(0.6) });
  const top = new THREE.MeshPhysicalMaterial({ color: lit ? colour : 0x3b3936, ...coat(0.5) });
  const sides = print(side);
  // The box: +x (the front), -x, +y, -y, +z, -z.
  const body = new THREE.Mesh(new RoundedBoxGeometry(size.deep, size.tall, size.across, 4, EDGE), [
    print(front),
    stock,
    stock,
    stock,
    sides,
    sides,
  ]);
  // The lid shows the top of the same front and sides.
  const crop = (map: THREE.Texture) => lidCrop(map, size);
  const lidSides = print(crop(side));
  const lid = new THREE.Mesh(new RoundedBoxGeometry(size.deep + 2 * LIP, LID + LIP, size.across + 2 * LIP, 4, EDGE), [
    print(crop(front)),
    stock,
    top,
    stock,
    lidSides,
    lidSides,
  ]);
  // Its foot on the seam (the print's lid line), its top a rim above the box.
  lid.position.y = size.tall / 2 - LID / 2 + LIP / 2;
  for (const part of [body, lid]) {
    part.castShadow = part.receiveShadow = true;
    part.userData.box = i;
  }
  return [body, lid];
}

/**
 * A deck box for every hero in the game, in the catalogue's order, not yet placed. Face-out, each is a printed deck
 * box with its lid (their art loads first); in the spines look, a box lying flat with its spine out. Each part carries
 * `userData.box`, its index, for the pointer to find it.
 */
export async function buildBoxes(group: THREE.Group, look: ShelfLook, lit: ReadonlySet<string>): Promise<ShelfBox[]> {
  const size = boxSize(look);
  const face = look === "faces";
  const [scans] = await Promise.all([
    Promise.all(SHELF_HEROES.map((hero) => (face ? loadImage(scanOf(hero)) : null))),
    face ? document.fonts.load("900 46px 'Public Sans'") : null,
  ]);
  const stockLit = new THREE.MeshStandardMaterial({ color: 0x15110d, roughness: 0.7 });
  const stockGrey = new THREE.MeshStandardMaterial({ color: 0x1a1816, roughness: 0.8 });
  const starMaterial = new THREE.MeshStandardMaterial({ map: texture(starPrint()), transparent: true, roughness: 0.4 });
  const starGeometry = new THREE.CircleGeometry(face ? 0.22 : 0.17, 28);
  // A few boxes a frame, never all at once: greying the locked heroes' prints in one go held the page for a second and a
  // half while the title waited (Adam, 2026-11-28: "make ... pick your hero load quicker").
  const built: ShelfBox[] = [];
  let sliceStart = performance.now();
  for (const [i, hero] of SHELF_HEROES.entries()) {
    if (performance.now() - sliceStart > BUILD_SLICE_MS) {
      await nextFrame();
      sliceStart = performance.now();
    }
    built.push(buildOne(hero, i));
  }
  return built;

  function buildOne(hero: ShelfHero, i: number): ShelfBox {
    const isLit = lit.has(hero.code);
    // Printed in colour, every hero: from the room the shelf is a collector's shelf in full colour; the heroes the table
    // doesn't deal yet go grey only at the bench, up close (`greyLocked`, Adam, 2026-12-03: "the heroes should all be
    // coloured from this main angle and only black and white when viewing individually").
    const shown = face || isLit || SHOW_ALL_BOXES;
    let parts: THREE.Mesh[];
    if (face) {
      parts = deckBox(
        size,
        texture(frontPrint(hero, scans[i] ?? null, shown, SHELF_PRINT)),
        texture(sidePrint(hero, shown, SHELF_PRINT)),
        shown,
        mainColour(hero),
        i,
      );
    } else {
      const stock = isLit ? stockLit : stockGrey;
      const map = texture(flatPrint(hero, isLit));
      const show = new THREE.MeshStandardMaterial({
        map,
        roughness: isLit ? 0.5 : 0.8,
        color: isLit ? 0xffffff : 0x7a7a7a,
        ...(isLit ? { emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.28 } : {}),
      });
      const body = new THREE.Mesh(new THREE.BoxGeometry(size.deep, size.tall, size.across), [
        show,
        stock,
        stock,
        stock,
        stock,
        stock,
      ]);
      body.castShadow = body.receiveShadow = true;
      body.userData.box = i;
      parts = [body];
    }
    // The favourite's sticker, on the front's top right corner (the reader's right is -z): face-out, on the art window, under the lid.
    const star = new THREE.Mesh(starGeometry, starMaterial);
    star.rotation.y = Math.PI / 2;
    star.position.set(
      size.deep / 2 + (face ? 0.008 : 0.006),
      face ? size.tall / 2 - 0.78 : 0,
      -size.across / 2 + (face ? 0.32 : 0.24),
    );
    star.visible = false;
    // The sticker is part of the box to the pointer too: without this, its corner (where it hides, unseen, on every
    // box that isn't a favourite) dropped the hover (Adam, 2026-12-01: "blind spots ... the right hand corner").
    star.userData.box = i;
    if (face && !isLit && !SHOW_ALL_BOXES) for (const part of parts) greyWhenLocked(part);
    const mesh = new THREE.Group();
    mesh.add(...parts, star);
    mesh.visible = false;
    group.add(mesh);
    let sharp = !face;
    const sharpen = () => {
      if (sharp) return;
      sharp = true;
      const [body, lid] = parts;
      reprint(body!, lid!, size, texture(frontPrint(hero, scans[i] ?? null, shown)), texture(sidePrint(hero, shown)));
    };
    return { hero, lit: isLit, size, mesh, star, sharpen };
  }
}

/** How grey the heroes the table doesn't deal yet stand, 0 (in colour) to 1 (grey and dimmed): one value for them all. */
const lockedGrey = { value: 0 };

/** Sets how grey the locked heroes' boxes stand (`lockedGrey`): no new prints and no new shaders, so it can ease. */
export function greyLocked(amount: number) {
  lockedGrey.value = amount;
}

/**
 * Lets a locked hero's box go grey and dim at the bench: its materials, in colour, take the shared amount at the end of
 * their shading. All of them share one shader, so it costs nothing to change.
 */
function greyWhenLocked(part: THREE.Mesh) {
  const materials = Array.isArray(part.material) ? part.material : [part.material];
  const greyed = materials.map((m) => {
    const copy = m.clone();
    copy.onBeforeCompile = (shader) => {
      shader.uniforms.lockedGrey = lockedGrey;
      shader.fragmentShader = shader.fragmentShader
        .replace("void main() {", "uniform float lockedGrey;\nvoid main() {")
        .replace(
          "#include <dithering_fragment>",
          [
            "#include <dithering_fragment>",
            "float lum = dot(gl_FragColor.rgb, vec3(0.299, 0.587, 0.114));",
            "gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(lum) * 0.32, lockedGrey);",
          ].join("\n"),
        );
    };
    copy.customProgramCacheKey = () => "locked-hero-box";
    return copy;
  });
  part.material = Array.isArray(part.material) ? greyed : greyed[0]!;
}

/**
 * `?allboxes` in the address prints every hero's box in colour, the locked ones too, to look the whole set over (Adam,
 * 2026-12-02: "Can I see all of them?"). Only how they look: the locked heroes still can't be picked.
 */
const SHOW_ALL_BOXES = typeof location !== "undefined" && new URLSearchParams(location.search).has("allboxes");

/** How long the shelf's build may hold the page before it lets a frame be drawn (milliseconds). */
const BUILD_SLICE_MS = 8;

/** One hero's deck box, on its own: for Campaign's table (`campaign.ts`), where it opens beside the scenario's box. */
export interface HeroDeckBox {
  /** The box at its middle, the lid a part of it (`lid`), the size as built (the shelf's face-out size). */
  readonly group: THREE.Group;
  readonly lid: THREE.Mesh;
  readonly size: BoxSize;
  /** The hero's card, to rise out of it: its scan, or null where it isn't here. */
  readonly card: THREE.Texture | null;
  /** Where the lid sits on the box, in the box's own frame. */
  readonly lidAt: THREE.Vector3;
}

/** Builds the deck box of the hero with this identity card (null when the shelf doesn't know them). */
export async function buildHeroDeckBox(code: string): Promise<HeroDeckBox | null> {
  const hero = SHELF_HEROES.find((each) => each.code === code);
  if (!hero) return null;
  const size = boxSize("faces");
  const [scan] = await Promise.all([loadImage(scanOf(hero)), document.fonts.load("900 46px 'Public Sans'")]);
  const [body, lid] = deckBox(
    size,
    texture(frontPrint(hero, scan, true)),
    texture(sidePrint(hero, true)),
    true,
    mainColour(hero),
    -1,
  );
  const group = new THREE.Group();
  group.add(body!, lid!, boxInside(body!, size, mainColour(hero)));
  return { group, lid: lid!, size, card: scan ? texture(scan) : null, lidAt: lid!.position.clone() };
}

/** How thick the table box's walls are, and how far below its rim the deck inside stands. */
const WALL = 0.05;
const DECK_DOWN = 0.12;
/** The hero's card at the box's size (`campaign.ts` deals it at 1.02 by 1.43, the box at 0.56). */
const DECK_CARD = { across: 1.02 / 0.56, tall: 1.43 / 0.56 };

/**
 * The open box's inside, for the box at the table: with the lid off, its top is open, a deck of cards stands in it (the
 * card edges on top, a card's back at the front), and the hero's card rises out of the deck (Adam, 2026-12-02: "the lid
 * should come off and then we should see the card deck inside"). The box's own top is taken away for it.
 */
function boxInside(body: THREE.Mesh, size: BoxSize, colour: number): THREE.Group {
  const faces = body.material as THREE.Material[];
  faces[2] = new THREE.MeshBasicMaterial({ visible: false });
  const inside = new THREE.Group();
  const top = size.tall / 2;
  const deep = size.deep - 2 * WALL;
  const across = size.across - 2 * WALL;
  // The walls inside and the floor, darker than the outside (seen only from within: the liner's back faces).
  const liner = new THREE.Mesh(
    new THREE.BoxGeometry(deep, size.tall - WALL, across),
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(colour).multiplyScalar(0.35),
      roughness: 0.9,
      side: THREE.BackSide,
    }),
  );
  liner.position.y = WALL / 2;
  liner.receiveShadow = true;
  // The rim: the top of the walls, round the opening.
  const outline = new THREE.Shape();
  outline.moveTo(-size.deep / 2, -size.across / 2);
  outline.lineTo(size.deep / 2, -size.across / 2);
  outline.lineTo(size.deep / 2, size.across / 2);
  outline.lineTo(-size.deep / 2, size.across / 2);
  outline.closePath();
  const hole = new THREE.Path();
  hole.moveTo(-deep / 2, -across / 2);
  hole.lineTo(-deep / 2, across / 2);
  hole.lineTo(deep / 2, across / 2);
  hole.lineTo(deep / 2, -across / 2);
  hole.closePath();
  outline.holes.push(hole);
  const rim = new THREE.Mesh(
    new THREE.ShapeGeometry(outline),
    new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6 }),
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = top - 0.001;
  // The deck: cards standing in the box, their edges on top, the front one's back towards the box's front.
  const [c, g] = canvas(256, 64);
  g.fillStyle = "#efe6d2";
  g.fillRect(0, 0, 256, 64);
  for (let x = 0; x < 256; x += 3) {
    g.fillStyle = x % 6 ? "rgba(120,100,70,0.35)" : "rgba(255,255,255,0.5)";
    g.fillRect(x, 0, 1, 64);
  }
  const edges = new THREE.MeshStandardMaterial({ map: texture(c), roughness: 0.8 });
  const back = new THREE.MeshStandardMaterial({ color: 0x1b1612, roughness: 0.6 });
  const thick = Math.min(deep - 0.08, 0.7);
  const deckTall = Math.min(DECK_CARD.tall, size.tall - WALL - DECK_DOWN);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(thick, deckTall, Math.min(DECK_CARD.across, across - 0.06)), [
    back,
    edges,
    edges,
    edges,
    edges,
    edges,
  ]);
  deck.position.set(deep / 2 - thick / 2 - 0.03, top - DECK_DOWN - deckTall / 2, 0);
  deck.castShadow = deck.receiveShadow = true;
  inside.add(liner, rim, deck);
  return inside;
}

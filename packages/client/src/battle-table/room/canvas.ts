// Drawing helpers for the room's printed things: canvases, textures, and the shared token kit.
import * as THREE from "three";
import { TokenKit } from "../tokens3d.js";

const loading = new Map<string, Promise<HTMLImageElement | null>>();

/**
 * A picture, loaded once however many ask: the room asks for its shelves' pictures as it opens (`prefetchImages`), and
 * the shelves' builds get the same loads. One that fails is asked for afresh next time.
 */
export function loadImage(url: string): Promise<HTMLImageElement | null> {
  let load = loading.get(url);
  if (!load) {
    load = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => {
        loading.delete(url);
        resolve(null);
      };
      image.src = url;
    });
    loading.set(url, load);
  }
  return load;
}

/** Starts loading these pictures now, for a build that will want them shortly. */
export function prefetchImages(urls: readonly string[]): void {
  for (const url of urls) void loadImage(url);
}

/**
 * Waits until the next frame has been drawn, then a moment more: a long build done a slice at a time this way never
 * holds a frame up (not "while the page is idle": the room draws every frame, so it hardly ever is), and goes on even
 * in a tab out of sight, where frames stop.
 */
export function nextFrame(): Promise<void> {
  return new Promise((done) => {
    const timer = setTimeout(done, 100);
    requestAnimationFrame(() =>
      setTimeout(() => {
        clearTimeout(timer);
        done();
      }, 0),
    );
  });
}

export function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = width;
  c.height = height;
  return [c, c.getContext("2d")!];
}

let maxAnisotropy = 8;
/** The sharpest texture filtering the renderer offers, up to 8 (set once the renderer exists). */
export function setAnisotropy(value: number) {
  maxAnisotropy = value;
}
export const anisotropy = () => maxAnisotropy;

export function texture(source: HTMLCanvasElement | HTMLImageElement): THREE.Texture {
  const t = source instanceof HTMLCanvasElement ? new THREE.CanvasTexture(source) : new THREE.Texture(source);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = maxAnisotropy;
  t.needsUpdate = true;
  return t;
}

let kit: TokenKit | null = null;
export const tokens = () => (kit ??= new TokenKit(maxAnisotropy, () => {}));

/**
 * `greyOut`'s sum as a colour matrix, worked in the print's own colours (sRGB): each channel 12% itself and 88% the
 * grey (0.3 red, 0.59 green, 0.11 blue), all at 72%.
 */
const GREY_MATRIX = [
  [0.72 * (0.12 + 0.88 * 0.3), 0.72 * 0.88 * 0.59, 0.72 * 0.88 * 0.11],
  [0.72 * 0.88 * 0.3, 0.72 * (0.12 + 0.88 * 0.59), 0.72 * 0.88 * 0.11],
  [0.72 * 0.88 * 0.3, 0.72 * 0.88 * 0.59, 0.72 * (0.12 + 0.88 * 0.11)],
]
  .map((row) => `${row.map((k) => k.toFixed(6)).join(" ")} 0 0`)
  .concat("0 0 0 1 0")
  .join(" ");
let greyFilter: string | null | undefined;
/** The page's grey filter for a canvas to draw through, made the first time; null where canvases have no filters. */
function greyFilterId(g: CanvasRenderingContext2D): string | null {
  if (greyFilter !== undefined) return greyFilter;
  greyFilter = null;
  if (typeof g.filter !== "string") return null;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.style.position = "absolute";
  svg.innerHTML = `<filter id="room-grey-out" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${GREY_MATRIX}"/></filter>`;
  document.body.append(svg);
  greyFilter = "url(#room-grey-out)";
  return greyFilter;
}

/**
 * Greys out a print: most of the colour gone, a little darker. Drawn through a colour filter on the graphics card where
 * the browser has canvas filters: going through every pixel here held the page for a second and a half while the hero
 * shelf built (Adam, 2026-11-28: "make ... pick your hero load quicker"). Pixel by pixel elsewhere, to the same sum.
 */
export function greyOut(c: HTMLCanvasElement) {
  const g = c.getContext("2d")!;
  if (c.width === 0 || c.height === 0) return;
  const filter = greyFilterId(g);
  if (filter) {
    const [copy, cg] = canvas(c.width, c.height);
    cg.drawImage(c, 0, 0);
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalAlpha = 1;
    g.globalCompositeOperation = "copy";
    g.filter = filter;
    g.drawImage(copy, 0, 0);
    g.restore();
    return;
  }
  const data = g.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    const grey = 0.3 * px[i]! + 0.59 * px[i + 1]! + 0.11 * px[i + 2]!;
    for (let k = 0; k < 3; k++) px[i + k] = (px[i + k]! * 0.12 + grey * 0.88) * 0.72;
  }
  g.putImageData(data, 0, 0);
}

export function halftone(g: CanvasRenderingContext2D, width: number, height: number, colour: string, alpha: number) {
  g.save();
  g.fillStyle = colour;
  g.globalAlpha = alpha;
  const step = 18;
  for (let y = 0; y < height + step; y += step)
    for (let x = (y / step) % 2 ? step / 2 : 0; x < width + step; x += step) {
      const r = 2 + 5 * (y / height);
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  g.restore();
}

export function polygon(g: CanvasRenderingContext2D, points: readonly (readonly [number, number])[]) {
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
}

/**
 * Full-bleed pictures from the repo's `art/` folder (campaign boxes, covers, rulebook pages, team-up art), as opposed
 * to card scans (`art-source.ts`): what a picture is and how one is picked from several.
 *
 * The 3D table's own copy of the 2D game's `art/pictures.ts`, cut down to the part the table uses: the 2D game's
 * Phaser texture loading (and the baking worker and canvas helpers behind it) is left out.
 */
import { focusedOffset, type PictureFocus } from "./focus.js";
export { focusedOffset, type PictureFocus };

/** The formats a picture may be in. Kept in step with the glob patterns, which must be literals. */
export const PICTURE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "avif"] as const;

export interface Picture {
  /** Stable key, derived from the file's path under `art/`. */
  readonly key: string;
  readonly url: string;
  /** The subject's place in the picture (a hero's `focus.json`, `art/hero-art.ts`); absent crops around the center. */
  readonly focus?: PictureFocus;
}

/**
 * One picture at random — never `avoidKey` (the one shown last time) unless it's the only one.
 * `random` is `Math.random` by default and injectable for tests.
 */
export function pickPicture(
  pool: readonly Picture[],
  avoidKey: string | null = null,
  random: () => number = Math.random,
): Picture | null {
  if (pool.length === 0) return null;
  const candidates = pool.length > 1 ? pool.filter((art) => art.key !== avoidKey) : pool;
  const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));
  return candidates[index] ?? null;
}

/**
 * Where a picture of `image` (natural size) goes to cover `panel` edge to edge, cropping whichever
 * dimension overflows: the scale to draw it at, and the crop rectangle in the picture's own pixels.
 */
export function coverFit(
  image: { readonly width: number; readonly height: number },
  panel: { readonly width: number; readonly height: number },
  focus?: PictureFocus,
): {
  readonly scale: number;
  readonly cropX: number;
  readonly cropY: number;
  readonly cropWidth: number;
  readonly cropHeight: number;
} {
  const scale = Math.max(panel.width / image.width, panel.height / image.height);
  const cropWidth = Math.min(image.width, panel.width / scale);
  const cropHeight = Math.min(image.height, panel.height / scale);
  return {
    scale,
    cropX: focusedOffset(image.width, cropWidth, focus?.x),
    cropY: focusedOffset(image.height, cropHeight, focus?.y),
    cropWidth,
    cropHeight,
  };
}

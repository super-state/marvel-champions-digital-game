/**
 * Each aspect's mark: a table icon borrowed for it (the game prints no aspect symbols, and Adam said not to invent
 * any, 2026-12-01), on a circle in the aspect's colour. The deck builder's aspect choice and the bench's deck list both
 * use it.
 */
import type { CoreAspect } from "@mc/content";
import { icon, type IconName } from "../icons.js";

export const ASPECT_ICON: Readonly<Partial<Record<CoreAspect, IconName>>> = {
  aggression: "attack",
  justice: "thwart",
  leadership: "star",
  protection: "tough",
};

export const aspectIcon = (aspect: CoreAspect): SVGSVGElement => icon(ASPECT_ICON[aspect] ?? "star");

/**
 * The joinery's wood (Adam, 2026-12-03: the shelves "look like toy plastic"): a matte oak with its grain, for every
 * fitted bookcase, cupboard, cornice and the two display cases, in place of flat colour. One grain picture, made once,
 * shared by every material; `shade` darkens it for backs and insides.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { canvas, texture } from "./canvas.js";

let grain: THREE.Texture | null = null;

/** Oak grain running across the picture: long streaks, a few darker figure lines, seamless left to right. */
function grainPicture(): THREE.Texture {
  if (grain) return grain;
  const size = 512;
  const [cv, g] = canvas(size, size);
  g.fillStyle = "rgb(96,74,60)";
  g.fillRect(0, 0, size, size);
  let seed = 31;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const TAU = Math.PI * 2;
  for (let i = 0; i < 220; i++) {
    const y0 = rand() * size;
    const cycles = 1 + Math.floor(rand() * 2);
    const amp = 0.4 + rand() * 1.6;
    const phase = rand() * TAU;
    g.strokeStyle =
      rand() < 0.65 ? `rgba(40,28,20,${0.12 + rand() * 0.28})` : `rgba(190,160,130,${0.06 + rand() * 0.12})`;
    g.lineWidth = 0.6 + rand() * 2.2;
    g.beginPath();
    for (let x = 0; x <= size; x += 8) {
      const y = y0 + amp * Math.sin((TAU * cycles * x) / size + phase);
      if (x) g.lineTo(x, y);
      else g.moveTo(x, y);
    }
    g.stroke();
  }
  grain = texture(cv);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.anisotropy = 8;
  return grain;
}

/** How long one repeat of the grain picture is on a board, in the room's units. */
const GRAIN_REPEAT = 4;

/**
 * A board `w` by `h` by `d` with its edges rounded (`radius`) and its grain laid the way a real board's runs: along its
 * longest side, at the same scale on every face, never stretched over a long upright.
 */
export function boardGeometry(w: number, h: number, d: number, radius = 0.025): THREE.BufferGeometry {
  const r = Math.min(radius, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  const geometry = r > 0.004 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d);
  const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
  const index = geometry.getIndex();
  // Each face's size across (u) and up (v): +x, -x, +y, -y, +z, -z.
  const sizes: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  const done = new Set<number>();
  geometry.groups.forEach((group, face) => {
    const [su, sv] = sizes[group.materialIndex ?? face] ?? sizes[face]!;
    for (let k = group.start; k < group.start + group.count; k++) {
      const i = index ? index.getX(k) : k;
      if (done.has(i)) continue;
      done.add(i);
      const u = uv.getX(i) * su;
      const v = uv.getY(i) * sv;
      // The grain runs along the picture's width: along the face's longer side.
      if (sv > su) uv.setXY(i, v / GRAIN_REPEAT, u / GRAIN_REPEAT);
      else uv.setXY(i, u / GRAIN_REPEAT, v / GRAIN_REPEAT);
    }
  });
  uv.needsUpdate = true;
  return geometry;
}

const made = new Map<number, THREE.MeshPhysicalMaterial>();

/** Matte oak with its grain; `shade` below 1 for the darker parts (backs, insides, plinths). */
export function cabinetWood(shade = 1): THREE.MeshPhysicalMaterial {
  let m = made.get(shade);
  if (!m) {
    // Finished like the games table (`room.ts` buildTable): a satin coat over the grain, so the light catches it in a
    // sheen and the dark figure shows, rather than a flat matte board (Adam, 2026-12-03).
    m = new THREE.MeshPhysicalMaterial({
      map: grainPicture(),
      roughness: 0.5,
      metalness: 0,
      clearcoat: 0.35,
      clearcoatRoughness: 0.35,
    });
    m.color.setScalar(shade);
    made.set(shade, m);
  }
  return m;
}

/**
 * Brings a modelled piece's painted wood (Meshy paints a bright reddish walnut) to the room's wood, the muted mid-dark
 * warm brown of Adam's picture (2026-12-03: "the wood and look is very different than the colour of the reference
 * image"): half its colour taken out, then a warm brown cast, and a satin finish. For the bookcases and cabinet frames.
 */
export function roomWood(source: THREE.Material): THREE.MeshStandardMaterial {
  const m = (source as THREE.MeshStandardMaterial).clone();
  m.color.setScalar(1);
  m.roughness = Math.max(m.roughness, 0.55);
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <map_fragment>",
      `#include <map_fragment>
      float woodLight = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
      diffuseColor.rgb = mix(vec3(woodLight), diffuseColor.rgb, ${WOOD_COLOUR.toFixed(2)}) * vec3(${WOOD_CAST.map((c) => c.toFixed(3)).join(", ")});`,
    );
  };
  m.customProgramCacheKey = () => "room-wood";
  return m;
}
/** How much of the model's own colour stays, and the cast laid over it (linear), matched to Adam's picture. */
const WOOD_COLOUR = 0.25;
const WOOD_CAST = [2.2, 2.0, 1.8];

/**
 * The joinery's wood (Adam, 2026-12-03: the shelves "look like toy plastic"): a matte oak with its grain, for every
 * fitted bookcase, cupboard, cornice and the two display cases, in place of flat colour. One grain picture, made once,
 * shared by every material; `shade` darkens it for backs and insides.
 */
import * as THREE from "three";
import { canvas, texture } from "./canvas.js";

let grain: THREE.Texture | null = null;

/** Oak grain running across the picture: long streaks, a few darker figure lines, seamless left to right. */
function grainPicture(): THREE.Texture {
  if (grain) return grain;
  const size = 512;
  const [cv, g] = canvas(size, size);
  g.fillStyle = "rgb(112,86,62)";
  g.fillRect(0, 0, size, size);
  let seed = 31;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const TAU = Math.PI * 2;
  for (let i = 0; i < 220; i++) {
    const y0 = rand() * size;
    const cycles = 1 + Math.floor(rand() * 2);
    const amp = 1 + rand() * 6;
    const phase = rand() * TAU;
    g.strokeStyle =
      rand() < 0.65 ? `rgba(52,36,22,${0.06 + rand() * 0.16})` : `rgba(190,156,118,${0.05 + rand() * 0.1})`;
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

const made = new Map<number, THREE.MeshStandardMaterial>();

/** Matte oak with its grain; `shade` below 1 for the darker parts (backs, insides, plinths). */
export function cabinetWood(shade = 1): THREE.MeshStandardMaterial {
  let m = made.get(shade);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: grainPicture(), roughness: 0.78, metalness: 0 });
    m.color.setScalar(shade);
    made.set(shade, m);
  }
  return m;
}

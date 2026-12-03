/**
 * The game left to continue, lying on the room's table (Adam, 2026-12-03: "when there is a continue game we need the
 * table to show the mat with the cards on"): the picture the table took of its board, straight down on the mat
 * (`BattleTable.boardPicture`), laid where Play rolls the mat out. It goes when Play starts (the mat rolls out there
 * itself) and when there is no game to continue.
 */
import * as THREE from "three";
import { ROOM, scene } from "./room.js";

/** How deep the mat lies across the table, and where its middle is (as the mat Play rolls out, from `CAM_GAME`). */
const DEPTH = 9.6;
const MIDDLE_Z = 1.4;
const LIFT = 0.012;

let mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial> | null = null;
let shown: string | null = null;
const loader = new THREE.TextureLoader();

/** Lays `picture` (a data address) on the table, or clears the table with null. */
export function showKeptBoard(picture: string | null): void {
  if (picture === shown) return;
  shown = picture;
  if (!picture) {
    if (mesh) mesh.visible = false;
    return;
  }
  loader.load(picture, (map) => {
    if (shown !== picture) {
      map.dispose();
      return;
    }
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    if (!mesh) {
      // Lit by the room like the cloth it is, with a little of its own light so the cards read in the dim room.
      const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0, emissive: 0xffffff });
      mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
    const material = mesh.material;
    material.map?.dispose();
    material.map = map;
    material.emissiveMap = map;
    material.emissiveIntensity = 0.35;
    material.needsUpdate = true;
    const image = map.image as { width: number; height: number };
    const aspect = image.width / image.height;
    mesh.scale.set(Math.min(DEPTH * aspect, ROOM.TABLE_WIDTH - 1.5), DEPTH, 1);
    mesh.position.set(0, LIFT, MIDDLE_Z);
    mesh.visible = true;
  });
}

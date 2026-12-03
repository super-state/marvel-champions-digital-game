/**
 * The room's modelled furniture and props (Adam, 2026-12-02: "use Meshy to make better looking models, everything
 * feels too flat and cartoon"): textured models made with Meshy, kept small (about 8k triangles, 1k textures, under a
 * megabyte each) in `public/room-models/` (their sources and prompts: `room-models/README.md`).
 *
 * Each stands where a simple stand-in was built, so the room is whole from its first frame and nothing waits on a
 * download: `swapIn` loads the model once (every copy shares it), sizes it to the stand-in's height, stands it on the
 * floor where the stand-in stood, and swaps it in once its shaders are built (`ready`), so it never holds a frame up. A model that fails to load leaves the stand-in in place.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** Where the models are served. */
const ROUTE = "/room-models/";
const loader = new GLTFLoader();
const loads = new Map<string, Promise<THREE.Object3D>>();

/** The model `name`, loaded once, laid on its feet: its base at y = 0, centred over x = z = 0. */
function model(name: string): Promise<THREE.Object3D> {
  let load = loads.get(name);
  if (!load) {
    load = loader.loadAsync(`${ROUTE}${name}.glb`).then((gltf) => {
      const root = gltf.scene;
      const box = new THREE.Box3().setFromObject(root);
      const centre = box.getCenter(new THREE.Vector3());
      root.position.set(-centre.x, -box.min.y, -centre.z);
      const held = new THREE.Group();
      held.add(root);
      held.userData.size = box.getSize(new THREE.Vector3());
      held.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const m = mesh.material as THREE.MeshStandardMaterial;
        // Meshy's metal-roughness map can leave leather and wood looking like plastic; keep a little roughness.
        if (m.isMeshStandardMaterial) m.envMapIntensity = 1;
      });
      return held;
    });
    loads.set(name, load);
  }
  return load;
}

export interface Fit {
  /** How tall the model stands, in the room's units. */
  readonly height: number;
  /** A turn about the upright applied to the model before it is stood, to face it the way the stand-in faces. */
  readonly turn?: number;
}

/**
 * Swaps the stand-in group `standIn` (already in the room, at its place and turn) for the model `name`, sized to
 * `fit.height`. `ready` gets each copy before it goes in, to put it on the right layer and build its shaders.
 */
export function swapIn(
  name: string,
  standIn: THREE.Object3D,
  fit: Fit,
  ready: (copy: THREE.Object3D) => Promise<void> | void,
): void {
  model(name)
    .then(async (held) => {
      const copy = held.clone(true);
      const size = held.userData.size as THREE.Vector3;
      copy.scale.setScalar(fit.height / size.y);
      copy.rotation.y = fit.turn ?? 0;
      copy.position.copy(standIn.position);
      copy.quaternion.premultiply(standIn.quaternion);
      // Its shaders built before it goes in, then in place of the stand-in.
      await ready(copy);
      standIn.parent?.add(copy);
      standIn.visible = false;
    })
    .catch((error: unknown) => {
      console.warn(`[room] ${name} model not loaded; the stand-in stays`, error);
    });
}

/**
 * Fits the model `name` into a box `w` wide, `h` tall and `d` deep (stretched to fill it), its base at y = 0 and its
 * back against z = 0, facing +z, and adds it to `into` once `ready` has built its shaders; then calls `done` (the
 * caller hides its stand-in there). For furniture that fills a fitted space, such as the bookcases in the back wall.
 */
export function fitInto(
  name: string,
  into: THREE.Object3D,
  size: { readonly w: number; readonly h: number; readonly d: number },
  ready: (copy: THREE.Object3D) => Promise<void> | void,
  done: () => void,
): void {
  model(name)
    .then(async (held) => {
      const copy = held.clone(true);
      const s = held.userData.size as THREE.Vector3;
      copy.scale.set(size.w / s.x, size.h / s.y, size.d / s.z);
      copy.position.z = size.d / 2;
      await ready(copy);
      into.add(copy);
      done();
    })
    .catch((error: unknown) => {
      console.warn(`[room] ${name} model not loaded; the stand-in stays`, error);
    });
}

/** How a frame model is cut for `fitFrame`: the share of its width at each side, and of its height at the foot and
 * the head, that keeps its own proportions (stiles, plinth, crown); the rest stretches. */
export interface FrameCut {
  readonly side: number;
  readonly foot: number;
  readonly head: number;
}
/** The world sizes those kept parts take: each side's width, the foot's height and the head's height. */
export interface FrameTrim {
  readonly side: number;
  readonly foot: number;
  readonly head: number;
}

/**
 * Fits the model `name` into a box `w` by `h` by `d` like a nine-slice picture (its back against z = 0, its base at
 * y = 0, facing +z): its sides, foot and head keep their own shape at the sizes `trim` gives, and only the plain
 * middle stretches, so one cabinet frame dresses a narrow or a wide opening with stiles of the same width. Each copy
 * gets its own geometry. `ready` builds its shaders before it goes into `into`.
 */
export function fitFrame(
  name: string,
  into: THREE.Object3D,
  size: { readonly w: number; readonly h: number; readonly d: number },
  cut: FrameCut,
  trim: FrameTrim,
  ready: (copy: THREE.Object3D) => Promise<void> | void,
): void {
  model(name)
    .then(async (held) => {
      const s = held.userData.size as THREE.Vector3;
      held.updateMatrixWorld(true);
      const copy = new THREE.Group();
      const ex = cut.side * s.x;
      const fb = cut.foot * s.y;
      const ft = cut.head * s.y;
      const midX = (size.w / 2 - trim.side) / (s.x / 2 - ex);
      const midY = (size.h - trim.foot - trim.head) / (s.y - fb - ft);
      const sideX = trim.side / ex;
      const footY = trim.foot / fb;
      const headY = trim.head / ft;
      const kz = size.d / s.z;
      held.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        const position = geometry.getAttribute("position") as THREE.BufferAttribute;
        const normal = geometry.getAttribute("normal") as THREE.BufferAttribute | undefined;
        const n = new THREE.Vector3();
        for (let i = 0; i < position.count; i++) {
          const x = position.getX(i);
          const y = position.getY(i);
          const z = position.getZ(i);
          const ax = Math.abs(x);
          const outer = ax >= s.x / 2 - ex;
          const kx = outer ? sideX : midX;
          const nx = outer ? Math.sign(x) * (size.w / 2 - (s.x / 2 - ax) * sideX) : x * midX;
          let ny: number;
          let ky: number;
          if (y <= fb) [ny, ky] = [y * footY, footY];
          else if (y >= s.y - ft) [ny, ky] = [size.h - (s.y - y) * headY, headY];
          else [ny, ky] = [trim.foot + (y - fb) * midY, midY];
          position.setXYZ(i, nx, ny, (z + s.z / 2) * kz);
          if (normal) {
            n.set(normal.getX(i) / kx, normal.getY(i) / ky, normal.getZ(i) / kz).normalize();
            normal.setXYZ(i, n.x, n.y, n.z);
          }
        }
        position.needsUpdate = true;
        if (normal) normal.needsUpdate = true;
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        const part = new THREE.Mesh(geometry, mesh.material);
        part.castShadow = part.receiveShadow = true;
        copy.add(part);
      });
      await ready(copy);
      into.add(copy);
    })
    .catch((error: unknown) => {
      console.warn(`[room] ${name} model not loaded`, error);
    });
}

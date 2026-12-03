/**
 * A picture of the board as it lies, straight down on the mat (Adam, 2026-12-03: "when there is a continue game we
 * need the table to show the mat with the cards on"): the room lays it on its own table under Continue
 * (`room/kept-board.ts`). Drawn with the table's own renderer onto its own canvas and read back in the same task, then
 * the table's frame is drawn again, so the player never sees it and no new shader is built (same renderer, same
 * output, same materials, same camera).
 */
import * as THREE from "three";
import type { BattleTable } from "../table.js";

/** How wide the picture is kept, in pixels. */
const WIDTH = 1024;
const box = new THREE.Box3();
const middle = new THREE.Vector3();
const size = new THREE.Vector3();
const buffer = new THREE.Vector2();
const FOV = 20;

/**
 * The board seen from straight above the mat, the villain's side at the top, as a JPEG data address; null while
 * anything is moving or held up (a flight, a reveal, an encounter card), when there is no game, or on any failure.
 * The hand is left out: it is held, not on the table.
 */
export function boardPicture(this: BattleTable): string | null {
  const state = this._state;
  if (!state || this._flights.size || this._revealing || this._encounters.size || this._deckReveal.length) return null;
  const renderer = this._renderer;
  const canvas = renderer.domElement;
  renderer.getDrawingBufferSize(buffer);
  if (!buffer.x || !buffer.y) return null;
  box.setFromObject(this._mat);
  box.getCenter(middle);
  box.getSize(size);
  if (!size.x || !size.z) return null;
  const aspect = size.x / size.z;
  // The table's own camera, moved above the mat for one frame and drawn the table's own way (`renderNow`: the cards
  // held in front drawn over the rest), then put back.
  const camera = this._camera;
  const was = {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    up: camera.up.clone(),
    fov: camera.fov,
    aspect: camera.aspect,
    zoom: camera.zoom,
    near: camera.near,
    far: camera.far,
    view: camera.view && { ...camera.view },
  };
  const distance = size.z / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  camera.clearViewOffset();
  camera.fov = FOV;
  camera.aspect = aspect;
  camera.zoom = 1;
  // Near and far close round the table: from this far up, a card's face lies a hair above its body, and the depth
  // between them is lost with the table's own near and far (the hero's face vanished under its card).
  camera.near = distance - 3;
  camera.far = distance + 3;
  camera.position.set(middle.x, box.max.y + distance, middle.z);
  camera.up.set(0, 0, -1);
  camera.lookAt(middle.x, box.max.y, middle.z);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  // The largest part of the canvas with the mat's shape, from its bottom-left corner (where the GL viewport starts).
  let height = buffer.y;
  let width = Math.round(height * aspect);
  if (width > buffer.x) {
    width = buffer.x;
    height = Math.round(width / aspect);
  }
  const hidden: THREE.Object3D[] = [];
  for (const card of state.hand) {
    const root = this._pieces.get(card.id)?.root;
    if (root?.visible) {
      root.visible = false;
      hidden.push(root);
    }
  }
  const ratio = renderer.getPixelRatio();
  try {
    renderer.setViewport(0, 0, width / ratio, height / ratio);
    this._renderNow();
    const out = document.createElement("canvas");
    out.width = WIDTH;
    out.height = Math.round(WIDTH / aspect);
    const g = out.getContext("2d");
    if (!g) return null;
    g.drawImage(canvas, 0, buffer.y - height, width, height, 0, 0, out.width, out.height);
    return out.toDataURL("image/jpeg", 0.82);
  } catch {
    return null;
  } finally {
    for (const root of hidden) root.visible = true;
    camera.position.copy(was.position);
    camera.quaternion.copy(was.quaternion);
    camera.up.copy(was.up);
    camera.fov = was.fov;
    camera.aspect = was.aspect;
    camera.zoom = was.zoom;
    camera.near = was.near;
    camera.far = was.far;
    if (was.view)
      camera.setViewOffset(
        was.view.fullWidth,
        was.view.fullHeight,
        was.view.offsetX,
        was.view.offsetY,
        was.view.width,
        was.view.height,
      );
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    renderer.setViewport(0, 0, buffer.x / ratio, buffer.y / ratio);
    this._render();
  }
}

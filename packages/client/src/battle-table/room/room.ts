/**
 * The room itself: the renderer, the layer laid over the table page, the scene, its lights, the soft backdrop, the
 * wooden table, and the back wall: a walnut credenza, framed prints, brass sconces and a reading chair in the corner. The places in the room (`places/`) stand their
 * own things in it; the camera is `camera.ts`.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { camera, FOG_FAR, FOG_NEAR } from "./camera.js";
import { canvas, setAnisotropy, texture } from "./canvas.js";
import "../design.css";
import "./room.css";

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
// The room's own layer over the table page: the picture, a dark veil for fades, and each place's buttons and words.
export const root = document.createElement("div");
root.id = "shelf";
root.className = "shelf";
root.setAttribute("role", "dialog");
root.setAttribute("aria-label", "Marvel Champions");
root.hidden = true;
root.tabIndex = -1;
root.innerHTML = `
  <div class="shelf-stage"></div>
  <div class="room-fade" aria-hidden="true"></div>
  <div class="room-panels"></div>
  <p class="shelf-toast" role="status" hidden></p>`;
document.body.append(root);
root.querySelector(".shelf-stage")!.append(renderer.domElement);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0d0a08);
scene.fog = new THREE.Fog(0x0d0a08, FOG_NEAR, FOG_FAR);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.32;

scene.add(new THREE.HemisphereLight(0xffe8cc, 0x1a120c, 0.45));
const key = new THREE.SpotLight(0xffe2b8, 340, 0, 0.62, 0.65, 2);
key.position.set(2.2, 10.5, 6.5);
key.target.position.set(0, 0.6, 0);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key, key.target);
const fill = new THREE.DirectionalLight(0x9db4ff, 0.55);
fill.position.set(-7, 4, 6);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xff9a50, 0.9);
rim.position.set(0, 5, -8);
scene.add(rim);
// A warm wash down the back wall, over the credenza and the hero shelf's case on it.
const shelfLight = new THREE.SpotLight(0xffd7a0, 230, 0, 0.95, 1, 2);
shelfLight.position.set(0, 9, -2.5);
shelfLight.target.position.set(0, -0.6, -9.6);
scene.add(shelfLight, shelfLight.target);

// ---------- the soft backdrop ----------
// The shelf and the wall live on their own layer. Each frame they are drawn small, blurred, and laid behind the table
// as the scene's background, like a camera focused on the boxes. The table and the boxes are drawn sharp on top.

export const BACKDROP = 1;
const backdropColour = new THREE.Color(0x0d0a08);
const backdrop = {
  a: new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }),
  b: new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType }),
  material: new THREE.ShaderMaterial({
    uniforms: { source: { value: null }, step: { value: new THREE.Vector2() } },
    vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    // A 9-tap Gaussian along `step`, run across then down, twice.
    fragmentShader: `
      uniform sampler2D source; uniform vec2 step; varying vec2 vUv;
      void main() {
        vec4 c = texture2D(source, vUv) * 0.2270270270;
        c += (texture2D(source, vUv + step * 1.3846153846) + texture2D(source, vUv - step * 1.3846153846)) * 0.3162162162;
        c += (texture2D(source, vUv + step * 3.2307692308) + texture2D(source, vUv - step * 3.2307692308)) * 0.0702702703;
        gl_FragColor = c;
      }`,
    depthTest: false,
    depthWrite: false,
  }),
  scene: new THREE.Scene(),
  camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1),
};
backdrop.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), backdrop.material));

function blurPass(from: THREE.WebGLRenderTarget, to: THREE.WebGLRenderTarget, x: number, y: number) {
  backdrop.material.uniforms.source!.value = from.texture;
  (backdrop.material.uniforms.step!.value as THREE.Vector2).set(x / from.width, y / from.height);
  renderer.setRenderTarget(to);
  renderer.render(backdrop.scene, backdrop.camera);
}

/**
 * Draws a frame. `blur` is how soft the back wall and the shelf are: 1 is the shelf's own depth of field (drawn small,
 * blurred and laid behind the table); near 0 the whole room is drawn sharp in one pass, as the doorway sees it.
 */
export function renderFrame(blur = 1) {
  const warm = warming.shift();
  if (warm) {
    drawSoftUnseen(warm.things);
    warm.done();
  }
  if (blur < 0.04) {
    renderer.setRenderTarget(null);
    camera.layers.set(0);
    camera.layers.enable(BACKDROP);
    scene.background = backdropColour;
    renderer.render(scene, camera);
    return;
  }
  drawSoft(blur);
}

/** A frame with the back wall and the shelf soft: drawn small into the backdrop, blurred, and laid behind. */
function drawSoft(blur: number) {
  camera.layers.set(BACKDROP);
  scene.background = backdropColour;
  renderer.setRenderTarget(backdrop.a);
  renderer.render(scene, camera);
  for (let i = 0; i < 2; i++) {
    blurPass(backdrop.a, backdrop.b, 1.6 * blur, 0);
    blurPass(backdrop.b, backdrop.a, 0, 1.6 * blur);
  }
  renderer.setRenderTarget(null);
  camera.layers.set(0);
  scene.background = backdrop.a.texture;
  renderer.render(scene, camera);
}

/**
 * Draws `things` once soft, unseen, as the room draws a place's furniture behind a box up close: put on the backdrop
 * layer, drawn into the backdrop, blurred and laid behind, and then the real frame is drawn over it. The soft picture
 * has shaders of its own, which this kind of graphics card only really builds the first time something is drawn with
 * them: left to the first box opened on the scenario shelf, they froze that frame for one to two seconds as the box
 * came out (measured 2026-11-28, looking into Adam's "it flashes between animations"). Drawn here, they are built while
 * the place is built (usually while the title waits). Its own lights shine on both layers while it is drawn, as they do once it has gone soft
 * (`softenCabinet`): the soft picture's shaders depend on how many lights it has.
 *
 * Resolves once drawn, so a place that waits for it before the camera moves has the stall before the move, not in the
 * middle of it; or after `WARM_WAIT_MS` whatever happens, as when the room isn't drawing frames yet (a first load
 * straight into a place), when it is drawn with the first frame instead.
 */
export function warmSoft(things: THREE.Object3D): Promise<void> {
  return Promise.race([
    new Promise<void>((done) => warming.push({ things, done })),
    new Promise<void>((done) => setTimeout(done, WARM_WAIT_MS)),
  ]);
}

/** The longest `warmSoft` keeps a place waiting: a few frames. */
const WARM_WAIT_MS = 250;

/** Things to draw once soft, unseen, one lot at the start of each frame (`warmSoft`). */
const warming: { things: THREE.Object3D; done(): void }[] = [];
const moved: { o: THREE.Object3D; mask: number; culled: boolean }[] = [];

function drawSoftUnseen(things: THREE.Object3D) {
  // Taken away since: nothing to draw.
  let up: THREE.Object3D | null = things;
  while (up && up !== scene) up = up.parent;
  if (!up) return;
  things.traverse((o) => {
    moved.push({ o, mask: o.layers.mask, culled: o.frustumCulled });
    if ((o as THREE.Light).isLight) {
      o.layers.enableAll();
      return;
    }
    o.layers.set(BACKDROP);
    // Drawn even where the camera isn't looking yet: it is the shaders that are wanted, not the picture.
    o.frustumCulled = false;
  });
  try {
    drawSoft(1);
  } finally {
    for (const { o, mask, culled } of moved) {
      o.layers.mask = mask;
      o.frustumCulled = culled;
    }
    moved.length = 0;
  }
}

/**
 * The room's size, in the boxes' units (a box is 2.4 wide, about 30 cm: one unit is about 12 cm). The table top is at
 * y = 0, as it always was; everything else stands round it.
 */
export const ROOM = {
  /** The side walls stand at x = -HALF_WIDTH and +HALF_WIDTH. */
  HALF_WIDTH: 19,
  BACK: -9.9,
  /** The floor runs on past the doorway, so a phone's camera, standing further back, still sees floor. */
  FRONT: 46,
  FLOOR: -6.2,
  TABLE_WIDTH: 24,
  TABLE_DEPTH: 15,
  TABLE_Z: 2.4,
  /**
   * The long, low walnut credenza along the back wall behind the table (Adam, 2026-12-02: the hero shelf looked odd as
   * a small desk shelf; "a classy game room"): the hero shelf's display case stands on it in the middle
   * (`places/decks.ts`), the radio at its right-hand end (`places/settings.ts`), a table lamp at its left.
   */
  CREDENZA: { top: 1.1, width: 25, depth: 2.4 },
};

let tableWood: THREE.Texture | null = null;

function buildTable() {
  const wood = texture(woodPrint());
  tableWood = wood;
  wood.wrapS = wood.wrapT = THREE.RepeatWrapping;
  // Whole repeats only: a fraction would cut a board in half at the table's edge.
  wood.repeat.set(2, 1);
  const top = new THREE.MeshPhysicalMaterial({
    map: wood,
    roughness: 0.5,
    metalness: 0,
    clearcoat: 0.35,
    clearcoatRoughness: 0.35,
  });
  const side = new THREE.MeshStandardMaterial({ color: 0x24150b, roughness: 0.7 });
  const { TABLE_WIDTH: tw, TABLE_DEPTH: td, TABLE_Z: tz, FLOOR: floor } = ROOM;
  const table = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.5, td), [side, side, top, side, side, side]);
  table.position.set(0, -0.25, tz);
  table.receiveShadow = true;
  scene.add(table);
  // The apron under the top, and four square legs down to the floor.
  const apron = new THREE.Mesh(new THREE.BoxGeometry(tw - 1.2, 0.9, td - 1.2), side);
  apron.position.set(0, -0.95, tz);
  scene.add(apron);
  const legHeight = -0.5 - floor;
  for (const x of [-1, 1])
    for (const z of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.85, legHeight, 0.85), side);
      leg.position.set(x * (tw / 2 - 1), floor + legHeight / 2, tz + z * (td / 2 - 1));
      scene.add(leg);
    }

  const wall = new THREE.Mesh(
    new THREE.PlaneGeometry(60, 30),
    new THREE.MeshStandardMaterial({ color: WALL_GREEN, roughness: 0.95 }),
  );
  wall.position.set(0, 4, -9.9);
  wall.layers.set(BACKDROP);
  scene.add(wall);
}

/**
 * A plank table top, 8 boards to the texture. Every wave in the grain repeats a whole number of times across the
 * texture and the boards end exactly at its top and bottom, so repeated tiles meet with no visible seam.
 */
function woodPrint(): HTMLCanvasElement {
  const size = 2048;
  const planks = 8;
  const ph = size / planks;
  const TAU = Math.PI * 2;
  const [cv, g] = canvas(size, size);
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const wave = (x: number, cycles: number, phase: number) => Math.sin((TAU * cycles * x) / size + phase);
  for (let p = 0; p < planks; p++) {
    const top = p * ph;
    const tone = 0.8 + rand() * 0.32;
    const warm = 0.88 + rand() * 0.2;
    g.fillStyle = `rgb(${82 * tone}, ${50 * tone}, ${28 * tone * warm})`;
    g.fillRect(0, top, size, ph);
    g.save();
    g.beginPath();
    g.rect(0, top, size, ph);
    g.clip();
    for (let i = 0; i < 7; i++) {
      g.fillStyle = `rgba(${rand() < 0.5 ? "255,205,150" : "26,12,4"},${0.03 + rand() * 0.05})`;
      g.fillRect(0, top + rand() * ph, size, 12 + rand() * 50);
    }
    for (let i = 0; i < 120; i++) {
      const y0 = top + rand() * ph;
      const c1 = 1 + Math.floor(rand() * 3);
      const c2 = 4 + Math.floor(rand() * 7);
      const a1 = 2 + rand() * 9;
      const a2 = 0.4 + rand() * 2;
      const p1 = rand() * TAU;
      const p2 = rand() * TAU;
      g.strokeStyle =
        rand() < 0.55 ? `rgba(22,10,3,${0.07 + rand() * 0.16})` : `rgba(170,112,64,${0.05 + rand() * 0.1})`;
      g.lineWidth = 0.7 + rand() * 2.4;
      g.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const y = y0 + a1 * wave(x, c1, p1) + a2 * wave(x, c2, p2);
        if (x) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
    // A knot now and then, drawn three times so one near an edge carries on into the next tile.
    if (rand() < 0.7) {
      const kx = rand() * size;
      const ky = top + ph * (0.3 + rand() * 0.4);
      for (const dx of [-size, 0, size]) {
        for (let r = 7; r >= 1; r--) {
          g.beginPath();
          g.ellipse(kx + dx, ky, r * 15, r * 4.2, 0, 0, TAU);
          g.strokeStyle = `rgba(30,14,5,${0.1 + (7 - r) * 0.03})`;
          g.lineWidth = 2;
          g.stroke();
        }
        g.beginPath();
        g.ellipse(kx + dx, ky, 12, 4, 0, 0, TAU);
        g.fillStyle = "rgba(26,11,3,0.6)";
        g.fill();
      }
    }
    g.restore();
    // The gap between boards, and where one board butts against the next one along.
    g.fillStyle = "rgba(10,5,2,0.85)";
    g.fillRect(0, top, size, 4);
    g.fillStyle = "rgba(255,220,180,0.07)";
    g.fillRect(0, top + 4, size, 2);
    const joint = rand() * size;
    g.fillStyle = "rgba(10,5,2,0.7)";
    g.fillRect(joint, top, 3, ph);
  }
  return cv;
}

/** A rug under the table: a deep red field with a border, our own simple pattern. */
function rugPrint(): HTMLCanvasElement {
  const [cv, g] = canvas(512, 384);
  g.fillStyle = "#3a1512";
  g.fillRect(0, 0, 512, 384);
  g.strokeStyle = "#b9893f";
  g.lineWidth = 6;
  g.strokeRect(18, 18, 476, 348);
  g.strokeStyle = "#6b2a1f";
  g.lineWidth = 14;
  g.strokeRect(36, 36, 440, 312);
  g.fillStyle = "#471a15";
  for (let i = 0; i < 9; i++) {
    g.save();
    g.translate(256, 192);
    g.rotate((i * Math.PI) / 4.5);
    g.fillRect(-6, -110, 12, 220);
    g.restore();
  }
  return cv;
}

/**
 * The rest of the room round the table: the floor and a rug, the walls panelled to a dado rail, and the lamp hanging
 * over the table. The floor and the back wall's panelling are on the soft layer, so the back wall's depth of field
 * takes them too; the right wall stands in front of them.
 */
function buildWalls() {
  const { HALF_WIDTH: half, BACK: back, FRONT: front, FLOOR: floor } = ROOM;
  const soft = (o: THREE.Object3D) => {
    o.traverse((child) => child.layers.set(BACKDROP));
    scene.add(o);
  };
  const boards = tableWood!.clone();
  boards.repeat.set(5, 6);
  boards.needsUpdate = true;
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2, front - back),
    new THREE.MeshStandardMaterial({ map: boards, color: 0x5d4636, roughness: 0.8 }),
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, floor, (front + back) / 2);
  floorMesh.receiveShadow = true;
  soft(floorMesh);
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(30, 21),
    new THREE.MeshStandardMaterial({ map: texture(rugPrint()), roughness: 0.95 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, floor + 0.02, ROOM.TABLE_Z);
  rug.receiveShadow = true;
  soft(rug);

  const plaster = new THREE.MeshStandardMaterial({ color: WALL_GREEN, roughness: 0.95 });
  const panel = new THREE.MeshStandardMaterial({ color: 0x1c130d, roughness: 0.8 });
  const rail = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.6 });
  for (const side of [-1, 1]) {
    // One-sided, facing in: a camera standing back past the doorway sees through them.
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(front - back, 30), plaster);
    wall.rotation.y = -side * (Math.PI / 2);
    wall.position.set(side * half, 4, (front + back) / 2);
    const wainscot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.6, front - back), panel);
    wainscot.position.set(side * (half - 0.1), floor + 2.3, (front + back) / 2);
    const dado = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, front - back), rail);
    dado.position.set(side * (half - 0.17), floor + 4.7, (front + back) / 2);
    // The left wall, behind the scenario cabinet, is on the soft layer with the back wall: drawn sharp, it would
    // cover the cabinet when a box up close softens it (`places/seats.ts`).
    if (side < 0) for (const each of [wall, wainscot, dado]) soft(each);
    else scene.add(wall, wainscot, dado);
  }
  const backPanel = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 4.6, 0.2), panel);
  backPanel.position.set(0, floor + 2.3, back + 0.1);
  const backDado = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.3, 0.34), rail);
  backDado.position.set(0, floor + 4.7, back + 0.17);
  soft(backPanel);
  soft(backDado);

  // The lamp over the table: a shade on a long cord, glowing underneath.
  const lamp = new THREE.Group();
  const shade = new THREE.Mesh(
    new THREE.CylinderGeometry(0.9, 2.3, 1.5, 32, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x1f3a2c, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }),
  );
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }));
  bulb.position.y = -0.35;
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 14, 6), rail);
  cord.position.y = 7.7;
  lamp.add(shade, bulb, cord);
  lamp.position.set(0, 13.5, ROOM.TABLE_Z - 1);
  scene.add(lamp);
  hangingLamp = lamp;

  // Dim warm light on the two side walls, where the bench and the cabinet stand.
  for (const side of [-1, 1]) {
    const glow = new THREE.SpotLight(0xffc98a, 420, 0, 0.8, 0.8, 2);
    glow.position.set(side * (half - 6), 13, -1);
    glow.target.position.set(side * (half - 1), -2, -1);
    scene.add(glow, glow.target);
  }
}

/** The walls above the panelling: a deep green, with the walnut and brass. */
const WALL_GREEN = 0x1c2a22;

/** Things on the back wall close beside the hero shelf's case, put away while it grows to full size (`showBesideShelf`). */
const besideShelf: THREE.Object3D[] = [];

/**
 * Shows or hides what hangs on the back wall beside the hero shelf's case (the sconces and the prints). The case grows
 * four times over as the camera comes to the bench (`places/decks.ts`) and would grow through them; they are put away
 * while it is bigger than its room size, as the lamp is at the bench (`showLamp`).
 */
export function showBesideShelf(on: boolean) {
  for (const each of besideShelf) each.visible = on;
}

/** One of our own prints for the back wall: a mid-century poster, bands of colour over a halftone burst. */
function printArt(seed: number): HTMLCanvasElement {
  const [cv, g] = canvas(360, 480);
  const palettes = [
    ["#e9dcc0", "#b3261e", "#1f3a5f", "#d9a441"],
    ["#e6dcc6", "#1f4a3a", "#c4572a", "#e0b44c"],
  ] as const;
  const [paper, a, b, c] = palettes[seed % palettes.length]!;
  g.fillStyle = paper;
  g.fillRect(0, 0, 360, 480);
  // A halftone burst from one corner.
  const [ox, oy] = seed % 2 ? [300, 120] : [60, 140];
  g.fillStyle = c;
  for (let y = 0; y < 480; y += 14)
    for (let x = 0; x < 360; x += 14) {
      const r = Math.max(0, 6 - Math.hypot(x - ox, y - oy) / 45);
      if (r > 0.4) {
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    }
  // Bold bands across, at a slant.
  g.save();
  g.translate(180, 300);
  g.rotate(seed % 2 ? 0.32 : -0.32);
  g.fillStyle = a;
  g.fillRect(-320, -40, 640, 70);
  g.fillStyle = b;
  g.fillRect(-320, 46, 640, 34);
  g.fillStyle = c;
  g.fillRect(-320, 92, 640, 12);
  g.restore();
  // A ring, like a sun or a shield.
  g.strokeStyle = b;
  g.lineWidth = 10;
  g.beginPath();
  g.arc(seed % 2 ? 110 : 250, 150, 58, 0, Math.PI * 2);
  g.stroke();
  return cv;
}

/**
 * The back wall behind the table (Adam, 2026-12-02: "a classy game room"): a long, low walnut credenza, the hero shelf's
 * display case standing on it in the middle (`places/decks.ts`), the radio at its right-hand end (`places/settings.ts`)
 * and a table lamp at its left; two brass sconces beside the case and a framed print either side of them; a leather
 * reading chair in the right-hand corner and a floor lamp in the left. All on the soft layer, with the back wall. The
 * lamps glow but cast no light of their own: every light more is drawn in every soft frame.
 */
function buildBackWall() {
  const { BACK: back, FLOOR: floor, CREDENZA: credenza } = ROOM;
  const walnut = new THREE.MeshStandardMaterial({ color: 0x4a2e1b, roughness: 0.42 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x241509, roughness: 0.6 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a45c, roughness: 0.3, metalness: 0.85 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff0d6, emissive: 0xffd49a, emissiveIntensity: 1.6 });
  const shadeGlow = new THREE.MeshStandardMaterial({
    color: 0xe8d2a8,
    emissive: 0xffb466,
    emissiveIntensity: 1.1,
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  const soft = (o: THREE.Object3D) => {
    o.traverse((child) => child.layers.set(BACKDROP));
    scene.add(o);
  };
  const box = (
    w: number,
    h: number,
    d: number,
    m: THREE.Material,
    at: [number, number, number],
    into: THREE.Object3D,
  ) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(...at);
    into.add(mesh);
    return mesh;
  };

  // The credenza: four reeded doors on short tapered legs, a thick top, brass pulls.
  const cred = new THREE.Group();
  const { width, depth, top } = credenza;
  const legs = 0.75;
  const slab = 0.28;
  const bodyH = top - floor - legs - slab;
  const bodyY = floor + legs + bodyH / 2;
  const z0 = back + 0.22 + depth / 2;
  box(width - 0.3, bodyH, depth - 0.2, walnut, [0, bodyY, z0 - 0.05], cred);
  box(width, slab, depth, walnut, [0, top - slab / 2, z0], cred);
  box(width - 0.5, 0.18, depth - 0.35, dark, [0, floor + legs + 0.09, z0 - 0.05], cred);
  const doors = 4;
  const doorW = (width - 0.8) / doors;
  const front = z0 - 0.05 + (depth - 0.2) / 2;
  for (let i = 0; i < doors; i++) {
    const x = -(width - 0.8) / 2 + doorW * (i + 0.5);
    box(doorW - 0.12, bodyH - 0.5, 0.06, walnut, [x, bodyY + 0.05, front + 0.03], cred);
    for (let r = 1; r < 9; r++)
      box(
        0.025,
        bodyH - 0.9,
        0.02,
        dark,
        [x - (doorW - 0.12) / 2 + ((doorW - 0.12) * r) / 9, bodyY + 0.05, front + 0.07],
        cred,
      );
    box(0.08, 0.9, 0.08, brass, [x + (i % 2 ? -1 : 1) * (doorW / 2 - 0.35), bodyY + 0.3, front + 0.12], cred);
  }
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const at: [number, number] = [sx * (width / 2 - 0.7), z0 + sz * (depth / 2 - 0.4)];
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.08, legs, 12), dark);
      leg.position.set(at[0], floor + legs / 2, at[1]);
      const shoe = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.12, 12), brass);
      shoe.position.set(at[0], floor + 0.06, at[1]);
      cred.add(leg, shoe);
    }
  soft(cred);

  // A table lamp at the credenza's left end.
  const lamp = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, 0.18, 24), brass);
  base.position.y = 0.09;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.2, 12), brass);
  stem.position.y = 1.2;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.95, 1.1, 28, 1, true), shadeGlow);
  shade.position.y = 2.55;
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), glow);
  bulb.position.y = 2.35;
  lamp.add(base, stem, shade, bulb);
  lamp.position.set(-10.6, top, z0 - 0.2);
  soft(lamp);

  // Two brass sconces beside the case, and a framed print either side of them, each with a picture light.
  const mount = new THREE.MeshStandardMaterial({ color: 0xe9e1cf, roughness: 0.9 });
  for (const side of [-1, 1]) {
    const sconce = new THREE.Group();
    box(0.34, 0.7, 0.06, brass, [0, 0, 0.03], sconce);
    box(0.07, 0.07, 0.5, brass, [0, -0.1, 0.3], sconce);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.16, 0.55, 18, 1, true), shadeGlow);
    cup.position.set(0, 0.2, 0.55);
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), glow);
    flame.position.set(0, 0.12, 0.55);
    sconce.add(cup, flame);
    sconce.position.set(side * 3.35, 5.4, back + 0.02);
    besideShelf.push(sconce);
    soft(sconce);

    const frame = new THREE.Group();
    const [fw, fh] = [3.3, 4.3];
    box(fw, fh, 0.1, dark, [0, 0, 0.05], frame);
    box(fw - 0.22, fh - 0.22, 0.04, brass, [0, 0, 0.11], frame);
    box(fw - 0.36, fh - 0.36, 0.04, mount, [0, 0, 0.13], frame);
    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(fw - 1.0, fh - 1.0),
      new THREE.MeshStandardMaterial({ map: texture(printArt(side < 0 ? 0 : 1)), roughness: 0.85 }),
    );
    art.position.z = 0.156;
    frame.add(art);
    box(1.8, 0.1, 0.1, brass, [0, fh / 2 + 0.3, 0.32], frame);
    box(0.06, 0.06, 0.3, brass, [0, fh / 2 + 0.3, 0.16], frame);
    box(1.6, 0.03, 0.05, glow, [0, fh / 2 + 0.24, 0.34], frame);
    frame.position.set(side * 7.3, 5.6, back + 0.02);
    besideShelf.push(frame);
    soft(frame);
  }

  // A leather reading chair in the right-hand corner, turned to the table.
  const leather = new THREE.MeshStandardMaterial({ color: 0x5a1f15, roughness: 0.45 });
  const chair = new THREE.Group();
  box(2.7, 0.9, 2.5, leather, [0, 0.75, 0], chair);
  box(2.0, 0.42, 2.1, leather, [0, 1.25, 0.15], chair);
  box(2.7, 2.6, 0.55, leather, [0, 1.6, -1.0], chair);
  for (const sx of [-1, 1]) {
    box(0.42, 1.0, 2.4, leather, [sx * 1.2, 1.55, 0.05], chair);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.45, 16), leather);
    roll.rotation.x = Math.PI / 2;
    roll.position.set(sx * 1.2, 2.08, 0.05);
    chair.add(roll);
    for (const sz of [-1, 1]) {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.07, 0.3, 10), dark);
      foot.position.set(sx * 1.15, 0.15, sz * 1.0);
      chair.add(foot);
    }
  }
  chair.position.set(14.4, floor, -7.6);
  chair.rotation.y = -Math.PI / 4;
  soft(chair);

  // A brass floor lamp in the left-hand corner.
  const floorLamp = new THREE.Group();
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.14, 24), brass);
  foot.position.y = 0.07;
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 9.4, 10), brass);
  pole.position.y = 4.8;
  const bigShade = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.3, 1.5, 28, 1, true), shadeGlow);
  bigShade.position.y = 9.7;
  const bigBulb = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), glow);
  bigBulb.position.y = 9.45;
  floorLamp.add(foot, pole, bigShade, bigBulb);
  floorLamp.position.set(-15.6, floor, -7.9);
  soft(floorLamp);
}

let hangingLamp: THREE.Object3D | null = null;
/**
 * Shows or hides the lamp over the table. At the hero shelf behind the table the camera stands up level with the lamp,
 * on the doorway's side of it, so its shade and cord would hang across the shelf; there it is put out of the way
 * (`index.ts`). From everywhere else it is out of the picture, or in it where it belongs.
 */
export function showLamp(on: boolean) {
  if (hangingLamp) hangingLamp.visible = on;
}

/** Builds the room round the places: the table, the walls and the shelf, lit. */
export function buildRoom() {
  buildTable();
  buildWalls();
  buildBackWall();
  // Lights shine on both layers: the sharp table and the soft backdrop.
  scene.traverse((o) => {
    if (o instanceof THREE.Light) o.layers.enableAll();
  });
}

export function resize() {
  renderer.setSize(innerWidth, innerHeight);
  const px = renderer.getPixelRatio() / 4;
  backdrop.a.setSize(Math.ceil(innerWidth * px), Math.ceil(innerHeight * px));
  backdrop.b.setSize(Math.ceil(innerWidth * px), Math.ceil(innerHeight * px));
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);

const toast = root.querySelector<HTMLElement>(".shelf-toast")!;
let toastTimer = 0;
/** A short line at the top of the room, gone after a moment ("Free Play is coming soon"). */
export function say(text: string) {
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => (toast.hidden = true), 2600);
}

/** One of the room's own elements. */
export const el = <T extends HTMLElement>(selector: string) => root.querySelector(selector) as T;

/** Where the pointer is, in the -1 to 1 the raycaster takes (off the page: -9). */
export const pointer = new THREE.Vector2(-9, -9);
export const raycaster = new THREE.Raycaster();

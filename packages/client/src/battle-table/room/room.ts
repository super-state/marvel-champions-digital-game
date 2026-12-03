/**
 * The room itself: the renderer, the layer laid over the table page, the scene, its lights, the soft backdrop, the
 * wooden table, and the back wall: a walnut credenza, framed prints, brass sconces and a reading chair in the corner. The places in the room (`places/`) stand their
 * own things in it; the camera is `camera.ts`.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { camera, FOG_FAR, FOG_NEAR } from "./camera.js";
import { canvas, setAnisotropy, texture } from "./canvas.js";
import { bay, fillBay } from "./decor.js";
import { buildSunlight, stepSunlight } from "./sunlight.js";
import { fitFrame, fitInto, swapIn } from "./models.js";
import "../design.css";
import "./room.css";
import { boardGeometry, cabinetWood, roomWood } from "./wood.js";

export const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
// The cupboards under the scenario and hero shelves are the modelled bookcase cut off at its cupboard top.
renderer.localClippingEnabled = true;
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
// A warm haze, not black: far things soften into the room's own light (Adam, 2026-12-02: "this kind of soft lighting").
const HAZE = 0x29231f;
scene.background = new THREE.Color(HAZE);
scene.fog = new THREE.Fog(HAZE, FOG_NEAR, FOG_FAR);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.22;

scene.add(new THREE.HemisphereLight(0xffe8cc, 0x1e150e, 0.35));
const key = new THREE.SpotLight(0xfff0de, 230, 0, 0.62, 0.65, 2);
key.position.set(2.2, 10.5, 6.5);
key.target.position.set(0, 0.6, 0);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
key.shadow.bias = -0.0004;
key.shadow.normalBias = 0.02;
scene.add(key, key.target);
const fill = new THREE.DirectionalLight(0xd8deff, 0.35);
fill.position.set(-4, 12, 12);
scene.add(fill);
const rim = new THREE.DirectionalLight(0xff9a50, 0.9);
rim.position.set(0, 5, -8);
scene.add(rim);
// A warm wash down the back wall, over the credenza and the hero shelf's case on it.
const shelfLight = new THREE.SpotLight(0xffc890, 50, 0, 0.95, 1, 2);
shelfLight.position.set(0, 9, -2.5);
shelfLight.target.position.set(0, -0.6, -12.6);
scene.add(shelfLight, shelfLight.target);

// ---------- the soft backdrop ----------
// The shelf and the wall live on their own layer. Each frame they are drawn small, blurred, and laid behind the table
// as the scene's background, like a camera focused on the boxes. The table and the boxes are drawn sharp on top.

export const BACKDROP = 1;
const backdropColour = new THREE.Color(HAZE);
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
  stepSunlight(performance.now() / 1000, renderer.domElement.height);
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
  /** Pushed back 3 on 2026-12-03 (Adam: "extend the wall back further, it feels tight to the table"). */
  BACK: -14.4,
  /** The floor runs on past the doorway, so a phone's camera, standing further back, still sees floor. */
  FRONT: 46,
  FLOOR: -6.2,
  TABLE_WIDTH: 20.5,
  TABLE_DEPTH: 15,
  TABLE_Z: 2.4,
  /**
   * The walnut base cabinet the hero shelf's display case stands on (`places/decks.ts`), on the back wall right of the
   * middle, the scenario cabinet beside it on the left (`places/seats.ts`: Adam, 2026-12-02, "merge both on the back
   * wall"). Its middle along the wall (x), its top, its width and depth.
   */
  CREDENZA: { x: 7.0, top: -0.7, width: 7.0, depth: 1.8 },
  /** The attic's ceiling: the tops of the side walls, where the slopes start, and the ridge over the middle. */
  KNEE: 8.6,
  RIDGE: 16.8,
  /**
   * The radio (Settings): on a shelf of the bookcase right of the hero shelf, in the fitted wall (`buildBackWall`),
   * facing into the room (`turn` about the upright).
   */
  RADIO: { x: 12.4, y: 1.6, z: -13.5, turn: 0 },
};

/** The back wall (its planks are put on with the rest of the walls, `buildWalls`). */
let backWall: THREE.Mesh | null = null;

function buildTable() {
  const wood = texture(woodPrint());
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
  // Rounded edges all round the top, as a real table's are (Adam, 2026-12-03: "the table needs softer edges").
  const table = new THREE.Mesh(new RoundedBoxGeometry(tw, 0.5, td, 4, 0.2), [side, side, top, side, side, side]);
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
  // The table's shadow on the floor and the rug: the floor is drawn in the soft pass, which only sees the soft layer,
  // so an unseen copy of the table stands there to cast it (Adam, 2026-12-03: "there isn't really any dynamic lighting,
  // like shadowing"). It draws nothing itself.
  const caster = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
  for (const part of [table, apron, ...scene.children.slice(-4)]) {
    const copy = new THREE.Mesh((part as THREE.Mesh).geometry, caster);
    copy.position.copy(part.position);
    copy.castShadow = true;
    copy.layers.set(BACKDROP);
    scene.add(copy);
  }
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.MeshStandardMaterial({ roughness: 0.95 }));
  wall.position.set(0, 4, ROOM.BACK);
  wall.layers.set(BACKDROP);
  scene.add(wall);
  backWall = wall;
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

/** A checked floor, cream and dark brown, polished and a little worn: 8 squares each way. */
/**
 * Oak boards for the walls and the ceiling (Adam, 2026-12-03: "the individual planks and less red, more oak"): eight
 * narrow boards to the texture, each a slightly different honey-brown, with straight grain, the odd knot, a dark gap
 * between boards and a butt joint somewhere along each. Seamless both ways.
 */
function oakPrint(): HTMLCanvasElement {
  const size = 1024;
  const boards = 8;
  const bh = size / boards;
  const [cv, g] = canvas(size, size);
  let seed = 19;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const TAU = Math.PI * 2;
  for (let b = 0; b < boards; b++) {
    const top = b * bh;
    const t = 0.82 + rand() * 0.3;
    g.fillStyle = `rgb(${132 * t},${110 * t},${90 * t})`;
    g.fillRect(0, top, size, bh);
    g.save();
    g.beginPath();
    g.rect(0, top, size, bh);
    g.clip();
    // Long straight grain, whole waves across the texture so it tiles.
    for (let i = 0; i < 70; i++) {
      const y0 = top + rand() * bh;
      const cycles = 1 + Math.floor(rand() * 3);
      const amp = 0.5 + rand() * 2.5;
      const phase = rand() * TAU;
      g.strokeStyle =
        rand() < 0.6 ? `rgba(70,45,22,${0.08 + rand() * 0.14})` : `rgba(220,180,120,${0.06 + rand() * 0.1})`;
      g.lineWidth = 0.6 + rand() * 1.8;
      g.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const y = y0 + amp * Math.sin((TAU * cycles * x) / size + phase);
        if (x) g.lineTo(x, y);
        else g.moveTo(x, y);
      }
      g.stroke();
    }
    if (rand() < 0.45) {
      const kx = rand() * size;
      const ky = top + bh * (0.3 + rand() * 0.4);
      for (const dx of [-size, 0, size]) {
        g.fillStyle = "rgba(60,36,16,0.55)";
        g.beginPath();
        g.ellipse(kx + dx, ky, 10 + rand() * 6, 4, 0, 0, TAU);
        g.fill();
      }
    }
    g.restore();
    // The gap between boards: dark, with a sliver of light on the lower board's edge.
    g.fillStyle = "rgba(25,15,8,0.95)";
    g.fillRect(0, top, size, 3);
    g.fillStyle = "rgba(255,225,180,0.12)";
    g.fillRect(0, top + 3, size, 2);
    // A butt joint where one board meets the next along.
    const joint = rand() * size;
    g.fillStyle = "rgba(25,15,8,0.85)";
    g.fillRect(joint, top, 3, bh);
  }
  return cv;
}

function checkPrint(): HTMLCanvasElement {
  const size = 1024;
  const n = 8;
  const sq = size / n;
  const [cv, g] = canvas(size, size);
  let seed = 3;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let r = 0; r < n; r++)
    for (let c = 0; c < n; c++) {
      const light = (r + c) % 2 === 0;
      const t = 0.9 + rand() * 0.14;
      g.fillStyle = light ? `rgb(${190 * t},${172 * t},${140 * t})` : `rgb(${100 * t},${72 * t},${50 * t})`;
      g.fillRect(c * sq, r * sq, sq, sq);
    }
  // Wear: soft blotches and fine scratches, then the grout between the squares.
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(${rand() < 0.5 ? "90,60,30" : "255,240,210"},${0.03 + rand() * 0.04})`;
    g.beginPath();
    g.arc(rand() * size, rand() * size, 8 + rand() * 40, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = "rgba(20,12,6,0.12)";
  for (let i = 0; i < 400; i++) {
    const x = rand() * size;
    const y = rand() * size;
    g.lineWidth = 0.5 + rand();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + (rand() - 0.5) * 60, y + (rand() - 0.5) * 60);
    g.stroke();
  }
  g.fillStyle = "rgba(16,10,6,0.55)";
  for (let i = 0; i <= n; i++) {
    g.fillRect(i * sq - 1.5, 0, 3, size);
    g.fillRect(0, i * sq - 1.5, size, 3);
  }
  return cv;
}

/** The sky through the loft window: a clear afternoon blue, paler low down, with soft clouds. */
function skyPrint(): HTMLCanvasElement {
  const [cv, g] = canvas(256, 384);
  const sky = g.createLinearGradient(0, 0, 0, 384);
  sky.addColorStop(0, "#3f78b8");
  sky.addColorStop(1, "#8fb8dc");
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 384);
  let seed = 9;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 26; i++) {
    const x = rand() * 256;
    const y = 120 + rand() * 260;
    const cloud = g.createRadialGradient(x, y, 2, x, y, 30 + rand() * 40);
    cloud.addColorStop(0, "rgba(255,255,255,0.55)");
    cloud.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = cloud;
    g.fillRect(0, 0, 256, 384);
  }
  return cv;
}

/** A woven shade's weave: warm amber with fine rings and crossing strands. */
function weavePrint(): HTMLCanvasElement {
  const [cv, g] = canvas(256, 128);
  g.fillStyle = "#c98d42";
  g.fillRect(0, 0, 256, 128);
  for (let y = 0; y < 128; y += 6) {
    g.fillStyle = y % 12 ? "rgba(90,50,15,0.35)" : "rgba(255,220,160,0.25)";
    g.fillRect(0, y, 256, 2);
  }
  g.strokeStyle = "rgba(80,45,12,0.3)";
  for (let x = 0; x < 256; x += 8) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 20, 128);
    g.stroke();
  }
  return cv;
}

/**
 * The loft windows in the left-hand slope (Adam, 2026-12-02: "bigger windows, deeper walls"): where each is along the
 * room (z), how far up the slope its middle is from the slope's middle (`up`), and its size across the slope and along
 * the room. The first, over the table, lets the sunlight in.
 */
const WINDOWS = [{ z: 2.2, up: 4.1, across: 8.4, along: 11.0 }] as const;
/**
 * The modelled bookcase's shelves (`room-models/bookcase.glb`), as fractions of its height: the top of its cupboard,
 * then four shelves; the underside of its top; and how far either side of its middle the inside reaches, as a fraction
 * of its width (between the fluted pilasters).
 */
const BOOKCASE_SHELVES = [0.36, 0.49, 0.6, 0.71, 0.83] as const;
const BOOKCASE_TOP = 0.92;
const BOOKCASE_INSIDE = 0.31;
/** The cabinet frame (`room-models/frame.glb`): the share of it that keeps its shape (stiles, plinth, crown), and the
 * sizes those take in the room. */
const FRAME_CUT = { side: 0.17, foot: 0.14, head: 0.13 } as const;
const FRAME_TRIM = { side: 0.55, foot: 0.7, head: 0.6 } as const;
/** How far the frames' crowns rise over the wall's cornice line, clear of the hero shelf's top row. */
const FRAME_RISE = 0.5;

/** Where the slope meets the flat ceiling, along the room's width (x): a beam runs there. */
const BEAM_X = -2;

/** Where the sunlight lands on the table top: a little right of its middle. */
const SUN_ON_TABLE = { x: 1.5, z: 3.2 };
let haloMaterial: THREE.SpriteMaterial | null = null;
/**
 * A soft glow round a light (a lamp's shade, the window): a faint halo added onto the picture, the way light blooms in
 * a camera, so lights read as light rather than as bright paint.
 */
function halo(size: number, colour: number, strength: number): THREE.Sprite {
  if (!haloMaterial) {
    const [cv, g] = canvas(128, 128);
    const glow = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    glow.addColorStop(0, "rgba(255,255,255,1)");
    glow.addColorStop(0.25, "rgba(255,255,255,0.45)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = glow;
    g.fillRect(0, 0, 128, 128);
    haloMaterial = new THREE.SpriteMaterial({
      map: texture(cv),
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
  }
  const material = haloMaterial.clone();
  material.color.setHex(colour).multiplyScalar(strength);
  const sprite = new THREE.Sprite(material);
  sprite.scale.setScalar(size);
  sprite.renderOrder = 4;
  return sprite;
}

/** The shaft of sunlight and its dust (`sunlight.ts`). */
let sunbeam: THREE.Group | null = null;

/**
 * The rest of the room round the table, an attic games room (Adam, 2026-12-02, from a picture he liked): a checked
 * floor, plank walls with a dark skirting, a sloping plank ceiling with a skylight in the left-hand slope, and warm
 * woven pendant lamps over the table. The floor, the back wall, the left wall and the ceiling are on the soft layer, so
 * the back wall's depth of field takes them too; the right wall stands in front of them.
 */
function buildWalls() {
  const { HALF_WIDTH: half, BACK: back, FRONT: front, FLOOR: floor, KNEE: knee, RIDGE: ridge } = ROOM;
  const soft = (o: THREE.Object3D) => {
    o.traverse((child) => child.layers.set(BACKDROP));
    scene.add(o);
  };
  const tiles = texture(checkPrint());
  tiles.wrapS = tiles.wrapT = THREE.RepeatWrapping;
  tiles.repeat.set(2, 3);
  const floorMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(half * 2, front - back),
    new THREE.MeshStandardMaterial({ map: tiles, roughness: 0.5 }),
  );
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(0, floor, (front + back) / 2);
  floorMesh.receiveShadow = true;
  soft(floorMesh);
  // A big old Persian rug under the games table (a picture painted for the room with Meshy's image model).
  const rugMaterial = new THREE.MeshStandardMaterial({ color: 0x6a3a2a, roughness: 0.95 });
  new THREE.TextureLoader().load("/room-models/rug.jpg", (map) => {
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    rugMaterial.map = map;
    rugMaterial.color.set(0xffffff);
    rugMaterial.needsUpdate = true;
  });
  const rug = new THREE.Mesh(new THREE.PlaneGeometry(31, 22), rugMaterial);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, floor + 0.015, ROOM.TABLE_Z + 0.5);
  rug.receiveShadow = true;
  soft(rug);

  // Oak plank walls: narrow boards, each its own shade, with a dark gap between them (`oakPrint`).
  const oak = texture(oakPrint());
  oak.wrapS = oak.wrapT = THREE.RepeatWrapping;
  const planks = oak.clone();
  planks.repeat.set(4, 3);
  planks.needsUpdate = true;
  const plankWall = new THREE.MeshStandardMaterial({ map: planks, roughness: 0.78 });
  const backPlanks = oak.clone();
  backPlanks.repeat.set(3, 3);
  backPlanks.needsUpdate = true;
  const backPlank = new THREE.MeshStandardMaterial({ map: backPlanks, roughness: 0.78 });
  backWall!.material = backPlank;
  const skirting = new THREE.MeshStandardMaterial({ color: 0x1c130d, roughness: 0.7 });
  for (const side of [-1, 1]) {
    // One-sided, facing in: a camera standing back past the doorway sees through them.
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(front - back, 30), plankWall);
    wall.rotation.y = -side * (Math.PI / 2);
    wall.position.set(side * half, 4, (front + back) / 2);
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.7, front - back), skirting);
    skirt.position.set(side * (half - 0.1), floor + 0.35, (front + back) / 2);
    // The left wall, behind the scenario cabinet, is on the soft layer with the back wall: drawn sharp, it would
    // cover the cabinet when a box up close softens it (`places/seats.ts`).
    if (side < 0) for (const each of [wall, skirt]) soft(each);
    else scene.add(wall, skirt);
  }
  const backSkirt = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.7, 0.2), skirting);
  backSkirt.position.set(0, floor + 0.35, back + 0.1);
  soft(backSkirt);

  // The attic's ceiling, as in Adam's picture (2026-12-03: "the room after the slant and beam should have a white
  // ceiling and be flat"): one plank slope rising from the top of the left-hand wall to a beam, then a flat ceiling,
  // painted white, over the rest of the room. One-sided, facing down into the room. The slope is built in its own frame
  // (its x up the slope, its y along the room, its z down into the room), with the loft window cut out of it.
  const slope = Math.atan2(ridge - knee, half);
  const flat = knee + (half + BEAM_X) * Math.tan(slope);
  const span = (half + BEAM_X) / Math.cos(slope);
  const length = front - back;
  const middleZ = (front + back) / 2;
  const roofBoards = oak.clone();
  roofBoards.repeat.set(2 / 20, 6 / length);
  roofBoards.rotation = Math.PI / 2;
  roofBoards.needsUpdate = true;
  const roof = new THREE.MeshStandardMaterial({ map: roofBoards, roughness: 0.78 });
  roof.color.setRGB(0.72, 0.66, 0.6);
  const left = new THREE.Group();
  left.rotation.order = "ZYX";
  left.rotation.set(Math.PI / 2, 0, slope);
  left.position.set((-half + BEAM_X) / 2, (knee + flat) / 2, middleZ);
  left.updateMatrixWorld(true);
  const outline = new THREE.Shape();
  outline.moveTo(-span / 2, -length / 2);
  outline.lineTo(span / 2, -length / 2);
  outline.lineTo(span / 2, length / 2);
  outline.lineTo(-span / 2, length / 2);
  outline.closePath();
  for (const w of WINDOWS) {
    const v = w.z - middleZ;
    const hole = new THREE.Path();
    hole.moveTo(w.up - w.across / 2, v - w.along / 2);
    hole.lineTo(w.up - w.across / 2, v + w.along / 2);
    hole.lineTo(w.up + w.across / 2, v + w.along / 2);
    hole.lineTo(w.up + w.across / 2, v - w.along / 2);
    hole.closePath();
    outline.holes.push(hole);
  }
  left.add(new THREE.Mesh(new THREE.ShapeGeometry(outline), roof));
  soft(left);
  // The flat white ceiling over the rest.
  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(half - BEAM_X, length),
    new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.95 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set((BEAM_X + half) / 2, flat, middleZ);
  soft(ceiling);
  // A beam where the slope meets the flat ceiling, and one along the foot of the slope.
  const beam = new THREE.Mesh(boardGeometry(0.8, 0.7, length, 0.06), cabinetWood(0.55));
  beam.position.set(BEAM_X, flat - 0.35, middleZ);
  soft(beam);
  const purlin = new THREE.Mesh(boardGeometry(0.5, 0.5, length, 0.05), cabinetWood(0.55));
  purlin.position.set(-half + 0.25, knee - 0.25, middleZ);
  soft(purlin);

  // The loft windows, in the left-hand slope: each a deep reveal of pale plaster running up through the roof to a
  // pane of sky, with a sash. Daylight comes in through the big one, over the table, and falls on the table top.
  // The reveal: a deep box of white plaster round the glass, catching the daylight (as in Adam's picture).
  const plaster = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.92, emissive: 0x2a2622 });
  const sash = new THREE.MeshStandardMaterial({ color: 0xf0e6d2, roughness: 0.6 });
  const sky = new THREE.MeshBasicMaterial({ map: texture(skyPrint()) });
  for (const [i, w] of WINDOWS.entries()) {
    const win = new THREE.Group();
    const v = w.z - middleZ;
    const deep = 3.4;
    const wall = 0.16;
    for (const [sx, sy, wx, wy] of [
      [w.up - w.across / 2 - wall / 2, v, wall, w.along + 2 * wall],
      [w.up + w.across / 2 + wall / 2, v, wall, w.along + 2 * wall],
      [w.up, v - w.along / 2 - wall / 2, w.across, wall],
      [w.up, v + w.along / 2 + wall / 2, w.across, wall],
    ] as const) {
      const reveal = new THREE.Mesh(new THREE.BoxGeometry(wx, wy, deep), plaster);
      reveal.position.set(sx, sy, -deep / 2);
      win.add(reveal);
    }
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(w.across, w.along), sky);
    pane.position.set(w.up, v, -deep + 0.05);
    win.add(pane);
    const bars: [number, number, number, number][] = [
      [w.across, 0.22, w.up, v - w.along / 2 + 0.11],
      [w.across, 0.22, w.up, v + w.along / 2 - 0.11],
      [0.22, w.along, w.up - w.across / 2 + 0.11, v],
      [0.22, w.along, w.up + w.across / 2 - 0.11, v],
      [0.12, w.along, w.up, v],
      [w.across, 0.12, w.up, v],
    ];
    for (const [bw, bh, bx, by] of bars) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.2), sash);
      bar.position.set(bx, by, -deep + 0.2);
      win.add(bar);
    }
    left.add(win);
    win.traverse((o) => o.layers.set(BACKDROP));
    if (i) continue;
    // The light through the big one: from its opening, the way the sun comes in, down onto the table.
    left.updateMatrixWorld(true);
    const corners = [
      [w.up - w.across / 2, v - w.along / 2],
      [w.up + w.across / 2, v - w.along / 2],
      [w.up + w.across / 2, v + w.along / 2],
      [w.up - w.across / 2, v + w.along / 2],
    ].map(([x, y]) => left.localToWorld(new THREE.Vector3(x, y, 0.1)));
    const middle = left.localToWorld(new THREE.Vector3(w.up, v, 0));
    const towards = new THREE.Vector3(SUN_ON_TABLE.x, 0, SUN_ON_TABLE.z).sub(middle).normalize();
    sunbeam = buildSunlight(corners, towards);
    scene.add(sunbeam);
    const windowGlow = halo(13, 0xe6eeff, 0.05);
    windowGlow.position.copy(middle).addScaledVector(towards, 1.5);
    soft(windowGlow);
    // The sunlight itself: from far off along the beam, just wide enough to light the patch where it lands.
    const reach = middle.y / -towards.y;
    const sun = new THREE.SpotLight(0xffeccc, 22000, 0, 0.12, 0.6, 2);
    sun.position.copy(middle).addScaledVector(towards, -40);
    sun.target.position.copy(middle).addScaledVector(towards, reach);
    sun.angle = Math.atan((Math.hypot(w.across, w.along) * 0.55) / (40 + reach));
    // No shadows of its own: a second shadow-casting light tripled the room's long frames on the handheld setting
    // (measured 2026-12-03); the key light casts the table's and chairs' shadows instead.
    sun.castShadow = false;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.bias = -0.0005;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 4;
    scene.add(sun, sun.target);
    // And the daylight that fills the room from the window: wide and soft, so the walls and the shelves catch it too.
    const daylight = new THREE.SpotLight(0xe9eeff, 320, 0, 1.0, 1, 2);
    daylight.position.copy(middle).addScaledVector(towards, -8);
    daylight.target.position.set(9, -3, 0);
    scene.add(daylight, daylight.target);
  }

  // Soft shade in every corner where two surfaces meet (Adam, 2026-12-03: "if you look at the corners of the room where
  // wood joins it is soft and shadowy"): the floor along the walls, the walls' own corners, the walls under the
  // slopes, the ridge and the gable. Light reaches less into a corner, so it darkens towards it.
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const slopeUp = v(Math.cos(slope), Math.sin(slope), 0);
  const slopeIn = v(Math.sin(slope), -Math.cos(slope), 0);
  const knee3 = knee - 0.02;
  const flat3 = flat - 0.02;
  for (const side of [-1, 1]) {
    const x = side * half;
    const top = side < 0 ? knee3 : flat3;
    // The right-hand wall is drawn sharp, so its corners are too; the rest stay with the soft back of the room.
    const sharp = side > 0;
    cornerShade(v(x, floor, back), v(x, floor, front), [
      { across: v(-side, 0, 0), normal: v(0, 1, 0), width: 2.6 },
      { across: v(0, 1, 0), normal: v(-side, 0, 0), width: 2.2, sharp },
    ]);
    cornerShade(v(x, floor, back), v(x, top, back), [
      { across: v(-side, 0, 0), normal: v(0, 0, 1), width: 2.4 },
      { across: v(0, 0, 1), normal: v(-side, 0, 0), width: 2.4, sharp },
    ]);
  }
  // Under the slope on the left wall, and under the flat ceiling on the right.
  cornerShade(v(-half, knee3, back), v(-half, knee3, front), [
    { across: v(0, -1, 0), normal: v(1, 0, 0), width: 2.4 },
    { across: slopeUp, normal: slopeIn, width: 3 },
  ]);
  cornerShade(v(half, flat3, back), v(half, flat3, front), [
    { across: v(0, -1, 0), normal: v(-1, 0, 0), width: 2.4, sharp: true },
    { across: v(-1, 0, 0), normal: v(0, -1, 0), width: 3 },
  ]);
  // Where the back wall meets the slope, and the flat ceiling.
  cornerShade(v(-half, knee3, back), v(BEAM_X, flat3, back), [
    { across: v(0, 0, 1), normal: slopeIn, width: 2.6 },
    { across: v(slopeUp.y, -slopeUp.x, 0), normal: v(0, 0, 1), width: 2.2 },
  ]);
  cornerShade(v(BEAM_X, flat3, back), v(half, flat3, back), [
    { across: v(0, 0, 1), normal: v(0, -1, 0), width: 2.6 },
    { across: v(0, -1, 0), normal: v(0, 0, 1), width: 2.2 },
  ]);
  cornerShade(v(-half, floor, back), v(half, floor, back), [
    { across: v(0, 0, 1), normal: v(0, 1, 0), width: 2.6 },
    { across: v(0, 1, 0), normal: v(0, 0, 1), width: 2.2 },
  ]);

  // Woven pendant lamps: one over the middle of the table, one over each end.
  const pendants = new THREE.Group();
  const weave = texture(weavePrint());
  const shadeMat = new THREE.MeshStandardMaterial({
    map: weave,
    color: 0xffffff,
    emissive: 0xff9a3c,
    emissiveIntensity: 0.55,
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
  const bulbMat = new THREE.MeshBasicMaterial({ color: 0xffe2b0 });
  const cordMat = new THREE.MeshStandardMaterial({ color: 0x1c130d, roughness: 0.6 });
  for (const [x, y, z, r] of [
    [0, 12.4, ROOM.TABLE_Z - 2.5, 1.7],
    [8.5, 10.6, ROOM.TABLE_Z + 1, 1.3],
  ] as const) {
    // The shade (its foot at the group's origin), swapped for the woven model once it has loaded; the bulb and the
    // cord stay.
    const lamp = new THREE.Group();
    const shade = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r, r * 0.95, 32, 1, true), shadeMat);
    shade.position.y = r * 0.475;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.05, 6, 32), cordMat);
    rim.rotation.x = Math.PI / 2;
    lamp.add(shade, rim);
    lamp.position.set(x, y - r * 0.475, z);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(r * 0.24, 16, 12), bulbMat);
    bulb.position.set(x, y - r * 0.25, z);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 8, 6), cordMat);
    cord.position.set(x, y + 4.4, z);
    const glowAround = halo(r * 5, 0xffb060, 0.35);
    glowAround.position.set(x, y - r * 0.4, z);
    pendants.add(lamp, bulb, cord, glowAround);
    // Each lamp lights the table and the room round it, warm. Out of the lamps' group, so it stays on (and the
    // room's shaders stay as they are) while the lamps themselves are put away at the bench.
    const warm = new THREE.PointLight(0xffd2a0, 50 * r, 22, 2);
    warm.position.set(x, y - r * 0.6, z);
    scene.add(warm);
    swapIn("pendant", lamp, { height: r * 1.25 }, (copy) => renderer.compileAsync(copy, camera, scene).then(() => {}));
  }
  scene.add(pendants);
  hangingLamp = pendants;

  // Dim warm light on the two side walls, where the bench and the cabinet stand.
  for (const side of [-1, 1]) {
    const glow = new THREE.SpotLight(0xffe0bc, 260, 0, 0.8, 0.8, 2);
    glow.position.set(side * (half - 6), 13, -1);
    glow.target.position.set(side * (half - 1), -2, -1);
    scene.add(glow, glow.target);
  }
}

/** The pictures on the walls, painted for the room with Meshy's image model (`public/room-models/`). */
const pictureLoader = new THREE.TextureLoader();

/**
 * A painting in a gilt frame, hung flat on a wall: its middle (x, y, z), its size, turned `turn` about the upright (0
 * for the back wall, a quarter turn for the left), showing `/room-models/<image>.jpg` once loaded (dark until then).
 */
function hangPicture(
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  turn: number,
  image: string,
  soft: (o: THREE.Object3D) => void,
) {
  const gilt = new THREE.MeshStandardMaterial({ color: 0xb08a48, roughness: 0.35, metalness: 0.8 });
  const canvasMat = new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.75 });
  const picture = new THREE.Group();
  const rail = 0.32;
  for (const [fw, fh, fx, fy] of [
    [w + 2 * rail, rail, 0, h / 2 + rail / 2],
    [w + 2 * rail, rail, 0, -h / 2 - rail / 2],
    [rail, h, -w / 2 - rail / 2, 0],
    [rail, h, w / 2 + rail / 2, 0],
  ] as const) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.05), gilt);
    bar.position.set(fx, fy, 0.025);
    picture.add(bar);
  }
  const art = new THREE.Mesh(new THREE.PlaneGeometry(w, h), canvasMat);
  art.position.z = 0.02;
  picture.add(art);
  pictureLoader.load(`/room-models/${image}.jpg`, (map) => {
    map.colorSpace = THREE.SRGBColorSpace;
    canvasMat.map = map;
    canvasMat.color.set(0xffffff);
    canvasMat.needsUpdate = true;
  });
  picture.position.set(x, y, z);
  picture.rotation.y = turn;
  soft(picture);
}

/**
 * The fitted wall across the back (`buildBackWall`): the height every section's cupboard comes up to (the scenario
 * cabinet's and the hero shelf's boxes stand on it too: `places/scenario-shelf.ts`, `ROOM.CREDENZA`), the cornice
 * under the tall sections' crown, the shelf over the scenario cabinet, how deep it stands, and where each section runs
 * along the wall. The hero shelf's section is `ROOM.CREDENZA`'s; the scenario cabinet's is `places/seats.ts`'s.
 */
const WALL = {
  base: -0.7,
  cornice: 9.9,
  overScenarios: 6.9,
  depth: 1.8,
  sections: {
    left: [-18.95, -14.6],
    scenarios: [-14.6, -2.4],
    middle: [-2.4, 3.4],
    hero: [3.4, 10.6],
    radio: [10.6, 14.8],
    right: [14.8, 18.95],
  },
} as const;

/**
 * A red leather tub chair at the games table: a round seat, a curved back wrapping round it, buttoned inside, with a
 * rolled top, on a pedestal with four feet.
 */
function tableChair(leather: THREE.Material, buttoned: THREE.Material, dark: THREE.Material): THREE.Group {
  const chair = new THREE.Group();
  const seat = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.2, 0.75, 28), leather);
  seat.position.y = 2.95;
  const wrap = Math.PI * 1.3;
  const from = Math.PI - wrap / 2;
  const outside = new THREE.Mesh(new THREE.CylinderGeometry(1.42, 1.3, 3.0, 28, 1, true, from, wrap), leather);
  const inside = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.2, 3.0, 28, 1, true, from, wrap), buttoned);
  for (const each of [outside, inside]) each.position.y = 4.0;
  const roll = new THREE.Mesh(new THREE.TorusGeometry(1.36, 0.17, 10, 28, wrap), leather);
  roll.rotation.set(Math.PI / 2, 0, -Math.PI / 2 - wrap / 2);
  roll.position.y = 5.5;
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 2.5, 12), dark);
  pedestal.position.y = 1.3;
  chair.add(seat, outside, inside, roll, pedestal);
  for (let i = 0; i < 4; i++) {
    const turn = (i * Math.PI) / 2 + Math.PI / 4;
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 1.4), dark);
    foot.rotation.y = turn;
    foot.position.set(Math.sin(turn) * 0.65, 0.1, Math.cos(turn) * 0.65);
    chair.add(foot);
  }
  return chair;
}

let cornerMaterial: THREE.MeshBasicMaterial | null = null;
/**
 * Soft shade along a corner from `a` to `b`, on each of the surfaces that meet there: a strip `width` wide on the
 * surface, reaching out from the corner along `across`, lifted off it along its `normal`, dark at the corner and fading
 * to nothing. On the soft layer unless the surface is drawn sharp.
 */
function cornerShade(
  a: THREE.Vector3,
  b: THREE.Vector3,
  surfaces: readonly { across: THREE.Vector3; normal: THREE.Vector3; width: number; sharp?: boolean }[],
) {
  if (!cornerMaterial) {
    const [cv, g] = canvas(4, 128);
    const fall = g.createLinearGradient(0, 0, 0, 128);
    fall.addColorStop(0, "rgba(0,0,0,0.78)");
    fall.addColorStop(0.35, "rgba(0,0,0,0.32)");
    fall.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = fall;
    g.fillRect(0, 0, 4, 128);
    cornerMaterial = new THREE.MeshBasicMaterial({
      map: texture(cv),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
  }
  const along = b.clone().sub(a);
  const length = along.length();
  along.normalize();
  for (const { across, normal, width, sharp } of surfaces) {
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(length, width), cornerMaterial);
    // The plane's x along the corner, its y out across the surface (its top edge, v = 1, at the corner), its z the
    // surface's normal.
    const out = across.clone().normalize();
    strip.matrix.makeBasis(along, out.clone().negate(), normal.clone().normalize());
    strip.matrix.setPosition(
      a
        .clone()
        .add(b)
        .multiplyScalar(0.5)
        .addScaledVector(out, width / 2)
        .addScaledVector(normal, 0.03),
    );
    strip.matrixAutoUpdate = false;
    strip.renderOrder = 1;
    strip.layers.set(sharp ? 0 : BACKDROP);
    scene.add(strip);
  }
}

let shadowMaterial: THREE.MeshBasicMaterial | null = null;
/**
 * A soft dark pool on the floor under a piece of furniture, `w` by `d`, turned `turn`: where light can't reach, so the
 * piece sits on the floor instead of floating over it. Far cheaper than real shadows, which the soft layer can't take.
 */
function floorShadow(x: number, z: number, w: number, d: number, turn = 0, strength = 0.6): THREE.Mesh {
  if (!shadowMaterial) {
    const [cv, g] = canvas(128, 128);
    const pool = g.createRadialGradient(64, 64, 4, 64, 64, 64);
    pool.addColorStop(0, "rgba(0,0,0,1)");
    pool.addColorStop(0.55, "rgba(0,0,0,0.65)");
    pool.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = pool;
    g.fillRect(0, 0, 128, 128);
    shadowMaterial = new THREE.MeshBasicMaterial({ map: texture(cv), transparent: true, depthWrite: false });
  }
  const material = shadowMaterial.clone();
  material.opacity = strength;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
  mesh.rotation.set(-Math.PI / 2, 0, turn);
  mesh.position.set(x, ROOM.FLOOR + 0.03, z);
  mesh.renderOrder = 1;
  mesh.layers.set(BACKDROP);
  scene.add(mesh);
  return mesh;
}

/** Diamond buttoning, as on a Chesterfield: lines and buttons over the leather's own colour. */
function buttonPrint(colour: string): HTMLCanvasElement {
  const [cv, g] = canvas(256, 256);
  g.fillStyle = colour;
  g.fillRect(0, 0, 256, 256);
  const step = 64;
  g.strokeStyle = "rgba(0,0,0,0.35)";
  g.lineWidth = 3;
  for (let i = -4; i < 8; i++) {
    g.beginPath();
    g.moveTo(i * step, 0);
    g.lineTo(i * step + 256, 256);
    g.moveTo(i * step + 256, 0);
    g.lineTo(i * step, 256);
    g.stroke();
  }
  for (let y = 0; y <= 256; y += step / 2)
    for (let x = (y / (step / 2)) % 2 ? step / 2 : 0; x <= 256; x += step) {
      const shine = g.createRadialGradient(x, y, 1, x, y, 16);
      shine.addColorStop(0, "rgba(255,255,255,0.18)");
      shine.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = shine;
      g.fillRect(x - 16, y - 16, 32, 32);
      g.fillStyle = "rgba(0,0,0,0.55)";
      g.beginPath();
      g.arc(x, y, 4, 0, Math.PI * 2);
      g.fill();
    }
  return cv;
}

/** A model ready to go in: on the soft layer with the room round it, its shaders built first (`models.ts`). */
async function settle(copy: THREE.Object3D) {
  copy.traverse((o) => o.layers.set(BACKDROP));
  camera.layers.enable(BACKDROP);
  try {
    await renderer.compileAsync(copy, camera, scene);
  } finally {
    camera.layers.set(0);
  }
}

/**
 * The back wall and the furniture round the table, an attic games room (Adam, 2026-12-02, from a picture he liked):
 * the scenario cabinet and the hero shelf side by side on the back wall, the hero shelf's case on a walnut base cabinet,
 * a big painting between them, a tall plant; a bookcase in the back corner of the right-hand wall with the radio on a
 * shelf; red buttoned tub chairs round the games table; on the left wall a reading corner under the loft windows, a
 * Chesterfield, a side table, a plant, a floor lamp and a painting. The chairs, the Chesterfield, the plants, the floor
 * lamp and the pendants are Meshy models swapped in for stand-ins once loaded (`models.ts`). All on the soft layer, with
 * the walls, each with a soft pool of shade under it. Nothing here casts light of its own: every light more is drawn in
 * every soft frame.
 */
function buildBackWall() {
  const { BACK: back, FLOOR: floor, HALF_WIDTH: half } = ROOM;
  const walnut = cabinetWood(1);
  const dark = new THREE.MeshStandardMaterial({ color: 0x241509, roughness: 0.6 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a45c, roughness: 0.3, metalness: 0.85 });
  const glow = new THREE.MeshStandardMaterial({ color: 0xfff0d6, emissive: 0xffd49a, emissiveIntensity: 1.6 });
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

  // One fitted bookcase wall across the back (Adam, 2026-12-02: "a better layout for shelving to contain all the
  // things we need"), every section on the same walnut plinth line (`WALL.base`) and under one cornice: from the left,
  // a low bookcase under the slope, the scenario cabinet with a shelf of books over it, a bookcase in the middle with
  // the big painting above the cornice, the hero shelf's display case on its cupboard, a bookcase with the radio, and
  // a low bookcase under the right-hand slope. Stiles (upright boards) run floor to cornice between the sections.
  const { base, cornice, depth } = WALL;
  const sections = WALL.sections;
  const tall = cornice - floor;
  const low = ROOM.KNEE - 0.3 - floor;
  // The hero shelf's cupboard: reeded doors under a thick top, down to the floor.
  const cred = new THREE.Group();
  const slab = 0.24;
  const bodyH = base - floor - slab - 0.5;
  const bodyY = floor + 0.5 + bodyH / 2;
  const z0 = back + depth / 2;
  const width = sections.hero[1] - sections.hero[0] - 0.24;
  box(width, 0.5, depth - 0.1, dark, [0, floor + 0.25, z0 - 0.05], cred);
  box(width, bodyH, depth - 0.1, walnut, [0, bodyY, z0 - 0.05], cred);
  box(width + 0.1, slab, depth + 0.05, walnut, [0, base - slab / 2, z0], cred);
  const doors = 3;
  const doorW = (width - 0.3) / doors;
  const front = z0 - 0.05 + (depth - 0.1) / 2;
  for (let i = 0; i < doors; i++) {
    const x = -(width - 0.3) / 2 + doorW * (i + 0.5);
    box(doorW - 0.1, bodyH - 0.4, 0.06, walnut, [x, bodyY, front + 0.03], cred);
    for (let r = 1; r < 8; r++)
      box(0.025, bodyH - 0.8, 0.02, dark, [x - (doorW - 0.1) / 2 + ((doorW - 0.1) * r) / 8, bodyY, front + 0.07], cred);
    box(0.07, 0.7, 0.07, brass, [x + (i % 2 ? -1 : 1) * (doorW / 2 - 0.3), bodyY + 0.3, front + 0.12], cred);
  }
  cred.position.x = (sections.hero[0] + sections.hero[1]) / 2;
  soft(cred);

  // The scenario shelf and the hero shelf in the same joinery as the bookcases (Adam, 2026-12-03: the shelves that
  // hold the cards and the campaigns were "of a completely different style"): each stands in a modelled cabinet frame
  // (`room-models/frame.glb`, the same walnut, crown and fluted stiles), cut like a nine-slice picture so its stiles
  // keep their width however wide the opening, on the bookcase's own panelled cupboard, cut off at its top.
  const plinth = FRAME_TRIM.foot;
  const frameFoot = base - plinth;
  for (const [from, to] of [sections.scenarios, sections.hero]) {
    const width = to - from;
    const frame = new THREE.Group();
    frame.position.set((from + to) / 2, frameFoot, back);
    soft(frame);
    fitFrame(
      "frame",
      frame,
      { w: width, h: cornice + FRAME_RISE - frameFoot, d: depth },
      FRAME_CUT,
      FRAME_TRIM,
      async (copy) => {
        copy.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) mesh.material = roomWood(mesh.material as THREE.Material);
        });
        await settle(copy);
      },
    );
    // The cupboard: one bookcase's lower part per 6 or so of width, its doors to the frame's foot.
    const doors = Math.max(1, Math.round(width / 6));
    const tall = (frameFoot - floor) / BOOKCASE_SHELVES[0];
    const cut = new THREE.Plane(new THREE.Vector3(0, -1, 0), frameFoot + 0.02);
    for (let i = 0; i < doors; i++) {
      const unit = new THREE.Group();
      unit.position.set(from + (width / doors) * (i + 0.5), floor, back);
      soft(unit);
      fitInto(
        "bookcase",
        unit,
        { w: width / doors, h: tall, d: depth },
        async (copy) => {
          copy.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            const m = roomWood(mesh.material as THREE.Material);
            m.clippingPlanes = [cut];
            mesh.material = m;
          });
          await settle(copy);
        },
        () => {
          if (to === sections.hero[1]) cred.visible = false;
        },
      );
    }
  }

  // The bookcases: the middle one, the one with the radio, and the two low ones under the slopes.
  const bookcase = (from: number, to: number, height: number, seed: number, keep = false) => {
    const width = to - from;
    // Shelf heights to match the modelled bookcase's own (`room-models/bookcase.glb`, measured from the model as
    // fractions of its height): its cupboard top, four shelves, and the underside of its top.
    const shelves = BOOKCASE_SHELVES.map((f) => f * height);
    const unit = bay(width, height, depth, shelves, shelves[0]);
    // The stand-in's carcass, hidden once the model is in; what is on the shelves stays.
    const carcass = [...unit.group.children];
    // The model's shelves sit between its fluted pilasters, so its contents keep inside them.
    unit.openings.forEach((o, i) => {
      unit.openings[i] = {
        ...o,
        x0: -width * BOOKCASE_INSIDE,
        x1: width * BOOKCASE_INSIDE,
        h: (i < shelves.length - 1 ? shelves[i + 1]! - 0.2 : BOOKCASE_TOP * height) - o.y,
      };
    });
    const radioAt = ROOM.RADIO.x - (from + to) / 2;
    fillBay(unit, seed, keep ? [[1, radioAt - 1.25, radioAt + 1.25]] : []);
    unit.group.position.set((from + to) / 2, floor, back);
    soft(unit.group);
    const toned = async (copy: THREE.Object3D) => {
      // Meshy painted it a bright reddish wood; Adam wants the pictures' mid-dark warm brown, satin not shiny.
      copy.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.material = roomWood(mesh.material as THREE.Material);
      });
      await settle(copy);
    };
    fitInto("bookcase", unit.group, { w: width, h: height, d: depth }, toned, () => {
      for (const part of carcass) {
        // The shade inside each opening stays, brought forward clear of the model's back boards.
        const shade = (part as THREE.Mesh).material as THREE.Material | undefined;
        if (shade && shade.transparent) {
          if (part.rotation.x === 0) part.position.z = depth * 0.3;
          continue;
        }
        part.visible = false;
      }
    });
  };
  bookcase(sections.left[0], sections.left[1], low, 101);
  bookcase(sections.middle[0], sections.middle[1], tall, 303);
  bookcase(sections.radio[0], sections.radio[1], tall, 202, true);
  bookcase(sections.right[0], sections.right[1], low, 404);
  // A shelf of books over the scenario cabinet, up to the cornice.
  const overScenarios = new THREE.Group();
  const runW = sections.scenarios[1] - sections.scenarios[0] - 0.24;
  box(runW, 0.16, depth - 0.06, walnut, [0, WALL.overScenarios - 0.08, depth / 2], overScenarios);
  box(runW, cornice - WALL.overScenarios, 0.06, walnut, [0, (cornice + WALL.overScenarios) / 2, 0.03], overScenarios);
  fillBay(
    {
      group: overScenarios,
      openings: [
        { x0: -runW / 2, x1: runW / 2, y: WALL.overScenarios, h: cornice - WALL.overScenarios - 0.12, d: depth - 0.1 },
      ],
    },
    505,
  );
  overScenarios.position.set((sections.scenarios[0] + sections.scenarios[1]) / 2, 0, back);
  soft(overScenarios);
  // The stiles between the sections, and the cornice over the tall ones.
  const fitted = new THREE.Group();
  const edges = [sections.scenarios[0], sections.scenarios[1], sections.hero[0], sections.hero[1]];
  for (const x of edges)
    box(0.24, tall, depth + 0.04, walnut, [x, floor + tall / 2, back + (depth + 0.04) / 2], fitted);
  const run = sections.radio[1] - sections.scenarios[0];
  const middleX = (sections.radio[1] + sections.scenarios[0]) / 2;
  box(run + 0.4, 0.34, depth + 0.3, walnut, [middleX, cornice + 0.17, back + (depth + 0.3) / 2], fitted);
  box(run + 0.4, 0.12, depth + 0.42, walnut, [middleX, cornice + 0.4, back + (depth + 0.42) / 2], fitted);
  // A plinth under the scenario cabinet's cupboard, so its foot lines up with the rest.
  box(
    sections.scenarios[1] - sections.scenarios[0] - 0.24,
    0.5,
    depth - 0.1,
    dark,
    [(sections.scenarios[0] + sections.scenarios[1]) / 2, floor + 0.25, back + depth / 2 - 0.05],
    fitted,
  );
  soft(fitted);

  // The big painting, above the cornice over the hero shelf (Adam, 2026-12-03: "more over the right side"), gilt-framed.
  hangPicture((sections.hero[0] + sections.hero[1]) / 2, cornice + 2.75, back + 0.01, 7.0, 4.2, 0, "harbour", soft);

  // Red buttoned leather chairs round the games table: two along its far side, one at each end.
  const red = new THREE.MeshStandardMaterial({ color: 0x7a1c18, roughness: 0.38 });
  const redButtoned = new THREE.MeshStandardMaterial({
    map: texture(buttonPrint("#7a1c18")),
    roughness: 0.4,
    side: THREE.BackSide,
  });
  const iron = new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.5, metalness: 0.4 });
  const farSide = ROOM.TABLE_Z - ROOM.TABLE_DEPTH / 2;
  for (const [x, z, turn] of [
    [1.9, farSide - 1.3, 0],
    [-ROOM.TABLE_WIDTH / 2 - 2.3, ROOM.TABLE_Z, Math.PI / 2],
    [ROOM.TABLE_WIDTH / 2 + 2.3, ROOM.TABLE_Z + 4.6, -Math.PI / 2],
  ] as const) {
    const chair = tableChair(red, redButtoned, iron);
    chair.position.set(x, floor, z);
    chair.scale.set(1.1, 1.25, 1.1);
    chair.rotation.y = turn + (x > 0 ? -0.12 : 0.12);
    soft(chair);
    swapIn("table-chair", chair, { height: 7.6 }, settle);
    floorShadow(x, z, 3.4, 3.4, 0, 0.7);
  }

  // The left wall, a reading corner under the loft windows: a buttoned Chesterfield turned to the table, a side table
  // with a lamp, a tall plant and a floor lamp, and a painting over the chair.
  const tan = new THREE.MeshStandardMaterial({ color: 0x5a3018, roughness: 0.42 });
  const tanButtoned = new THREE.MeshStandardMaterial({ map: texture(buttonPrint("#5a3018")), roughness: 0.45 });
  const chesterfield = new THREE.Group();
  box(3.2, 1.3, 2.8, tan, [0, 1.0, 0], chesterfield);
  box(2.4, 0.5, 2.3, tan, [0, 1.85, 0.15], chesterfield);
  const backrest = new THREE.Mesh(new THREE.BoxGeometry(3.2, 2.1, 0.6), [tan, tan, tan, tan, tanButtoned, tan]);
  backrest.position.set(0, 2.6, -1.1);
  chesterfield.add(backrest);
  for (const sx of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.4, 2.8), [tan, tan, tan, tan, tanButtoned, tan]);
    arm.position.set(sx * 1.4, 2.1, 0);
    const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 2.85, 16), tan);
    roll.rotation.x = Math.PI / 2;
    roll.position.set(sx * 1.45, 2.8, 0);
    chesterfield.add(arm, roll);
    for (const sz of [-1, 1]) box(0.2, 0.35, 0.2, dark, [sx * 1.4, 0.17, sz * 1.2], chesterfield);
  }
  chesterfield.position.set(-half + 2.6, floor, -1.2);
  chesterfield.rotation.y = Math.PI / 2 + 0.25;
  soft(chesterfield);
  swapIn("chesterfield", chesterfield, { height: 4.4 }, settle);
  hangPicture(-half + 0.01, 4.4, -1.2, 5.6, 3.8, Math.PI / 2, "study", soft);
  const sideTable = new THREE.Group();
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 0.12, 28), walnut);
  tableTop.position.y = 3.0;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 2.9, 12), dark);
  stem.position.y = 1.5;
  const tableFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.7, 0.12, 24), dark);
  tableFoot.position.y = 0.06;
  sideTable.add(tableTop, stem, tableFoot);
  sideTable.position.set(-half + 1.4, floor, -4.4);
  soft(sideTable);
  const plantStandIn = new THREE.Group();
  plantStandIn.position.set(-half + 1.5, floor, 3.4);
  soft(plantStandIn);
  swapIn("floor-plant", plantStandIn, { height: 6.5 }, settle);
  const cornerPlant = new THREE.Group();
  cornerPlant.position.set(-half + 1.8, floor, -7.0);
  soft(cornerPlant);
  swapIn("floor-plant", cornerPlant, { height: 7.2, turn: 1.3 }, settle);

  // A brass floor lamp by the left wall, past the second bookcase.
  const shadeGlow = new THREE.MeshStandardMaterial({
    color: 0xe8d2a8,
    emissive: 0xffb466,
    emissiveIntensity: 1.1,
    roughness: 0.8,
    side: THREE.DoubleSide,
  });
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
  floorLamp.position.set(-half + 1.3, floor, 1.6);
  soft(floorLamp);
  swapIn("floor-lamp", floorLamp, { height: 10.4 }, settle);

  const lampGlow = halo(5, 0xffb060, 0.3);
  lampGlow.position.set(-half + 1.3, floor + 9.6, 1.6);
  soft(lampGlow);
  // It lights the reading corner, warm.
  const reading = new THREE.PointLight(0xffd0a0, 180, 20, 2);
  reading.position.set(-half + 1.6, floor + 9.2, 1.6);
  scene.add(reading);

  // Soft pools of shade on the floor under everything that stands on it.
  floorShadow(0, ROOM.TABLE_Z, ROOM.TABLE_WIDTH + 3, ROOM.TABLE_DEPTH + 3, 0, 0.92);
  floorShadow(0, ROOM.TABLE_Z, ROOM.TABLE_WIDTH - 2, ROOM.TABLE_DEPTH - 2, 0, 0.7);
  floorShadow(0, back + 1.2, half * 2, 3.4, 0, 0.6);
  floorShadow(half - 1.15, -3.8, 3, 5.8, 0, 0.5);
  floorShadow(-half + 2.6, -1.2, 4.8, 4.4, 0.25, 0.65);
  floorShadow(-half + 1.4, -4.4, 2.2, 2.2);
  floorShadow(-half + 1.5, 3.4, 2.8, 2.8);
  floorShadow(-half + 1.8, -7.0, 2.8, 2.8);
  floorShadow(-half + 1.3, 1.6, 1.8, 1.8);
}

let hangingLamp: THREE.Object3D | null = null;
/**
 * Shows or hides the lamp over the table. At the hero shelf behind the table the camera stands up level with the lamp,
 * on the doorway's side of it, so its shade and cord would hang across the shelf; there it is put out of the way
 * (`index.ts`). From everywhere else it is out of the picture, or in it where it belongs.
 */
export function showLamp(on: boolean) {
  if (hangingLamp) hangingLamp.visible = on;
  if (sunbeam) sunbeam.visible = on;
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

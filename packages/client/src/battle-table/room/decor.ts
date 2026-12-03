/**
 * The room's fitted shelving and what stands on it (Adam, 2026-12-02: "built into shelving ... fill bits on the shelf
 * with plants, ornaments, or other board game boxes as long as the look and feel is consistent"): a bookcase bay built
 * in to a wall, and the books, board game boxes of our own, plants and ornaments that fill its shelves. One look for all
 * of it: the room's dark walnut, warm strip lights under each shelf, muted cloth-bound books, matte game boxes.
 *
 * Built in a bay's own frame: x along the wall (0 its middle), y up from the floor, z out from the wall (0 at the wall).
 * The books in a bay are two instanced meshes, so a full bookcase costs a handful of draws, not hundreds.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { canvas, texture } from "./canvas.js";
import { cabinetWood } from "./wood.js";

/** The fittings' materials, shared by every bay. */
const walnut = cabinetWood(0.85);
const back = cabinetWood(0.45);
const strip = new THREE.MeshStandardMaterial({ color: 0xffd9a0, emissive: 0xffc27a, emissiveIntensity: 2 });
const brass = new THREE.MeshStandardMaterial({ color: 0xc9a45c, roughness: 0.3, metalness: 0.85 });

let insideShadeMaterial: THREE.MeshBasicMaterial | null = null;
/** A soft dark falling off from the top edge: the shade inside a bookcase's opening. */
function insideShade(): THREE.MeshBasicMaterial {
  if (!insideShadeMaterial) {
    const [cv, g] = canvas(4, 128);
    const fall = g.createLinearGradient(0, 0, 0, 128);
    fall.addColorStop(0, "rgba(0,0,0,0.8)");
    fall.addColorStop(0.5, "rgba(0,0,0,0.45)");
    fall.addColorStop(1, "rgba(0,0,0,0.2)");
    g.fillStyle = fall;
    g.fillRect(0, 0, 4, 128);
    insideShadeMaterial = new THREE.MeshBasicMaterial({ map: texture(cv), transparent: true, depthWrite: false });
  }
  return insideShadeMaterial;
}

/** One shelf's opening, in the bay's frame: from `x0` to `x1`, its floor at `y`, `h` tall, `d` deep. */
export interface Opening {
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
  readonly h: number;
  readonly d: number;
}

export interface Bay {
  readonly group: THREE.Group;
  readonly openings: Opening[];
}

/**
 * A bookcase bay built in to the wall: walnut sides, a plinth and a cornice, a dark back, and a shelf at each of
 * `floors` (heights from the floor, lowest first) with a warm strip light under its front edge.
 */
export function bay(width: number, height: number, depth: number, floors: readonly number[], cupboard = 0): Bay {
  const group = new THREE.Group();
  const add = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const side = 0.22;
  const board = 0.14;
  add(width, height, 0.06, back, 0, height / 2, 0.03);
  for (const s of [-1, 1]) add(side, height, depth, walnut, s * (width / 2 - side / 2), height / 2, depth / 2);
  add(width, 0.6, depth - 0.05, walnut, 0, 0.3, depth / 2);
  // A cupboard under the shelves, up to `cupboard` (none when it is no higher than the plinth): two doors with brass
  // knobs.
  if (cupboard > 0.8) {
    const doorH = cupboard - 0.6 - 0.18;
    add(width - 2 * side, doorH + 0.1, depth - 0.12, back, 0, 0.6 + (doorH + 0.1) / 2, depth / 2);
    for (const s of [-1, 1]) {
      const doorW = (width - 2 * side - 0.12) / 2;
      add(doorW, doorH, 0.06, walnut, s * (doorW / 2 + 0.03), 0.6 + doorH / 2 + 0.04, depth - 0.03);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), brass);
      knob.position.set(s * 0.28, 0.6 + doorH * 0.75, depth + 0.04);
      group.add(knob);
    }
  }
  add(width + 0.3, 0.32, depth + 0.15, walnut, 0, height - 0.16, depth / 2 + 0.07);
  const openings: Opening[] = [];
  const tops = [...floors.slice(1), height - 0.32];
  floors.forEach((y, i) => {
    add(width - 2 * side, board, depth - 0.06, walnut, 0, y - board / 2, depth / 2);
    const ceiling = tops[i]! - (i < floors.length - 1 ? board : 0);
    const light = add(width - 2 * side - 0.3, 0.035, 0.06, strip, 0, ceiling - 0.03, depth - 0.25);
    light.castShadow = false;
    openings.push({ x0: -width / 2 + side, x1: width / 2 - side, y, h: ceiling - y, d: depth - 0.1 });
    // Shade inside the opening: darkest under the shelf above and at the back, as the light falls off into it.
    const shade = new THREE.Mesh(new THREE.PlaneGeometry(width - 2 * side, ceiling - y), insideShade());
    shade.position.set(0, (y + ceiling) / 2, 0.08);
    shade.renderOrder = 1;
    group.add(shade);
    const under = new THREE.Mesh(new THREE.PlaneGeometry(width - 2 * side, depth - 0.1), insideShade());
    under.rotation.x = Math.PI / 2;
    under.position.set(0, ceiling - 0.01, depth / 2);
    under.renderOrder = 1;
    group.add(under);
  });
  return { group, openings };
}

// ── What stands on the shelves ─────────────────────────────────────────────────────────────────────────────────────

/**
 * The rows of books: photographs of real-looking spines (painted for the room with Meshy's image model,
 * `public/room-models/spines<n>.jpg`), each row one block with the picture on its front and a dark body behind. All the rows of one picture in a bay are one mesh.
 */
const SPINES = 3;
const spinePictures: THREE.MeshStandardMaterial[] = [];
const spineLoader = new THREE.TextureLoader();
function spinePicture(look: number): THREE.MeshStandardMaterial {
  let m = spinePictures[look];
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: 0x3a2618, roughness: 0.75 });
    spinePictures[look] = m;
    const material = m;
    spineLoader.load(`/room-models/spines${look + 1}.jpg`, (map) => {
      map.colorSpace = THREE.SRGBColorSpace;
      map.wrapS = THREE.RepeatWrapping;
      map.anisotropy = 4;
      material.map = map;
      material.color.set(0xffffff);
      material.needsUpdate = true;
    });
  }
  return m;
}
const rowBody = new THREE.MeshStandardMaterial({ color: 0x1c130d, roughness: 0.9 });

/** The rows' blocks, merged: one mesh per picture for their fronts, and one for their bodies. */
function bookRuns(
  runs: readonly { x: number; y: number; w: number; h: number; d: number; look: number; from: number }[],
) {
  const fronts: THREE.BufferGeometry[][] = Array.from({ length: SPINES }, () => []);
  const bodies: THREE.BufferGeometry[] = [];
  for (const r of runs) {
    // The picture is 16 by 9: a row as tall as the opening shows as much of it across as keeps the books' shape.
    const across = r.w / (r.h * (16 / 9));
    const front = new THREE.PlaneGeometry(r.w, r.h);
    const uv = front.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setX(i, r.from + uv.getX(i) * across);
    // A hair in front of the body, never level with its face: level, the two fought and the books flickered.
    front.translate(r.x + r.w / 2, r.y + r.h / 2, r.d + 0.14);
    fronts[r.look]!.push(front);
    const body = new THREE.BoxGeometry(r.w, r.h * 0.82, r.d);
    body.translate(r.x + r.w / 2, r.y + (r.h * 0.82) / 2, r.d / 2 + 0.1);
    bodies.push(body);
  }
  const meshes: THREE.Mesh[] = [new THREE.Mesh(mergeGeometries(bodies), rowBody)];
  fronts.forEach((list, look) => {
    if (list.length) meshes.push(new THREE.Mesh(mergeGeometries(list), spinePicture(look)));
  });
  return meshes;
}

/** Our own board games' lids: a picture of colour fields and shapes, and a name. Names are made up. */
const GAMES = [
  { name: "HARBOUR LIGHTS", colours: ["#1f3a5f", "#e0b44c", "#e9dcc0"] },
  { name: "STAR ROUTE", colours: ["#2d1f4a", "#d9643a", "#f0e0c0"] },
  { name: "THE OLD MILL", colours: ["#3b5a2c", "#c9a25a", "#efe6cf"] },
  { name: "CASTLE KEEP", colours: ["#6e2a22", "#e3c070", "#f2e6d0"] },
  { name: "TIDE & TIMBER", colours: ["#245a5a", "#f0c35a", "#eae2cf"] },
  { name: "NIGHT MARKET", colours: ["#1b1b2e", "#e8505b", "#f5d98a"] },
] as const;

const lidCache = new Map<number, THREE.Material[]>();
/** A game box's six faces: the lid picture on top and on the front when it stands, the name along its sides. */
function gameMaterials(which: number): THREE.Material[] {
  const hit = lidCache.get(which);
  if (hit) return hit;
  const game = GAMES[which % GAMES.length]!;
  const [deep, bright, paper] = game.colours;
  const [lid, g] = canvas(256, 256);
  g.fillStyle = deep;
  g.fillRect(0, 0, 256, 256);
  let seed = 17 + which * 31;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = bright;
  g.beginPath();
  g.arc(60 + rand() * 140, 90 + rand() * 40, 40 + rand() * 30, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = paper;
  g.globalAlpha = 0.85;
  for (let i = 0; i < 4; i++) g.fillRect(rand() * 200, 120 + rand() * 60, 30 + rand() * 60, 10 + rand() * 40);
  g.globalAlpha = 1;
  g.fillStyle = "rgba(0,0,0,0.35)";
  g.fillRect(0, 196, 256, 60);
  g.fillStyle = paper;
  g.font = "800 26px 'Public Sans', sans-serif";
  g.textAlign = "center";
  g.fillText(game.name, 128, 236);
  g.strokeStyle = bright;
  g.lineWidth = 6;
  g.strokeRect(8, 8, 240, 240);
  const [edge, e] = canvas(256, 48);
  e.fillStyle = deep;
  e.fillRect(0, 0, 256, 48);
  e.fillStyle = bright;
  e.fillRect(0, 0, 256, 5);
  e.fillStyle = paper;
  e.font = "800 22px 'Public Sans', sans-serif";
  e.textAlign = "center";
  e.fillText(game.name, 128, 33);
  const top = new THREE.MeshStandardMaterial({ map: texture(lid), roughness: 0.6 });
  const side = new THREE.MeshStandardMaterial({ map: texture(edge), roughness: 0.6 });
  const plain = new THREE.MeshStandardMaterial({ color: deep, roughness: 0.6 });
  const mats = [side, side, top, plain, side, side];
  lidCache.set(which, mats);
  return mats;
}

/** A board game box lying flat (`w` across, `t` thick, `d` deep), its name along the front edge. */
function flatBox(which: number, w: number, t: number, d: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.BoxGeometry(w, t, d), gameMaterials(which));
}

/** A board game box standing on its edge, lid out, as people show off a favourite. */
function standingBox(which: number, w: number, h: number, t: number): THREE.Mesh {
  const mats = gameMaterials(which);
  // Turned so the lid faces out: its top face becomes the front.
  const box = new THREE.Mesh(new THREE.BoxGeometry(w, t, h), mats);
  box.rotation.x = Math.PI / 2;
  return box;
}

const leafMats = [0x3f6b34, 0x4f7f3c, 0x2f5a2c].map(
  (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }),
);
const potMats = [
  new THREE.MeshStandardMaterial({ color: 0xb4643c, roughness: 0.8 }),
  new THREE.MeshStandardMaterial({ color: 0xe6e0d4, roughness: 0.5 }),
  new THREE.MeshStandardMaterial({ color: 0x2b3a3a, roughness: 0.5 }),
];

/** A potted plant `h` tall: a pot and a spray of leaves, merged into one mesh each. */
function plant(h: number, seed: number): THREE.Group {
  let s = seed;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const g = new THREE.Group();
  const potH = h * 0.32;
  const r = h * 0.2;
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.78, potH, 18), potMats[seed % potMats.length]!);
  pot.position.y = potH / 2;
  g.add(pot);
  const leaves: THREE.BufferGeometry[] = [];
  const count = 9 + Math.floor(rand() * 5);
  for (let i = 0; i < count; i++) {
    const leaf = new THREE.SphereGeometry(1, 8, 6);
    const len = h * (0.32 + rand() * 0.28);
    leaf.scale(len * 0.22, len * 0.5, len * 0.06);
    leaf.translate(0, len * 0.5, 0);
    const turn = (i / count) * Math.PI * 2 + rand() * 0.4;
    const tilt = 0.25 + rand() * 0.75;
    leaf.applyMatrix4(new THREE.Matrix4().makeRotationX(tilt));
    leaf.applyMatrix4(new THREE.Matrix4().makeRotationY(turn));
    leaf.translate(0, potH * 0.9, 0);
    leaves.push(leaf);
  }
  const spray = new THREE.Mesh(mergeGeometries(leaves), leafMats[seed % leafMats.length]!);
  g.add(spray);
  return g;
}

/** A desk globe on a brass stand. */
function globe(h: number): THREE.Group {
  const g = new THREE.Group();
  const r = h * 0.34;
  const [cv, c] = canvas(128, 64);
  c.fillStyle = "#c9b98a";
  c.fillRect(0, 0, 128, 64);
  c.fillStyle = "#6f7f4f";
  let seed = 41;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 14; i++) {
    c.beginPath();
    c.ellipse(rand() * 128, 10 + rand() * 44, 6 + rand() * 12, 4 + rand() * 8, rand() * 3, 0, Math.PI * 2);
    c.fill();
  }
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(r, 24, 16),
    new THREE.MeshStandardMaterial({ map: texture(cv), roughness: 0.5 }),
  );
  ball.position.y = h - r;
  ball.rotation.z = 0.4;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.08, 0.025, 6, 32, Math.PI * 1.2), brass);
  ring.position.y = h - r;
  ring.rotation.set(0, Math.PI / 2, 0.4 - 0.6);
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.6, h * 0.08, 18), brass);
  foot.position.y = h * 0.04;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, h - 2 * r, 8), brass);
  stem.position.y = (h - 2 * r) / 2;
  g.add(ball, ring, foot, stem);
  return g;
}

/** A tall ceramic vase. */
function vase(h: number, seed: number): THREE.Mesh {
  const r = h * 0.22;
  const points = [
    [0, 0],
    [r * 0.7, 0],
    [r, h * 0.3],
    [r * 0.95, h * 0.55],
    [r * 0.45, h * 0.85],
    [r * 0.5, h],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const colours = [0x1f3a5f, 0xd8cdb4, 0x7a2e22];
  return new THREE.Mesh(
    new THREE.LatheGeometry(points, 24),
    new THREE.MeshStandardMaterial({ color: colours[seed % colours.length]!, roughness: 0.25, metalness: 0.05 }),
  );
}

/** A pair of brass candlesticks. */
function candlesticks(h: number): THREE.Group {
  const g = new THREE.Group();
  const wax = new THREE.MeshStandardMaterial({ color: 0xf1e8d6, roughness: 0.7 });
  [-0.22, 0.22].forEach((x, i) => {
    const tall = h * (i ? 0.82 : 1);
    const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.15, 0.06, 14), brass);
    foot.position.set(x, 0.03, 0);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.06, tall * 0.55, 10), brass);
    stem.position.set(x, tall * 0.3, 0);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, tall * 0.4, 10), wax);
    candle.position.set(x, tall * 0.78, 0);
    g.add(foot, stem, candle);
  });
  return g;
}

/** What may fill a stretch of shelf: books, or one of the others. */
type Piece = "books" | "flat-games" | "standing-game" | "plant" | "globe" | "vase" | "candles";

/**
 * Fills a bay's openings, left to right, shelf by shelf: mostly runs of books, with game boxes, plants and ornaments
 * among them. Every bay looks different (`seed`) but the same each time the room is built. `keep` leaves a stretch of
 * an opening empty for something placed by hand (the radio), as [opening index, x0, x1].
 */
export function fillBay(target: Bay, seed: number, keep: readonly [number, number, number][] = []) {
  let s = seed;
  const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const runs: { x: number; y: number; w: number; h: number; d: number; look: number; from: number }[] = [];
  const group = target.group;
  const pick = (): Piece => {
    const r = rand();
    if (r < 0.52) return "books";
    if (r < 0.66) return "flat-games";
    if (r < 0.74) return "standing-game";
    if (r < 0.84) return "plant";
    if (r < 0.89) return "globe";
    if (r < 0.95) return "vase";
    return "candles";
  };
  target.openings.forEach((o, index) => {
    let x = o.x0 + 0.08;
    let last: Piece | null = null;
    while (x < o.x1 - 0.3) {
      const kept = keep.find(([i, a, b]) => i === index && x >= a - 0.01 && x < b);
      if (kept) {
        x = kept[2];
        continue;
      }
      const stop = Math.min(o.x1 - 0.06, ...keep.filter(([i, a]) => i === index && a > x).map(([, a]) => a));
      let piece = pick();
      if (piece !== "books" && piece === last) piece = "books";
      last = piece;
      const room = stop - x;
      const zMid = o.d * 0.5 + 0.05;
      if (piece === "books") {
        const w = Math.min(room, 1.4 + rand() * 2.6);
        if (w < 0.5) {
          x = stop;
          continue;
        }
        runs.push({
          x,
          y: o.y,
          w,
          h: o.h - 0.1,
          d: Math.min(o.d - 0.12, 1.15),
          look: Math.floor(rand() * SPINES),
          from: rand(),
        });
        x += w + 0.1;
        continue;
      }
      if (piece === "flat-games") {
        const w = Math.min(room, 1.6 + rand() * 0.6);
        if (w < 1.3) continue;
        let y = o.y;
        const n = 1 + Math.floor(rand() * 3);
        for (let i = 0; i < n; i++) {
          const t = 0.28 + rand() * 0.22;
          if (y + t > o.y + o.h - 0.1) break;
          const box = flatBox(Math.floor(rand() * GAMES.length), w - rand() * 0.2, t, Math.min(o.d - 0.12, w * 0.9));
          box.position.set(x + w / 2, y + t / 2, zMid);
          box.rotation.y = (rand() - 0.5) * 0.06;
          group.add(box);
          y += t;
        }
        x += w + 0.12;
        continue;
      }
      if (piece === "standing-game") {
        const h = Math.min(o.h - 0.12, 1.5);
        const w = h;
        if (room < w + 0.1) continue;
        const box = standingBox(Math.floor(rand() * GAMES.length), w, h, 0.32);
        box.position.set(x + w / 2, o.y + h / 2, o.d - 0.5);
        group.add(box);
        x += w + 0.14;
        continue;
      }
      const h = Math.min(o.h - 0.1, 1.1 + rand() * 0.5);
      const w = piece === "candles" ? 0.7 : h * 0.6;
      if (room < w + 0.1) continue;
      const thing =
        piece === "plant"
          ? plant(h, Math.floor(rand() * 1000))
          : piece === "globe"
            ? globe(h)
            : piece === "vase"
              ? vase(h, Math.floor(rand() * 9))
              : candlesticks(h * 0.8);
      thing.position.set(x + w / 2, o.y, zMid);
      group.add(thing);
      x += w + 0.18;
    }
  });
  if (runs.length) group.add(...bookRuns(runs));
}

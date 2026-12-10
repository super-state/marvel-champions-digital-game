/**
 * Where every card, pile and the camera go for the current state (`layout`).
 */
import { isStoredEvent } from "../hand-flow.js";
import * as THREE from "three";
import { fitBoard, fitToBox, type BoardFit, type TableBox } from "../board-fit.js";
import { revealAside } from "../dock-spot.js";
import { moveInHand } from "../hand-order.js";
import {
  boostCardWidth,
  HEIGHT,
  isTuckedUpgrade,
  QUESTION_ROOM,
  STAGGER,
  SUNK_SHOWS,
  TAB,
  type TableCard,
  UPRIGHT_AMONG_SCHEMES,
  WAITING_X,
  waitingCardWidth,
} from "./parts.js";
import type { BattleTable } from "../table.js";

/**
 * Scale and slide the table's cards so they fill the room between the top of the screen and the hand: a busy board
 * shrinks instead of scrolling, a quiet one grows. Only lasting cards decide the fit (`rests`), and the room is
 * measured from a hand of any size and a turn bar of one line, so hovering, picking, a dealt card or a long question
 * never rescale the table. The mat is sized around the fitted cards and reaches under the hand.
 */
export function fitTable(
  this: BattleTable,
  onBoard: ReadonlySet<string>,
  rests: readonly TableBox[],
  slots: readonly (readonly [THREE.Object3D, { position: THREE.Vector3; scale: number }])[],
): void {
  const w = this._width,
    h = this._height;
  if (!rests.length) return;
  const box: TableBox = {
    x0: Math.min(...rests.map((r) => r.x0)),
    x1: Math.max(...rests.map((r) => r.x1)),
    z0: Math.min(...rests.map((r) => r.z0)),
    z1: Math.max(...rests.map((r) => r.z1)),
  };
  // The villain always stays in the middle of the screen (Adam, 2026-11-22): the box is widened to the same reach
  // on both sides of the centre line it stands on, so a long row of schemes on one side never slides it over.
  const middle = this._point(w * 0.5, h * 0.237, 0).x;
  const reach = Math.max(middle - box.x0, box.x1 - middle);
  box.x0 = middle - reach;
  box.x1 = middle + reach;
  const handCard = Math.min(h * 0.215, (h * (w < 740 ? 0.4 : 0.36) - 50) / 1.5, w * 0.245);
  // A phone's turn bar spans the screen and wraps its buttons under the question, so it stands taller.
  const bar = w < 740 ? 92 : 50;
  const room = {
    left: 6,
    right: w - 6,
    top: 6,
    // A sunk hand shows the top of its cards (`SUNK_SHOWS`); the table comes down to just above them. Paying or
    // picking from it raises the hand whole; a question in the turn bar sits just above the hand, and the table
    // eases up to make room for it.
    bottom: !this._hand.sunk
      ? h - bar - handCard * 1.48 - 26
      : this._state?.paymentSources || this._state?.handPick || this._state?.handUp
        ? h - 12 - handCard * 1.64 - QUESTION_ROOM
        : this._question
          ? h - handCard * (SUNK_SHOWS + 0.24) - QUESTION_ROOM
          : h - handCard * SUNK_SHOWS - 20,
  };
  // The table fills the room above the hand: a quiet board grows up into empty space at the top (up to a quarter
  // bigger), a busy one (a tall stack of side schemes) shrinks until it fits. The hero's row keeps its edge where
  // the layout put it, over the top of the hand, and the villain stays in the middle.
  const corners = [box.x0, box.x1].flatMap((x) => [box.z0, box.z1].map((z) => this._project(x, 0.06, z)));
  const lowest = Math.max(...corners.map((p) => p.y));
  const fitFrom = (top: number): BoardFit =>
    fitBoard(
      box,
      this._project,
      { ...room, top, bottom: Math.max(room.bottom, lowest) },
      // A quiet board (the first turn: Rhino, the main scheme, the hero) zooms in further, so its cards are bigger
      // rather than sitting in a sea of empty mat (Adam, 2026-11-23: "we should get some benefit from it").
      { maxScale: 1.6 },
      // Each card kept on screen, not the corners of the box round them all (see `fitBoard`).
      rests,
    );
  // The mat's margin past the cards, in table units, and how wide it shows on screen beside the piles halfway down
  // the table. The far edge is seen at a slant, so the same margin there would look half as wide.
  const matMargin = (at: BoardFit) =>
    (fitToBox(at, { x: 0.32, y: 0, z: 0 }).x - fitToBox(at, { x: 0, y: 0, z: 0 }).x) * 0.8;
  const sidePad = (at: BoardFit) => {
    const right = fitToBox(at, { x: box.x1, y: 0, z: (box.z0 + box.z1) / 2 });
    return this._project(right.x + matMargin(at), 0, right.z).x - this._project(right.x, 0, right.z).x;
  };
  // The mat shows as much of itself above the top cards (Rhino) as beside the piles at its sides (Adam, 2026-11-24:
  // "a little bit of padding around the top of Rhino"): the cards come down, a touch smaller if need be, so that
  // margin still fits under the turn bar.
  let fit: BoardFit = fitFrom(46);
  if (14 + sidePad(fit) > 46) fit = fitFrom(14 + sidePad(fit));
  const place = (p: THREE.Vector3) => {
    const q = fitToBox(fit, p);
    return p.set(q.x, q.y, q.z);
  };
  for (const id of onBoard) {
    const target = this._pieces.get(id)?.target;
    if (!target) continue;
    place(target.position);
    target.scale *= fit.scale;
  }
  for (const [slot, goal] of slots) {
    place(goal.position);
    goal.scale *= fit.scale;
    // A pile's first place is taken at once; after that it eases with the cards.
    if (!this._slotGoals.has(slot)) {
      slot.position.copy(goal.position);
      slot.scale.setScalar(goal.scale);
    }
    this._slotGoals.set(slot, goal);
  }
  if (this._hoverRest) {
    const center = place(this._hoverRest.center.clone());
    const at = this._project(center.x, center.y, center.z);
    const edge = this._project(center.x + this._hoverRest.scale * fit.scale, center.y, center.z);
    this._hoverFootprint = { x: at.x, y: at.y, width: edge.x - at.x };
  }
  // The mat reaches a margin past the cards and piles on every side, the image never stretched (its pattern is laid
  // at a fixed size), so a quiet board shows no bare mat beyond what it needs (Adam, 2026-11-23).
  const far = fitToBox(fit, { x: box.x0, y: 0, z: box.z0 });
  const near = fitToBox(fit, { x: box.x1, y: 0, z: box.z1 });
  const margin = matMargin(fit);
  const screenNear = this._point(w * 0.985, h * 0.98, 0);
  const halfWidth = Math.max(-(far.x - margin), near.x + margin);
  // The mat's far edge follows the cards, no bare strip of mat above the villain's row, but stands as far above
  // them on screen as its sides stand out from the piles.
  const edgeY = this._project(0, 0, far.z).y - sidePad(fit);
  let lo = far.z - margin * 8,
    hi = far.z - margin;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if (this._project(0, 0, mid).y < edgeY) lo = mid;
    else hi = mid;
  }
  const top = lo;
  const front = Math.max(screenNear.z, near.z + margin);
  this._matGoal = { x: 0, z: (top + front) / 2, width: halfWidth * 2, depth: front - top };
  this._reshapeMat?.((halfWidth * 2) / Math.max(1e-6, front - top));
}

export function layout(this: BattleTable): void {
  const state = this._state;
  if (!state) return;
  const w = this._width,
    h = this._height;
  const boardWidth = Math.min(w * 0.2, h * 0.22);
  const flat = -Math.PI / 2;
  // Piles sit out at the mat's edges, leaving the middle to the cards in play. On a very wide screen they stop short
  // of the edges, so the table keeps together rather than spreading out with the room (Adam, 2026-11-22).
  // A quiet table brings them in, to just past its widest row (worked out below, then laid out again), so the
  // fit can zoom in on fewer cards instead of keeping room for the piles at the screen's edges (Adam, 2026-11-23:
  // "it doesn't even need to be that wide ... we should get some benefit").
  if (!this._fittingPiles) this._pileSpread = null;
  const pileSpread = this._pileSpread ?? Math.min(w * 0.385, h * 0.75);
  const pileX = w * 0.5 + pileSpread;
  // The hero's row and the player's piles step down into the room above the hand when a third row of schemes would
  // come down onto the player's deck (worked out with the schemes, below; Adam, 2026-12-01: "you could have just moved
  // the whole hero row down a bit ... there's definitely a gap between the card hand and the hero row").
  const heroDrop = this._heroDrop;
  const pileY = h * 0.505 + heroDrop;
  // Stepped down, the piles stay on the same line along the table as when they stand in their usual place, so the
  // player's deck keeps in line with the schemes' left edges and the discard pile with the encounter piles above it
  // (Adam, 2026-12-01: "the edges ... should be the same ... like how we have it when we start out"). On screen the
  // table widens towards the camera, so the same screen x lower down would bring them in from that line.
  const pileXAt = (y: number) => {
    if (!heroDrop) return pileX;
    const usual = this._point(pileX, h * 0.505, 0.025);
    return this._project(usual.x, 0.025, this._point(pileX, y, 0.025).z).x;
  };
  const pileXd = pileXAt(pileY);
  const base = this._point(pileXd, pileY, 0.025);
  // The encounter deck and its discard pile are full size, like the player's. Until anything has been discarded the
  // deck stands level with the villain's row, in line with the minions; once there is a discard pile the deck steps
  // down the right towards the player's discard pile and the discard pile stands above it (Adam, 2026-11-24: "I'd
  // expect the encounter deck to be in line with the minions and the same size"). They shrink only when that gives
  // the minions a row they would not otherwise have (worked out with the minions' row, below), and keep their place
  // down the right rather than going up to the top corner.
  const discarded = state.encounterDiscard.length > 0;
  // Where a point on the table shows on screen, before the table is fitted to it (the layout's own coordinates).
  const screenAt = (x: number, elevation: number, z: number) =>
    (1 - this._scratch.set(x, elevation, z).project(this._camera).y) * this._canvasHeight * 0.5 - this._extension;
  // The player's piles are always full size. The discard pile stands taller than its well, a little more with
  // every card, so its top card reaches up the screen towards the encounter deck above it. Room is kept for it eight
  // cards at a time, so the table moves at most once every eight discards rather than a little with each one.
  const playerPileWidth = Math.min(w * 0.125, h * 0.125);
  const playerPileScale = this._point(pileXd + playerPileWidth, pileY, 0.025).x - base.x;
  const discardRoomFor = Math.ceil(state.discard.length / 8) * 8;
  const discardTop = screenAt(
    base.x,
    0.025 + playerPileScale * (0.06 + Math.max(0, discardRoomFor - 1) * 0.023),
    base.z - (playerPileScale * HEIGHT) / 2,
  );
  // Extra room under each encounter pile for its count, found short once the table was fitted (below).
  if (!this._roomingPiles) this._pileRoom = { deck: 0, discard: 0 };
  const pileRoom = this._pileRoom;
  const pilesOf = (full: boolean, out = false) => {
    const width = full ? playerPileWidth : Math.min(w * 0.088, h * 0.088);
    // One pile's height on screen (a card lying on the mat, seen from the camera's angle) plus its label and a gap.
    const label = h * 0.045;
    const step = width * 1.11 + label;
    // The encounter deck's count stands under it, clear of the top of the player's discard pile however tall that
    // grows. Shrunk, the piles once came down so far that the count lay on the player's discard pile (found playing
    // Ultron, 2026-11-24).
    const deckY = Math.min(pileY - step, discardTop - label - pileRoom.deck - width * 0.555);
    return { width, deckY: discarded ? deckY : h * 0.242, discardY: deckY - step - pileRoom.discard, out };
  };
  let piles = pilesOf(true);
  const encounterPile = (y: number, width = piles.width, out = piles.out) => {
    const position = this._point(pileX, y, 0.025);
    const scale = this._point(pileX + width, y, 0.025).x - position.x;
    // The piles stand in line with the player's discard pile on the table. When the minions' row needs more room
    // they line up with it on screen instead: further back the table narrows on screen, so that stands them out in
    // the far corner of the mat, which widens with them (Adam, 2026-11-26: "space where the mat could go left and
    // right"), and only then: a table with room to spare keeps its usual size ("it should shrink to normal when not
    // at that capacity"). The table is fitted card by card, so standing out there never shrinks it.
    if (!out) position.x = base.x;
    return { position, scale };
  };
  const encounterWidth = piles.width;
  let encounterGoal = encounterPile(piles.deckY);
  this._hoverFootprint = null;
  this._hoverRest = null;
  this._tucked.clear();
  // The cards lying on the table (fitted to the screen at the end) and where the lasting ones rest.
  const onBoard = new Set<string>();
  const rests: TableBox[] = [];
  const rest = (center: THREE.Vector3, scale: number, wide: boolean) => {
    const halfX = (wide ? HEIGHT : 1) * scale * 0.5;
    const halfZ = (wide ? 1 : HEIGHT) * scale * 0.5;
    // A little room under each card for its hit points, threat or count.
    rests.push({
      x0: center.x - halfX,
      x1: center.x + halfX,
      z0: center.z - halfZ,
      z1: center.z + halfZ + scale * 0.3,
    });
  };
  // Several villains in play at once (The Wrecking Crew's four) stand in the villain's place as a block of two by two,
  // in the scenario's order, each the size of any other enemy card (Adam, 2026-12-04: "regular sized and ... in 2 by
  // 2 formation"). They never change places: the active one is marked where he stands.
  // A defeated villain leaves his place empty (`null`), so the others stay where they were.
  const groupIds = new Set((state.villainGroup ?? []).filter((id): id is string => id !== null));
  const groupSlots: (TableCard | null)[] = (state.villainGroup ?? []).map((id) =>
    id === null ? null : id === state.villain.id ? state.villain : (state.enemyCards.find((c) => c.id === id) ?? null),
  );
  const villainGroup = groupSlots.filter((card): card is TableCard => card !== null);
  const enemies = state.enemyCards.filter((c) => !c.attachedTo && !groupIds.has(c.id));
  const enemyPoses = new Map<string, { x: number; y: number; width: number }>();
  const poseEnemy = (host: TableCard, x: number, y: number, width: number) => {
    enemyPoses.set(host.id, { x, y, width });
    const attachments = state.enemyCards.filter((c) => c.attachedTo === host.id);
    attachments.forEach((card, i) => {
      this._tucked.set(card.id, { host: host.id, depth: attachments.length - i });
      const depth = attachments.length - i;
      this._pose(card.id, x - width * TAB * depth, y - width * STAGGER * depth, width, 0.045 + i * 0.035, flat);
      onBoard.add(card.id);
      const target = this._pieces.get(card.id)?.target;
      if (target) rest(target.position, target.scale, false);
    });
    const resting = this._tablePose(host.id, x, y, width, 0.05 + attachments.length * 0.035, flat);
    onBoard.add(host.id);
    rest(resting.center, resting.scale, host.landscape);
  };
  const villainTabs = state.enemyCards.filter((c) => c.attachedTo === state.villain.id).length;
  this._villainShadow.visible = villainTabs > 0 && !villainGroup.length;
  // Under the whole stack, not just the host: drawn above the cards tucked beneath, it darkened their bottom edges
  // as if they sank into the mat (Adam, 2026-11-22).
  this._villainShadow.position.z = -0.006 * villainTabs - 0.004;
  const enemyCardWidth = Math.min(w * 0.117, h * 0.145);
  // One gap between neighbours in the villain's row, schemes and minions alike, upright or sideways (Adam,
  // 2026-11-23: "every card, when placed on a row, has the same gap regardless of what it is").
  const rowGap = enemyCardWidth * 0.25;
  const groupWidth = enemyCardWidth;
  const groupTabsOf = (card: TableCard) => state.enemyCards.filter((c) => c.attachedTo === card.id).length;
  // Two columns: each as wide as its widest card with the tabs (attachments) sticking out on its left.
  const groupColumns = groupSlots.length > 1 ? 2 : 1;
  const columnAcross = (column: number) =>
    Math.max(
      0,
      ...groupSlots
        .filter((_, i) => i % groupColumns === column)
        .map((card) => groupWidth * (1 + TAB * (card ? groupTabsOf(card) : 0))),
    );
  const groupSpan = columnAcross(0) + (groupColumns > 1 ? rowGap + columnAcross(1) : 0);
  const groupLeft = w * 0.5 - groupSpan / 2;
  const villainWidth = villainGroup.length ? groupWidth : Math.min(boardWidth, (w * 0.3) / (1 + 2 * TAB * villainTabs));
  if (villainGroup.length) {
    // A block of two rows centred on the villain's place, laid out on the table so the back row stands in line with
    // the front one (as a block of schemes does): a card's depth apart, with room under each for its health.
    const middle = this._point(w * 0.5, h * 0.237, 0.05);
    const across = this._point(w * 0.5 + groupWidth, h * 0.237, 0.05).x - middle.x;
    const step = across * (HEIGHT + 0.42);
    const rows = Math.ceil(groupSlots.length / groupColumns);
    const perPixel = across / groupWidth;
    groupSlots.forEach((card, i) => {
      if (!card) return;
      const column = i % groupColumns;
      const row = Math.floor(i / groupColumns);
      const slotLeft = groupLeft + (column ? columnAcross(0) + rowGap : 0);
      const slotRight = slotLeft + (column ? columnAcross(1) : columnAcross(0));
      const centerX = middle.x + (slotRight - groupWidth / 2 - w * 0.5) * perPixel;
      const z = middle.z + ((rows - 1) * step) / 2 - row * step;
      const at = this._scratch.set(centerX, 0.05, z).project(this._camera);
      const x = (at.x + 1) * w * 0.5;
      const y = (1 - at.y) * this._canvasHeight * 0.5 - this._extension;
      const right = (this._scratch.set(centerX + across, 0.05, z).project(this._camera).x + 1) * w * 0.5;
      poseEnemy(card, x, y, right - x);
    });
  } else poseEnemy(state.villain, w * 0.5, h * 0.237, villainWidth);
  const isScheme = (card: TableCard) => card.type === "main_scheme" || card.type === "side_scheme";
  // An environment (Ultron Drones) is no minion: it stands with the schemes on the villain's other side, after
  // them, with anything attached to it tucked under it (Upgraded Drones), so the block beside the villain is the
  // minions' alone. In among six Drones it stood too small to read, its attachment out of sight under it (found
  // playing Ultron, 2026-11-24).
  const isScenarioCard = (card: TableCard) => card.type === "environment";
  const schemes = [...enemies.filter(isScheme), ...enemies.filter(isScenarioCard)];
  const otherEnemies = enemies.filter((card) => !isScheme(card) && !isScenarioCard(card));
  const enemyRow = h * 0.242;
  // The schemes stand a set gap left of the villain (and any cards under it), however wide the screen.
  const villainLeft = villainGroup.length ? groupLeft : w * 0.5 - villainWidth * (0.5 + TAB * villainTabs);
  // Beside a group of villains the schemes go as far left as the group needs: the floor would stand them under it.
  const schemeX = Math.max(villainGroup.length ? 0 : w * 0.255, villainLeft - rowGap - (enemyCardWidth * HEIGHT) / 2);
  const schemeElevation = 0.05;
  const schemeOrigin = this._point(schemeX, enemyRow, schemeElevation);
  const schemeScale = this._point(schemeX + enemyCardWidth, enemyRow, schemeElevation).x - schemeOrigin.x;
  // Rows of schemes a little more than a card's depth apart: room below each for its threat label and a small gap,
  // no more (Adam, 2026-11-23: "the schemes could be a little closer together").
  const schemeStep = schemeScale * 1.42;
  // The main scheme stands nearest the villain; the side schemes fill leftwards across the free mat first, a card's
  // width and a gap apart, and only stack upwards once a row has no more room (Adam, 2026-11-22: use the space).
  const schemeColumn = schemeScale * (HEIGHT + 0.3);
  // No further left than the table reaches on the right (the encounter deck), so the villain stays in the middle
  // without the whole table shrinking; and in a block of two rows rather than one long line (Adam, 2026-11-22).
  const leftEdge = Math.max(w * 0.035, w * 0.5 - pileSpread - encounterWidth * 0.75);
  const leftmost = this._point(leftEdge, enemyRow, schemeElevation).x + (schemeScale * HEIGHT) / 2;
  const roomFor = Math.max(1, Math.floor((schemeOrigin.x - leftmost) / schemeColumn) + 1);
  // Three or more always make a block of two columns, even where that reaches past the left edge above: the table
  // widens a little to fit them, rather than standing them in one tall column (Adam, 2026-11-23: "extend the map a
  // little bit ... and create two rows").
  const schemeColumns = Math.min(
    Math.max(roomFor, schemes.length >= 3 ? 2 : 1),
    Math.max(1, Math.ceil(schemes.length / 2)),
  );
  // Two or more rows stand as a block centred on the villain's middle, the gap between them level with it, rather
  // than one row at his middle and the rest up the mat (Adam, 2026-11-23).
  const schemeRows = Math.ceil(schemes.length / schemeColumns);
  const schemeDrop = ((schemeRows - 1) * schemeStep) / 2;
  // In a block of three or more rows, the top row fills from the left: a fifth scheme stands top left, a sixth beside
  // it on the right (Adam, 2026-12-01: "you could have kept the layout ... with the 2 columns, and you could have put
  // the 5th one up at the top left ... the 6th one should go where that one is").
  const topRowFromLeft = (i: number) => schemeRows >= 3 && Math.floor(i / schemeColumns) === schemeRows - 1;
  const schemeRowsY: number[] = [];
  schemes.forEach((card, i) => {
    const position = schemeOrigin.clone();
    const column = topRowFromLeft(i) ? schemeColumns - 1 - (i % schemeColumns) : i % schemeColumns;
    position.x -= column * schemeColumn;
    position.z += schemeDrop - Math.floor(i / schemeColumns) * schemeStep;
    const projected = this._scratch.copy(position).project(this._camera);
    const x = (projected.x + 1) * w * 0.5;
    const y = (1 - projected.y) * this._canvasHeight * 0.5 - this._extension;
    position.x += schemeScale;
    const right = (position.project(this._camera).x + 1) * w * 0.5;
    // An upright card among the schemes (the environment) stands a little smaller, so it is no taller than a row.
    poseEnemy(card, x, y, (right - x) * (card.landscape ? 1 : UPRIGHT_AMONG_SCHEMES));
    if (i % schemeColumns === 0) schemeRowsY.push(y);
  });
  // A third row of schemes reaches down towards the hero's row: the lowest row's threat label (half a row's step
  // below its middle) must clear the top of the player's deck, so the hero's row and the piles step down by as much.
  // Two rows never move it. Laid out again once with the new drop when it changes.
  let wantedDrop = 0;
  if (schemeRows >= 3) {
    const [lowest, next] = [schemeRowsY[0]!, schemeRowsY[1]!];
    const schemesBottom = lowest + (lowest - next) * 0.5;
    const deckTop = h * 0.505 - playerPileWidth * 0.555 - playerPileWidth * 0.1;
    wantedDrop = Math.max(0, Math.ceil(schemesBottom + h * 0.035 - deckTop));
  }
  if (Math.abs(wantedDrop - this._heroDrop) > 1 && !this._droppingHero) {
    this._heroDrop = wantedDrop;
    this._droppingHero = true;
    try {
      this._layout();
    } finally {
      this._droppingHero = false;
    }
    return;
  }
  // Encounter cards dealt and still waiting to be revealed lie facedown at the right end of the minions' row (below).
  // A minion that comes out while some still wait (Sandman off the first of several) would land on top of them, so it
  // stands aside in the open space below them until they have all been revealed, then slides into the row (Adam,
  // 2026-11-21). Minions already in the row when the cards were dealt stay where they are.
  const waitingCards = [...this._encounters.values()].some(
    (card) => card.id !== this._revealing && !this._parked.has(card.id) && !card.boostFor,
  );
  if (!waitingCards) this._rowBeforeWaiting = null;
  else this._rowBeforeWaiting ??= new Set(otherEnemies.map((card) => card.id));
  const rowBeforeWaiting = this._rowBeforeWaiting;
  // A Drone is the exception: it comes off the player's deck in the middle of things, several at a time, and is
  // seen flying to its place among the minions. Standing aside, it landed on the player's own cards and under the
  // turn bar (found playing Ultron, 2026-11-24); the waiting cards find a clear spot around the row it joins.
  const asideEnemies = rowBeforeWaiting
    ? otherEnemies.filter((card) => !rowBeforeWaiting.has(card.id) && !card.drone)
    : [];
  const rowEnemies = otherEnemies.filter((card) => !asideEnemies.includes(card));
  if (rowEnemies.length) {
    const bounds = (card: TableCard, x: number, y: number, width: number, tabs: number) => {
      const elevation = 0.05 + tabs * 0.035;
      const root = this._layoutCard;
      root.position.copy(this._point(x, y, elevation));
      root.scale.setScalar(this._point(x + width, y, elevation).x - root.position.x);
      root.rotation.x = flat;
      return this._anchor(root, card.landscape);
    };
    const villainBoosts = [...this._encounters.values()].filter(
      (card) => card.boostFor === state.villain.id && card.id !== this._revealing,
    ).length;
    const boostWidth = boostCardWidth(villainWidth, w, h);
    const left =
      (villainGroup.length
        ? w - groupLeft
        : bounds(state.villain, w * 0.5, h * 0.237, villainWidth, villainTabs).right) +
      (villainBoosts ? boostWidth * (0.7 + (villainBoosts - 1) * 0.3) : 0);
    const minionStep = schemeScale * (HEIGHT + 0.36);
    // The row ends at the encounter piles' edge, taken as far back as a pile or a second row of minions stands: the
    // further back, the further in that edge comes on screen (Klaw's fourth Master of Evil slid under the discard).
    const rightOf = (of: typeof piles) => {
      const deck = encounterPile(of.deckY, of.width, of.out);
      const depths = [deck.position.z, schemeOrigin.z - minionStep / 2];
      if (discarded) depths.push(encounterPile(of.discardY, of.width, of.out).position.z);
      return Math.min(...depths.map((z) => this._project(deck.position.x - deck.scale * 0.5, 0.025, z).x));
    };
    const footprintOf = (card: TableCard) => {
      const tabs = state.enemyCards.filter((c) => c.attachedTo === card.id).length;
      return { tabs, footprint: (card.landscape ? HEIGHT : 1) + TAB * tabs };
    };
    const fullRoom = (cards: readonly TableCard[]) =>
      cards.reduce((total, card) => total + enemyCardWidth * footprintOf(card).footprint, 0) +
      rowGap * (cards.length + 1);
    const screenY = (z: number) =>
      (1 - this._scratch.set(schemeOrigin.x, schemeElevation, z).project(this._camera).y) * this._canvasHeight * 0.5 -
      this._extension;
    // One too many for the row at full size: it stands on the villain's other side instead, past the schemes, where
    // the mat is free, so the minions stay one row (Adam, 2026-11-24: "don't be afraid to use the other side ...
    // like a real player would on the table"). The table reaches as far left as the encounter piles reach right, so
    // a card there never makes it smaller.
    const schemesLeft = Math.min(
      ...Array.from(
        { length: schemeRows },
        (_, row) =>
          this._project(
            schemeOrigin.x - (schemeColumns - 1) * schemeColumn - (schemeScale * HEIGHT) / 2,
            schemeElevation,
            schemeOrigin.z + schemeDrop - row * schemeStep,
          ).x,
      ),
    );
    const villainLine = this._point(w * 0.5, h * 0.237, 0).x;
    // How far left the table reaches: as far as the encounter piles reach right.
    const farLeft = (of: typeof piles) => {
      const deck = encounterPile(of.deckY, of.width, of.out);
      return this._project(2 * villainLine - (deck.position.x + deck.scale * 0.5), schemeElevation, schemeOrigin.z).x;
    };
    const roomPastSchemes = (card: TableCard, of: typeof piles) =>
      schemesLeft - farLeft(of) >= enemyCardWidth * footprintOf(card).footprint + rowGap * 1.5;
    const standPastSchemes = (card: TableCard) => {
      const { tabs, footprint } = footprintOf(card);
      const x = schemesLeft - rowGap - (enemyCardWidth * footprint) / 2 + (enemyCardWidth * TAB * tabs) / 2;
      const { left: cardLeft, right: cardRight } = bounds(card, x, enemyRow, enemyCardWidth, tabs);
      poseEnemy(card, x - ((cardLeft + cardRight) / 2 - x), enemyRow, enemyCardWidth);
    };
    const row = rowEnemies;
    const lastOne = row[row.length - 1]!;
    const oneRow = (of: typeof piles) => row.length < 2 || fullRoom(row) <= rightOf(of) - left;
    const leftFits = (of: typeof piles) =>
      fullRoom(row.slice(0, -1)) <= rightOf(of) - left && roomPastSchemes(lastOne, of);
    // A row too long for the room first stands the piles out in the corner (above), full size; failing that they
    // shrink in place if that makes room for the row, or stay as they are while one minion stands past the schemes.
    // Minions that need two rows anyway leave the piles as they are, full size and in line with the player's discard
    // pile, as at the start of a game: shrunk and stood out in the corner they no longer lined up down the right
    // (Adam, 2026-12-01: "the encounter deck should be in line with its discard, and the player discard should also
    // be in that line, like how we have it when we start out").
    if (!oneRow(piles)) {
      const out = pilesOf(true, true);
      const small = pilesOf(false);
      if (oneRow(out)) piles = out;
      else if (oneRow(small)) piles = small;
      encounterGoal = encounterPile(piles.deckY);
    }
    const right = rightOf(piles);
    const overflow = !oneRow(piles);
    const toLeft = overflow && leftFits(piles);
    // More than that: a block of two rows, centred on the villain's middle like a block of schemes on his other side,
    // before any of them shrinks (Adam, 2026-11-24: "they should be almost the same as ... when we've got 4
    // schemes"). The rows are a minion's height apart, with room for its health below.
    const twoRows = overflow && !toLeft;
    const inRow = toLeft ? row.slice(0, -1) : row;
    const near = twoRows ? inRow.slice(0, Math.ceil(inRow.length / 2)) : inRow;
    const far = twoRows ? inRow.slice(near.length) : [];
    if (toLeft) standPastSchemes(lastOne);
    const sizeRow = (row: readonly TableCard[], rowY: number) => {
      // Each minion stands full size with the row's gap either side, the same gap as the schemes keep on the
      // villain's other side. A crowded row shrinks its cards and its gaps together, so they stay as close as
      // full-size ones: shrinking the cards alone left small minions standing far apart (Adam, 2026-11-26: "it
      // makes the minions really small").
      const sized = row.map((card) => {
        const { tabs, footprint } = footprintOf(card);
        return { card, tabs, footprint, width: enemyCardWidth, across: enemyCardWidth * footprint };
      });
      const cards = sized.reduce((total, { across }) => total + across, 0);
      const shrink = Math.min(1, (right - left) / (cards + rowGap * (sized.length + 1)));
      for (const one of sized) {
        one.width *= shrink;
        one.across *= shrink;
      }
      // How wide a minion with nothing under it stands in this row, in table units: the rows of a block share the
      // smaller of the two (below).
      const perPixel = (this._point(right, rowY, 0.05).x - this._point(left, rowY, 0.05).x) / (right - left);
      return { rowY, sized, perPixel, plain: enemyCardWidth * shrink * perPixel };
    };
    const layRow = ({ rowY, sized }: ReturnType<typeof sizeRow>, gap: number) => {
      let cursor = left + gap;
      sized.forEach(({ card, tabs, width, across }) => {
        const center = cursor + across / 2;
        cursor += across + gap;
        const x = center + (width * TAB * tabs) / 2;
        const { left: cardLeft, right: cardRight } = bounds(card, x, rowY, width, tabs);
        const perspectiveOffset = (cardLeft + cardRight) / 2 - x;
        poseEnemy(card, x - perspectiveOffset, rowY, width);
      });
    };
    // A block of two rows keeps its minions one size: the row with fewer cards (or further back, where the same
    // screen width is a bigger card) would otherwise come out bigger than the crowded one (Adam, 2026-11-24: Armored
    // Guard alone in the back row stood far bigger than the two minions in front of it).
    const block = (step: number) => {
      const nearRow = twoRows ? screenY(schemeOrigin.z + step / 2) : enemyRow;
      const rows = [sizeRow(near, nearRow), ...(far.length ? [sizeRow(far, screenY(schemeOrigin.z - step / 2))] : [])];
      return { rows, shared: Math.min(...rows.map((row) => row.plain)) };
    };
    let minions = block(minionStep);
    // The rows stand as far apart as their own minions need, a minion's height and its health below, not a full-size
    // card's: shrunk to fit, they left a band of bare mat between the rows (Adam, 2026-11-26). The health label is
    // a fixed size on screen, so its room is kept whole however small the minions (a phone's are tiny).
    if (twoRows) {
      const label = Math.max(schemeScale * 0.36, 32 * minions.rows[minions.rows.length - 1]!.perPixel);
      const height = schemeScale * HEIGHT * Math.min(1, minions.shared / schemeScale);
      minions = block(Math.min(minionStep, height + label));
    }
    if (twoRows) {
      // The two rows stand in columns along the table, each the same distance from the villain's edge, so the
      // minions line up from row to row as the schemes do (Adam, 2026-12-01: "they aren't in line with each other").
      // Laid out in screen pixels the nearer row, wider on screen, drifted out of line with the one behind it.
      const nearest = minions.rows[0]!;
      const gapW = rowGap * Math.min(1, minions.shared / (enemyCardWidth * nearest.perPixel)) * nearest.perPixel;
      const edgeW = this._point(left, enemyRow, 0.05).x;
      for (const row of minions.rows) {
        const z = this._point(left, row.rowY, 0.05).z;
        let cursor = edgeW + gapW;
        for (const { card, tabs, footprint, width } of row.sized) {
          const widthW = Math.min(width * row.perPixel, minions.shared);
          const centerW = cursor + (widthW * footprint) / 2;
          cursor += widthW * footprint + gapW;
          const x = this._project(centerW + (widthW * TAB * tabs) / 2, 0.05, z).x;
          const px = widthW / row.perPixel;
          const { left: cardLeft, right: cardRight } = bounds(card, x, row.rowY, px, tabs);
          poseEnemy(card, x - ((cardLeft + cardRight) / 2 - x), row.rowY, px);
        }
      }
    } else
      for (const row of minions.rows) {
        const size = Math.min(1, minions.shared / (enemyCardWidth * row.perPixel));
        for (const one of row.sized) {
          one.width = Math.min(one.width, minions.shared / row.perPixel);
          one.across = one.width * one.footprint;
        }
        layRow(row, rowGap * size);
      }
  }
  // Encounter cards dealt facedown before the villain phase lie right of the middle, on the open mat. Where cards in
  // play already stand there (a row of minions), they lie in the first clear spot further down instead, never on
  // top of or inside a card (Adam, 2026-11-23: "just play it in a nearby space").
  const waitingCount = [...this._encounters.values()].filter(
    (card) => card.id !== this._revealing && !this._parked.has(card.id) && !card.boostFor,
  ).length;
  const waitingWidth = waitingCardWidth(w, h);
  const standing = [state.villain, ...villainGroup, ...schemes, ...rowEnemies].flatMap((card) => {
    const pose = enemyPoses.get(card.id);
    if (!pose) return [];
    const across = pose.width * (card.landscape ? HEIGHT : 1);
    const tall = pose.width * (card.landscape ? 1 : HEIGHT) * 0.85;
    // With room below for its health label.
    return [
      { left: pose.x - across / 2, right: pose.x + across / 2, top: pose.y - tall / 2, bottom: pose.y + tall * 0.75 },
    ];
  });
  // The player's own row is laid out further down, but where it will stand follows from its cards alone: a waiting
  // encounter card keeps off it as well as off the minions (it lay across Interrogation Room, 2026-11-24).
  let playerRowLeft = w / 2;
  {
    const permanents = state.inPlay.filter((c) => c.id !== state.staged?.id);
    const shown = [
      state.hero,
      ...permanents.filter((card) => !isStoredEvent(card) && (card.type !== "upgrade" || card.showAsFullCard)),
    ];
    const footprints = shown.map((card) => (card.exhausted !== card.landscape ? HEIGHT : 1));
    const tabs =
      permanents.filter((card) => isTuckedUpgrade(card) || isStoredEvent(card)).length *
      TAB *
      (state.hero.exhausted ? 1 / HEIGHT : 1);
    const gap = shown.length > 5 ? 0.16 : 0.28;
    const across = tabs + footprints.reduce((total, width) => total + width, 0) + gap * (shown.length - 1);
    const playWidth = Math.min(w * 0.1134, h * 0.133, (w * 0.62) / across);
    const half = (across * playWidth) / 2;
    playerRowLeft = w / 2 - half;
    standing.push({
      left: w / 2 - half,
      right: w / 2 + half,
      top: h * 0.532 + heroDrop - playWidth * HEIGHT * 0.5,
      bottom: h * 0.532 + heroDrop + playWidth * HEIGHT * 0.62,
    });
  }
  // The piles at the mat's sides, each with its count below it: the player's deck and discard pile, and the
  // encounter deck and discard pile. A waiting card that fell back to the left of the player's row lay over the
  // right edge of the player's deck (found playing Ultron, 2026-11-24).
  const pileHalf = playerPileWidth * 0.555;
  const pileLabel = h * 0.045;
  const playerDeckRight = w - pileXd + playerPileWidth / 2;
  standing.push(
    {
      left: w - pileXd - playerPileWidth / 2,
      right: playerDeckRight,
      top: pileY - pileHalf - playerPileWidth * 0.1,
      bottom: pileY + pileHalf + pileLabel,
    },
    { left: pileXd - playerPileWidth / 2, right: w, top: discardTop, bottom: pileY + pileHalf + pileLabel },
    ...[piles.deckY, ...(discarded ? [piles.discardY] : [])].map((y) => ({
      left: pileX - piles.width / 2,
      right: w,
      top: y - piles.width * 0.555,
      bottom: y + piles.width * 0.555 + pileLabel,
    })),
  );
  const fanned = Math.max(0, Math.min(3, waitingCount) - 1);
  // Lying raised over the table, the cards show a little bigger once it is fitted: room is kept for that.
  const waitingAt = ({ x, y, fan }: { x: number; y: number; fan: number }) => ({
    left: x - waitingWidth * 0.6,
    right: x + fanned * fan + waitingWidth * 0.6,
    top: y - waitingWidth * HEIGHT * 0.55,
    bottom: y + waitingWidth * HEIGHT * 0.55,
  });
  // Left of the player's row, the cards lie in the middle of the open mat between it and the player's deck, fanned
  // closer if need be so they all fit there.
  const leftRoom = playerRowLeft - playerDeckRight - waitingWidth * 0.24;
  const leftFan = Math.max(waitingWidth * 0.12, Math.min(w * 0.034, fanned ? (leftRoom - waitingWidth) / fanned : 0));
  const leftX = (playerDeckRight + playerRowLeft) / 2 - (fanned * leftFan) / 2;
  const overlap = (a: ReturnType<typeof waitingAt>) =>
    standing.reduce(
      (total, b) =>
        total +
        Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
          Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)),
      0,
    );
  // Right of the middle first, going down the mat; with minions in two rows above and a full row of the player's
  // cards below, the open mat left of the player's row (between it and the player's deck) is the nearest clear spot.
  const waitingSpot = !waitingCount
    ? { x: w * WAITING_X, y: h * 0.26, fan: w * 0.034 }
    : [
        ...[0.26, 0.34, 0.42, 0.5].map((share) => ({ x: w * WAITING_X, y: h * share, fan: w * 0.034 })),
        ...[0.5, 0.56].map((share) => ({ x: leftX, y: h * share, fan: leftFan })),
        // Failing those (a phone, where the player's deck stands right against the row), any open patch of mat
        // between the villain's row and the player's, nearest the middle first.
        ...[0.36, 0.4, 0.32].flatMap((share) =>
          [0.5, 0.4, 0.6, 0.3, 0.7].map((x) => ({
            x: w * x - (fanned * waitingWidth * 0.3) / 2,
            y: h * share,
            fan: waitingWidth * 0.3,
          })),
        ),
      ].reduce((best, spot) => (overlap(waitingAt(spot)) < overlap(waitingAt(best)) ? spot : best));
  const waitingY = waitingSpot.y;
  const waitingIds: string[] = [];
  // A minion that comes out while they wait stands just below them.
  asideEnemies.forEach((card, i) => {
    const width = enemyCardWidth * 0.85;
    poseEnemy(card, waitingSpot.x + width * (0.2 + i * 1.2), waitingY + h * 0.14, width);
  });
  let waiting = 0;
  // Where the revealed card stands on screen while it is held up, so a card being paid for keeps clear of it.
  let revealRect: { x: number; y: number; halfWidth: number; halfHeight: number } | null = null;
  let revealPose: { id: string; y: number; width: number; across: number } | null = null;
  const boosts = new Map<string, number>();
  for (const card of this._encounters.values()) {
    const host = card.boostFor ? enemyPoses.get(card.boostFor) : undefined;
    // Facedown cards come and go each villain phase: they lie on the table but never move the fit.
    if (card.id !== this._revealing) onBoard.add(card.id);
    if (card.id === this._revealing) {
      // One size for every reveal (Adam, 2026-11-21: the held one was too big, the one with a question too small),
      // whether it waits to be read, asks a question or just plays out: readable, never crowding the table. It ends
      // a little above the turn bar's room over the hand, so a question never presses up against it.
      // On a phone the turn bar sits below the table, not over the hand: there the card keeps its usual height.
      const floor = w >= 741 ? this._handTop.resting - QUESTION_ROOM - 28 : 0;
      let width = Math.min(h * 0.32, w * 0.27);
      const half = card.landscape ? 0.5 : 0.7;
      if (floor > 0) width = Math.max(h * 0.2, Math.min(width, (floor - 16) / (half * 2)));
      let y = Math.max(h * (w < 550 ? 0.3 : 0.38), 16 + width * half);
      if (floor > 0) y = Math.max(16 + width * half, Math.min(y, floor - width * half));
      this._pose(card.id, w * 0.5, y, width, 1.75, this._camera.rotation.x);
      revealPose = { id: card.id, y, width, across: card.landscape ? HEIGHT : 1 };
      revealRect = {
        x: w * 0.5,
        y,
        halfWidth: (width * (card.landscape ? HEIGHT : 1)) / 2,
        halfHeight: (width * (card.landscape ? 1 : HEIGHT)) / 2,
      };
    } else if (this._parked.has(card.id)) {
      // Standing just right of the villain (past any boost card tucked under its edge), turned to the player like
      // a held card but small, raised over anything in that row so the labels it covers hide behind it.
      const villain = enemyPoses.get(state.villain.id)!;
      const width = Math.min(villain.width * 0.6, h * 0.2);
      // Klaw's attacks fan two boost cards out from under him, each 0.3 of a card further right: clear them all.
      const boostsOut = [...this._encounters.values()].filter((other) => other.boostFor === state.villain.id).length;
      const boostReach = boostsOut ? boostCardWidth(villain.width, w, h) * (0.55 + (boostsOut - 1) * 0.3) : 0;
      const x = Math.min(w - 12 - width * 0.5, villain.x + villain.width * 0.5 + boostReach + width * 0.62);
      this._pose(card.id, x, villain.y + width * 0.12, width, 1.2, this._camera.rotation.x, -0.05);
    } else if (card.boostFor && host) {
      // A boost card waits facedown beside the enemy it was dealt to, tucked under its right edge, until the
      // activation turns it up.
      const stacked = boosts.get(card.boostFor) ?? 0;
      boosts.set(card.boostFor, stacked + 1);
      const width = boostCardWidth(host.width, w, h);
      this._pose(
        card.id,
        host.x + host.width * 0.5 + width * (0.14 + stacked * 0.3),
        host.y + host.width * 0.2,
        width,
        0.02 + stacked * 0.008,
        flat,
        -0.13,
      );
    } else {
      waitingIds.push(card.id);
      this._pose(
        card.id,
        waitingSpot.x + (waiting++ % 3) * waitingSpot.fan,
        waitingY,
        waitingCardWidth(w, h),
        // Above anything it lands over, a token on a card included: it only waits there for a moment (Adam,
        // 2026-11-24: it went under a player card's token).
        0.42 + waiting * 0.045,
        flat,
      );
    }
  }
  // Cards turned up off the deck stand in a row in the middle, above the hand; the ones being kept rise a little.
  if (this._deckReveal.length) {
    const count = this._deckReveal.length;
    const floor = this._handTop.resting - 24;
    let width = Math.min(h * 0.3, (w * 0.8) / (count * 1.22));
    if (floor > 0) width = Math.max(h * 0.12, Math.min(width, (floor - 16) / 1.6));
    let y = Math.max(16 + width * 0.8, h * 0.42);
    if (floor > 0) y = Math.min(y, floor - width * 0.7);
    this._deckReveal.forEach((card, index) => {
      const x = w * 0.5 + (index - (count - 1) / 2) * width * 1.22;
      const rise = this._deckPicks.has(card.id) ? width * 0.1 : 0;
      this._pose(card.id, x, y - rise, width, 1.75 + index * 0.01, this._camera.rotation.x);
    });
  }
  // Cards lying facedown under an enemy card (Highway Robbery's) show a strip of their back past its left edge.
  this._underIds.clear();
  const underCount = new Map<string, number>();
  // The `index`th card under `hostId`: shoved under its left edge so a strip of its back shows, turned to lie the
  // way the host lies, a little below it.
  const poseUnder = (id: string, hostId: string, index: number) => {
    const host = enemyPoses.get(hostId);
    const landscape = !!state.enemyCards.find((card) => card.id === hostId)?.landscape;
    if (!host) return;
    // Fitted to the screen with the rest of the table, so it stays where its host ends up.
    onBoard.add(id);
    const across = (landscape ? HEIGHT : 1) * host.width;
    this._pose(
      id,
      host.x - across * (0.2 + index * 0.08),
      host.y,
      host.width * 0.97,
      0.02 - index * 0.004,
      flat,
      (landscape ? Math.PI / 2 : 0) + 0.025 + index * 0.03,
    );
  };
  for (const card of state.under ?? []) {
    const piece = this._pieces.get(card.id);
    if (!card.under || !enemyPoses.has(card.under) || !piece || this._stashing.has(card.id)) continue;
    this._underIds.add(card.id);
    const index = underCount.get(card.under) ?? 0;
    underCount.set(card.under, index + 1);
    if (this._flights.get(card.id)?.kind !== "draw") poseUnder(card.id, card.under, index);
  }
  // Cards on their way facedown into a deck rest on its top; cards going under a card lie just beneath it.
  for (const [id, { to }] of this._stashing) {
    const piece = this._pieces.get(id);
    if (!piece) continue;
    if (typeof to === "object") {
      if (!enemyPoses.has(to.under)) continue;
      poseUnder(id, to.under, underCount.get(to.under) ?? 0);
      underCount.set(to.under, (underCount.get(to.under) ?? 0) + 1);
    } else {
      const slot = to === "deck" ? this._deckSlot : this._encounterSlot;
      const back = to === "deck" ? this._deckBack : this._encounterBack;
      const position = slot.position.clone();
      position.y += back.position.z * slot.scale.x + 0.03;
      piece.target = { position, scale: slot.scale.x, pitch: slot.rotation.x, roll: 0 };
    }
  }
  const permanents = state.inPlay.filter((c) => c.id !== state.staged?.id);
  if (state.staged && !state.stagedOverEnemies && ["ally", "support", "upgrade"].includes(state.staged.type))
    permanents.push(state.staged);
  // An upgrade on an ally (Inspired) is tucked under that ally, as the hero's are under the hero.
  const onAlly = (card: TableCard) =>
    !!card.attachedTo && card.attachedTo !== state.hero.id && permanents.some((host) => host.id === card.attachedTo);
  // An encounter attachment on the player's own cards (All Tied Up, Media Coverage on the hero) is tucked under its
  // host the same way, its tab showing: it has no enemy to stand under.
  const onYours = state.enemyCards.filter(
    (card) => card.attachedTo === state.hero.id || permanents.some((host) => host.id === card.attachedTo),
  );
  const upgrades = [
    ...permanents.filter((card) => isTuckedUpgrade(card) && !onAlly(card)),
    ...onYours.filter((card) => card.attachedTo === state.hero.id),
  ];
  const allyUpgrades = new Map<string, TableCard[]>();
  for (const card of [
    ...permanents.filter((each) => (isTuckedUpgrade(each) || isStoredEvent(each)) && onAlly(each)),
    ...onYours,
  ])
    if (card.attachedTo !== state.hero.id)
      allyUpgrades.set(card.attachedTo!, [...(allyUpgrades.get(card.attachedTo!) ?? []), card]);
  const visibleUpgrades = permanents.filter((card) => card.type === "upgrade" && card.showAsFullCard);
  const row = [
    state.hero,
    ...visibleUpgrades,
    ...permanents.filter((card) => card.type !== "upgrade" && !isStoredEvent(card)),
  ];
  const tabsOf = (card: TableCard) =>
    (allyUpgrades.get(card.id)?.length ?? 0) * TAB * (card.exhausted ? 1 / HEIGHT : 1);
  const allyTabs = row.reduce((total, card) => total + tabsOf(card), 0);
  this._heroShadow.visible = upgrades.some((card) => card.id !== state.staged?.id);
  this._heroShadow.position.z = -0.006 * upgrades.length - 0.004;
  // Airborne cards can sweep over their neighbours. Space the row for their settled poses.
  const footprints = row.map((card) => (card.exhausted !== card.landscape ? HEIGHT : 1));
  const tabScale = state.hero.exhausted ? 1 / HEIGHT : 1;
  // A busy row closes up before its cards shrink.
  const gap = row.length > 5 ? 0.16 : 0.28;
  const rowWidth =
    upgrades.length * TAB * tabScale +
    allyTabs +
    footprints.reduce((total, width) => total + width, 0) +
    gap * (row.length - 1);
  const playWidth = Math.min(w * 0.1134, h * 0.133, (w * 0.62) / rowWidth);
  let left = (w - rowWidth * playWidth) / 2 + upgrades.length * TAB * tabScale * playWidth;
  const centers = footprints.map((width, i) => {
    // Room on its left for the tabs of anything tucked under it.
    left += tabsOf(row[i]!) * playWidth;
    const center = left + (width * playWidth) / 2;
    left += (width + gap) * playWidth;
    return center;
  });
  const first = centers[0]!;
  const rowY = h * 0.532 + heroDrop;
  const posePermanent = (card: TableCard, x: number, elevation: number) => {
    onBoard.add(card.id);
    if (card.id === state.staged?.id) {
      this._pose(card.id, x, rowY - playWidth * 0.3, playWidth * 1.12, 1.15, flat + 0.12);
      // Where it will land, so the table is already fitted for it.
      const center = this._point(x, rowY, elevation);
      rest(center, this._point(x + playWidth, rowY, elevation).x - center.x, card.landscape);
    } else {
      const resting = this._tablePose(card.id, x, rowY, playWidth, elevation, flat);
      // Counted upright: turning sideways to exhaust, and back to ready, never moves a fitted table.
      rest(resting.center, resting.scale, card.landscape);
      if (card.exhausted) this._pieces.get(card.id)!.target.roll = -Math.PI / 2;
    }
  };
  const heroHalf = (playWidth * (state.hero.exhausted ? HEIGHT : 1)) / 2;
  upgrades.forEach((card, i) => {
    const width = playWidth * tabScale;
    const x = first - heroHalf + width * 0.5 - width * TAB * (upgrades.length - i);
    if (card.id === state.staged?.id) posePermanent(card, x, 0.05);
    else {
      this._tucked.set(card.id, { host: state.hero.id, depth: upgrades.length - i });
      this._pose(card.id, x, rowY - width * STAGGER * (upgrades.length - i), width, 0.045 + i * 0.035, flat);
      onBoard.add(card.id);
      const target = this._pieces.get(card.id)!.target;
      rest(target.position, target.scale, false);
    }
  });
  row.forEach((card, i) => {
    const under = i === 0 ? upgrades.length : (allyUpgrades.get(card.id)?.length ?? 0);
    posePermanent(card, centers[i]!, 0.08 + under * 0.035);
    const tucked = allyUpgrades.get(card.id);
    if (!tucked || i === 0) return;
    const half = (playWidth * (card.exhausted ? HEIGHT : 1)) / 2;
    const width = playWidth * (card.exhausted ? 1 / HEIGHT : 1);
    tucked.forEach((upgrade, j) => {
      const depth = tucked.length - j;
      const x = centers[i]! - half + width * 0.5 - width * TAB * depth;
      // Still being paid for: it waits lifted where it will go, as the hero's upgrades do.
      if (upgrade.id === state.staged?.id) return posePermanent(upgrade, x, 0.05);
      this._tucked.set(upgrade.id, { host: card.id, depth });
      this._pose(upgrade.id, x, rowY - width * STAGGER * depth, width, 0.045 + j * 0.035, flat);
      onBoard.add(upgrade.id);
      const target = this._pieces.get(upgrade.id)!.target;
      rest(target.position, target.scale, false);
    });
  });
  const held = state.hand.filter((card) => card.id !== state.staged?.id);
  // A card being dragged along the hand: the others make room for it at the slot under it.
  const dragged = this._press?.dragging && this._dropSlot !== null ? this._press.id : null;
  const hand = dragged ? moveInHand(held, dragged, this._dropSlot!) : held;
  const handLeft = 14;
  // A phone's hand overlaps more so each card stays big enough to read; a hovered card lifts clear.
  const spread = w < 550 ? 0.6 : 1.03;
  // The hand is centred on the whole table and sized for its full width; the turn corner sits over its end.
  const { sunk } = this._hand;
  // A sunk hand keeps the card size it had over a turn bar (the bar and its gap, 86px); otherwise the turn bar spans
  // the bottom under the hand, so keep its strip of the table clear, measured from the bar itself.
  const bottomMargin = sunk ? 86 : Math.max(40, this._bottomReserve + 10);
  const cardWidth = Math.min(
    Math.min(h * 0.215, (h * (w < 740 ? 0.4 : 0.36) - bottomMargin) / 1.5),
    (w - handLeft - 14) / (1 + Math.max(0, hand.length - 1) * spread),
    w * 0.245,
  );
  const center = (hand.length - 1) / 2;
  // Paying or picking from the hand lifts a sunk hand whole, so every card's resource icons and title show; so does
  // an either-or's "Choose one", where the player reads what could pay (`handUp`).
  const lifted = sunk && (!!state.paymentSources || !!state.handPick || !!state.handUp);
  const baseline = !sunk
    ? h - bottomMargin - cardWidth * 0.78
    : lifted
      ? h - 12 - cardWidth * 0.7
      : h - cardWidth * (SUNK_SHOWS - 0.7);
  // A hovered card lifts by the same small step wherever the hand sits.
  const lift = cardWidth * 0.17;
  // A raised card is drawn 1.09 times its size: its top sits 0.77 card widths over its centre.
  this._handTop = { resting: baseline - lift - cardWidth * 0.77, hovered: null };
  // Reserve room for a fully raised card, independently of hover or selection.
  this._paymentEdge = sunk ? baseline - lift - cardWidth * 0.77 - 8 : baseline - cardWidth * 1.0 - 8;
  const restPitch = this._camera.rotation.x + 0.1;
  const normal = new THREE.Vector3(0, -Math.sin(restPitch), Math.cos(restPitch));
  const eye = this._camera.position;
  const planeDistance = this._point(w * 0.5, baseline, 1.34)
    .sub(eye)
    .dot(normal);
  // Raised cards face the camera, so they get layers along its view instead: the hovered card nearest, then each
  // picked card a card's thickness behind the last, so neighbours never cut through each other.
  const forward = this._camera.getWorldDirection(new THREE.Vector3());
  const raisedDepth = this._point(w * 0.5, baseline - lift, 2.06)
    .sub(eye)
    .dot(forward);
  // A picked card keeps its layer when hovered: popping in front of a picked neighbour looks like the two clip.
  // The last one picked is in front, as it was while hovered when it was picked (Adam, 2026-11-26: a card picked
  // last went behind the one picked before it): `selected` comes in the order picked.
  const picked = state.selected.filter((id) => hand.some((card) => card.id === id));
  const pickedBehind = (id: string) => picked.length - 1 - picked.indexOf(id);
  // Hovering a sunk hand card shows it full size where it is, standing on the bottom edge, so it reads without the
  // card panel. Not while paying or picking from the hand, where the whole hand is up and a card only lifts a step.
  const zoomWidth = cardWidth * 1.45;
  this._zoom = null;
  const handCenter = Math.max(w * 0.5, handLeft + cardWidth * (0.5 + center * spread));
  this._handSlots = { center: handCenter, count: hand.length, step: cardWidth * spread };
  hand.forEach((card, i) => {
    const offset = i - center;
    const outward = center ? offset / center : 0;
    const hovered = this._hovered === card.id && !this._press?.dragging;
    const raised = hovered || state.selected.includes(card.id);
    const zoomed = hovered && sunk && !lifted && !this._question && !state.selected.includes(card.id);
    const restX = handCenter + offset * cardWidth * spread;
    const restY = baseline + outward ** 2 * cardWidth * 0.045;
    // Grown from its slot but kept on screen.
    const x = zoomed ? Math.min(Math.max(restX, zoomWidth / 2 + 8), w - zoomWidth / 2 - 8) : restX;
    const y = zoomed ? h - 8 - zoomWidth * 0.7 : restY - (raised ? lift : 0);
    const width = zoomed ? zoomWidth : cardWidth * (raised ? 1.09 : 1);
    if (hovered) {
      this._hoverFootprint = { x: restX, y: restY, width: cardWidth };
      this._handTop = { ...this._handTop, hovered: y - width * 0.7 };
    }
    if (zoomed) this._zoom = { id: card.id, handTop: baseline - cardWidth * 0.7 };
    this._pose(
      card.id,
      x,
      y,
      width,
      1.34 + i * 0.012 + (raised ? 0.72 : 0),
      // Keep a little perspective in the resting fan; lift the print square to the camera for reading.
      raised ? this._camera.rotation.x : restPitch,
      raised ? 0 : -outward * 0.066,
    );
    // Parallel layers along the camera ray keep every projected corner in place.
    const pose = this._pieces.get(card.id)!.target;
    const ray = pose.position.clone().sub(eye);
    const ratio = raised
      ? (raisedDepth + (picked.includes(card.id) ? pickedBehind(card.id) * 0.026 : -0.16) * pose.scale) /
        ray.dot(forward)
      : (planeDistance + i * 0.12 * pose.scale) / ray.dot(normal);
    pose.position.copy(eye).addScaledVector(ray, ratio);
    pose.scale *= ratio;
  });
  if (state.staged && state.stagedOverEnemies) {
    // Out of the hand and held up over the villain's side, in the open space beside the minions, until its host is chosen.
    onBoard.add(state.staged.id);
    this._pose(state.staged.id, w * 0.71, h * 0.5, playWidth * 1.1, 1.18, flat + 0.12);
  } else if (
    state.staged &&
    (this._power !== state.staged.id || this._powerAside) &&
    !permanents.includes(state.staged)
  ) {
    onBoard.add(state.staged.id);
    // Held up beside the hero while it is paid for, but never over a card that could pay for it (Web-Shooter):
    // right of the hero if that is clear, else left of the row, else up in the gap above the row.
    // Nor over a card the player must pick next (First Aid's target, the hero included).
    // Worked out once, when the card comes out of the hand, and kept until it is played: what could pay for it is
    // only known a moment after it is staged, and narrows to the cards picked once the cost is met, so choosing
    // afresh each time sent it to the middle, then left, then back to the middle as the bar filled (Adam,
    // 2026-11-23: "just go straight to the left"). Until the payment is known, any card in the row might pay.
    if (this._stagedSpot?.id !== state.staged.id)
      this._stagedSpot = { id: state.staged.id, sources: new Set(), spot: null, key: "" };
    const held = this._stagedSpot;
    if (!state.paymentSources) for (const card of row) if (card.id !== state.hero.id) held.sources.add(card.id);
    for (const id of [...(state.paymentSources ?? []), ...state.targets]) held.sources.add(id);
    const sources = held.sources;
    const stagedHalf = (playWidth * 1.12) / 2;
    // Nor under a revealed card held up full size (Enhanced Spider-Sense paid for while Shadow of the Past waits to
    // be cancelled, Adam 2026-11-21): the card being read stays on top and whole, the paid card waits beside it.
    const underReveal = (x: number, y: number) =>
      !!revealRect &&
      Math.abs(revealRect.x - x) < revealRect.halfWidth + stagedHalf + 10 &&
      Math.abs(revealRect.y - y) < revealRect.halfHeight + stagedHalf * HEIGHT;
    const covers = (x: number, y: number) =>
      underReveal(x, y) ||
      row.some((card, i) => {
        if (!sources.has(card.id) && !card.resourceAbility) return false;
        const half = (footprints[i]! * playWidth) / 2;
        return Math.abs(centers[i]! - x) < half + playWidth * 0.62 && Math.abs(rowY - y) < playWidth * 1.45;
      });
    const rowLeft = first - heroHalf - upgrades.length * TAB * tabScale * playWidth;
    const spots: [number, number][] = [
      [first + playWidth * 0.92, rowY - playWidth * 0.48],
      [rowLeft - playWidth * 0.75, rowY - playWidth * 0.48],
      [first, rowY - playWidth * 1.5],
    ];
    if (revealRect) {
      // Beside the revealed card, level with its lower half, on whichever side has room.
      const beside = revealRect.halfWidth + stagedHalf + 24;
      const y = revealRect.y + revealRect.halfHeight * 0.25;
      spots.push([revealRect.x + beside, y], [revealRect.x - beside, y]);
    }
    const onScreen = (x: number) => x - stagedHalf > 8 && x + stagedHalf < w - 8;
    // With no clear spot (a narrow screen) it stands beside the revealed card as far as the screen allows, partly
    // behind it: the revealed card is drawn on top either way (#render).
    const fallback: [number, number] = revealRect
      ? [Math.min(spots[3]![0], w - stagedHalf - 8), spots[3]![1]]
      : spots[2]!;
    // The same screen and the same revealed card: it stays where it went, unless it now covers a card to pick.
    // A revealed card coming up moves it beside that card; that card going away (cancelled by the card waiting here,
    // Enhanced Spider-Sense) leaves it where it is, so it flies from there to its discard pile rather than back
    // across the table first (Adam, 2026-11-24).
    const reveal = revealRect ? `${revealRect.x},${revealRect.y}` : "";
    const key = `${w}x${h}|${rowY}|${first}|${reveal}`;
    const sameScreen = held.key.slice(0, held.key.lastIndexOf("|")) === key.slice(0, key.lastIndexOf("|"));
    const kept =
      held.spot && sameScreen && (held.key === key || !reveal) && !covers(held.spot[0], held.spot[1])
        ? held.spot
        : null;
    const [x, y] =
      kept ??
      spots.find(([sx, sy], i) => (i !== 1 || sx > playWidth * 0.7) && onScreen(sx) && !covers(sx, sy)) ??
      fallback;
    held.spot = [x, y];
    held.key = key;
    const pinned = this._pinnedEvent?.id === state.staged.id ? this._pinnedEvent.pose : null;
    if (pinned) {
      const piece = this._pieces.get(state.staged.id);
      if (piece) piece.target = { ...pinned, position: pinned.position.clone() };
    } else this._pose(state.staged.id, x, y, playWidth * 1.12, 1.18, flat + 0.12);
  }
  const pileWidth = Math.min(w * 0.125, h * 0.125);
  const discardGoal = { position: base.clone(), scale: this._point(pileXd + pileWidth, pileY, 0.025).x - base.x };
  const deckX = w - pileXd,
    deckY = pileY;
  const deckCenter = this._point(deckX, deckY, 0.025);
  const deckGoal = {
    position: deckCenter,
    scale: this._point(deckX + Math.min(w * 0.125, h * 0.125), deckY, 0.025).x - deckCenter.x,
  };
  const encounterDiscardGoal = encounterPile(piles.discardY);
  this._encounterDiscardSlot.visible = state.encounterDiscard.length > 0;
  // The piles are part of the table too. The encounter discard pile counts only once it holds a card: it stands
  // above the encounter deck, further back than the villain, and kept empty it held the whole table lower and
  // smaller under a band of bare mat (Adam, 2026-11-26: "if there is nothing there yet then no reason for it to
  // extend the mat"). The table eases down once, at the first encounter discard.
  if (!this._fittingPiles && rests.length) {
    // How far the cards reach either side of the villain's line, and where a pile just past that would stand.
    const middle = this._point(w * 0.5, h * 0.237, 0).x;
    const reach = Math.max(...rests.map((r) => Math.max(middle - r.x0, r.x1 - middle)));
    const pileHalf = (discardGoal.scale * 1.0) / 2;
    const wanted = this._project(middle + reach + discardGoal.scale * 0.45 + pileHalf, 0.025, base.z).x - w * 0.5;
    if (wanted < pileSpread - 8) {
      this._pileSpread = Math.max(w * 0.2, wanted);
      this._fittingPiles = true;
      try {
        this._layout();
      } finally {
        this._fittingPiles = false;
      }
      return;
    }
  }
  // A discard pile stands taller than its well (each card a little above the last), so its top card reaches further
  // up the screen: room is kept for that, so the mat's edge stays clear above it.
  const stackRoom = (count: number, scale: number) => scale * Math.min(0.3, 0.05 + 0.012 * count);
  rest(discardGoal.position, discardGoal.scale, false);
  rests[rests.length - 1]!.z0 -= stackRoom(state.discard.length, discardGoal.scale);
  rest(deckGoal.position, deckGoal.scale, false);
  rest(encounterGoal.position, encounterGoal.scale, false);
  if (state.encounterDiscard.length) {
    rest(encounterDiscardGoal.position, encounterDiscardGoal.scale, false);
    rests[rests.length - 1]!.z0 -= stackRoom(state.encounterDiscard.length, encounterDiscardGoal.scale);
  }
  this._fitTable(onBoard, rests, [
    [this._discardSlot, discardGoal],
    [this._deckSlot, deckGoal],
    [this._encounterSlot, encounterGoal],
    [this._encounterDiscardSlot, encounterDiscardGoal],
  ]);
  // The counts under the encounter piles are a fixed size on screen, while the room left for them grows and shrinks
  // with the table: on a phone, fitted smaller, the encounter deck's count still touched the player's discard pile.
  // Measured where everything now stands, a count short of room has the piles laid out once more with that much
  // extra above it.
  if (discarded && !this._roomingPiles) {
    const stageY = (x: number, y: number, z: number) =>
      (0.5 - this._scratch.set(x, y, z).project(this._camera).y / 2) * this._canvasHeight;
    const nearEdge = (goal: { position: THREE.Vector3; scale: number }) =>
      stageY(goal.position.x, goal.position.y, goal.position.z + (goal.scale * HEIGHT) / 2);
    const farEdge = (goal: { position: THREE.Vector3; scale: number }, rise: number) =>
      stageY(goal.position.x, goal.position.y + rise * goal.scale, goal.position.z - (goal.scale * HEIGHT) / 2);
    // The count's offset under its pile, its height and a little air (`placeLabels` in main.ts).
    const COUNT_ROOM = 4 + 22 + 5;
    const discardStack = 0.012 + Math.max(0, discardRoomFor - 1) * 0.023 + 0.025;
    const deckStock = 0.018 * Math.min(7, Math.max(1, state.encounterCount * 0.25)) + 0.002;
    const short = {
      deck: nearEdge(encounterGoal) + COUNT_ROOM - farEdge(discardGoal, discardStack),
      discard: nearEdge(encounterDiscardGoal) + COUNT_ROOM - farEdge(encounterGoal, deckStock),
    };
    // Screen pixels per layout pixel here: the encounter deck's width on screen over its width in the layout.
    const perPixel =
      (this._project(encounterGoal.position.x + encounterGoal.scale, encounterGoal.position.y, encounterGoal.position.z)
        .x -
        this._project(encounterGoal.position.x, encounterGoal.position.y, encounterGoal.position.z).x) /
      piles.width;
    // A little over, as the piles standing further up make the table a touch smaller again.
    const wanted = (shortBy: number) => (shortBy > 0.5 ? (shortBy / perPixel) * 1.2 + 1 : 0);
    if (perPixel > 0 && (short.deck > 0.5 || short.discard > 0.5)) {
      this._pileRoom = { deck: wanted(short.deck), discard: wanted(short.discard) };
      this._roomingPiles = true;
      try {
        this._layout();
      } finally {
        this._roomingPiles = false;
      }
      return;
    }
  }
  // Cards waiting left of the player's row lie raised over the table, so once it is fitted they come out bigger
  // beside the deck and the row than the layout reckoned: measured where they now lie, they are centred in the open
  // mat between the player's deck and the row, fanned closer if that is what keeps them clear of both.
  if (waitingIds.length && waitingSpot.x === leftX) {
    const across = (target: { position: THREE.Vector3; scale: number }, scale = target.scale) => {
      const xs = [-0.5, 0.5].flatMap((dx) =>
        [-HEIGHT / 2, HEIGHT / 2].map(
          (dz) => this._project(target.position.x + dx * scale, target.position.y, target.position.z + dz * scale).x,
        ),
      );
      return { left: Math.min(...xs), right: Math.max(...xs) };
    };
    const targets = waitingIds.flatMap((id) => {
      const target = this._pieces.get(id)?.target;
      return target ? [target] : [];
    });
    const rowTargets = [...upgrades, ...row].flatMap((card) => {
      const target = this._pieces.get(card.id)?.target;
      return target && card.id !== state.staged?.id ? [target] : [];
    });
    if (targets.length && rowTargets.length) {
      const boxes = targets.map((target) => across(target));
      const cardWidth = boxes[0]!.right - boxes[0]!.left;
      const air = cardWidth * 0.08;
      const from = across(deckGoal).right + air;
      const to = Math.min(...rowTargets.map((target) => across(target).left)) - air;
      const n = targets.length;
      const fan =
        n > 1
          ? Math.max(
              cardWidth * 0.12,
              Math.min((boxes[n - 1]!.left - boxes[0]!.left) / (n - 1), (to - from - cardWidth) / (n - 1)),
            )
          : 0;
      const start = (from + to) / 2 - (cardWidth + fan * (n - 1)) / 2;
      targets.forEach((target, i) => {
        const { x, y, z } = target.position;
        const pixelsPerUnit = this._project(x + 0.1, y, z).x * 10 - this._project(x, y, z).x * 10;
        if (pixelsPerUnit > 0) target.position.x += (start + i * fan - boxes[i]!.left) / pixelsPerUnit;
      });
    }
  }
  // A revealed card asking the player to pick cards on the table steps aside, clear of them (`revealAside`).
  // Worked out once per question and screen size, then held: a pick lifted under the pointer grows a little, and
  // the card must not twitch with it.
  // Not while it only waits to be read: Breakin' & Takin', brought in by Rhino's second stage in the hero phase,
  // stood off to the left for the cards the player could pick before it came up (Adam, 2026-11-23). But always when
  // the revealed card itself asks for the pick (Caught Off Guard: "discard an upgrade or support"), so every card to
  // choose from shows clear of it (Adam, 2026-11-23: "you have to always be able to see what you're choosing").
  // The revealed card asking itself (Caught Off Guard, marked as the actor), or a question that came up after it
  // did; never the picks left over from before it (Adam, 2026-11-24: Breakin' & Takin' kept going left).
  const clearOf = state.asideFor ?? state.targets;
  const asking = this._actor === revealPose?.id || clearOf.join(",") !== this._revealStartTargets;
  if (revealPose && revealRect && clearOf.length && asking) {
    const key = `${revealPose.id}|${clearOf.join(",")}|${w}x${h}|${this._question}|${this._hand.sunk}`;
    const reveal = revealRect as { x: number; y: number; halfWidth: number; halfHeight: number };
    if (this._aside?.key !== key) {
      const picks = clearOf.flatMap((id) => {
        const box = id === revealPose!.id ? null : this._screenBox(id);
        return box ? [box] : [];
      });
      this._aside = {
        key,
        ...revealAside(
          {
            left: reveal.x - reveal.halfWidth,
            right: reveal.x + reveal.halfWidth,
            top: reveal.y - reveal.halfHeight,
            bottom: reveal.y + reveal.halfHeight,
          },
          picks,
          w,
        ),
      };
    }
    const aside = this._aside!;
    if (aside.x !== reveal.x || aside.y !== reveal.y || aside.scale !== 1)
      this._pose(revealPose.id, aside.x, aside.y, revealPose.width * aside.scale, 1.75, this._camera.rotation.x);
  }
  const base2 = discardGoal.position;
  const scale = discardGoal.scale;
  const encounterScale = encounterDiscardGoal.scale;
  state.encounterDiscard.forEach((card, index) => {
    const piece = this._pieces.get(card.id);
    if (!piece || this._encounters.has(card.id)) return;
    piece.target = {
      position: encounterDiscardGoal.position.clone(),
      pitch: flat,
      roll: card.landscape ? -Math.PI / 2 : 0,
      scale: encounterScale,
    };
    piece.target.position.y += encounterScale * (0.016 + 0.009 * index);
  });
  const encounterThickness = Math.min(7, Math.max(1, state.encounterCount * 0.25));
  this._encounterStock.visible = this._encounterBack.visible = state.encounterCount > 0;
  this._encounterStock.scale.z = encounterThickness;
  this._encounterBack.position.z = 0.018 * encounterThickness + 0.002;
  const thickness = Math.min(7, Math.max(1, state.deckCount * 0.22));
  this._deckStock.visible = this._deckBack.visible = state.deckCount > 0;
  this._deckStock.scale.z = thickness;
  this._deckBack.position.z = 0.018 * thickness + 0.002;
  if (state.discardOpen && this._viewedPile(state).length) {
    this._fanDiscard(this._viewedPile(state));
    return;
  }
  const pileIds = state.discard.map((card) => card.id).concat(this._discardDeal?.ids ?? []);
  pileIds.forEach((id, i) => {
    const piece = this._pieces.get(id);
    if (!piece) return;
    const position = base2.clone();
    position.y += (0.012 + i * 0.023) * scale;
    position.x += Math.min(i, 8) * scale * 0.008;
    piece.target = { position, pitch: flat, roll: 0, scale };
  });
  for (const id of pileIds) {
    const piece = this._pieces.get(id);
    if (piece) piece.rim.visible = !this._discardDeal && id === pileIds.at(-1) && this._hovered === id;
  }
  const top = pileIds.at(-1);
  if (!this._discardDeal && top && this._hovered === top && !this._flights.has(top)) {
    this._pieces.get(top)!.target.position.y += scale * 0.025;
  }
}

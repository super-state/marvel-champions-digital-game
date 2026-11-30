/**
 * Laying out a new state: `setCards`, which cards are dimmed or lit, and the spend symbols on cards paying.
 */
import * as THREE from "three";
import { CARD_BACKS } from "../inherited/art/art-source.js";
import { arrangeHand, rememberOrder } from "../hand-order.js";
import {
  type Flight,
  isTuckedUpgrade,
  paintSpendSymbol,
  type Piece,
  resourceAura,
  SPEND_GLYPH,
  SPEND_TINT,
  SYMBOL_FONT,
  type TableCards,
} from "./parts.js";
import type { BattleTable } from "../table.js";

export function dropPiece(this: BattleTable, id: string): void {
  const piece = this._pieces.get(id);
  if (!piece) return;
  this._scene.remove(piece.root);
  for (const token of piece.tokens.children) this._drops.delete(token as THREE.Group);
  if (this._ownsBack(piece)) piece.back.material.dispose();
  piece.aura?.material.dispose();
  piece.face.material.dispose();
  this._pieces.delete(id);
  this._flights.delete(id);
}

export function setCards(this: BattleTable, state: TableCards): void {
  // The hand is shown in the player's own order, if they have dragged it into one.
  state = { ...state, hand: arrangeHand(state.hand, this._handOrder) };
  this._handOrder = rememberOrder(
    this._handOrder,
    state.hand.map((card) => card.id),
  );
  const previous = this._state?.staged?.id;
  if (this._state?.discardOpen !== state.discardOpen) this._hovered = null;
  const previousHand = this._state?.hand;
  const newDraw = this._state?.drawn !== state.drawn;
  if (this._power !== state.staged?.id) {
    this._power = null;
    this._powerHost = null;
    this._powerWaiting = false;
    this._actionShadow.removeFromParent();
  }
  if (state.menuCard || this._state?.menuCard) this._hovered = state.menuCard;
  this._state = state;
  const cards = [
    state.hero,
    state.villain,
    ...state.enemyCards,
    ...state.inPlay,
    ...state.hand,
    ...state.discard,
    ...state.encounterDiscard,
    ...(state.under ?? []),
  ];
  for (const card of this._encounters.values()) if (!cards.some((c) => c.id === card.id)) cards.push(card);
  for (const card of this._deckReveal) if (!cards.some((c) => c.id === card.id)) cards.push(card);
  for (const { card } of this._stashing.values()) if (!cards.some((c) => c.id === card.id)) cards.push(card);
  if (state.staged) cards.push(state.staged);
  const live = new Set(cards.map((card) => card.id));
  for (const id of [...this._pieces.keys()]) if (!live.has(id)) this._dropPiece(id);
  const fresh = new Set<string>();
  const turnStart = performance.now();
  let readyIndex = 0;
  for (const card of cards) {
    let piece = this._pieces.get(card.id);
    if (!piece) {
      const root = new THREE.Group();
      root.name = card.name;
      const surface = card.landscape ? this._landscapeFace : this._face;
      const stock = new THREE.Mesh(card.landscape ? this._landscapeStock : this._stock, this._stockMaterial);
      stock.castShadow = true;
      const face = new THREE.Mesh(surface, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
      face.position.z = 0.019;
      const rim = new THREE.Mesh(surface, this._glow);
      rim.scale.set(1.042, 1.03, 1);
      rim.position.z = 0.009;
      const back = new THREE.Mesh(
        this._face,
        card.reverseArt || card.type === "villain"
          ? new THREE.MeshBasicMaterial({
              map: this._texture(card.reverseArt ?? CARD_BACKS.encounter.url),
              toneMapped: false,
            })
          : this._encounters.has(card.id)
            ? this._encounterBack.material
            : this._deckBack.material,
      );
      if (card.landscape) back.rotation.z = Math.PI / 2;
      back.rotation.y = Math.PI;
      back.position.z = -0.001;
      const tokens = new THREE.Group();
      const markers = new THREE.Group();
      root.add(stock, rim, face, back, tokens, markers);
      const aura = card.resourceAbility ? resourceAura(this._auraPlane) : undefined;
      if (aura) root.add(aura);
      if (card.id === state.hero.id) {
        this._heroShadow.position.z = -0.003;
        root.add(this._heroShadow);
      }
      if (card.id === state.villain.id) {
        this._villainShadow.position.z = -0.003;
        root.add(this._villainShadow);
      }
      this._scene.add(root);
      piece = {
        card,
        root,
        face,
        back,
        tokens,
        markers,
        rim,
        aura,
        target: { position: new THREE.Vector3(), pitch: 0, roll: 0, scale: 1 },
      };
      this._pieces.set(card.id, piece);
      fresh.add(card.id);
    }
    if (!fresh.has(card.id) && card.reverseArt && card.art !== piece.card.art) {
      // A card made without a back of its own shares the deck's or the encounter deck's (Klaw's main scheme, which
      // turns over when it advances): it gets its own before the new face is painted on, or the deck wears it.
      if (piece.back.material === this._deckBack.material || piece.back.material === this._encounterBack.material)
        piece.back.material = new THREE.MeshBasicMaterial({ toneMapped: false });
      piece.back.material.map = this._texture(card.art);
      this._startFlight(card.id, "flip");
    } else if (fresh.has(card.id) || card.art !== piece.card.art) {
      piece.face.material.map = this._texture(card.art);
      piece.face.material.needsUpdate = true;
    }
    if (!fresh.has(card.id) && piece.card.exhausted !== card.exhausted && this._flights.get(card.id)?.kind !== "flip") {
      // Give simultaneously readying cards separate heights if their corners cross in the air.
      const liftOffset = card.exhausted ? 0 : readyIndex++ * 0.07;
      this._startFlight(card.id, "turn", turnStart, liftOffset);
    }
    piece.card = card;
    const tucked =
      (!!card.attachedTo && state.enemyCards.some((c) => c.id === card.id)) ||
      (isTuckedUpgrade(card) && state.inPlay.some((item) => item.id === card.id));
    const onBoard =
      card.id === state.hero.id ||
      card.id === state.villain.id ||
      state.inPlay.some((item) => item.id === card.id) ||
      state.enemyCards.some((item) => item.id === card.id);
    this._setMarkers(piece, onBoard ? (card.markers ?? []) : [], tucked);
    if (card.threat !== null) this.setThreat(card.id, card.threat);
    piece.rim.visible =
      state.selected.includes(card.id) || state.targets.includes(card.id) || this._deckPicks.has(card.id);
  }
  this._lightCards(state);
  if (previous !== state.staged?.id) {
    const permanent = state.inPlay.find((card) => card.id === previous);
    if (previous) this._flights.delete(previous);
    if (state.staged) {
      this._startFlight(state.staged.id, "play");
    } else if (previous && state.hand.some((card) => card.id === previous)) {
      this._startFlight(previous, "return");
    } else if (previous && state.enemyCards.some((card) => card.id === previous && !!card.attachedTo)) {
      this._startFlight(previous, "equip");
    } else if (permanent) {
      this._startFlight(permanent.id, isTuckedUpgrade(permanent) ? "equip" : "place");
    } else if (previous && state.discard.some((card) => card.id === previous)) {
      this._startFlight(previous, "discard");
    }
  }
  for (const card of [...state.enemyCards, ...state.inPlay]) {
    if (!card.attachedTo || !previousHand?.some((held) => held.id === card.id)) continue;
    const tucked = isTuckedUpgrade(card) || state.enemyCards.some((enemy) => enemy.id === card.id);
    this._startFlight(card.id, tucked ? "equip" : "place");
  }
  this._layout();
  for (const id of fresh) {
    this._apply(this._pieces.get(id)!, 1);
    if (this._underIds.has(id)) this._pieces.get(id)!.root.rotation.y = Math.PI;
  }
  if (newDraw) {
    const start = performance.now();
    state.drawn
      .filter((id) => state.hand.some((card) => card.id === id) && !previousHand?.some((card) => card.id === id))
      .forEach((id, index) => {
        const root = this._pieces.get(id)!.root;
        root.position.copy(this._deckSlot.position);
        root.position.y += this._deckBack.position.z * this._deckSlot.scale.x + 0.03;
        root.scale.copy(this._deckSlot.scale);
        root.rotation.set(-Math.PI / 2, Math.PI, 0);
        this._startFlight(id, "draw", start + 120 + index * 180);
      });
  }
  this._requestFrame();
}

export function startFlight(
  this: BattleTable,
  id: string,
  kind: Flight["kind"],
  started = performance.now(),
  liftOffset = 0,
): void {
  const { position, rotation, scale } = this._pieces.get(id)!.root;
  if (kind !== "draw" && kind !== "drone") rotation.y = 0;
  this._flights.set(id, {
    kind,
    started,
    liftOffset,
    from: { position: position.clone(), scale: scale.x, pitch: rotation.x, roll: rotation.z },
  });
}

/** Swap a card's tokens to darkened copies of their materials (shared with every other token), or back. */
export function shadeTokens(this: BattleTable, piece: Piece, dim: boolean): void {
  for (const group of [piece.tokens, piece.markers])
    group.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const lit: THREE.Material = mesh.userData.lit ?? mesh.material;
      if (!dim) {
        mesh.material = lit;
        delete mesh.userData.lit;
        return;
      }
      let dark = this._dimMaterials.get(lit);
      if (!dark) {
        dark = lit.clone();
        (dark as THREE.MeshBasicMaterial).color?.multiplyScalar(0.36);
        this._dimMaterials.set(lit, dark);
      }
      mesh.userData.lit = lit;
      mesh.material = dark;
    });
}

export function spendSymbolTexture(this: BattleTable, type: string): THREE.CanvasTexture {
  let texture = this._spendSymbolTextures.get(type);
  if (!texture) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const made = new THREE.CanvasTexture(canvas);
    made.colorSpace = THREE.SRGBColorSpace;
    this._spendSymbolTextures.set(type, made);
    texture = made;
    paintSpendSymbol(canvas, type);
    // The icon font may still be loading: paint again once it has.
    void document.fonts?.load(`200px "${SYMBOL_FONT}"`).then(() => {
      paintSpendSymbol(canvas, type);
      made.needsUpdate = true;
      this._requestFrame();
    });
  }
  return texture;
}

export function lightCards(this: BattleTable, state: TableCards): void {
  this._cloth.color.setHex(state.paymentSources ? 0x3d444e : 0xffffff);
  this._deckBack.material.color.setHex(state.paymentSources ? 0x51545b : 0xffffff);
  this._encounterBack.material.color.setHex(state.paymentSources ? 0x51545b : 0xffffff);
  this._stockMaterial.color.setHex(state.paymentSources ? 0x3f3e39 : 0xb7b2a2);
  for (const [id, piece] of this._pieces) {
    const color =
      state.paymentSources && !state.paymentSources.includes(id)
        ? id === state.staged?.id
          ? 0xa5a5a5
          : 0x51545b
        : state.discardOpen && !this._viewedPile(state).some((card) => card.id === id)
          ? 0x848993
          : 0xffffff;
    const mark = state.spendMarks?.[id];
    piece.face.material.color.setHex(mark ? (SPEND_TINT[mark] ?? color) : color);
    this._shadeTokens(piece, !!state.paymentSources && !state.paymentSources.includes(id));
    let symbol = piece.root.getObjectByName("spend-symbol") as
      | THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
      | undefined;
    if (mark && SPEND_GLYPH[mark]) {
      if (!symbol) {
        symbol = new THREE.Mesh(
          this._spendSymbolPlane,
          new THREE.MeshBasicMaterial({ transparent: true, toneMapped: false, depthWrite: false }),
        );
        symbol.name = "spend-symbol";
        symbol.position.z = 0.0205;
        piece.root.add(symbol);
      }
      const texture = this._spendSymbolTexture(mark);
      if (symbol.material.map !== texture) {
        symbol.material.map = texture;
        symbol.material.needsUpdate = true;
      }
    } else if (symbol) {
      symbol.removeFromParent();
      symbol.material.dispose();
    }
  }
}

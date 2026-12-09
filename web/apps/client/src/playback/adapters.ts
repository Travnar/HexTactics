// The real actors behind playback: FigureTable drives the FigureViews on a TableScene (TableActor), and the dice tray is
// a DiceActor as it stands. The HUD actor is a few callbacks into the match screen's Preact state (see dev/playbackPreview).
import * as THREE from 'three';
import {
  type Figure, type GameState, type Hex, type Shrine, type UnitCard, figure, tileAt,
} from '@shackle/rules';
import { NO_INTENT } from '../match/turnIntent';
import { FigureView } from '../table/figures';
import { Highlights } from '../table/highlights';
import { LEVEL_HEIGHT, hexToWorld, topY } from '../table/hexMath';
import { type TableScene } from '../table/scene';
import { threeColor } from '../table/terrain';
import { type Rgba, FLOATING_TEXT_OUTLINE, SHOT_COLOR, playerColor } from '../table/visualCatalog';
import { type EffectHandle, type TableActor, type Vec3 } from './player';
import { type FloatText, type Pose } from './timeline';

/** Floating text height on the table, in world units (Godot: 72 px at 0.006 per pixel). */
const FLOAT_TEXT_HEIGHT = 72 * 0.006;
const SHOT_RADIUS = 0.14;

/** Words drawn once on a canvas, shown as a sprite that always faces the camera and is never hidden by terrain. */
function textSprite(text: string, color: Rgba): THREE.Sprite {
  const material = new THREE.SpriteMaterial({ depthTest: false, depthWrite: false, transparent: true, toneMapped: false });
  const sprite = new THREE.Sprite(material);
  sprite.renderOrder = 10;
  if (typeof document === 'undefined') return sprite;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (ctx === null) return sprite;
  const font = 'bold 72px Cinzel, Georgia, serif';
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 40;
  canvas.width = w;
  canvas.height = 112;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  const o = FLOATING_TEXT_OUTLINE;
  ctx.strokeStyle = `rgba(${o.r * 255}, ${o.g * 255}, ${o.b * 255}, ${o.a})`;
  ctx.strokeText(text, w / 2, 56);
  ctx.fillStyle = `rgb(${color.r * 255}, ${color.g * 255}, ${color.b * 255})`;
  ctx.fillText(text, w / 2, 56);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  material.map = texture;
  sprite.scale.set((FLOAT_TEXT_HEIGHT * w) / 72, (FLOAT_TEXT_HEIGHT * 112) / 72, 1);
  return sprite;
}

/** Makes the view of one figure (a FigureView; tests pass a fake). */
export type FigureViewFactory = (figure: Figure, card: UnitCard, ownerColor: Rgba) => FigureView;

const newFigureView: FigureViewFactory = (f, card, color) => new FigureView(f, card, color);

/** What a figure view was built for: a figure id with another unit, card or owner needs a new view. */
type Built = { readonly unitId: string; readonly cardId: string; readonly owner: number };

/** The table scene as FigureTable uses it. */
export type FigureTableScene = Pick<TableScene, 'scene' | 'terrain'>;

/**
 * Every figure on the table, as playback and the match screen see them. `sync(view, gameId)` stands the table exactly
 * as a view has it: new figures appear, gone ones are removed, the rest snap to their poses. Figure ids start again at 1
 * in every game, so a new game id clears every view, and a view whose figure now belongs to another unit, card or owner
 * is rebuilt. Between syncs, playback moves them.
 */
export class FigureTable implements TableActor {
  readonly views = new Map<number, FigureView>();
  private readonly built = new Map<number, Built>();
  /** Figures that played their death: standing one again returns it to idle. */
  private readonly dead = new Set<number>();
  /** Coffer pieces hidden as they broke open, shown again in a new game. */
  private readonly openedCoffers: THREE.Object3D[] = [];
  private gameId: number | null = null;
  private readonly root = new THREE.Group();
  private highlight_: Highlights | null = null;
  private highlightBoard: GameState['board'] | null = null;
  private board: GameState['board'] | null = null;
  private units: GameState['units'] = new Map();
  /** Where each figure stood in the last synced view, for picking a figure under the pointer. */
  private standing: GameState['figures'] = new Map();
  private speed = 1;
  private readonly shotGeometry = new THREE.SphereGeometry(SHOT_RADIUS, 12, 6);
  private readonly shotMaterial = new THREE.MeshBasicMaterial({ color: threeColor(SHOT_COLOR), toneMapped: false });

  constructor(
    private readonly table: FigureTableScene, private readonly cards: ReadonlyMap<string, UnitCard>,
    private readonly makeView: FigureViewFactory = newFigureView,
  ) {
    this.root.name = 'Figures';
    table.scene.add(this.root);
  }

  /** Stands the table as `view` has it. A `gameId` other than the last one starts a new table: every view is rebuilt. */
  sync(view: GameState, gameId?: number | null): void {
    if (gameId !== undefined && gameId !== this.gameId) {
      this.gameId = gameId;
      this.clear();
    }
    this.board = view.board;
    this.units = view.units;
    this.standing = view.figures;
    this.markBoard(view.board);
    for (const [id, v] of this.views) {
      const f = view.figures.get(id);
      const unit = f === undefined ? undefined : view.units.get(f.unitId);
      const was = this.built.get(id);
      if (f !== undefined && unit !== undefined && was !== undefined
        && was.unitId === f.unitId && was.cardId === unit.cardId && was.owner === unit.owner) continue;
      this.drop(id, v);
    }
    for (const f of view.figures.values()) {
      const v = this.views.get(f.id) ?? this.add(f);
      if (v !== null) this.stand(v, { hex: f.hex, tail: f.tail, facing: f.facing });
    }
    this.highlight(null);
  }

  /** What a pointer ray is tested against to find a figure under it (FigureView.cs gives each figure a pick capsule). */
  pickables(): readonly THREE.Object3D[] {
    return [this.root];
  }

  /**
   * The hex of the first figure on the table among `hits` (from a ray against `pickables`), as the last synced view has
   * it, or null. A tall miniature covers the hex behind it on screen, so a click on its body must mean its own hex. A
   * figure only counts if the ray meets it before `terrainDistance` (where the same ray enters the board): a figure
   * behind a hill or a raised column is hidden by it, and the terrain is what was clicked.
   */
  pickedHex(hits: readonly THREE.Intersection[], terrainDistance = Infinity): Hex | null {
    for (const hit of hits) {
      if (hit.distance >= terrainDistance) return null; // nearest first: the rest are further behind the terrain
      let id: number | null = null;
      let shown = true;
      for (let o: THREE.Object3D | null = hit.object; o !== null; o = o.parent) {
        if (!o.visible) shown = false;
        const fid = (o as Partial<FigureView>).figureId;
        if (typeof fid === 'number' && this.views.get(fid) === o) { id = fid; break; }
      }
      if (id === null || !shown) continue;
      const f = this.standing.get(id);
      if (f !== undefined) return f.hex;
    }
    return null;
  }

  /** Takes every figure off and shows every coffer and shrine as the map has them again: a new game. */
  clear(): void {
    for (const [id, v] of [...this.views]) this.drop(id, v);
    for (const piece of this.openedCoffers) piece.visible = true;
    this.openedCoffers.length = 0;
    this.table.terrain?.resetShrines();
    this.highlight(null);
  }

  tick(dt: number): void {
    for (const v of this.views.values()) v.tick(dt);
  }

  dispose(): void {
    for (const v of this.views.values()) v.dispose();
    this.views.clear();
    this.built.clear();
    this.highlight_?.dispose();
    this.highlight_ = null;
    this.root.removeFromParent();
    this.shotGeometry.dispose();
    this.shotMaterial.dispose();
  }

  // ---------- TableActor ----------

  top(hex: Hex): Vec3 {
    const w = hexToWorld(hex);
    const t = this.board === null ? undefined : tileAt(this.board, hex);
    return { x: w.x, y: t ? topY(t) : LEVEL_HEIGHT, z: w.z };
  }

  spot(hex: Hex, tail: Hex | null): Vec3 {
    const head = this.top(hex);
    if (tail === null) return head;
    const t = this.top(tail);
    return { x: (head.x + t.x) / 2, y: Math.max(head.y, t.y), z: (head.z + t.z) / 2 };
  }

  position(id: number): Vec3 | null {
    const v = this.views.get(id);
    return v === undefined || !v.visible ? null : { x: v.position.x, y: v.position.y, z: v.position.z };
  }

  height(id: number): number {
    return this.views.get(id)?.height ?? 1;
  }

  yaw(id: number): number | null {
    return this.views.get(id)?.model.rotation.y ?? null;
  }

  moveTo(id: number, p: Vec3): void {
    this.views.get(id)?.position.set(p.x, p.y, p.z);
  }

  setYaw(id: number, yaw: number): void {
    const v = this.views.get(id);
    if (v !== undefined && !v.large) v.model.rotation.y = yaw;
  }

  faceToward(id: number, p: Vec3): void {
    this.views.get(id)?.faceToward(p.x, p.z);
  }

  setPose(id: number, pose: Pose): void {
    const v = this.views.get(id);
    if (v !== undefined) this.stand(v, pose);
  }

  setScale(id: number, s: number): void {
    this.views.get(id)?.scale.setScalar(s);
  }

  tilt(id: number, radians: number): void {
    const m = this.views.get(id)?.model;
    if (m === undefined) return;
    m.rotation.order = 'YXZ'; // tip about its own side-to-side axis, after its turn
    m.rotation.x = -radians;
  }

  hide(id: number): void {
    const v = this.views.get(id);
    if (v !== undefined) {
      v.visible = false;
      v.setActive(false);
    }
  }

  animated(id: number): boolean {
    return this.views.get(id)?.animated ?? false;
  }

  deathSeconds(id: number): number {
    const v = this.views.get(id);
    return v === undefined ? 0 : v.deathSeconds * Math.max(v.speed, 0.01);
  }

  play(id: number, anim: 'idle' | 'walk' | 'hit' | 'death'): void {
    const v = this.views.get(id);
    if (v === undefined) return;
    if (anim === 'death') this.dead.add(id);
    else this.dead.delete(id);
    v.play(anim);
  }

  flash(id: number, color: Rgba): void {
    this.views.get(id)?.flash(color);
  }

  shot(): EffectHandle {
    const mesh = new THREE.Mesh(this.shotGeometry, this.shotMaterial);
    mesh.name = 'Shot';
    this.root.add(mesh);
    return { set: (p) => mesh.position.set(p.x, p.y, p.z), remove: () => mesh.removeFromParent() };
  }

  floatText(text: FloatText): EffectHandle {
    const sprite = textSprite(text.text, text.color);
    sprite.name = 'FloatingText';
    this.root.add(sprite);
    return {
      set: (p, alpha) => {
        sprite.position.set(p.x, p.y, p.z);
        sprite.material.opacity = alpha;
      },
      remove: () => {
        sprite.removeFromParent();
        sprite.material.map?.dispose();
        sprite.material.dispose();
      },
    };
  }

  highlight(area: readonly Hex[] | null): void {
    if (area === null) {
      this.highlight_?.clear();
      return;
    }
    if (this.board === null) return;
    if (this.highlight_ === null || this.highlightBoard !== this.board) {
      this.highlight_?.dispose();
      this.highlight_ = new Highlights(this.board);
      this.highlightBoard = this.board;
      this.table.scene.add(this.highlight_);
    }
    this.highlight_.show({ ...NO_INTENT.highlights, area: [...area] });
  }

  openCoffer(at: Hex, shrine: Shrine): void {
    // The coffer piece on the hex goes (the terrain was built from a board where it was still sealed), and a shrine
    // stone turns the hex into that shrine for good (EventPlayer.cs `Board.Refresh`).
    this.hideCoffer(at);
    if (shrine !== 'None') this.table.terrain?.setShrine(at, shrine);
  }

  raise(id: number, at: Hex, facing: number): boolean {
    const old = this.views.get(id);
    if (old !== undefined) {
      old.visible = true;
      this.stand(old, { hex: at, tail: null, facing });
      return true;
    }
    const unit = [...this.units.values()].find((u) => u.figureIds.includes(id));
    if (unit === undefined) return false;
    const v = this.add(figure(id, unit.id, at, 0, null, facing));
    if (v === null) return false;
    this.stand(v, { hex: at, tail: null, facing });
    return true;
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    for (const v of this.views.values()) v.speed = speed;
  }

  // ---------- helpers ----------

  /** Brings the coffers and shrines on the table in line with `board` (a skipped or instant batch, or a resync). */
  private markBoard(board: GameState['board']): void {
    const terrain = this.table.terrain;
    if (terrain === null) return;
    for (const t of board.tiles.values()) {
      if (!t.coffer) this.hideCoffer(t.hex);
      if (terrain.shrineAt(t.hex) !== t.shrine) terrain.setShrine(t.hex, t.shrine);
    }
  }

  private hideCoffer(at: Hex): void {
    const piece = this.table.terrain?.cofferAt(at);
    if (piece !== undefined && piece.visible) {
      piece.visible = false;
      this.openedCoffers.push(piece);
    }
  }

  private add(f: Figure): FigureView | null {
    const unit = this.units.get(f.unitId);
    const card = unit === undefined ? undefined : this.cards.get(unit.cardId);
    if (unit === undefined || card === undefined) return null;
    const v = this.makeView(f, card, playerColor(unit.owner));
    v.speed = this.speed;
    this.root.add(v);
    this.views.set(f.id, v);
    this.built.set(f.id, { unitId: f.unitId, cardId: unit.cardId, owner: unit.owner });
    return v;
  }

  private drop(id: number, v: FigureView): void {
    v.dispose();
    this.views.delete(id);
    this.built.delete(id);
    this.dead.delete(id);
  }

  private stand(v: FigureView, pose: Pose): void {
    v.visible = true;
    v.scale.setScalar(1);
    v.model.rotation.order = 'XYZ';
    v.model.rotation.x = 0;
    v.model.rotation.z = 0;
    const y = this.spot(pose.hex, pose.tail).y;
    v.setPose(pose.hex, pose.tail, pose.facing, y);
    // A figure that played its death holds its last frame: standing it again (raised, or a sync) returns it to idle.
    if (this.dead.delete(v.figureId)) v.play('idle');
  }
}

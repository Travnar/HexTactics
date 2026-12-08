// What the selected figure could do, drawn on the hex tops (Godot BoardView.Highlight, ShowFacingArrows and the
// HumanTurnController / MovePreviewController colors): a translucent hex disc with a darker rim per lit hex, flat
// facing arrows round a pinned destination, and a line of sight from attacker to target, green when clear and red when
// blocked. The pulsing ring under the active unit's figures belongs to each figure (`FigureView.setActive`), so it
// follows the figure as playback moves it. `show` takes `Intent.highlights` from turnIntent.ts as it is.
import * as THREE from 'three';
import { type Board, type Figure, type Hex, footprint, tileAt } from '@shackle/rules';
import type { Highlights as HighlightSet } from '../match/turnIntent';
import { HEX_SIZE, type Vec3, directionVector, hexToWorld, topCenter, topY } from './hexMath';
import { notchAngle } from './figures';
import { hexRing, threeColor } from './terrain';
import { type Rgba, type VisualCatalog, darkened, visualCatalog } from './visualCatalog';

/** The kinds of lit hex, in the order they are applied: a later kind wins a hex lit twice. */
export const HEX_KINDS = ['ready', 'selected', 'reachable', 'path', 'special', 'area', 'target', 'carry', 'setDown', 'carried'] as const;
export type HexKind = (typeof HEX_KINDS)[number];

/** A highlight disc's centre above the hex top (BoardView.cs HighlightLift). */
const HIGHLIGHT_LIFT = 0.03;
/** A facing arrow floats this far above the hex top, one hex size out from the centre. */
const ARROW_LIFT = 0.15;
const ARROW_SIZE = 0.32, ARROW_SIZE_CHOSEN = 0.42;
/** The line of sight runs between points this far above each figure's hex top (about chest height). */
const LOS_EYE = 0.6;
const LOS_RADIUS = 0.03;

/** Where the arrow for `facing` round `at` sits: just past the edge it points through (BoardView.FacingArrowSpot). */
export function facingArrowSpot(board: Board, at: Hex, facing: number): Vec3 {
  const top = topCenter(board, at);
  const d = directionVector(facing);
  return { x: top.x + d.x * HEX_SIZE, y: top.y + ARROW_LIFT, z: top.z + d.z * HEX_SIZE };
}

function colorOf(kind: HexKind, c: VisualCatalog): Rgba {
  switch (kind) {
    case 'ready':
    case 'selected': return c.SELECT_HIGHLIGHT;
    case 'reachable': return c.MOVE_HIGHLIGHT;
    case 'path': return c.PATH_HIGHLIGHT;
    case 'special': return c.SPECIAL_HIGHLIGHT;
    case 'area':
    case 'target': return c.ATTACK_HIGHLIGHT;
    case 'carry':
    case 'setDown': return c.CARRY_HIGHLIGHT;
    case 'carried': return c.CARRIED_HIGHLIGHT;
  }
}

/** A flat arrow on the XZ plane pointing along +Z, centred on its middle. */
function arrowGeometry(size: number): THREE.BufferGeometry {
  const shape = new THREE.Shape([
    new THREE.Vector2(-size / 2, -size / 2), new THREE.Vector2(size / 2, -size / 2), new THREE.Vector2(0, size / 2),
  ]);
  return new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).rotateY(Math.PI);
}

export type ShowOptions = {
  /** The shown view's figures, for `ready` and `targets` (ids missing from it, such as a figure just destroyed, are skipped). */
  readonly figures?: ReadonlyMap<number, Figure>;
  /** Whether the line of sight in `los` is clear (green) or blocked (red); the caller asks the rules. Default clear. */
  readonly losClear?: boolean;
};

/** The highlights on the board: `show` replaces them all, `clear` removes them. */
export class Highlights extends THREE.Group {
  private readonly disc: THREE.BufferGeometry;
  private readonly rim: THREE.BufferGeometry;
  private readonly arrow: THREE.BufferGeometry;
  private readonly arrowChosen: THREE.BufferGeometry;
  private readonly discMaterials = new Map<HexKind, THREE.Material>();
  private readonly rimMaterials = new Map<HexKind, THREE.Material>();
  private readonly arrowMaterial: THREE.MeshBasicMaterial;
  private readonly arrowChosenMaterial: THREE.MeshBasicMaterial;
  private readonly losMaterials: { clear: THREE.MeshBasicMaterial; blocked: THREE.MeshBasicMaterial };
  private readonly lit = new Map<string, { hex: Hex; kind: HexKind }>();
  private losLine: THREE.Mesh | null = null;
  private losState: 'clear' | 'blocked' | null = null;
  private arrowCount = 0;

  constructor(readonly board: Board, private readonly catalog: VisualCatalog = visualCatalog) {
    super();
    this.name = 'Highlights';
    // A pointy-top hexagon a little inside the hex (BoardView's 0.8 disc), and its darker rim band.
    this.disc = new THREE.CircleGeometry(HEX_SIZE * 0.8, 6, Math.PI / 6).rotateX(-Math.PI / 2);
    this.rim = hexRing(HEX_SIZE * 0.7, HEX_SIZE * 0.8);
    this.arrow = arrowGeometry(ARROW_SIZE);
    this.arrowChosen = arrowGeometry(ARROW_SIZE_CHOSEN);
    const unlit = (color: Rgba, opts: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({
        color: threeColor(color), opacity: color.a, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...opts,
      });
    for (const kind of HEX_KINDS) {
      const color = colorOf(kind, catalog);
      this.discMaterials.set(kind, unlit(color, { polygonOffset: true, polygonOffsetFactor: -2 }));
      this.rimMaterials.set(kind, unlit({ ...darkened(color, 0.45), a: 0.95 }, { polygonOffset: true, polygonOffsetFactor: -3 }));
    }
    this.arrowMaterial = unlit(catalog.FACING_ARROW, { depthTest: false });
    this.arrowChosenMaterial = unlit(catalog.FACING_ARROW_CHOSEN, { depthTest: false });
    this.losMaterials = { clear: unlit(catalog.LOS_CLEAR, { depthTest: false }), blocked: unlit(catalog.LOS_BLOCKED, { depthTest: false }) };
  }

  /** Shows `h` (an `Intent.highlights`) in place of whatever was shown. */
  show(h: HighlightSet, options: ShowOptions = {}): void {
    this.clear();
    const figureHexes = (ids: readonly number[]): Hex[] =>
      ids.flatMap((id) => {
        const f = options.figures?.get(id);
        return f ? [...footprint(f)] : [];
      });
    const sets: Record<HexKind, readonly Hex[]> = {
      ready: figureHexes(h.ready), selected: h.selected, reachable: h.reachable, path: h.path, special: h.specialTargets,
      area: h.area, target: figureHexes(h.targets), carry: h.carry, setDown: h.setDown, carried: h.carried,
    };
    for (const kind of HEX_KINDS)
      for (const hex of sets[kind]) if (tileAt(this.board, hex)) this.lit.set(`${hex.q},${hex.r}`, { hex, kind });
    for (const { hex, kind } of this.lit.values()) {
      const t = tileAt(this.board, hex)!;
      const w = hexToWorld(hex);
      const disc = new THREE.Mesh(this.disc, this.discMaterials.get(kind));
      disc.position.set(w.x, topY(t) + HIGHLIGHT_LIFT, w.z);
      disc.renderOrder = 3;
      const rim = new THREE.Mesh(this.rim, this.rimMaterials.get(kind));
      rim.position.y = 0.002;
      rim.renderOrder = 3;
      disc.add(rim);
      disc.userData = { hex, kind };
      this.add(disc);
    }

    if (h.facingAt && tileAt(this.board, h.facingAt)) {
      for (const f of h.facings) {
        const chosen = f === h.facing;
        const arrow = new THREE.Mesh(chosen ? this.arrowChosen : this.arrow, chosen ? this.arrowChosenMaterial : this.arrowMaterial);
        const at = facingArrowSpot(this.board, h.facingAt, f);
        arrow.position.set(at.x, at.y, at.z);
        arrow.rotation.y = notchAngle(f);
        arrow.renderOrder = 6;
        arrow.name = 'FacingArrow';
        arrow.userData = { facing: f };
        this.add(arrow);
        this.arrowCount++;
      }
    }

    if (h.los) {
      const [a, b] = h.los.map((x) => topCenter(this.board, x)) as [Vec3, Vec3];
      const from = new THREE.Vector3(a.x, a.y + LOS_EYE, a.z), to = new THREE.Vector3(b.x, b.y + LOS_EYE, b.z);
      const length = from.distanceTo(to);
      if (length > 1e-6) {
        this.losState = options.losClear === false ? 'blocked' : 'clear';
        // A thin rod from eye to eye: GL lines are one pixel wide on most browsers.
        const g = new THREE.CylinderGeometry(LOS_RADIUS, LOS_RADIUS, length, 8, 1).rotateX(Math.PI / 2);
        this.losLine = new THREE.Mesh(g, this.losMaterials[this.losState]);
        this.losLine.name = 'LineOfSight';
        this.losLine.position.copy(from).add(to).multiplyScalar(0.5);
        this.losLine.lookAt(to);
        this.losLine.renderOrder = 5;
        this.add(this.losLine);
      }
    }
  }

  /** Removes every highlight. */
  override clear(): this {
    this.losLine?.geometry.dispose();
    this.losLine = null;
    this.losState = null;
    this.lit.clear();
    this.arrowCount = 0;
    return super.clear();
  }

  /** How many hexes are lit as `kind`, or (for 'arrow') how many facing arrows show. For tests and dev checks. */
  litCount(kind: HexKind | 'arrow'): number {
    if (kind === 'arrow') return this.arrowCount;
    let n = 0;
    for (const l of this.lit.values()) if (l.kind === kind) n++;
    return n;
  }

  /** The line of sight's color, or null with none shown. */
  losColor(): 'clear' | 'blocked' | null {
    return this.losState;
  }

  /** The facing arrows showing, with the facing each stands for (for picking them). */
  arrows(): readonly THREE.Object3D[] {
    return this.children.filter((o) => o.name === 'FacingArrow');
  }

  dispose(): void {
    this.clear();
    for (const g of [this.disc, this.rim, this.arrow, this.arrowChosen]) g.dispose();
    for (const m of [...this.discMaterials.values(), ...this.rimMaterials.values()]) m.dispose();
    for (const m of [this.arrowMaterial, this.arrowChosenMaterial, this.losMaterials.clear, this.losMaterials.blocked]) m.dispose();
    this.removeFromParent();
  }
}

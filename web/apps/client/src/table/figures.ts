// The figures on the table, after Godot FigureView.cs, SceneModels.cs and FigureModels.cs. Each figure is a miniature
// standing on a base in its owner's color, with a darker rim and a pale facing notch at the front. A KayKit character
// (with its hand-slot weapons, the weathered-paint tweak and the shared rigs' idle, walk, hit and death clips) or a
// primitive figure built here: the generic hero or squad figure, or Ruinmaw, a hunched beast on a two-hex oval base.
// The model choice is `modelFor` in the visual catalog. Playback moves a figure with `setPose`, animates it with `play`
// and tints it with `flash`; `tick` runs its animations, idle bob, flash fade and active-ring pulse.
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Figure, Hex, UnitCard } from '@shackle/rules';
import { ACTIVE_RING_PULSE, ANIM_BLEND, DEATH_CLIP_SHARE, FLASH_FADE, IDLE_BOB_PERIOD } from '../playback/pacing';
import { loadGltf, loadModel } from './gltf';
import { HEX_SIZE, directionVector, hexToWorld } from './hexMath';
import { threeColor } from './terrain';
import { type ModelSpec, type Rgba, type VisualCatalog, darkened, lightened, visualCatalog } from './visualCatalog';

export { KAYKIT_DIR, modelFor } from './visualCatalog';
export type { ModelSpec } from './visualCatalog';

export type FigureAnim = 'idle' | 'walk' | 'hit' | 'death';

/** The base's thickness; the model stands on top of it. */
export const BASE_HEIGHT = 0.065;
/** KayKit characters are about 2.4 tall at rest; they are scaled to these heights, on bases of these radii. */
const KAYKIT_REST_HEIGHT = 2.4;
const KAYKIT_SIZE = { Hero: { height: 1.15, radius: 0.38 }, Squad: { height: 0.85, radius: 0.27 } } as const;
/** How much bigger a large figure's model is than its card's ordinary one. */
export const LARGE_SCALE = 1.45;
/**
 * Every figure, base and model together, is this much bigger than Godot's (the sizes above are Godot's). At Godot's
 * size a hero's base covered under half of its hex and the miniatures read as specks on the table; at this size a
 * single-hex base about fills its hex, as a tabletop miniature's does. Web only: a deliberate change from Godot.
 */
export const FIGURE_SCALE = 1.6;
/** Ruinmaw, built in primitives at its full size, is grown by this (less than the rest, so it stays on its two hexes). */
export const RUINMAW_SCALE = 1.3;
/** A large figure's oval base: each end's radius. */
export const LONG_BASE_RADIUS = 0.6;
/** Centre to centre of neighbouring hexes. */
const SPAN = HEX_SIZE * Math.sqrt(3);
/** How far a primitive figure bobs, from its lowest to its highest point. */
const BOB_AMPLITUDE = 0.03;
/** The facing notch: a flat pale wedge on the base's front edge, this wide and this long, poking out this far. */
const NOTCH_WIDTH = 0.2, NOTCH_LENGTH = 0.18, NOTCH_OUT = 0.08;

/** The yaw (radians about +Y; 0 faces +Z) that points along `facing`, toward the neighbour in that direction. */
export function notchAngle(facing: number): number {
  const d = directionVector(facing);
  return Math.atan2(d.x, d.z);
}

/** The ring pulse at `seconds`, 0..1 over `ACTIVE_RING_PULSE` (FigureView.cs `_Process`). */
export function ringPulse(seconds: number): number {
  return 0.5 + 0.5 * Math.sin((seconds * Math.PI * 2) / ACTIVE_RING_PULSE);
}

// ---------- geometry helpers ----------

const DEG = Math.PI / 180;
type V3 = readonly [number, number, number];

/** Godot's PrismMesh: a triangular prism, point up (+Y), flat side down, `size.z` thick, centred on the origin. */
function prismGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(-w / 2, -h / 2), new THREE.Vector2(w / 2, -h / 2), new THREE.Vector2(0, h / 2)]);
  return new THREE.ExtrudeGeometry(shape, { depth: d, bevelEnabled: false }).translate(0, 0, -d / 2);
}

/** A flat stadium on the XZ plane, long along Z: two half-discs of `radius` whose centres are `length` apart. */
function stadiumShape(radius: number, length: number): THREE.Shape {
  const s = new THREE.Shape();
  const h = length / 2;
  s.absarc(0, h, radius, 0, Math.PI, false);
  s.absarc(0, -h, radius, Math.PI, Math.PI * 2, false);
  s.closePath();
  return s;
}

/** A stadium slab `thickness` tall, standing on y = 0. Shape y becomes world -z, so the slab is mirrored back to +Z. */
function stadiumGeometry(radius: number, length: number, thickness: number): THREE.BufferGeometry {
  return new THREE.ExtrudeGeometry(stadiumShape(radius, length), { depth: thickness, bevelEnabled: false, curveSegments: 16 })
    .rotateX(-Math.PI / 2);
}

/** A flat ring band on the XZ plane (the stadium's outline when `length` > 0). */
function bandGeometry(inner: number, outer: number, length = 0): THREE.BufferGeometry {
  const shape = stadiumShape(outer, length);
  shape.holes.push(new THREE.Path(stadiumShape(inner, length).getPoints(32).reverse()));
  return new THREE.ShapeGeometry(shape, 32).rotateX(-Math.PI / 2);
}

// ---------- the primitive kit ----------

/** Builds a primitive miniature: each part's geometry and every material belong to this one figure. */
class Kit {
  readonly body = new THREE.Group();
  private readonly cache = new Map<string, THREE.Material>();

  constructor(
    private readonly owned: { geometries: THREE.BufferGeometry[]; materials: THREE.MeshStandardMaterial[] },
    private readonly owner: Rgba,
    private readonly faction: Rgba,
    private readonly c: VisualCatalog,
  ) {
    this.body.name = 'Body';
  }

  private mat(key: string, color: Rgba, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
    let m = this.cache.get(key) as THREE.MeshStandardMaterial | undefined;
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: threeColor(color), roughness: 0.8, metalness: 0, ...opts });
      this.cache.set(key, m);
      this.owned.materials.push(m);
    }
    return m;
  }

  // The palette (FigureModels.cs Kit).
  get Owner() { return this.mat('owner', this.owner); }
  get Body() { return this.mat('body', this.faction); }
  /** A beast's hide: the faction color, weathered darker. */
  get Hide() { return this.mat('hide', darkened(this.faction, 0.3), { roughness: 0.9 }); }
  get Dark() { return this.mat('dark', darkened(this.faction, 0.5)); }
  get Light() { return this.mat('light', lightened(this.faction, 0.35)); }
  get Metal() { return this.mat('metal', this.c.MODEL_METAL, { metalness: 0.6, roughness: 0.45 }); }
  get Skin() { return this.mat('skin', this.c.MODEL_SKIN); }
  get Bone() { return this.mat('bone', this.c.MODEL_BONE, { roughness: 0.6 }); }
  get Black() { return this.mat('black', { r: 0.06, g: 0.06, b: 0.07, a: 1 }); }
  get Glow() { return this.mat('glow', this.owner, { emissive: threeColor(lightened(this.owner, 0.3)), emissiveIntensity: 1.6 }); }

  private add(g: THREE.BufferGeometry, m: THREE.Material, at: V3, rot?: V3, scale?: V3): THREE.Mesh {
    this.owned.geometries.push(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(...at);
    if (rot) mesh.rotation.set(rot[0] * DEG, rot[1] * DEG, rot[2] * DEG, 'YXZ'); // Godot's rotation order
    if (scale) mesh.scale.set(...scale);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.body.add(mesh);
    return mesh;
  }

  box(size: V3, m: THREE.Material, at: V3, rot?: V3): THREE.Mesh {
    return this.add(new THREE.BoxGeometry(...size), m, at, rot);
  }
  cylinder(top: number, bottom: number, height: number, m: THREE.Material, at: V3, rot?: V3, scale?: V3): THREE.Mesh {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, 12, 1), m, at, rot, scale);
  }
  sphere(radius: number, m: THREE.Material, at: V3, scale?: V3): THREE.Mesh {
    return this.add(new THREE.SphereGeometry(radius, 14, 8), m, at, undefined, scale);
  }
  prism(size: V3, m: THREE.Material, at: V3, rot?: V3): THREE.Mesh {
    return this.add(prismGeometry(...size), m, at, rot);
  }
  /** A ring lying flat (in the XZ plane) before rotation, as Godot's TorusMesh. */
  torus(inner: number, outer: number, m: THREE.Material, at: V3, rot?: V3): THREE.Mesh {
    const g = new THREE.TorusGeometry((inner + outer) / 2, (outer - inner) / 2, 6, 16).rotateX(Math.PI / 2);
    return this.add(g, m, at, rot);
  }
}

/** FigureModels.cs GenericHero. Returns the model's height and its base radius. */
function genericHero(k: Kit): { height: number; radius: number } {
  const y = BASE_HEIGHT;
  k.cylinder(0.16, 0.28, 0.75, k.Body, [0, y + 0.375, 0]);
  k.sphere(0.14, k.Skin, [0, y + 0.88, 0]);
  k.cylinder(0.15, 0.15, 0.06, k.Owner, [0, y + 0.98, 0]);
  return { height: y + 1.05, radius: 0.36 };
}

/** FigureModels.cs GenericSquad. */
function genericSquad(k: Kit): { height: number; radius: number } {
  const y = BASE_HEIGHT;
  k.cylinder(0.11, 0.2, 0.52, k.Body, [0, y + 0.26, 0]);
  k.sphere(0.1, k.Skin, [0, y + 0.62, 0]);
  return { height: y + 0.72, radius: 0.28 };
}

/**
 * Ruinmaw, a placeholder in primitives: a great hunched beast on all fours, facing +Z along its two-hex base. Long
 * forelimbs on knuckled fists lift a massive humped back over a low, heavy head with a slung jaw, tusks and swept-back
 * horns; its hindquarters sit low, with a ridge of bone spurs down the spine and a thick tail. A broken shackle still
 * hangs on one wrist, and its eyes glow in the owner's color.
 */
function ruinmaw(k: Kit): { height: number; radius: number } {
  const y = 0.06; // the oval base's top
  const hide = k.Hide, belly = k.Body, dark = k.Dark;
  // Forelimbs: long and bowed, on knuckled fists.
  for (const s of [1, -1]) {
    k.cylinder(0.12, 0.15, 0.62, dark, [s * 0.36, y + 0.42, 0.5], [12, 0, s * 8]);
    k.sphere(0.17, hide, [s * 0.38, y + 0.74, 0.44], [1, 1.1, 1]); // shoulder
    k.sphere(0.13, dark, [s * 0.33, y + 0.1, 0.58], [1.2, 0.75, 1.3]); // fist
    for (const kx of [-0.06, 0, 0.06]) k.sphere(0.035, k.Bone, [s * 0.33 + kx, y + 0.06, 0.72]); // claws
  }
  // Hind legs: short, thick haunches over splayed feet.
  for (const s of [1, -1]) {
    k.sphere(0.2, hide, [s * 0.27, y + 0.46, -0.62], [0.9, 1.15, 1.2]); // haunch
    k.cylinder(0.09, 0.12, 0.34, dark, [s * 0.29, y + 0.17, -0.52], [-20, 0, 0]);
    k.sphere(0.1, dark, [s * 0.29, y + 0.05, -0.42], [1.1, 0.6, 1.5]); // foot
  }
  // The trunk: hindquarters low, rising to a great hump over the shoulders.
  k.sphere(0.36, hide, [0, y + 0.62, -0.45], [1.05, 0.85, 1.1]);
  k.sphere(0.42, hide, [0, y + 0.8, 0.0], [1.0, 0.9, 1.25]);
  k.sphere(0.46, hide, [0, y + 1.02, 0.3], [1.15, 0.95, 0.95]); // the hump
  k.sphere(0.3, belly, [0, y + 0.55, 0.05], [1.1, 0.6, 1.6]); // pale underbelly
  // War paint across the hump, in the owner's color.
  for (const z of [0.15, 0.35]) k.box([0.86, 0.05, 0.07], k.Owner, [0, y + 1.2, z], [z > 0.2 ? -18 : -8, 0, 0]);
  // Spine ridge: bone spurs from the hump down to the tail.
  ([[1.46, 0.28, 0.2], [1.4, 0.05, 0.17], [1.28, -0.2, 0.14], [1.08, -0.42, 0.12], [0.94, -0.62, 0.1]] as const)
    .forEach(([sy, z, h]) => k.cylinder(0, 0.06, h, k.Bone, [0, y + sy - 0.08, z], [-25, 0, 0]));
  // Tail: three tapering segments drooping behind.
  k.cylinder(0.09, 0.13, 0.36, hide, [0, y + 0.6, -0.86], [-60, 0, 0]);
  k.cylinder(0.06, 0.09, 0.32, hide, [0, y + 0.44, -1.12], [-75, 0, 0]);
  k.cylinder(0.02, 0.06, 0.28, dark, [0, y + 0.36, -1.36], [-85, 0, 0]);
  // The head: low and forward under the hump, with a heavy brow and a slung jaw.
  k.sphere(0.2, hide, [0, y + 0.82, 0.66], [1.1, 0.95, 1.0]); // neck
  k.sphere(0.21, hide, [0, y + 0.78, 0.9], [1.15, 0.9, 1.25]);
  k.box([0.36, 0.08, 0.16], dark, [0, y + 0.9, 0.98], [-10, 0, 0]); // brow
  k.box([0.3, 0.1, 0.3], dark, [0, y + 0.6, 0.98], [12, 0, 0]); // jaw
  k.sphere(0.11, dark, [0, y + 0.72, 1.12], [1.2, 0.8, 1]); // snout
  for (const s of [1, -1]) {
    k.sphere(0.035, k.Glow, [s * 0.1, y + 0.84, 1.1]); // eyes
    k.cylinder(0, 0.04, 0.2, k.Bone, [s * 0.12, y + 0.7, 1.12], [-30, 0, s * -15]); // tusks
    k.cylinder(0.015, 0.07, 0.4, k.Bone, [s * 0.22, y + 1.02, 0.78], [-55, 0, s * -35]); // horns, swept back
  }
  // A broken shackle on the right wrist, a snapped link hanging off it.
  k.torus(0.13, 0.18, k.Metal, [-0.36, y + 0.28, 0.54]);
  k.torus(0.03, 0.06, k.Metal, [-0.47, y + 0.18, 0.56], [90, 0, 20]);
  return { height: y + 1.5, radius: LONG_BASE_RADIUS };
}

// ---------- KayKit loading ----------

type Clips = ReadonlyMap<FigureAnim, THREE.AnimationClip>;
let rigClips: Promise<Map<string, THREE.AnimationClip>> | null = null;
const retargeted = new Map<string, Clips>();

/** The clips the view uses, from the two shared rigs; idle and walk loop (SceneModels.cs LoadAnimations). */
function loadRigClips(c: VisualCatalog): Promise<Map<string, THREE.AnimationClip>> {
  rigClips ??= Promise.all(c.KAYKIT_RIGS.map(async (rig) => {
    const gltf = await loadGltf(c.KAYKIT_DIR + rig.file);
    return rig.clips.map((name) => {
      const clip = gltf.animations.find((a) => a.name === name);
      if (!clip) throw new Error(`${rig.file} has no clip ${name}`);
      return [name, clip] as const;
    });
  })).then((lists) => new Map(lists.flat()));
  rigClips.catch(() => { rigClips = null; });
  return rigClips;
}

/** The rig clips cut down to the tracks whose bones this character has (the same names, as Godot retargets by name). */
function retarget(body: string, character: THREE.Object3D, clips: Map<string, THREE.AnimationClip>, c: VisualCatalog): Clips {
  const cached = retargeted.get(body);
  if (cached) return cached;
  const names = new Set<string>();
  character.traverse((o) => names.add(o.name));
  const out = new Map<FigureAnim, THREE.AnimationClip>();
  for (const anim of ['idle', 'walk', 'hit', 'death'] as const) {
    const source = clips.get(c.KAYKIT_CLIPS[anim])!;
    const tracks = source.tracks.filter((t) => names.has(THREE.PropertyBinding.parseTrackName(t.name).nodeName));
    out.set(anim, new THREE.AnimationClip(source.name, source.duration, tracks));
  }
  retargeted.set(body, out);
  return out;
}

/** A hand slot bone by its glTF name (the loader strips the dot: `handslot.r` → `handslotr`). */
function handSlot(character: THREE.Object3D, name: string): THREE.Object3D | undefined {
  return character.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name)) ?? character.getObjectByName(name);
}

// ---------- the figure ----------

/**
 * One figure on the table. Its origin is where it stands: the top of its hex, or for a large figure halfway between
 * its head and tail. Built at once with its base; a KayKit model arrives when loaded (`ready`).
 */
export class FigureView extends THREE.Group {
  readonly figureId: number;
  /** The top of the model above the figure's origin (for labels and order markers). */
  height: number;
  /** The base's radius (a large figure's: each end of its oval). Set once the model is known; read-only to callers. */
  radius: number;
  readonly large: boolean;
  /** True when the model has its own animations (walk, hit, death); playback moves and topples a primitive whole. */
  animated = false;
  /** Resolves when the model is on its base (at once for a primitive; a failed KayKit load falls back to one). */
  readonly ready: Promise<void>;
  /** The game speed: animations and the flash fade run this much faster. */
  speed = 1;

  /** Turned to face; playback may tilt it to topple a primitive figure. */
  readonly model = new THREE.Group();
  private readonly footing = new THREE.Group();
  private readonly notchPivot = new THREE.Group();
  private readonly activeRing: THREE.Mesh;
  private readonly activeMaterial: THREE.MeshBasicMaterial;
  private readonly ringScale: { x: number; z: number };
  private readonly owned = { geometries: [] as THREE.BufferGeometry[], materials: [] as THREE.MeshStandardMaterial[] };
  private readonly baseColors: THREE.Color[] = [];
  private baseRim!: THREE.Mesh;
  private baseTop!: THREE.Mesh;
  private notch!: THREE.Mesh;
  /** The base's, ring's and notch's current shapes (replaced by `sizeFooting`). */
  private readonly footingGeometries: THREE.BufferGeometry[] = [];
  /** Materials disposed with the figure that a flash leaves alone (the notch). */
  private readonly unflashed: THREE.Material[] = [];
  private bob: THREE.Object3D | null = null;
  private readonly phase: number;
  private time = 0;
  private flashFrom: THREE.Color | null = null;
  private flashT = 0;
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<FigureAnim, THREE.AnimationAction>();
  private current: THREE.AnimationAction | null = null;
  private pending: FigureAnim = 'idle';
  private character: THREE.Object3D | null = null;
  private disposed = false;

  constructor(figure: Figure, card: UnitCard, ownerColor: Rgba, private readonly catalog: VisualCatalog = visualCatalog) {
    super();
    const c = catalog;
    this.name = `Figure${figure.id}`;
    this.figureId = figure.id;
    this.large = figure.tail !== null;
    // A fixed phase per figure id, so primitive figures don't bob in step (FigureView.cs).
    this.phase = ((Math.imul(figure.id + 1, 2654435761) >>> 0) / 2 ** 32) * Math.PI * 2;
    this.footing.name = 'Footing';
    this.model.name = 'Model';
    this.notchPivot.name = 'Facing';
    this.add(this.footing, this.model, this.notchPivot);

    const spec: ModelSpec = c.modelFor(card.id, card.kind);
    const kaykit = 'body' in spec ? spec : null;
    const size = kaykit ? KAYKIT_SIZE[card.kind] : this.buildPrimitive(spec as { primitive: 'hero' | 'squad' | 'ruinmaw' }, card, ownerColor);
    const grow = 'primitive' in spec && spec.primitive === 'ruinmaw' ? RUINMAW_SCALE
      : this.large ? LARGE_SCALE * FIGURE_SCALE : FIGURE_SCALE;
    this.model.scale.setScalar(grow);
    this.radius = this.large ? LONG_BASE_RADIUS : size.radius * grow;
    this.height = size.height * grow;

    this.buildBase(ownerColor);
    this.buildNotch();
    this.activeMaterial = new THREE.MeshBasicMaterial({
      color: threeColor(lightened(ownerColor, c.ACTIVE_RING_LIGHTEN)), transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.activeRing = new THREE.Mesh(undefined, this.activeMaterial);
    this.activeRing.name = 'ActiveRing';
    this.activeRing.position.y = 0.06;
    this.activeRing.renderOrder = 4;
    this.activeRing.visible = false;
    this.ringScale = { x: 1, z: 1 };
    this.footing.add(this.activeRing);
    this.sizeFooting();

    this.ready = kaykit ? this.loadKayKit(kaykit, card, ownerColor, size) : Promise.resolve();
    this.setPose(figure.hex, figure.tail, figure.facing, 0);
    this.applyBob();
  }

  /** Stands the figure on `hex` (and a large figure's tail on `tail`), facing `facing`, its base at height `heightY`. */
  setPose(hex: Hex, tail: Hex | null, facing: number, heightY: number): void {
    const head = hexToWorld(hex);
    const yaw = notchAngle(facing);
    if (tail) {
      const t = hexToWorld(tail);
      this.position.set((head.x + t.x) / 2, heightY, (head.z + t.z) / 2);
      const along = Math.hypot(head.x - t.x, head.z - t.z) > 1e-6 ? Math.atan2(head.x - t.x, head.z - t.z) : yaw;
      this.footing.rotation.y = along;
      this.model.rotation.set(0, along, 0);
      this.notchPivot.position.set(Math.sin(along) * SPAN / 2, 0, Math.cos(along) * SPAN / 2);
    } else {
      this.position.set(head.x, heightY, head.z);
      this.footing.rotation.y = yaw;
      this.model.rotation.set(0, yaw, 0);
      this.notchPivot.position.set(0, 0, 0);
    }
    this.notchPivot.rotation.y = yaw;
  }

  /** Turns the model (not its base or notch) toward a table point, as for an attack; `setPose` turns it back. */
  faceToward(x: number, z: number): void {
    if (this.large) return;
    const dx = x - this.position.x, dz = z - this.position.z;
    if (dx * dx + dz * dz < 1e-8) return;
    this.model.rotation.set(0, Math.atan2(dx, dz), 0);
  }

  /** Plays one of the model's own animations; a primitive figure has none. A hit goes back to idle; death holds. */
  play(anim: FigureAnim): void {
    this.pending = anim;
    if (!this.mixer) return;
    const next = this.actions.get(anim);
    if (!next) return;
    const blend = ANIM_BLEND[anim] / Math.max(this.speed, 0.01);
    next.reset();
    next.enabled = true;
    next.setEffectiveTimeScale(1).setEffectiveWeight(1);
    next.play();
    if (this.current && this.current !== next) this.current.crossFadeTo(next, blend, false);
    this.current = next;
  }

  /** How long the death animation takes at the current speed (0 for a figure without one). */
  get deathSeconds(): number {
    const death = this.actions.get('death');
    return death ? (death.getClip().duration * DEATH_CLIP_SHARE) / Math.max(this.speed, 0.01) : 0;
  }

  /** Tints every material with `color`, then fades each back to its own color over `FLASH_FADE`. */
  flash(color: Rgba): void {
    this.flashFrom = threeColor(color);
    this.flashT = 0;
    this.applyFlash();
  }

  /** A pulsing ring in a light tint of the owner's color round the base: this figure's unit is taking its turn. */
  setActive(on: boolean): void {
    this.activeRing.visible = on;
  }

  get active(): boolean {
    return this.activeRing.visible;
  }

  /** Advances animations, the idle bob, a flash and the active ring by `dt` seconds. */
  tick(dt: number): void {
    this.time += dt;
    this.applyBob();
    if (this.activeRing.visible) {
      const pulse = ringPulse(this.time);
      const s = 1 + 0.08 * pulse;
      this.activeRing.scale.set(s * this.ringScale.x, 1, s * this.ringScale.z);
      this.activeMaterial.opacity = 0.6 + 0.4 * pulse;
    }
    if (this.flashFrom) {
      this.flashT += (dt * this.speed) / FLASH_FADE;
      this.applyFlash();
    }
    this.mixer?.update(dt * this.speed);
  }

  dispose(): void {
    this.disposed = true;
    this.removeFromParent();
    if (this.mixer) {
      this.mixer.stopAllAction();
      if (this.character) this.mixer.uncacheRoot(this.character);
      this.mixer.removeEventListener('finished', this.onFinished);
    }
    // SkeletonUtils.clone gives each character its own skeletons, whose bone textures are this figure's.
    this.character?.traverse((o) => {
      if (o instanceof THREE.SkinnedMesh) o.skeleton.dispose();
    });
    for (const g of this.owned.geometries) g.dispose();
    for (const g of this.footingGeometries) g.dispose();
    for (const m of this.owned.materials) m.dispose();
    for (const m of this.unflashed) m.dispose();
    this.activeMaterial.dispose();
    this.clear();
  }

  // ---------- building ----------

  private own<T extends THREE.BufferGeometry>(g: T): T {
    this.owned.geometries.push(g);
    return g;
  }

  /**
   * A material of this figure that a flash tints. Its own color is recorded the first time it is seen, which is
   * before any flash can touch it (a later call, mid-flash, never records the flash color as its own).
   */
  private flashable(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    let i = this.owned.materials.indexOf(m);
    if (i < 0) i = this.owned.materials.push(m) - 1;
    this.baseColors[i] ??= m.color.clone();
    return m;
  }

  private buildPrimitive(spec: { primitive: 'hero' | 'squad' | 'ruinmaw' }, card: UnitCard, owner: Rgba): { height: number; radius: number } {
    const k = new Kit(this.owned, owner, this.catalog.factionColor(card.faction), this.catalog);
    const size = spec.primitive === 'ruinmaw' ? ruinmaw(k) : spec.primitive === 'hero' ? genericHero(k) : genericSquad(k);
    if (spec.primitive === 'ruinmaw') k.body.name = 'Ruinmaw';
    this.model.add(k.body);
    this.bob = k.body;
    for (const m of this.owned.materials) this.flashable(m);
    return size;
  }

  /** The base: a disc in the owner's color on a darker rim, or for a large figure an oval reaching over both hexes. */
  private buildBase(owner: Rgba): void {
    const c = this.catalog;
    const rim = this.flashable(new THREE.MeshStandardMaterial({ color: threeColor(darkened(owner, c.BASE_RIM_DARKEN)), roughness: 0.8 }));
    const top = this.flashable(new THREE.MeshStandardMaterial({ color: threeColor(owner), roughness: 0.7 }));
    this.baseRim = new THREE.Mesh(undefined, rim);
    this.baseTop = new THREE.Mesh(undefined, top);
    this.baseRim.name = 'BaseRim';
    this.baseTop.name = 'BaseTop';
    for (const m of [this.baseRim, this.baseTop]) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.footing.add(m);
    }
  }

  /**
   * Shapes the base, the notch's place and the active ring for the current `radius`: at construction, and again if a
   * failed KayKit load falls back to a primitive figure of another size. A large figure's oval doesn't change.
   */
  private sizeFooting(): void {
    for (const g of this.footingGeometries) g.dispose();
    this.footingGeometries.length = 0;
    const own = <T extends THREE.BufferGeometry>(g: T): T => (this.footingGeometries.push(g), g);
    const r = this.radius;
    if (this.large) {
      this.baseRim.geometry = own(stadiumGeometry(LONG_BASE_RADIUS + 0.02, SPAN, 0.06));
      this.baseTop.geometry = own(stadiumGeometry(LONG_BASE_RADIUS - 0.04, SPAN, 0.01));
      this.baseRim.position.y = 0;
      this.baseTop.position.y = 0.06;
    } else {
      this.baseRim.geometry = own(new THREE.CylinderGeometry(r, r + 0.02, BASE_HEIGHT, 32, 1));
      this.baseTop.geometry = own(new THREE.CylinderGeometry(r - 0.04, r - 0.04, 0.01, 32, 1));
      this.baseRim.position.y = BASE_HEIGHT / 2;
      this.baseTop.position.y = BASE_HEIGHT + 0.004;
    }
    this.activeRing.geometry = own(bandGeometry(r + 0.07, r + 0.16, this.large ? SPAN : 0));
    this.notch.position.set(0, (this.large ? 0.06 : BASE_HEIGHT) + 0.012, r + NOTCH_OUT - NOTCH_LENGTH);
  }

  /** The facing notch: a flat pale wedge on the front edge of the base, its point a little past the rim. */
  private buildNotch(): void {
    const shape = new THREE.Shape([
      new THREE.Vector2(-NOTCH_WIDTH / 2, 0), new THREE.Vector2(NOTCH_WIDTH / 2, 0), new THREE.Vector2(0, NOTCH_LENGTH),
    ]);
    // Shape +y → world -z after lying flat, so turn it round to point along +Z.
    const g = this.own(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).rotateY(Math.PI));
    const m = new THREE.MeshBasicMaterial({ color: threeColor(this.catalog.FACING_MARK), side: THREE.DoubleSide });
    this.unflashed.push(m);
    this.notch = new THREE.Mesh(g, m);
    this.notch.name = 'FacingNotch';
    this.notch.renderOrder = 3;
    this.notchPivot.add(this.notch);
  }

  /** A KayKit character with its hand-slot items, weathered paint, the faction's cape, and the rigs' clips. */
  private async loadKayKit(
    spec: { body: string; right: string | null; left: string | null }, card: UnitCard, owner: Rgba,
    size: { height: number; radius: number },
  ): Promise<void> {
    const c = this.catalog;
    try {
      const [scene, right, left, clips] = await Promise.all([
        loadModel(c.KAYKIT_DIR + spec.body),
        spec.right ? loadModel(c.KAYKIT_DIR + spec.right) : null,
        spec.left ? loadModel(c.KAYKIT_DIR + spec.left) : null,
        loadRigClips(c),
      ]);
      if (this.disposed) return;
      const character = cloneSkinned(scene);
      character.name = 'Character';
      for (const [slot, item] of [['handslot.r', right], ['handslot.l', left]] as const) {
        const bone = item ? handSlot(character, slot) : undefined;
        if (bone && item) bone.add(item.clone());
      }
      const cape = darkened(c.factionColor(card.faction), c.CAPE_DARKEN);
      character.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.castShadow = true;
        o.receiveShadow = true;
        if (o instanceof THREE.SkinnedMesh) o.frustumCulled = false; // its bounds don't follow the animation
        const source = o.material as THREE.MeshStandardMaterial;
        const copy = source.clone();
        if (o.name.endsWith('_Cape')) copy.color = threeColor(cape);
        else {
          copy.color = threeColor(c.GRIM_TINT);
          copy.roughness = c.GRIM_ROUGHNESS;
        }
        o.material = this.flashable(copy);
      });
      character.scale.setScalar(size.height / KAYKIT_REST_HEIGHT);
      character.position.y = BASE_HEIGHT;
      this.model.add(character);
      this.character = character;
      this.height = (BASE_HEIGHT + size.height) * this.model.scale.x;

      const mixer = new THREE.AnimationMixer(character);
      for (const [anim, clip] of retarget(spec.body, character, clips, c)) {
        const action = mixer.clipAction(clip);
        if (anim === 'hit' || anim === 'death') {
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
        }
        this.actions.set(anim, action);
      }
      mixer.addEventListener('finished', this.onFinished);
      this.mixer = mixer;
      this.animated = true;
      // Start where playback asked, idle at a random point so the figures don't move in step (cosmetic only).
      const first = this.pending;
      this.play(first);
      if (first === 'idle') this.current!.time = Math.random() * this.current!.getClip().duration;
      mixer.update(0);
    } catch (error) {
      if (this.disposed) return;
      console.warn(`figure ${this.figureId}: ${spec.body} failed to load; using the primitive figure`, error);
      // The fallback has its own size: the base, notch and ring follow it.
      const own = this.buildPrimitive({ primitive: card.kind === 'Hero' ? 'hero' : 'squad' }, card, owner);
      const grow = this.model.scale.x;
      this.height = own.height * grow;
      if (!this.large) {
        this.radius = own.radius * grow;
        this.sizeFooting();
      }
    }
  }

  private readonly onFinished = (e: { action: THREE.AnimationAction }): void => {
    if (e.action === this.actions.get('hit') && this.current === e.action) this.play('idle');
  };

  private applyBob(): void {
    if (!this.bob) return;
    const wave = Math.sin((this.time * Math.PI * 2) / IDLE_BOB_PERIOD + this.phase);
    this.bob.position.y = BOB_AMPLITUDE * 0.5 * (1 + wave);
  }

  private applyFlash(): void {
    if (!this.flashFrom) return;
    const t = Math.min(this.flashT, 1);
    this.owned.materials.forEach((m, i) => {
      const own = this.baseColors[i];
      if (own) m.color.copy(this.flashFrom!).lerp(own, t);
    });
    if (t >= 1) this.flashFrom = null;
  }
}

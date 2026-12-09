// The board as stacked tile columns, after Godot BoardView.cs: one visible layer per height level with a small bevel and
// a dark seam between layers, so height is counted by eye; photo-textured tops and sides; one pulsing lava material; the
// Kenney terrain pieces recolored by material name (SceneModels.BuildFeature); shrine runes, coffers, start zone rings and
// the hover outline. Columns are instanced by (height, water, terrain, tint bucket), so a board of a few hundred hexes
// costs a few dozen draw calls, and every geometry and material is shared.
import * as THREE from 'three';
import { type Board, type Hex, type Shrine, type Terrain, type Tile, tileAt } from '@shackle/rules';
import { LAVA_PULSE_PERIOD } from '../playback/pacing';
import { assetUrl, loadModel } from './gltf';
import { COLUMN_RADIUS, HEX_SIZE, LEVEL_HEIGHT, hexToWorld, landTop, stableHash, topY } from './hexMath';
import {
  type Rgba, type TextureSpec, type VisualCatalog, darkened, lightened, rgba, visualCatalog,
} from './visualCatalog';

const TINT_BUCKETS = 4;
/** The chamfer on each layer's top edge (and the matching one under the next layer), in world units. */
const BEVEL = 0.035;
/** How far below the water surface its bed is drawn. */
const WATER_BED_DEPTH = 0.12;
const HOVER_LIFT = 0.065;
const ZONE_LIFT = 0.05;
const SHRINE_LIFT = 0.012;

/** A Godot sRGB color as a Three.js (linear) color. */
export function threeColor(c: Rgba): THREE.Color {
  return new THREE.Color().setRGB(c.r, c.g, c.b, THREE.SRGBColorSpace);
}

// ---------- world-space photo textures ----------

const textures = new Map<string, THREE.Texture>();

function texture(file: string, color: boolean): THREE.Texture {
  let t = textures.get(file);
  if (!t) {
    t = new THREE.TextureLoader().load(assetUrl(file));
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    textures.set(file, t);
  }
  return t;
}

// Every material on the table that needs world coordinates gets these two varyings.
const WORLD_VARYINGS = 'varying vec3 vShackleWorld;\nvarying vec3 vShackleNormal;\n';
const WORLD_VERTEX = `#include <begin_vertex>
  {
    vec4 shW = vec4(transformed, 1.0);
    vec3 shN = objectNormal;
    #ifdef USE_INSTANCING
      shW = instanceMatrix * shW;
      shN = mat3(instanceMatrix) * shN;
    #endif
    vShackleWorld = (modelMatrix * shW).xyz;
    vShackleNormal = mat3(modelMatrix) * shN;
  }`;

function withWorldVaryings(shader: THREE.WebGLProgramParametersWithUniforms): void {
  shader.vertexShader = WORLD_VARYINGS + shader.vertexShader.replace('#include <begin_vertex>', WORLD_VERTEX);
  shader.fragmentShader = WORLD_VARYINGS + shader.fragmentShader;
}

/**
 * A photo texture laid in world space, as Godot's world triplanar mapping: tops take the table plane's x and z, sides
 * run along their face and up, so it needs no UVs and flows on across neighboring hexes. `scale` repeats per unit.
 */
export function worldTexturedMaterial(spec: TextureSpec, options: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const dir = visualCatalog.TEXTURE_DIR;
  const m = new THREE.MeshStandardMaterial({
    map: texture(`${dir}${spec.name}_diff.jpg`, true),
    normalMap: texture(`${dir}${spec.name}_nor.jpg`, false),
    roughnessMap: texture(`${dir}${spec.name}_rough.jpg`, false),
    color: threeColor(spec.tint),
    roughness: 1,
    metalness: 0,
    ...options,
  });
  const scale = spec.scale.toFixed(4);
  m.onBeforeCompile = (shader) => {
    withWorldVaryings(shader);
    shader.fragmentShader = shader.fragmentShader.replace('void main() {', `void main() {
  vec3 shNf = normalize(vShackleNormal);
  vec2 shUv = abs(shNf.y) > 0.5 ? vShackleWorld.xz
    : vec2(dot(vShackleWorld.xz, normalize(vec2(-shNf.z, shNf.x))), -vShackleWorld.y);
  shUv *= ${scale};
  #define vMapUv shUv
  #define vNormalMapUv shUv
  #define vRoughnessMapUv shUv
`);
  };
  m.customProgramCacheKey = () => `shackle-world-uv-${scale}`;
  return m;
}

/** The pulse of the lava glow at `seconds` (a sine between LAVA_GLOW_MIN and LAVA_GLOW_MAX over LAVA_PULSE_PERIOD). */
export function lavaGlow(seconds: number, catalog: VisualCatalog = visualCatalog): number {
  const wave = 0.5 + 0.5 * Math.sin(((seconds % LAVA_PULSE_PERIOD) / LAVA_PULSE_PERIOD) * Math.PI * 2);
  return catalog.LAVA_GLOW_MIN + (catalog.LAVA_GLOW_MAX - catalog.LAVA_GLOW_MIN) * wave;
}

/** BoardView's lava shader: a dark crust broken into plates by glowing seams, in world space; `energy` pulses the glow. */
function lavaMaterial(catalog: VisualCatalog, energy: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  const crust = { value: threeColor(catalog.terrainTop('Lava')) };
  const glow = { value: threeColor(catalog.LAVA_EMISSION) };
  m.onBeforeCompile = (shader) => {
    withWorldVaryings(shader);
    Object.assign(shader.uniforms, { lavaCrust: crust, lavaGlow: glow, lavaEnergy: energy });
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform vec3 lavaCrust;
uniform vec3 lavaGlow;
uniform float lavaEnergy;
vec2 lavaJitter(vec2 p) {
  p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
  return fract(sin(p) * 43758.5453);
}
float lavaSeam(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0, d2 = 8.0;
  for (int y = -1; y <= 1; y++)
  for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    float d = length(g + 0.15 + 0.7 * lavaJitter(i + g) - f);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
  }
  return d2 - d1;
}
void main() {
  float lavaVein = 1.0 - smoothstep(0.02, 0.13, lavaSeam(vShackleWorld.xz * 1.1));`)
      .replace('#include <color_fragment>', '#include <color_fragment>\n  diffuseColor.rgb = mix(lavaCrust * 0.45, lavaGlow, lavaVein);')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(0.95, 0.5, lavaVein);')
      .replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n  totalEmissiveRadiance = lavaGlow * (0.18 + 1.4 * lavaVein) * lavaEnergy;');
  };
  m.customProgramCacheKey = () => 'shackle-lava';
  return m;
}

// ---------- geometry ----------

/** The six corners of a pointy-top hex, from +Z turning toward +X (counterclockwise seen from above). */
function corners(radius: number): [number, number][] {
  const c: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    c.push([radius * Math.sin(a), radius * Math.cos(a)]);
  }
  return c;
}

/** Triangles with flat normals and a shade per vertex, wound counterclockwise as seen from `outward`. */
class TriangleList {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];

  add(p: THREE.Vector3, q: THREE.Vector3, r: THREE.Vector3, shades: [number, number, number], outward: THREE.Vector3): void {
    const n = new THREE.Vector3().subVectors(q, p).cross(new THREE.Vector3().subVectors(r, p));
    let verts = [p, q, r], s = shades;
    if (n.dot(outward) < 0) {
      verts = [p, r, q];
      s = [shades[0], shades[2], shades[1]];
      n.negate();
    }
    n.normalize();
    verts.forEach((v, i) => {
      this.positions.push(v.x, v.y, v.z);
      this.normals.push(n.x, n.y, n.z);
      this.colors.push(s[i]!, s[i]!, s[i]!);
    });
  }

  /** The band of six faces between two rings (corner radius and height, and a shade for each ring). */
  band(r0: number, y0: number, s0: number, r1: number, y1: number, s1: number): void {
    const a = corners(r0), b = corners(r1);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const a0 = new THREE.Vector3(a[i]![0], y0, a[i]![1]), b0 = new THREE.Vector3(a[j]![0], y0, a[j]![1]);
      const a1 = new THREE.Vector3(b[i]![0], y1, b[i]![1]), b1 = new THREE.Vector3(b[j]![0], y1, b[j]![1]);
      const out = new THREE.Vector3((a0.x + b0.x) / 2, 0, (a0.z + b0.z) / 2).normalize();
      out.y = r0 > r1 ? 1 : r0 < r1 ? -1 : 0; // a chamfer leans up (top edge) or down (under the next layer)
      this.add(a0, b0, b1, [s0, s0, s1], out);
      this.add(a0, b1, a1, [s0, s1, s1], out);
    }
  }

  /** A flat hexagon facing up. */
  cap(radius: number, y: number): void {
    const c = corners(radius), up = new THREE.Vector3(0, 1, 0), center = new THREE.Vector3(0, y, 0);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      this.add(center, new THREE.Vector3(c[i]![0], y, c[i]![1]), new THREE.Vector3(c[j]![0], y, c[j]![1]), [1, 1, 1], up);
    }
  }
}

/**
 * A column for one height, standing on y = 0: group 0 the layered sides, group 1 the top (cap and its chamfer), and for
 * water group 2 the bed under the translucent surface. Each layer is LEVEL_HEIGHT tall with a chamfered top edge; the
 * layer above starts with a matching chamfer, so every seam is a small dark V-groove.
 */
export function columnGeometry(height: number, water: boolean, seamShade = visualCatalog.LAYER_SEAM_SHADE): THREE.BufferGeometry {
  const sides = new TriangleList(), top = new TriangleList(), bed = new TriangleList();
  const R = COLUMN_RADIUS, b = BEVEL;
  const topY = landTop(height) - (water ? visualCatalog.WATER_DROP : 0);
  for (let k = 0; k <= height; k++) {
    const y0 = k * LEVEL_HEIGHT;
    const y1 = k === height ? topY : (k + 1) * LEVEL_HEIGHT;
    let wallFrom = y0;
    if (k > 0) {
      sides.band(R - b, y0, seamShade, R, y0 + b, 1);
      wallFrom = y0 + b;
    }
    sides.band(R, wallFrom, 1, R, y1 - b, 1);
    if (k === height) top.band(R, y1 - b, 1, R - b, y1, 1);
    else sides.band(R, y1 - b, 1, R - b, y1, seamShade);
  }
  top.cap(R - b, topY);
  if (water) bed.cap(R, topY - WATER_BED_DEPTH);

  const g = new THREE.BufferGeometry();
  const lists = water ? [sides, top, bed] : [sides, top];
  const positions: number[] = [], normals: number[] = [], colors: number[] = [];
  let start = 0;
  lists.forEach((list, i) => {
    positions.push(...list.positions);
    normals.push(...list.normals);
    colors.push(...list.colors);
    const count = list.positions.length / 3;
    g.addGroup(start, count, i);
    start += count;
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeBoundingSphere();
  return g;
}

/** A flat hexagonal ring between two corner radii, facing up, at y = 0. */
export function hexRing(inner: number, outer: number): THREE.BufferGeometry {
  const list = new TriangleList();
  list.band(outer, 0, 1, inner, 0, 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(list.positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(list.positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  return g;
}

/** A small stable tint bucket per hex (Godot `TintBucket`). */
function tintBucket(h: Hex): number {
  return stableHash(h) % TINT_BUCKETS;
}

// ---------- the terrain ----------

type FeatureBounds = { readonly box: THREE.Box3 };

/**
 * The built board: a `THREE.Group` holding the columns, terrain pieces, shrines, coffers, zone rings and the hover
 * outline. Call `tick` every frame (not while paused) to pulse the lava; `dispose` frees its geometries and materials.
 */
export class TerrainGroup extends THREE.Group {
  /** Resolves when every terrain piece model has loaded and stands on the board. */
  readonly ready: Promise<void>;
  private readonly lavaEnergy: { value: number } = { value: visualCatalog.LAVA_GLOW_MIN };
  private lavaClock = 0;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly hover: THREE.Mesh;
  private readonly zones = new THREE.Group();
  private readonly zoneGeometry: THREE.BufferGeometry;
  private readonly zoneMaterials = new Map<string, THREE.Material>();
  /** The shrine mark standing on each hex (by hex key), and the shrine it shows. */
  private readonly shrineMarks = new Map<string, { readonly shrine: Shrine; readonly root: THREE.Object3D }>();
  /** The sealed coffer piece on each hex that has one, by hex key. */
  private readonly cofferPieces = new Map<string, THREE.Object3D>();
  private readonly shrineMaterials = new Map<Shrine, [THREE.Material, THREE.Material]>();
  private shrineDisc: THREE.BufferGeometry | null = null;
  private shrineRing: THREE.BufferGeometry | null = null;
  private disposed = false;

  constructor(readonly board: Board, readonly catalog: VisualCatalog = visualCatalog) {
    super();
    this.name = 'Terrain';
    this.buildColumns();
    this.buildMarks();
    this.zones.name = 'Zones';
    this.add(this.zones);
    this.zoneGeometry = this.own(hexRing(HEX_SIZE * 0.56, HEX_SIZE * 0.80));
    this.hover = new THREE.Mesh(
      this.own(hexRing(HEX_SIZE * 0.84, HEX_SIZE * 0.95)),
      this.own(new THREE.MeshBasicMaterial({ color: threeColor(catalog.HOVER_OUTLINE), side: THREE.DoubleSide, depthWrite: false })),
    );
    this.hover.name = 'HoverOutline';
    this.hover.visible = false;
    this.hover.renderOrder = 2;
    this.add(this.hover);
    const pieces = new THREE.Group();
    pieces.name = 'Pieces';
    this.add(pieces);
    this.ready = this.buildPieces(pieces);
  }

  /** Pulses the lava glow by `dt` seconds. */
  tick(dt: number): void {
    this.lavaClock = (this.lavaClock + dt) % LAVA_PULSE_PERIOD;
    this.lavaEnergy.value = lavaGlow(this.lavaClock, this.catalog);
  }

  /** The current lava glow strength (for tests and dev checks). */
  get lavaEnergyValue(): number {
    return this.lavaEnergy.value;
  }

  /** Outlines a hex with the thin gold hover ring, or hides it (null, or a hex off the board). */
  setHover(hex: Hex | null): void {
    const t = hex ? tileAt(this.board, hex) : undefined;
    if (!t) {
      this.hover.visible = false;
      return;
    }
    const w = hexToWorld(t.hex);
    this.hover.position.set(w.x, topY(t) + HOVER_LIFT, w.z);
    this.hover.visible = true;
  }

  /** Tints each start zone's hexes with a ring in the color `colorOf` gives its zone number (null leaves it bare). */
  showZones(colorOf: (zone: number) => Rgba | null): void {
    this.hideZones();
    this.board.startZones.forEach((zone, i) => {
      const color = colorOf(i);
      if (!color) return;
      const key = `${color.r},${color.g},${color.b}`;
      let m = this.zoneMaterials.get(key);
      if (!m) {
        m = this.own(new THREE.MeshBasicMaterial({
          color: threeColor(color), side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1,
        }));
        this.zoneMaterials.set(key, m);
      }
      for (const h of zone) {
        const t = tileAt(this.board, h);
        if (!t) continue;
        const ring = new THREE.Mesh(this.zoneGeometry, m);
        const w = hexToWorld(h);
        ring.position.set(w.x, topY(t) + ZONE_LIFT, w.z);
        ring.renderOrder = 1;
        this.zones.add(ring);
      }
    });
  }

  hideZones(): void {
    this.zones.clear();
  }

  /** The coffer piece built on `hex`, if the map has a coffer there (playback hides it as it breaks open). */
  cofferAt(hex: Hex): THREE.Object3D | undefined {
    return this.cofferPieces.get(`${hex.q},${hex.r}`);
  }

  /** The shrine the board shows on `hex` now ('None' for none). */
  shrineAt(hex: Hex): Shrine {
    return this.shrineMarks.get(`${hex.q},${hex.r}`)?.shrine ?? 'None';
  }

  /**
   * Shows `shrine` on `hex` (or takes the mark away for 'None'): a coffer whose stone turns its hex into a shrine for
   * good (EventPlayer.cs `Board.Refresh`). A hex off the board is ignored.
   */
  setShrine(hex: Hex, shrine: Shrine): void {
    const key = `${hex.q},${hex.r}`;
    const was = this.shrineMarks.get(key);
    if ((was?.shrine ?? 'None') === shrine) return;
    if (was !== undefined) {
      was.root.removeFromParent();
      this.shrineMarks.delete(key);
    }
    const t = tileAt(this.board, hex);
    if (shrine === 'None' || t === undefined) return;
    const [discMat, ringMat] = this.shrineMats(shrine);
    const at = hexToWorld(t.hex);
    const root = new THREE.Group();
    root.name = `Shrine_${t.hex.q}_${t.hex.r}`;
    root.position.set(at.x, topY(t) + SHRINE_LIFT, at.z);
    root.add(new THREE.Mesh(this.shrineDisc!, discMat), new THREE.Mesh(this.shrineRing!, ringMat));
    root.children.forEach((m) => { (m as THREE.Mesh).receiveShadow = true; });
    this.add(root);
    this.shrineMarks.set(key, { shrine, root });
  }

  /** Puts every shrine back as the built board has them (a new game on the same map). */
  resetShrines(): void {
    for (const t of this.board.tiles.values()) this.setShrine(t.hex, t.shrine);
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    // Instanced columns hold their own instance-matrix buffers on the GPU.
    this.traverse((o) => {
      if (o instanceof THREE.InstancedMesh) o.dispose();
    });
    this.clear();
  }

  private own<T extends THREE.BufferGeometry | THREE.Material>(x: T): T {
    if (x instanceof THREE.BufferGeometry) this.geometries.push(x);
    else this.materials.push(x);
    return x;
  }

  private buildColumns(): void {
    const c = this.catalog;
    const geometries = new Map<string, THREE.BufferGeometry>();
    const sides = new Map<Terrain, THREE.Material>();
    const tops = new Map<string, THREE.Material>();
    let lava: THREE.Material | null = null;
    let bed: THREE.Material | null = null;

    const sideMaterial = (terrain: Terrain): THREE.Material => {
      let m = sides.get(terrain);
      if (!m) {
        const spec = c.texturedSide(terrain);
        const side = terrain === 'Water' ? THREE.DoubleSide : THREE.FrontSide;
        m = this.own(spec
          ? worldTexturedMaterial(spec, { vertexColors: true, side })
          : new THREE.MeshStandardMaterial({ color: threeColor(c.terrainSide(terrain)), roughness: 1, vertexColors: true, side }));
        sides.set(terrain, m);
      }
      return m;
    };
    const topMaterial = (terrain: Terrain, height: number, bucket: number): THREE.Material => {
      if (terrain === 'Lava') return (lava ??= this.own(lavaMaterial(c, this.lavaEnergy)));
      const key = `${terrain}|${height}|${bucket}`;
      let m = tops.get(key);
      if (m) return m;
      // Higher ground is a little lighter, and each hex is nudged lighter or darker so the grid doesn't look flat.
      const jitter = (bucket - (TINT_BUCKETS - 1) / 2) * 0.025;
      let jitterTint = lightened(rgba(1, 1, 1), height * 0.035);
      jitterTint = jitter >= 0 ? lightened(jitterTint, jitter) : darkened(jitterTint, -jitter * 2);
      const spec = c.texturedTop(terrain, jitterTint);
      if (spec) m = worldTexturedMaterial(spec, { vertexColors: true });
      else {
        const base = c.terrainTop(terrain);
        let color = lightened(base, height * 0.035);
        color = jitter >= 0 ? lightened(color, jitter) : darkened(color, -jitter);
        m = terrain === 'Water'
          ? new THREE.MeshStandardMaterial({
            color: threeColor(color), transparent: true, opacity: base.a, roughness: c.WATER_ROUGHNESS, metalness: 0.1,
          })
          : new THREE.MeshStandardMaterial({
            color: threeColor(color), roughness: terrain === 'Ice' ? c.ICE_ROUGHNESS : terrain === 'Rock' ? 0.8 : 0.95,
          });
      }
      tops.set(key, this.own(m));
      return m;
    };

    // Group the hexes by what they look like, then draw each group as one instanced mesh.
    const groups = new Map<string, { tiles: Tile[]; height: number; water: boolean; terrain: Terrain; bucket: number }>();
    for (const t of this.board.tiles.values()) {
      const water = t.terrain === 'Water';
      const bucket = tintBucket(t.hex);
      const key = `${t.height}|${t.terrain}|${bucket}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { tiles: [], height: t.height, water, terrain: t.terrain, bucket }));
      g.tiles.push(t);
    }
    const matrix = new THREE.Matrix4();
    for (const g of groups.values()) {
      const gKey = `${g.height}|${g.water}`;
      let geometry = geometries.get(gKey);
      if (!geometry) geometries.set(gKey, (geometry = this.own(columnGeometry(g.height, g.water, c.LAYER_SEAM_SHADE))));
      const materials = [sideMaterial(g.terrain), topMaterial(g.terrain, g.height, g.bucket)];
      if (g.water) materials.push(bed ??= this.own(new THREE.MeshStandardMaterial({ color: threeColor(c.WATER_BED), roughness: 1 })));
      const mesh = new THREE.InstancedMesh(geometry, materials, g.tiles.length);
      mesh.name = `Columns_${g.terrain}_${g.height}_${g.bucket}`;
      g.tiles.forEach((t, i) => {
        const w = hexToWorld(t.hex);
        mesh.setMatrixAt(i, matrix.makeTranslation(w.x, 0, w.z));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.add(mesh);
    }
  }

  /** Shrine runes and coffers on their hex tops. */
  private buildMarks(): void {
    const c = this.catalog;
    this.shrineDisc = this.own(new THREE.CylinderGeometry(HEX_SIZE * 0.5, HEX_SIZE * 0.5, 0.01, 32));
    this.shrineRing = this.own(
      new THREE.TorusGeometry(HEX_SIZE * 0.57, HEX_SIZE * 0.05, 6, 32).rotateX(Math.PI / 2).scale(1, 0.25, 1),
    );

    // A sealed coffer: dark wood bound in iron, with a pale glow at the lock.
    const w = 0.46, d = 0.32, h = 0.24;
    const box = this.own(new THREE.BoxGeometry(w, h, d));
    const lid = this.own(new THREE.CylinderGeometry(d / 2, d / 2, w, 12));
    const band = this.own(new THREE.BoxGeometry(0.05, h + 0.1, d + 0.02));
    const lock = this.own(new THREE.BoxGeometry(0.07, 0.08, 0.02));
    const wood = this.own(new THREE.MeshStandardMaterial({ color: threeColor(c.COFFER_WOOD), roughness: 0.85 }));
    const iron = this.own(new THREE.MeshStandardMaterial({ color: threeColor(c.COFFER_IRON), metalness: 0.7, roughness: 0.45 }));
    const glow = this.own(new THREE.MeshStandardMaterial({
      color: threeColor(c.COFFER_GLOW), emissive: threeColor(c.COFFER_GLOW), emissiveIntensity: 1.5,
    }));

    for (const t of this.board.tiles.values()) {
      const at = hexToWorld(t.hex);
      const top = topY(t);
      this.setShrine(t.hex, t.shrine);
      if (t.coffer) {
        const root = new THREE.Group();
        root.name = `Coffer_${t.hex.q}_${t.hex.r}`;
        root.position.set(at.x, top, at.z);
        root.rotation.y = ((stableHash(t.hex) % 60) * Math.PI) / 180;
        const body = new THREE.Mesh(box, wood);
        body.position.y = h / 2;
        const lidMesh = new THREE.Mesh(lid, wood);
        lidMesh.position.y = h;
        lidMesh.rotation.z = Math.PI / 2;
        lidMesh.scale.set(1, 1, 0.55);
        root.add(body, lidMesh);
        for (const x of [-w * 0.3, w * 0.3]) {
          const b = new THREE.Mesh(band, iron);
          b.position.set(x, (h + 0.1) / 2, 0);
          root.add(b);
        }
        const l = new THREE.Mesh(lock, glow);
        l.position.set(0, h * 0.8, d / 2 + 0.01);
        root.add(l);
        root.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
        this.add(root);
        this.cofferPieces.set(`${t.hex.q},${t.hex.r}`, root);
      }
    }
  }

  private shrineMats(s: Shrine): [THREE.Material, THREE.Material] {
    let m = this.shrineMaterials.get(s);
    if (!m) {
      const color = this.catalog.shrineColor(s);
      m = [
        this.own(new THREE.MeshStandardMaterial({
          color: threeColor(darkened(color, 0.6)), emissive: threeColor(color), emissiveIntensity: 0.35, roughness: 0.6,
        })),
        this.own(new THREE.MeshBasicMaterial({ color: threeColor(color) })),
      ];
      this.shrineMaterials.set(s, m);
    }
    return m;
  }

  /** The Kenney trees, boulders and peaks: picked and turned by the hex hash, recolored by material name. */
  private async buildPieces(parent: THREE.Group): Promise<void> {
    const c = this.catalog;
    const bounds = new Map<string, FeatureBounds>();
    const pieceMaterials = new Map<string, THREE.Material>();
    const pieceMaterial = (color: Rgba, stone: boolean): THREE.Material => {
      const key = `${color.r},${color.g},${color.b}|${stone}`;
      let m = pieceMaterials.get(key);
      if (!m) {
        const snow = c.MOUNTAIN_SNOW;
        const isSnow = color.r === snow.r && color.g === snow.g && color.b === snow.b;
        m = this.own(stone ? worldTexturedMaterial(c.texturedStone(color))
          : isSnow ? worldTexturedMaterial(c.texturedSnow())
            : new THREE.MeshStandardMaterial({ color: threeColor(color), roughness: 0.85 }));
        pieceMaterials.set(key, m);
      }
      return m;
    };

    const jobs: Promise<void>[] = [];
    for (const t of this.board.tiles.values()) {
      const spec = c.featurePiece(t.feature);
      if (!spec) continue;
      const hash = stableHash(t.hex);
      const name = spec.models[hash % spec.models.length]!;
      jobs.push(loadModel(`${c.KENNEY_DIR}${name}.glb`).then((source) => {
        if (this.disposed) return;
        const model = source.clone(true);
        model.traverse((o) => {
          if (!(o instanceof THREE.Mesh)) return;
          const swap = (m: THREE.Material): THREE.Material =>
            pieceMaterial(c.recolor(m.name, spec.stone, spec.cap), c.isStone(m.name));
          o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
          o.castShadow = true;
          o.receiveShadow = true;
        });
        let b = bounds.get(name);
        if (!b) {
          source.updateMatrixWorld(true);
          bounds.set(name, (b = { box: new THREE.Box3().setFromObject(source) }));
        }
        const size = b.box.getSize(new THREE.Vector3());
        const center = b.box.getCenter(new THREE.Vector3());
        const byHeight = spec.height / Math.max(size.y, 0.01);
        const byWidth = (2 * spec.radius) / Math.max(size.x, size.z, 0.01);
        const scale = spec.fitWidth ? Math.min(byHeight, byWidth) : byHeight;
        model.scale.setScalar(scale);
        model.position.set(-center.x * scale, -b.box.min.y * scale, -center.z * scale);
        const root = new THREE.Group();
        root.name = `${t.feature}_${t.hex.q}_${t.hex.r}`;
        const w = hexToWorld(t.hex);
        root.position.set(w.x, topY(t), w.z);
        root.rotation.y = (((hash >>> 8) & 0xff) / 255) * Math.PI * 2;
        root.add(model);
        parent.add(root);
      }));
    }
    await Promise.all(jobs);
  }
}

/** Builds the board's terrain. Pieces load in the background; await `ready` for them. */
export function buildTerrain(board: Board, catalog: VisualCatalog = visualCatalog): TerrainGroup {
  return new TerrainGroup(board, catalog);
}

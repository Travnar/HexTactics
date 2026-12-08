// One die on the dice tray, ported from Godot Die3D.cs: the Shackle combat d6 (a sword, a heater shield, a five-point
// crest and blank bone, the project's own marks) or a numbered d20 in a body color. Faces are canvas textures. The shapes
// and the face-up math live in dieMath.ts; this only draws them.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { DIE_FACES, type DieFace } from '@shackle/rules';
import { assetUrl } from '../table/gltf';
import { threeColor } from '../table/terrain';
import { type Rgba, type VisualCatalog, visualCatalog } from '../table/visualCatalog';
import { D6_HALF, type DieKind, d20Shape, faceUp, restHeight } from './dieMath';

const hasCanvas = (): boolean => typeof document !== 'undefined';

// ---------- the combat d6's face art ----------

const CELL_PX = 128;
const SAMPLES = 3;

/** A sword, point up, in [-1, 1] (Die3D.cs `Sword`). */
function sword(x: number, y: number): boolean {
  if (y >= -0.92 && y < -0.62) return Math.abs(x) < (0.13 * (y + 0.92)) / 0.3; // the point
  if (y >= -0.62 && y < 0.32) return Math.abs(x) < 0.13; // the blade
  if (y >= 0.32 && y < 0.44) return Math.abs(x) < 0.42; // the crossguard
  if (y >= 0.44 && y < 0.72) return Math.abs(x) < 0.065; // the grip
  return x * x + (y - 0.8) * (y - 0.8) < 0.012; // the pommel
}

/** A heater shield filling [-1, 1]: square-shouldered, curving to a point at the bottom. */
function shield(x: number, y: number): boolean {
  if (y < -1 || y > 1) return false;
  if (y < 0) return Math.abs(x) < 1;
  return Math.abs(x) < Math.sqrt(1 - y * y);
}

const STAR: readonly [number, number][] = Array.from({ length: 10 }, (_, i) => {
  const r = i % 2 === 0 ? 1 : 0.42;
  const a = -Math.PI / 2 + (i * Math.PI) / 5;
  return [Math.cos(a) * r, Math.sin(a) * r];
});

/** A five-point star, point up, filling [-1, 1]. */
function star(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = 9; i < 10; j = i++) {
    const [xi, yi] = STAR[i]!;
    const [xj, yj] = STAR[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const mix = (a: Rgba, b: Rgba, t: number): Rgba => ({ r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t, a: 1 });

/** The color at (x, y) on a combat face, both from -1 to 1, y downward (Die3D.cs `Shade`). */
export function shadeCombatFace(face: DieFace, x: number, y: number, c: VisualCatalog = visualCatalog): Rgba {
  const edge = 1 - Math.max(Math.abs(x), Math.abs(y));
  const bone = edge < 0.07 ? mix(c.DIE_BONE_EDGE, c.DIE_BONE, edge / 0.07) : c.DIE_BONE;
  switch (face) {
    case 'Blade': {
      // A sword, point up and to the right.
      const a = Math.PI / 4;
      const rx = x * Math.cos(a) - y * Math.sin(a);
      const ry = x * Math.sin(a) + y * Math.cos(a);
      return sword(rx, ry * 1.1) ? c.BLADE_INK : bone;
    }
    case 'Shield':
      if (shield(x / 0.62, y / 0.8)) return c.SHIELD_INK;
      if (shield(x / 0.78, y / 0.96)) return mix(bone, c.SHIELD_INK, 0.85);
      return bone;
    case 'Crest':
      return star(x / 0.82, y / 0.82) ? c.CREST_INK : bone;
    default:
      return bone;
  }
}

const faceTextures = new Map<DieFace, THREE.Texture>();

function combatFaceTexture(face: DieFace, catalog: VisualCatalog): THREE.Texture | null {
  if (!hasCanvas()) return null;
  const cached = faceTextures.get(face);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(CELL_PX, CELL_PX);
  for (let py = 0; py < CELL_PX; py++) {
    for (let px = 0; px < CELL_PX; px++) {
      // Supersampled, so the marks' edges are smooth.
      let r = 0, g = 0, b = 0;
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const x = ((px + (sx + 0.5) / SAMPLES) / CELL_PX) * 2 - 1;
          const y = ((py + (sy + 0.5) / SAMPLES) / CELL_PX) * 2 - 1;
          const col = shadeCombatFace(face, x, y, catalog);
          r += col.r; g += col.g; b += col.b;
        }
      }
      const k = 255 / (SAMPLES * SAMPLES);
      const o = (py * CELL_PX + px) * 4;
      image.data[o] = r * k;
      image.data[o + 1] = g * k;
      image.data[o + 2] = b * k;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  faceTextures.set(face, texture);
  return texture;
}

/** The combat die's shape: a 1-unit rounded cube whose six groups are D6_NORMALS' faces (BoxGeometry order). */
let d6Geometry: THREE.BufferGeometry | null = null;
export function combatDieGeometry(): THREE.BufferGeometry {
  d6Geometry ??= new RoundedBoxGeometry(D6_HALF * 2, D6_HALF * 2, D6_HALF * 2, 3, 0.09);
  return d6Geometry;
}

// ---------- the d20's numbers ----------

const ATLAS_COLS = 5;
const ATLAS_CELL = 256;
const NUMBER_FONT_PX = 140;
/** A d20 number's square, in world units at die size 1 (Godot Label3D: 64 px at 0.0042 a pixel, with the font's margins). */
const NUMBER_QUAD = 0.62;
/** A number stands this far out along its face's centre, so it never fights the face (Die3D.cs 1.012). */
const NUMBER_LIFT = 1.012;
/** The rolled number is drawn this much larger. */
const LIT_SCALE = 1.3;
const FONT_FAMILY = 'ShackleDiceDisplay';

let atlas: { canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null = null;
let fontRequested = false;

function drawAtlas(canvas: HTMLCanvasElement, catalog: VisualCatalog, family: string): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = `800 ${NUMBER_FONT_PX}px ${family}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 20;
  const o = catalog.D20_OUTLINE;
  ctx.strokeStyle = `rgb(${o.r * 255}, ${o.g * 255}, ${o.b * 255})`;
  ctx.fillStyle = '#ffffff'; // tinted per face by vertex color: bone, or gold once rolled
  for (let n = 1; n <= 20; n++) {
    const text = n === 6 || n === 9 ? `${n}.` : String(n);
    const cx = ((n - 1) % ATLAS_COLS + 0.5) * ATLAS_CELL;
    const cy = (Math.floor((n - 1) / ATLAS_COLS) + 0.5) * ATLAS_CELL;
    const m = ctx.measureText(text);
    // Centre on the glyphs' ink, not the em box, so the number sits on the face's centre.
    const dy = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ctx.strokeText(text, cx, cy + dy);
    ctx.fillText(text, cx, cy + dy);
  }
}

function numberAtlas(catalog: VisualCatalog): THREE.Texture | null {
  if (!hasCanvas()) return null;
  if (!atlas) {
    const canvas = document.createElement('canvas');
    canvas.width = ATLAS_COLS * ATLAS_CELL;
    canvas.height = Math.ceil(20 / ATLAS_COLS) * ATLAS_CELL;
    drawAtlas(canvas, catalog, 'Georgia, serif');
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    atlas = { canvas, texture };
  }
  if (!fontRequested && typeof FontFace !== 'undefined') {
    // The display face (Cinzel, OFL) from the copied Godot fonts; the numbers are redrawn once it arrives.
    fontRequested = true;
    const face = new FontFace(FONT_FAMILY, `url(${assetUrl('assets/fonts/Cinzel.ttf')})`, { weight: '400 900' });
    void face.load().then((loaded) => {
      document.fonts.add(loaded);
      if (!atlas) return;
      drawAtlas(atlas.canvas, catalog, `${FONT_FAMILY}, Georgia, serif`);
      atlas.texture.needsUpdate = true;
    }, () => undefined);
  }
  return atlas.texture;
}

/** The d20 body: flat-shaded triangles from dieMath's shape. */
let d20Geometry: THREE.BufferGeometry | null = null;
export function d20BodyGeometry(): THREE.BufferGeometry {
  if (d20Geometry) return d20Geometry;
  const positions: number[] = [];
  for (const tri of d20Shape().corners) for (const p of tri) positions.push(p.x, p.y, p.z);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  d20Geometry = g;
  return g;
}

/** Writes face `f`'s number square (4 corners, scaled by `scale`) into `pos` at vertex f*4. */
function numberQuad(pos: THREE.BufferAttribute, f: number, scale: number): void {
  const shape = d20Shape();
  const n = shape.normals[f]!, u = shape.ups[f]!, c = shape.centers[f]!;
  // The viewer's right, looking at the face from outside.
  const r = { x: u.y * n.z - u.z * n.y, y: u.z * n.x - u.x * n.z, z: u.x * n.y - u.y * n.x };
  const h = (NUMBER_QUAD / 2) * scale;
  const corners: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  corners.forEach(([sx, sy], k) => {
    pos.setXYZ(
      f * 4 + k,
      c.x * NUMBER_LIFT + (sx * r.x + sy * u.x) * h,
      c.y * NUMBER_LIFT + (sx * r.y + sy * u.y) * h,
      c.z * NUMBER_LIFT + (sx * r.z + sy * u.z) * h,
    );
  });
  pos.needsUpdate = true;
}

function numbersGeometry(): THREE.BufferGeometry {
  const shape = d20Shape();
  const count = shape.normals.length;
  const g = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(count * 4 * 3), 3);
  const uv: number[] = [];
  const index: number[] = [];
  const rows = Math.ceil(20 / ATLAS_COLS);
  for (let f = 0; f < count; f++) {
    numberQuad(pos, f, 1);
    const n = shape.numbers[f]!;
    const u0 = ((n - 1) % ATLAS_COLS) / ATLAS_COLS, u1 = u0 + 1 / ATLAS_COLS;
    // Canvas rows run down; flipped textures put canvas row 0 at v = 1.
    const v1 = 1 - Math.floor((n - 1) / ATLAS_COLS) / rows, v0 = v1 - 1 / rows;
    uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    index.push(f * 4, f * 4 + 1, f * 4 + 2, f * 4, f * 4 + 2, f * 4 + 3);
  }
  g.setAttribute('position', pos);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 4 * 3), 3));
  g.setIndex(index);
  return g;
}

// ---------- the die ----------

/** A die on the tray. Its group's quaternion is its orientation; its scale is its size (1 = a d6 one unit across). */
export class DieView extends THREE.Group {
  private sizeValue = 1;
  private dimmed = false;
  private lit = -1;

  private constructor(
    readonly kind: DieKind,
    private readonly materials: THREE.MeshStandardMaterial[],
    private readonly body: Rgba,
    private readonly catalog: VisualCatalog,
    private readonly numbers: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> | null,
  ) {
    super();
  }

  /** A combat d6: bone, with its marks in ink. */
  static combat(catalog: VisualCatalog = visualCatalog): DieView {
    const materials = DIE_FACES.map((face) => new THREE.MeshStandardMaterial({
      map: combatFaceTexture(face, catalog), color: 0xffffff, roughness: 0.5,
    }));
    const die = new DieView('combat', materials, { r: 1, g: 1, b: 1, a: 1 }, catalog, null);
    const mesh = new THREE.Mesh(combatDieGeometry(), materials);
    mesh.castShadow = true;
    mesh.name = 'DieBody';
    die.add(mesh);
    die.name = 'CombatDie';
    return die;
  }

  /** A d20 in `body`'s color, its numbers in bone. */
  static d20(body: Rgba, catalog: VisualCatalog = visualCatalog): DieView {
    const material = new THREE.MeshStandardMaterial({ color: threeColor(body), roughness: 0.4, metalness: 0.1 });
    const numbers = new THREE.Mesh(numbersGeometry(), new THREE.MeshBasicMaterial({
      map: numberAtlas(catalog), vertexColors: true, alphaTest: 0.5, toneMapped: false, side: THREE.FrontSide,
    }));
    numbers.name = 'DieNumbers';
    const die = new DieView('d20', [material], body, catalog, numbers);
    const mesh = new THREE.Mesh(d20BodyGeometry(), material);
    mesh.castShadow = true;
    mesh.name = 'DieBody';
    die.add(mesh, numbers);
    die.name = 'D20';
    die.highlight(-1);
    return die;
  }

  /** How big the die is drawn: 1 is a d6 one unit across. */
  get size(): number {
    return this.sizeValue;
  }

  set size(s: number) {
    this.sizeValue = s;
    this.scale.setScalar(s);
  }

  /** How high its centre sits above the floor when it lies flat. */
  get restHeight(): number {
    return restHeight(this.kind, this.sizeValue);
  }

  /** The face pointing most nearly straight up, as the die lies now. */
  faceUp(): number {
    return faceUp(this.kind, this.quaternion);
  }

  get dim(): boolean {
    return this.dimmed;
  }

  /** On a d20, lights the number on face `face` in gold and a little larger (-1: none). */
  highlight(face: number): void {
    if (!this.numbers) return;
    const g = this.numbers.geometry;
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const col = g.getAttribute('color') as THREE.BufferAttribute;
    if (this.lit >= 0) numberQuad(pos, this.lit, 1);
    if (face >= 0) numberQuad(pos, face, LIT_SCALE);
    this.lit = face;
    const bone = threeColor(this.catalog.D20_NUMBER);
    const gold = threeColor(this.catalog.D20_NUMBER_LIT);
    for (let f = 0; f < col.count / 4; f++) {
      const c = f === face ? gold : bone;
      for (let k = 0; k < 4; k++) col.setXYZ(f * 4 + k, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  get litFace(): number {
    return this.lit;
  }

  /** Greys the die out (a face that doesn't count for this roll), or brings it back. */
  setDim(dim: boolean): void {
    this.dimmed = dim;
    const tint = dim ? this.catalog.DIE_DIM : { r: 1, g: 1, b: 1, a: 1 };
    const c = threeColor({ r: this.body.r * tint.r, g: this.body.g * tint.g, b: this.body.b * tint.b, a: 1 });
    for (const m of this.materials) m.color.copy(c);
  }

  dispose(): void {
    for (const m of this.materials) m.dispose();
    if (this.numbers) {
      this.numbers.geometry.dispose();
      this.numbers.material.dispose();
    }
  }
}

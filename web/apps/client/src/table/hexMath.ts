// Hex ↔ world math, column heights and ray picking, as Godot BoardView.cs lays the board out (pointy-top hexes, one
// world unit from center to corner, half a unit per height level). Pure: no Three.js, so the tests run in node.
import { type Board, type Hex, type Tile, DIRECTIONS, hex, tileAt } from '@shackle/rules';
import { WATER_DROP } from './visualCatalog';

/** Center to corner. */
export const HEX_SIZE = 1;
/** One height level. */
export const LEVEL_HEIGHT = 0.5;
/** A column is drawn a hair narrower than its hex, so neighbors show a thin gap. */
export const COLUMN_RADIUS = HEX_SIZE * 0.97;

const SQRT3 = Math.sqrt(3);

export type Vec2 = { readonly x: number; readonly z: number };
export type Vec3 = { readonly x: number; readonly y: number; readonly z: number };
export type Ray = { readonly origin: Vec3; readonly direction: Vec3 };

/** The center of a hex on the table plane (Godot `BoardView.Center`). */
export function hexToWorld(h: Hex): Vec2 {
  return { x: HEX_SIZE * SQRT3 * (h.q + h.r / 2), z: HEX_SIZE * 1.5 * h.r };
}

/** The hex a table point is over, ignoring height (Godot `BoardView.HexAt`). */
export function worldToHex(x: number, z: number): Hex {
  const r = z / (HEX_SIZE * 1.5);
  const q = x / (HEX_SIZE * SQRT3) - r / 2;
  const s = -q - r;
  let rq = Math.round(q), rr = Math.round(r);
  const rs = Math.round(s);
  const dq = Math.abs(rq - q), dr = Math.abs(rr - r), ds = Math.abs(rs - s);
  if (dq > dr && dq > ds) rq = -rr - rs;
  else if (dr > ds) rr = -rq - rs;
  return hex(rq + 0, rr + 0); // + 0 turns -0 into 0
}

/** The flat unit vector from a hex's center toward its neighbor in direction `facing`. */
export function directionVector(facing: number): Vec2 {
  const d = hexToWorld(DIRECTIONS[((facing % 6) + 6) % 6]!);
  const len = Math.hypot(d.x, d.z);
  return { x: d.x / len, z: d.z / len };
}

/** The top of a land column of this height: a height-0 hex is one layer tall. */
export function landTop(height: number): number {
  return (height + 1) * LEVEL_HEIGHT;
}

/** Where a figure stands on a tile: the top of its column, or the surface of its water. */
export function topY(t: Tile): number {
  return landTop(t.height) - (t.terrain === 'Water' ? WATER_DROP : 0);
}

/**
 * The y of each seam between stacked tile layers in a column of this height, bottom up. A column has one layer per
 * height level plus the ground layer, so a height-3 column has four layers and three seams.
 */
export function columnLayers(height: number): number[] {
  const seams: number[] = [];
  for (let k = 1; k <= height; k++) seams.push(k * LEVEL_HEIGHT);
  return seams;
}

/** Where a figure stands on a hex of the board: its top center (a hex off the board counts as a height-0 hex). */
export function topCenter(board: Board, h: Hex): Vec3 {
  const w = hexToWorld(h);
  const t = tileAt(board, h);
  return { x: w.x, y: t ? topY(t) : LEVEL_HEIGHT, z: w.z };
}

/** The mean of every hex center. */
export function boardCenter(board: Board): Vec2 {
  if (board.tiles.size === 0) return { x: 0, z: 0 };
  let x = 0, z = 0;
  for (const t of board.tiles.values()) {
    const w = hexToWorld(t.hex);
    x += w.x;
    z += w.z;
  }
  return { x: x / board.tiles.size, z: z / board.tiles.size };
}

/** The distance from `boardCenter` to the farthest column edge, on the table plane. */
export function boardRadius(board: Board): number {
  if (board.tiles.size === 0) return 0;
  const c = boardCenter(board);
  let max = 0;
  for (const t of board.tiles.values()) {
    const w = hexToWorld(t.hex);
    max = Math.max(max, Math.hypot(w.x - c.x, w.z - c.z));
  }
  return max + HEX_SIZE;
}

/** A stable scrambled uint32 per hex, for tint jitter and terrain piece variation (Godot `BoardView.StableHash`). */
export function stableHash(h: Hex): number {
  let x = (Math.imul(h.q, 73856093) ^ Math.imul(h.r, 19349663)) >>> 0;
  x = (x ^ (x >>> 13)) >>> 0;
  x = Math.imul(x, 0x5bd1e995) >>> 0;
  x = (x ^ (x >>> 15)) >>> 0;
  return x;
}

// The three pairs of side planes of a pointy-top hex prism: outward normals on the table plane (x, z).
const EDGE_NORMALS: readonly Vec2[] = [
  { x: 1, z: 0 },
  { x: 0.5, z: SQRT3 / 2 },
  { x: 0.5, z: -SQRT3 / 2 },
];
/** Center to edge of a full hex: the pick prisms tile the plane, so a click never falls through a gap. */
const APOTHEM = (HEX_SIZE * SQRT3) / 2;

/** Where a ray enters the prism standing on `center` from y = 0 to `top`, or null if it misses. */
function enterPrism(ray: Ray, center: Vec2, top: number): number | null {
  let tMin = -Infinity, tMax = Infinity;
  const slab = (origin: number, dir: number, lo: number, hi: number): boolean => {
    if (Math.abs(dir) < 1e-12) return origin >= lo && origin <= hi;
    let a = (lo - origin) / dir, b = (hi - origin) / dir;
    if (a > b) [a, b] = [b, a];
    tMin = Math.max(tMin, a);
    tMax = Math.min(tMax, b);
    return tMin <= tMax;
  };
  const { origin: o, direction: d } = ray;
  if (!slab(o.y, d.y, 0, top)) return null;
  for (const n of EDGE_NORMALS) {
    const along = (o.x - center.x) * n.x + (o.z - center.z) * n.z;
    const dir = d.x * n.x + d.z * n.z;
    if (!slab(along, dir, -APOTHEM, APOTHEM)) return null;
  }
  if (tMax < 0) return null;
  return Math.max(tMin, 0);
}

/**
 * The hex whose column a ray meets first (its side or its top), or null. Where two columns are in line, the one in
 * front wins, so a tall column hides the short one behind it; on an exact tie the taller wins.
 */
export function pickHex(board: Board, ray: Ray): Hex | null {
  return pickHexHit(board, ray)?.hex ?? null;
}

/** As `pickHex`, with how far along the ray the column is entered (in world units when `ray.direction` is a unit vector). */
export function pickHexHit(board: Board, ray: Ray): { readonly hex: Hex; readonly distance: number } | null {
  let best: Tile | null = null;
  let bestT = Infinity;
  for (const t of board.tiles.values()) {
    const hit = enterPrism(ray, hexToWorld(t.hex), topY(t));
    if (hit === null) continue;
    if (hit < bestT - 1e-9 || (Math.abs(hit - bestT) <= 1e-9 && best !== null && topY(t) > topY(best))) {
      best = t;
      bestT = hit;
    }
  }
  return best ? { hex: best.hex, distance: bestT } : null;
}

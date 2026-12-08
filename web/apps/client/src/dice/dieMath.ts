// The dice's shapes and throws, as pure math (three's math classes only, no rendering), ported from Godot Die3D.cs and
// DiceStage.cs. The rules decide every result before the throw; this only works out how a die lies with that face up
// and a scripted throw (drop in, two bounces, settle) that ends exactly there. No physics.
import * as THREE from 'three';
import { DIE_FACES, type DieFace } from '@shackle/rules';
import { DIE_THROW_SECONDS } from '../playback/pacing';
import type { Vec3 } from '../table/hexMath';

export type { Vec3 };
export type Quat = { readonly x: number; readonly y: number; readonly z: number; readonly w: number };
/** The Shackle combat d6 (Blade, Blade, Shield, Shield, Crest, blank) or a numbered d20. */
export type DieKind = 'combat' | 'd20';

const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const toV = (v: Vec3): THREE.Vector3 => new THREE.Vector3(v.x, v.y, v.z);
const fromV = (v: THREE.Vector3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
const toQ = (q: Quat): THREE.Quaternion => new THREE.Quaternion(q.x, q.y, q.z, q.w);
const fromQ = (q: THREE.Quaternion): Quat => ({ x: q.x, y: q.y, z: q.z, w: q.w });

// ---------- the combat d6 ----------

/** Half a combat die's edge: its centre's height above the floor when it lies flat, at size 1. */
export const D6_HALF = 0.5;
/**
 * Face directions in the die's own space, matched to `DIE_FACES` (Blade, Blade, Shield, Shield, Crest, blank); each pair
 * sits on opposite sides. This is also three's BoxGeometry face order (+X, -X, +Y, -Y, +Z, -Z), so face i is group i.
 */
export const D6_NORMALS: readonly Vec3[] = [v3(1, 0, 0), v3(-1, 0, 0), v3(0, 1, 0), v3(0, -1, 0), v3(0, 0, 1), v3(0, 0, -1)];
/** The way each face's mark reads "up" (BoxGeometry's texture-up on that face, as in Die3D.cs). */
export const D6_UPS: readonly Vec3[] = [v3(0, 1, 0), v3(0, 1, 0), v3(0, 0, -1), v3(0, 0, 1), v3(0, 1, 0), v3(0, 1, 0)];

/** The face index that shows `face` on the combat die (the first of a pair). */
export function d6Index(face: DieFace): number {
  return DIE_FACES.indexOf(face);
}

// ---------- the d20 ----------

/** A d20's circumradius at size 1, and a face's distance from the centre (its rest height). */
export const D20_RADIUS = 0.78;
export const D20_INRADIUS = D20_RADIUS * 0.79465;

export type D20Shape = {
  /** Per face: its three corners (counter-clockwise seen from outside, three's front face). */
  readonly corners: readonly (readonly [Vec3, Vec3, Vec3])[];
  readonly normals: readonly Vec3[];
  /** The way each face's number reads "up": toward its first corner, as on a real d20. */
  readonly ups: readonly Vec3[];
  readonly centers: readonly Vec3[];
  /** The number each face shows; opposite faces sum to 21. */
  readonly numbers: readonly number[];
};

let d20Cache: D20Shape | null = null;

/** The icosahedron, built and numbered exactly as Die3D.cs builds it. */
export function d20Shape(): D20Shape {
  if (d20Cache) return d20Cache;
  const phi = (1 + Math.sqrt(5)) / 2;
  const v: THREE.Vector3[] = [];
  for (const a of [-1, 1]) {
    for (const b of [-phi, phi]) {
      v.push(new THREE.Vector3(0, a, b), new THREE.Vector3(a, b, 0), new THREE.Vector3(b, 0, a));
    }
  }
  const scale = D20_RADIUS / v[0]!.length();
  const edge = (p: THREE.Vector3, q: THREE.Vector3): boolean => Math.abs(p.distanceTo(q) - 2) < 0.01;
  const corners: [Vec3, Vec3, Vec3][] = [];
  const normals: Vec3[] = [];
  const ups: Vec3[] = [];
  const centers: Vec3[] = [];
  for (let i = 0; i < v.length; i++) {
    for (let j = i + 1; j < v.length; j++) {
      for (let k = j + 1; k < v.length; k++) {
        if (!(edge(v[i]!, v[j]!) && edge(v[j]!, v[k]!) && edge(v[i]!, v[k]!))) continue;
        const pa = v[i]!.clone().multiplyScalar(scale);
        let pb = v[j]!.clone().multiplyScalar(scale);
        let pc = v[k]!.clone().multiplyScalar(scale);
        const center = pa.clone().add(pb).add(pc).divideScalar(3);
        const n = center.clone().normalize();
        // Counter-clockwise seen from outside (three's front face; Godot's is the other way round).
        if (pb.clone().sub(pa).cross(pc.clone().sub(pa)).dot(n) < 0) [pb, pc] = [pc, pb];
        corners.push([fromV(pa), fromV(pb), fromV(pc)]);
        normals.push(fromV(n));
        centers.push(fromV(center));
        ups.push(fromV(pa.clone().sub(center).normalize()));
      }
    }
  }
  const numbers = new Array<number>(normals.length).fill(0);
  let next = 1;
  for (let f = 0; f < normals.length; f++) {
    if (numbers[f] !== 0) continue;
    const nf = normals[f]!;
    const opposite = normals.findIndex((n) => n.x * nf.x + n.y * nf.y + n.z * nf.z < -0.99);
    numbers[f] = next;
    numbers[opposite] = 21 - next;
    next++;
  }
  d20Cache = { corners, normals, ups, centers, numbers };
  return d20Cache;
}

/** The face index that shows `number` (1 to 20) on a d20. */
export function d20Index(number: number): number {
  return d20Shape().numbers.indexOf(number);
}

// ---------- resting and reading ----------

export function faceNormals(kind: DieKind): readonly Vec3[] {
  return kind === 'combat' ? D6_NORMALS : d20Shape().normals;
}

export function faceUps(kind: DieKind): readonly Vec3[] {
  return kind === 'combat' ? D6_UPS : d20Shape().ups;
}

/** How high a die's centre sits above the floor when it lies flat. */
export function restHeight(kind: DieKind, size = 1): number {
  return size * (kind === 'combat' ? D6_HALF : D20_INRADIUS);
}

/** The face index of `face`: a combat `DieFace` (or a face index 0 to 5), or a d20 number 1 to 20. */
export function faceIndex(kind: DieKind, face: DieFace | number): number {
  if (kind === 'combat') return typeof face === 'number' ? face : d6Index(face);
  if (typeof face !== 'number') throw new Error(`A d20 shows a number, not ${face}`);
  return d20Index(face);
}

/**
 * The orientation that lies the die with `face` straight up (+Y), its mark reading away from the viewer (-Z, screen up
 * on the tray), turned `twist` radians about the vertical. Die3D.cs `Resting`.
 */
export function faceUpRotation(kind: DieKind, face: DieFace | number, twist = 0): Quat {
  const i = faceIndex(kind, face);
  const n = toV(faceNormals(kind)[i]!);
  const u = toV(faceUps(kind)[i]!);
  const local = new THREE.Matrix4().makeBasis(u.clone().cross(n), u, n);
  const up = new THREE.Vector3(0, 1, 0);
  const upOnFloor = new THREE.Vector3(0, 0, -1).applyAxisAngle(up, twist);
  const target = new THREE.Matrix4().makeBasis(upOnFloor.clone().cross(up), upOnFloor, up);
  const m = target.multiply(local.transpose());
  return fromQ(new THREE.Quaternion().setFromRotationMatrix(m).normalize());
}

/** The face pointing most nearly straight up, for a die turned by `rotation`. */
export function faceUp(kind: DieKind, rotation: Quat): number {
  const q = toQ(rotation);
  let best = 0;
  let bestY = -Infinity;
  faceNormals(kind).forEach((n, i) => {
    const y = toV(n).applyQuaternion(q).y;
    if (y > bestY) {
      bestY = y;
      best = i;
    }
  });
  return best;
}

// ---------- throws ----------

/** A small seeded generator (mulberry32), so a throw with the same index always looks the same. */
export function seeded(seedIndex: number): () => number {
  let a = (Math.imul(seedIndex + 1, 0x9e3779b1) ^ 0x5bd1e995) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The random-looking parts of throw `seedIndex` that the tray chooses (how a die lies, where it leaves the hand). */
export function throwJitter(seedIndex: number): { twist: number; lift: number; drift: number } {
  const r = seeded(seedIndex * 7 + 3);
  return { twist: (r() * 2 - 1) * 0.35, lift: r(), drift: r() * 2 - 1 };
}

/** A point of a throw: `time` in seconds at game speed 1; `bounce` marks a touch on the floor (the landing and two bounces). */
export type Keyframe = { readonly time: number; readonly position: Vec3; readonly rotation: Quat; readonly bounce?: true };
export type RestPose = { readonly position: Vec3; readonly rotation: Quat };

/** Where in a throw (as a share of it) the die first lands, bounces again, and comes down from the last little hop. */
export const THROW_CONTACTS = [0.42, 0.76, 0.94] as const;
const SAMPLES = 48;

/** The height above rest a share `p` through a throw: it drops `drop`, bounces 0.55 and then 0.14 (DiceStage.cs `Height`). */
function height(p: number, drop: number): number {
  const [first, second, third] = THROW_CONTACTS;
  if (p < first) {
    const q = p / first;
    return drop * (1 - q * q);
  }
  if (p < second) {
    const q = (p - first) / (second - first);
    return 0.55 * 4 * q * (1 - q);
  }
  if (p < third) {
    const q = (p - second) / (third - second);
    return 0.14 * 4 * q * (1 - q);
  }
  return 0;
}

/**
 * A scripted throw from `from` to rest at `restAt`: it glides in, drops and bounces twice smaller, while its spin dies
 * away onto exactly `restAt.rotation`. Deterministic per `seedIndex` (spin axis, turns and length). DiceStage.cs `Pose`.
 */
export function throwPath(from: Vec3, restAt: RestPose, seedIndex: number): Keyframe[] {
  const r = seeded(seedIndex);
  const turns = 1.6 + r() * 1.0;
  const duration = DIE_THROW_SECONDS.min + r() * (DIE_THROW_SECONDS.max - DIE_THROW_SECONDS.min);
  const axisTwist = (r() * 2 - 1) * 0.5;
  const start = toV(from);
  const to = toV(restAt.position);
  const travel = to.clone().sub(start).setY(0);
  const up = new THREE.Vector3(0, 1, 0);
  const spin = travel.lengthSq() > 0.001 ? up.clone().cross(travel.normalize()) : new THREE.Vector3(1, 0, 0);
  spin.applyAxisAngle(up, axisTwist).normalize();
  const rest = toQ(restAt.rotation);
  const drop = from.y - restAt.position.y;

  const shares = new Set<number>();
  for (let k = 0; k <= SAMPLES; k++) shares.add(k / SAMPLES);
  for (const c of THROW_CONTACTS) shares.add(c);
  const path: Keyframe[] = [];
  for (const p of [...shares].sort((a, b) => a - b)) {
    if (p === 0) {
      const angle = turns * Math.PI * 2;
      path.push({ time: 0, position: { ...from }, rotation: fromQ(new THREE.Quaternion().setFromAxisAngle(spin, angle).multiply(rest)) });
      continue;
    }
    if (p === 1) {
      path.push({ time: duration, position: { ...restAt.position }, rotation: { ...restAt.rotation } });
      continue;
    }
    const glide = 1 - Math.pow(1 - p, 2.2);
    const at = start.clone().lerp(to, glide);
    at.y = restAt.position.y + height(p, drop);
    const angle = turns * Math.PI * 2 * (1 - p) * (1 - p);
    const rotation = fromQ(new THREE.Quaternion().setFromAxisAngle(spin, angle).multiply(rest));
    const bounce = (THROW_CONTACTS as readonly number[]).includes(p);
    path.push(bounce ? { time: p * duration, position: fromV(at), rotation, bounce: true } : { time: p * duration, position: fromV(at), rotation });
  }
  return path;
}

/** The pose `time` seconds into `path` (held at its ends): position lerped, rotation slerped between keyframes. */
export function poseAt(path: readonly Keyframe[], time: number): { position: Vec3; rotation: Quat } {
  const first = path[0]!;
  const last = path[path.length - 1]!;
  if (time <= first.time) return { position: first.position, rotation: first.rotation };
  if (time >= last.time) return { position: last.position, rotation: last.rotation };
  let lo = 0;
  let hi = path.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (path[mid]!.time <= time) lo = mid;
    else hi = mid;
  }
  const a = path[lo]!;
  const b = path[hi]!;
  const t = (time - a.time) / (b.time - a.time);
  return {
    position: fromV(toV(a.position).lerp(toV(b.position), t)),
    rotation: fromQ(toQ(a.rotation).slerp(toQ(b.rotation), t)),
  };
}

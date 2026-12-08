import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { DIE_FACES, type DieFace } from '@shackle/rules';
import {
  D6_NORMALS, D6_UPS, type Quat, d20Index, d20Shape, faceUp, faceUpRotation, poseAt, throwPath,
} from '../src/dice/dieMath';

const UP = new THREE.Vector3(0, 1, 0);
const rotate = (v: { x: number; y: number; z: number }, q: Quat): THREE.Vector3 =>
  new THREE.Vector3(v.x, v.y, v.z).applyQuaternion(new THREE.Quaternion(q.x, q.y, q.z, q.w));

function expectNear(v: THREE.Vector3, to: THREE.Vector3, eps = 1e-6): void {
  expect(v.distanceTo(to), `${v.toArray()} vs ${to.toArray()}`).toBeLessThan(eps);
}

describe('dieMath', () => {
  it('faceUpRotation puts each combat face on top', () => {
    const faces: DieFace[] = ['Blade', 'Shield', 'Crest', 'Blank'];
    for (const face of faces) {
      for (const twist of [0, 0.3, -1.2]) {
        const q = faceUpRotation('combat', face, twist);
        const index = DIE_FACES.indexOf(face);
        expectNear(rotate(D6_NORMALS[index]!, q), UP);
        expect(DIE_FACES[faceUp('combat', q)]).toBe(face);
      }
    }
    // A face index works as well, for the second Blade and Shield.
    for (let i = 0; i < 6; i++) expectNear(rotate(D6_NORMALS[i]!, faceUpRotation('combat', i)), UP);
  });

  it('faceUpRotation reads the mark away from the viewer', () => {
    for (let i = 0; i < 6; i++) {
      expectNear(rotate(D6_UPS[i]!, faceUpRotation('combat', i)), new THREE.Vector3(0, 0, -1));
    }
  });

  it('faceUpRotation puts each d20 number on top', () => {
    const shape = d20Shape();
    expect([...shape.numbers].sort((a, b) => a - b)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    for (let n = 1; n <= 20; n++) {
      const q = faceUpRotation('d20', n, n * 0.1);
      expectNear(rotate(shape.normals[d20Index(n)]!, q), UP);
      expect(shape.numbers[faceUp('d20', q)]).toBe(n);
      // Opposite faces sum to 21, as on a real d20: the bottom face shows 21 - n.
      const down = shape.normals.findIndex((v) => rotate(v, q).y < -0.999);
      expect(shape.numbers[down]).toBe(21 - n);
    }
  });

  it('throwPath ends exactly at the face-up rotation', () => {
    const rotation = faceUpRotation('combat', 'Crest', 0.2);
    const rest = { position: { x: 1.3, y: 0.5, z: -0.7 }, rotation };
    const from = { x: -6.5, y: 2.6, z: -0.4 };
    for (let seed = 0; seed < 8; seed++) {
      const path = throwPath(from, rest, seed);
      const first = path[0]!;
      const last = path[path.length - 1]!;
      expect(first.time).toBe(0);
      expect(first.position).toEqual(from);
      expect(last.position).toEqual(rest.position);
      expect(last.rotation).toEqual(rotation);
      expect(faceUp('combat', poseAt(path, last.time + 5).rotation)).toBe(DIE_FACES.indexOf('Crest'));
    }
  });

  it('throwPath is deterministic per index', () => {
    const rest = { position: { x: 0, y: 0.5, z: 0 }, rotation: faceUpRotation('d20', 17) };
    const from = { x: -6, y: 2.4, z: 0 };
    expect(throwPath(from, rest, 3)).toEqual(throwPath(from, rest, 3));
    expect(throwPath(from, rest, 3)).not.toEqual(throwPath(from, rest, 4));
  });

  it('throwPath drops in and bounces twice before it settles', () => {
    const rest = { position: { x: 0, y: 0.5, z: 0 }, rotation: faceUpRotation('combat', 'Blade') };
    const path = throwPath({ x: -6, y: 2.8, z: 0 }, rest, 1);
    const contacts = path.filter((k) => k.bounce).length;
    expect(contacts).toBe(3); // the landing and two bounces
    const heights = path.map((k) => k.position.y - rest.position.y);
    const peaks = heights.filter((h, i) => i > 0 && i < heights.length - 1 && h > heights[i - 1]! && h >= heights[i + 1]!);
    expect(peaks.length).toBe(2);
    expect(peaks[0]!).toBeGreaterThan(peaks[1]!);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    for (let i = 1; i < path.length; i++) expect(path[i]!.time).toBeGreaterThan(path[i - 1]!.time);
  });
});

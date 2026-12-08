import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mapById } from '../src/data';
import { CAMERA_LIMITS, CameraRig } from '../src/table/camera';
import { boardCenter, hexToWorld } from '../src/table/hexMath';

function zoneCentroid(zone: readonly { q: number; r: number }[]): { x: number; z: number } {
  let x = 0, z = 0;
  for (const h of zone) { const w = hexToWorld(h); x += w.x; z += w.z; }
  return { x: x / zone.length, z: z / zone.length };
}

describe('CameraRig', () => {
  it('the camera starts behind the given zone, looking at the board centre', () => {
    for (const id of ['ridge', 'emberfrost'] as const) {
      const b = mapById(id).board;
      const c = boardCenter(b);
      for (let zone = 0; zone < b.startZones.length; zone++) {
        const rig = new CameraRig();
        rig.startBehindZone(b, zone);
        const cam = rig.camera;
        const z = zoneCentroid(b.startZones[zone]!);
        const toZone = new THREE.Vector2(z.x - c.x, z.z - c.z).normalize();
        const toCam = new THREE.Vector2(cam.position.x - c.x, cam.position.z - c.z);
        // Behind the zone: on its side of the centre, farther out than the zone, and in line with it.
        expect(toCam.clone().normalize().dot(toZone)).toBeGreaterThan(0.999);
        expect(toCam.length()).toBeGreaterThan(new THREE.Vector2(z.x - c.x, z.z - c.z).length());
        expect(cam.position.y).toBeGreaterThan(0);
        // Looking at the board centre.
        const look = cam.getWorldDirection(new THREE.Vector3());
        const want = new THREE.Vector3(c.x, 0, c.z).sub(cam.position).normalize();
        expect(look.dot(want)).toBeGreaterThan(0.9999);
        // The player's own zone is in view on a 16:9 screen.
        cam.aspect = 16 / 9;
        cam.updateProjectionMatrix();
        for (const h of b.startZones[zone]!) {
          const w = hexToWorld(h);
          const ndc = new THREE.Vector3(w.x, 0.5, w.z).project(cam);
          expect(Math.abs(ndc.x)).toBeLessThan(1);
          expect(Math.abs(ndc.y)).toBeLessThan(1);
        }
      }
    }
  });

  it('zoom and tilt stay within the CameraRig limits', () => {
    const rig = new CameraRig();
    rig.startBehindZone(mapById('ridge').board, 0);
    rig.zoom(-100);
    expect(rig.distance).toBe(CAMERA_LIMITS.minDistance);
    rig.zoom(100);
    expect(rig.distance).toBe(CAMERA_LIMITS.maxDistance);
    rig.tilt(10000);
    expect(rig.pitch).toBe(CAMERA_LIMITS.minPitch);
    rig.tilt(-10000);
    expect(rig.pitch).toBe(CAMERA_LIMITS.maxPitch);
    expect(CAMERA_LIMITS).toEqual({ minDistance: 6, maxDistance: 45, minPitch: -85, maxPitch: -15 });
  });

  it('eye level looks along the facing and restores the previous pose', () => {
    const rig = new CameraRig();
    rig.startBehindZone(mapById('ridge').board, 0);
    const before = rig.camera.position.clone();
    const figure = { x: 2, y: 1, z: 3 };
    rig.eyeLevel(figure, 0, true);
    const look = rig.camera.getWorldDirection(new THREE.Vector3());
    const dir = hexToWorld({ q: 1, r: 0 });
    expect(new THREE.Vector2(look.x, look.z).normalize().dot(new THREE.Vector2(dir.x, dir.z).normalize())).toBeGreaterThan(0.999);
    expect(rig.camera.position.y).toBeGreaterThan(figure.y);
    expect(rig.camera.position.y).toBeLessThan(figure.y + 1.5);
    rig.orbit(200); // ignored while crouched
    rig.eyeLevel(figure, 0, false);
    expect(rig.camera.position.distanceTo(before)).toBeLessThan(1e-9);
  });
});

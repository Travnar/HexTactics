import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mapById } from '../src/data';
import { CAMERA_LIMITS, CameraRig, EYE_FORWARD, EYE_SHARE, wheelSteps } from '../src/table/camera';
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
        // Looking across the board along the line from the zone through its centre (the target may slide along that
        // line to centre the board on screen).
        const look = cam.getWorldDirection(new THREE.Vector3());
        expect(new THREE.Vector2(look.x, look.z).normalize().dot(toZone)).toBeLessThan(-0.999);
        const t = rig.pose.target;
        expect(Math.abs(toZone.x * (t.z - c.z) - toZone.y * (t.x - c.x))).toBeLessThan(1e-6);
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

  it('home fills the free board area: every hex inside it, and the board spanning most of it', () => {
    const W = 1600, H = 900;
    const frame = { left: 12, top: 88, width: 1000, height: 560 };
    for (const id of ['ridge', 'emberfrost'] as const) {
      const b = mapById(id).board;
      const rig = new CameraRig();
      rig.setViewSize(W, H);
      rig.setFrame(frame, W, H);
      rig.startBehindZone(b, 0);
      const cam = rig.camera;
      cam.updateMatrixWorld();
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const t of b.tiles.values()) {
        const w = hexToWorld(t.hex);
        const p = new THREE.Vector3(w.x, 0.5, w.z).project(cam);
        const px = (p.x + 1) / 2 * W, py = (1 - p.y) / 2 * H;
        minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
      }
      expect(minX).toBeGreaterThanOrEqual(frame.left);
      expect(maxX).toBeLessThanOrEqual(frame.left + frame.width);
      expect(minY).toBeGreaterThanOrEqual(frame.top);
      expect(maxY).toBeLessThanOrEqual(frame.top + frame.height);
      // Close, not lost in the middle: the board spans at least 80% of the frame one way or the other.
      expect(Math.max((maxX - minX) / frame.width, (maxY - minY) / frame.height)).toBeGreaterThan(0.8);
      // Centred in the frame.
      expect(Math.abs((minY + maxY) / 2 - (frame.top + frame.height / 2))).toBeLessThan(frame.height * 0.06);
      expect(Math.abs((minX + maxX) / 2 - (frame.left + frame.width / 2))).toBeLessThan(frame.width * 0.06);
    }
  });

  it('a new frame moves the camera home only if it was there', () => {
    const b = mapById('ridge').board;
    const rig = new CameraRig();
    rig.setViewSize(1280, 720);
    rig.startBehindZone(b, 0);
    rig.setFrame({ left: 12, top: 88, width: 900, height: 420 }, 1280, 720);
    const home = rig.pose;
    rig.zoom(3);
    const moved = rig.pose;
    rig.setFrame({ left: 12, top: 88, width: 800, height: 400 }, 1280, 720);
    expect(rig.pose).toEqual(moved);
    rig.resetView();
    expect(rig.pose.distance).not.toBe(home.distance);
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

  it('a mouse notch zooms one step; a trackpad gesture of many small deltas zooms by how far it went', () => {
    expect(wheelSteps(100, 0, 900)).toBe(1);
    expect(wheelSteps(-120, 0, 900)).toBe(-1);
    expect(wheelSteps(3, 1, 900)).toBe(1); // three lines: one notch
    expect(wheelSteps(1, 2, 900)).toBe(1);
    // forty 4 px trackpad events move as far as 160 px of wheel, not forty full steps
    const rig = new CameraRig();
    rig.startBehindZone(mapById('ridge').board, 0);
    const start = rig.distance;
    for (let i = 0; i < 40; i++) rig.zoom(wheelSteps(4, 0, 900));
    const smooth = rig.distance;
    const stepped = new CameraRig();
    stepped.startBehindZone(mapById('ridge').board, 0);
    stepped.zoom(1.6);
    expect(smooth).toBeCloseTo(stepped.distance, 5);
    expect(smooth).toBeGreaterThan(start);
    expect(smooth).toBeLessThan(CAMERA_LIMITS.maxDistance);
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

  it('eye level sits at a tall figure’s eyes, just in front of its face, not inside its head', () => {
    const rig = new CameraRig();
    const figure = { x: 2, y: 1, z: 3 };
    rig.eyeLevel(figure, 0, true, 1.84);
    const p = rig.camera.position;
    expect(p.y).toBeCloseTo(figure.y + 1.84 * EYE_SHARE);
    const dir = hexToWorld({ q: 1, r: 0 });
    const out = new THREE.Vector2(p.x - figure.x, p.z - figure.z);
    expect(out.length()).toBeCloseTo(EYE_FORWARD);
    expect(out.normalize().dot(new THREE.Vector2(dir.x, dir.z).normalize())).toBeGreaterThan(0.999); // in front, not behind
  });
});

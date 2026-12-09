// The camera rig, after Godot CameraRig.cs: orbit (right-drag), pan (middle-drag, the arrow keys or WASD), zoom (wheel), with the same
// limits. A match starts behind the player's own start zone, as if they sat down on their side of the table. Holding E
// drops the camera to a figure's eye level, looking along its facing; letting go restores the view.
import * as THREE from 'three';
import type { Board } from '@shackle/rules';
import { type Vec2, type Vec3, boardCenter, boardRadius, directionVector, hexToWorld, landTop } from './hexMath';

/** CameraRig.cs: MinDistance, MaxDistance, MinPitch, MaxPitch (degrees; negative looks down). */
export const CAMERA_LIMITS = { minDistance: 6, maxDistance: 45, minPitch: -85, maxPitch: -15 } as const;
/** CameraRig.cs: DefaultPitch, DefaultDistance, DistancePerRadius, PanSpeed (units per second), Camera FOV. */
export const DEFAULT_PITCH = -50;
export const DEFAULT_DISTANCE = 22;
export const DISTANCE_PER_RADIUS = 1.3;
export const PAN_SPEED = 12;
export const CAMERA_FOV = 55;
/**
 * Web only: Godot looked across the board from its long side, but the web starts behind a start zone, often looking
 * along the board's length, so the home distance also backs off (in half-unit steps, up to the zoom limit) until every
 * hex center is on screen, within this fraction of the screen's half-size from its middle.
 */
export const HOME_FIT_NDC = 0.85;
/** Degrees per pixel of a right-drag (CameraRig.cs: 0.3), and the distance factor per wheel step in and out. */
export const ORBIT_PER_PIXEL = 0.3;
export const ZOOM_IN = 0.9;
export const ZOOM_OUT = 1.1;
/** The eye-level view: how far above the hex top a figure's eyes are, and how far below level it looks (degrees). */
export const EYE_HEIGHT = 0.75;
export const EYE_LOOK_DOWN = 6;

const DEG = Math.PI / 180;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export type OrbitPose = { readonly target: Vec3; readonly yaw: number; readonly pitch: number; readonly distance: number };

/**
 * The camera position for an orbit pose: `distance` from the target, `pitch` degrees below the horizon (pitch < 0),
 * on the side the yaw turns +Z toward (Godot: the rig turns by yaw about Y, the camera sits on its local +Z).
 */
export function orbitPosition(p: OrbitPose): Vec3 {
  const pitch = p.pitch * DEG, yaw = p.yaw * DEG;
  const horizontal = Math.cos(pitch) * p.distance;
  return {
    x: p.target.x + Math.sin(yaw) * horizontal,
    y: p.target.y - Math.sin(pitch) * p.distance,
    z: p.target.z + Math.cos(yaw) * horizontal,
  };
}

/** The yaw (degrees) that puts the camera on the side of `center` that `toward` lies on. */
export function yawToward(center: Vec2, toward: Vec2): number {
  const dx = toward.x - center.x, dz = toward.z - center.z;
  if (Math.hypot(dx, dz) < 1e-9) return 0;
  return Math.atan2(dx, dz) / DEG;
}

export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private target: Vec3 = { x: 0, y: 0, z: 0 };
  private _yaw = 0;
  private _pitch = DEFAULT_PITCH;
  private _distance = DEFAULT_DISTANCE;
  private home: OrbitPose = { target: this.target, yaw: 0, pitch: DEFAULT_PITCH, distance: DEFAULT_DISTANCE };
  /** The orbit pose saved while the camera is at a figure's eye level, or null when it isn't. */
  private saved: OrbitPose | null = null;

  constructor(camera?: THREE.PerspectiveCamera) {
    this.camera = camera ?? new THREE.PerspectiveCamera(CAMERA_FOV, 16 / 9, 0.05, 500);
    this.apply();
  }

  get yaw(): number { return this._yaw; }
  get pitch(): number { return this._pitch; }
  get distance(): number { return this._distance; }
  get atEyeLevel(): boolean { return this.saved !== null; }
  get pose(): OrbitPose { return { target: this.target, yaw: this._yaw, pitch: this._pitch, distance: this._distance }; }

  /**
   * Centers on the board and turns so the camera sits behind start zone `zoneIndex`, looking across the board at its
   * center, from the default pitch and a distance that fits the board (CameraRig.SetHome, then backed off until the whole
   * board is on screen at the camera's aspect). This becomes the home pose.
   */
  startBehindZone(board: Board, zoneIndex: number): void {
    const center = boardCenter(board);
    const zone = board.startZones[zoneIndex] ?? [];
    let x = 0, z = 0;
    for (const h of zone) {
      const w = hexToWorld(h);
      x += w.x;
      z += w.z;
    }
    const yaw = zone.length > 0 ? yawToward(center, { x: x / zone.length, z: z / zone.length }) : 0;
    const target = { x: center.x, y: 0, z: center.z };
    let distance = clamp(boardRadius(board) * DISTANCE_PER_RADIUS, DEFAULT_DISTANCE, CAMERA_LIMITS.maxDistance);
    this.saved = null;
    this.setPose({ target, yaw, pitch: DEFAULT_PITCH, distance });
    while (distance < CAMERA_LIMITS.maxDistance && !this.showsAll(board)) {
      distance = Math.min(distance + 0.5, CAMERA_LIMITS.maxDistance);
      this.setPose({ target, yaw, pitch: DEFAULT_PITCH, distance });
    }
    this.home = this.pose;
  }

  /** Whether every hex center of the board is on screen at the current pose and aspect. */
  private showsAll(board: Board): boolean {
    this.camera.updateProjectionMatrix();
    const p = new THREE.Vector3();
    for (const t of board.tiles.values()) {
      const w = hexToWorld(t.hex);
      p.set(w.x, landTop(t.height), w.z).project(this.camera);
      if (Math.abs(p.x) > HOME_FIT_NDC || Math.abs(p.y) > HOME_FIT_NDC) return false;
    }
    return true;
  }

  /** Back to the home pose. */
  resetView(): void {
    this.saved = null;
    this.setPose(this.home);
  }

  setPose(p: OrbitPose): void {
    this.target = p.target;
    this._yaw = p.yaw;
    this._pitch = clamp(p.pitch, CAMERA_LIMITS.minPitch, CAMERA_LIMITS.maxPitch);
    this._distance = clamp(p.distance, CAMERA_LIMITS.minDistance, CAMERA_LIMITS.maxDistance);
    this.apply();
  }

  /** Turns around the target by a horizontal drag of `dx` pixels. */
  orbit(dx: number): void {
    if (this.saved) return;
    this._yaw -= dx * ORBIT_PER_PIXEL;
    this.apply();
  }

  /** Tilts by a vertical drag of `dy` pixels, within the pitch limits. */
  tilt(dy: number): void {
    if (this.saved) return;
    this._pitch = clamp(this._pitch - dy * ORBIT_PER_PIXEL, CAMERA_LIMITS.minPitch, CAMERA_LIMITS.maxPitch);
    this.apply();
  }

  /** Slides the target by a middle-drag of (`dx`, `dy`) pixels, scaled by the distance as in Godot. */
  pan(dx: number, dy: number): void {
    const k = 0.02 * this._distance / 20;
    this.panBy(-dx * k, -dy * k);
  }

  /** Slides the target by world units along the view's right (`right`) and toward the camera (`back`). */
  panBy(right: number, back: number): void {
    if (this.saved) return;
    const yaw = this._yaw * DEG;
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    // Godot: Basis(Up, yaw) * (right, 0, back).
    this.target = {
      x: this.target.x + cos * right + sin * back,
      y: this.target.y,
      z: this.target.z - sin * right + cos * back,
    };
    this.apply();
  }

  /** Zooms by `steps` wheel steps: in for negative, out for positive, within the distance limits. */
  zoom(steps: number): void {
    if (this.saved) return;
    this._distance = clamp(this._distance * (steps < 0 ? ZOOM_IN ** -steps : ZOOM_OUT ** steps), CAMERA_LIMITS.minDistance, CAMERA_LIMITS.maxDistance);
    this.apply();
  }

  /**
   * With `on`, puts the camera at the eyes of a figure standing at `figureWorld` (its hex top), looking along `facing`
   * and a little down; the orbit pose is kept and orbit, tilt, pan and zoom wait. With `on` false, restores that pose.
   */
  eyeLevel(figureWorld: Vec3, facing: number, on: boolean): void {
    if (!on) {
      if (!this.saved) return;
      const p = this.saved;
      this.saved = null;
      this.setPose(p);
      return;
    }
    this.saved ??= this.pose;
    const dir = directionVector(facing);
    const eye = new THREE.Vector3(figureWorld.x, figureWorld.y + EYE_HEIGHT, figureWorld.z);
    const down = Math.tan(EYE_LOOK_DOWN * DEG);
    this.camera.position.copy(eye);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(eye.x + dir.x, eye.y - down, eye.z + dir.z);
    this.camera.updateMatrixWorld();
  }

  private apply(): void {
    if (this.saved) return;
    const p = orbitPosition(this.pose);
    this.camera.position.set(p.x, p.y, p.z);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.target.x, this.target.y, this.target.z);
    this.camera.updateMatrixWorld();
  }
}

/** What E looks through: a figure's hex top and facing, or null when no figure is selected. */
export type EyeTarget = () => { readonly world: Vec3; readonly facing: number } | null;

export type CameraControls = {
  /** Applies held pan keys (the arrows, or WASD); call once a frame with the seconds since the last. */
  tick(dt: number): void;
  /** Whether the player may move the camera (off on the title and draft screens). */
  enabled: boolean;
  dispose(): void;
};

/**
 * Mouse and keyboard for a rig on `element`: right-drag orbits and tilts, middle-drag pans, the wheel zooms, the arrow
 * keys (or WASD) pan,
 * and holding E looks from `eyeTarget`'s figure. Keys typed into a text field are left alone.
 */
export function attachCameraControls(rig: CameraRig, element: HTMLElement, eyeTarget: EyeTarget): CameraControls {
  const held = new Set<string>();
  let dragging: 'orbit' | 'pan' | null = null;
  let lastX = 0, lastY = 0;
  const controls: CameraControls = { enabled: true, tick, dispose };

  const typing = (e: KeyboardEvent): boolean =>
    e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement;

  function onPointerDown(e: PointerEvent): void {
    if (!controls.enabled) return;
    if (e.button === 2) dragging = 'orbit';
    else if (e.button === 1) dragging = 'pan';
    else return;
    e.preventDefault();
    lastX = e.clientX;
    lastY = e.clientY;
    element.setPointerCapture(e.pointerId);
  }
  function onPointerMove(e: PointerEvent): void {
    if (!dragging) return;
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    if (dragging === 'orbit') {
      rig.orbit(dx);
      rig.tilt(dy);
    } else rig.pan(dx, dy);
  }
  function onPointerUp(e: PointerEvent): void {
    if (!dragging) return;
    dragging = null;
    if (element.hasPointerCapture(e.pointerId)) element.releasePointerCapture(e.pointerId);
  }
  /** A cancelled pointer or lost capture (alt-tab, a touch taken by the browser) ends the drag too. */
  function onPointerLost(): void {
    dragging = null;
  }
  function onWheel(e: WheelEvent): void {
    if (!controls.enabled) return;
    e.preventDefault();
    rig.zoom(Math.sign(e.deltaY));
  }
  function onContextMenu(e: Event): void {
    e.preventDefault();
  }
  function onKeyDown(e: KeyboardEvent): void {
    if (!controls.enabled || typing(e)) return;
    const k = e.key.toLowerCase();
    held.add(k);
    if (k.startsWith('arrow')) e.preventDefault(); // pan the camera, not the page
    if (k === 'e' && !e.repeat) {
      const t = eyeTarget();
      if (t) rig.eyeLevel(t.world, t.facing, true);
    }
  }
  function onKeyUp(e: KeyboardEvent): void {
    const k = e.key.toLowerCase();
    held.delete(k);
    if (k === 'e') rig.eyeLevel({ x: 0, y: 0, z: 0 }, 0, false);
  }
  function onBlur(): void {
    held.clear();
    rig.eyeLevel({ x: 0, y: 0, z: 0 }, 0, false);
  }
  function tick(dt: number): void {
    if (!controls.enabled) return;
    let x = 0, z = 0;
    if (held.has('w') || held.has('arrowup')) z -= 1;
    if (held.has('s') || held.has('arrowdown')) z += 1;
    if (held.has('a') || held.has('arrowleft')) x -= 1;
    if (held.has('d') || held.has('arrowright')) x += 1;
    const len = Math.hypot(x, z);
    if (len > 0) rig.panBy((x / len) * PAN_SPEED * dt, (z / len) * PAN_SPEED * dt);
  }
  function dispose(): void {
    element.removeEventListener('pointerdown', onPointerDown);
    element.removeEventListener('pointermove', onPointerMove);
    element.removeEventListener('pointerup', onPointerUp);
    element.removeEventListener('pointercancel', onPointerUp);
    element.removeEventListener('lostpointercapture', onPointerLost);
    element.removeEventListener('wheel', onWheel);
    element.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);
  }

  element.addEventListener('pointerdown', onPointerDown);
  element.addEventListener('pointermove', onPointerMove);
  element.addEventListener('pointerup', onPointerUp);
  element.addEventListener('pointercancel', onPointerUp);
  element.addEventListener('lostpointercapture', onPointerLost);
  element.addEventListener('wheel', onWheel, { passive: false });
  element.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  return controls;
}

// The table scene, after Godot WorldDressing.cs: a renderer filling its host element, a warm sky gradient, a low warm sun
// that casts shadows (so a one-level step throws a shadow on the hex beside it), soft sky light, and a large dark wooden
// table under the board. It owns the camera rig and the board's terrain, resizes with its host, and runs one frame loop.
import * as THREE from 'three';
import type { Board, Hex } from '@shackle/rules';
import { CameraRig } from './camera';
import { boardCenter, boardRadius, pickHexHit } from './hexMath';
import { TerrainGroup, buildTerrain, threeColor, worldTexturedMaterial } from './terrain';
import { type VisualCatalog, visualCatalog } from './visualCatalog';

/** WorldDressing.cs: the sun's rotation (degrees) and energy, the sky light's energy. */
const SUN_ROTATION = { x: -48, y: -40 } as const;
export const SUN_INTENSITY = 2.6;
export const SKY_LIGHT_INTENSITY = 1.4;

/** The direction the sun shines, from Godot's light rotation (a light shines along its -Z). */
export function sunDirection(): THREE.Vector3 {
  return new THREE.Vector3(0, 0, -1)
    .applyEuler(new THREE.Euler(SUN_ROTATION.x * THREE.MathUtils.DEG2RAD, SUN_ROTATION.y * THREE.MathUtils.DEG2RAD, 0, 'YXZ'));
}

/** A vertical sky gradient for the background: zenith, horizon, then the dark ground below. */
function skyTexture(c: VisualCatalog): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 2;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const css = (x: { r: number; g: number; b: number }): string =>
    `rgb(${Math.round(x.r * 255)}, ${Math.round(x.g * 255)}, ${Math.round(x.b * 255)})`;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, css(c.SKY_TOP));
  g.addColorStop(0.45, css(c.SKY_HORIZON));
  g.addColorStop(0.5, css(c.GROUND_HORIZON));
  g.addColorStop(1, css(c.GROUND_BOTTOM));
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2, 256);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export type FrameCallback = (dt: number) => void;

/**
 * The 3D table in a host element. `setBoard` lays out a board (terrain, table size, shadow range, camera home);
 * `onFrame` runs a callback every frame; `pick` turns a pointer position into the hex under it.
 */
export class TableScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig = new CameraRig();
  readonly sun: THREE.DirectionalLight;
  private terrainGroup: TerrainGroup | null = null;
  private table: THREE.Mesh | null = null;
  private readonly frames = new Set<FrameCallback>();
  private readonly timer = new THREE.Timer();
  private readonly resizeObserver: ResizeObserver;
  private readonly raycaster = new THREE.Raycaster();
  private readonly background: THREE.Texture;
  /** While paused, frame callbacks get dt 0 (the lava holds still), but the scene still renders. */
  paused = false;

  constructor(readonly host: HTMLElement, readonly catalog: VisualCatalog = visualCatalog) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    host.appendChild(this.renderer.domElement);

    this.background = skyTexture(catalog);
    this.scene.background = this.background;

    // Godot lights the board with its procedural sky: here a hemisphere light from between the zenith and the horizon.
    const skyColor = threeColor(catalog.SKY_TOP).lerp(threeColor(catalog.SKY_HORIZON), 0.5);
    const sky = new THREE.HemisphereLight(skyColor, threeColor(catalog.GROUND_HORIZON), SKY_LIGHT_INTENSITY);
    this.scene.add(sky);
    this.sun = new THREE.DirectionalLight(threeColor(catalog.SUN_COLOR), SUN_INTENSITY);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.scene.add(this.sun, this.sun.target);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    window.addEventListener('resize', this.onWindowResize);
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  get terrain(): TerrainGroup | null {
    return this.terrainGroup;
  }

  /** Lays out `board`: its terrain, a table well beyond it, the sun's shadow box over it, and the camera behind zone 0. */
  setBoard(board: Board): TerrainGroup {
    if (this.terrainGroup) {
      this.scene.remove(this.terrainGroup);
      this.terrainGroup.dispose();
    }
    this.terrainGroup = buildTerrain(board, this.catalog);
    this.scene.add(this.terrainGroup);

    const center = boardCenter(board);
    const radius = boardRadius(board);
    if (this.table) {
      this.scene.remove(this.table);
      this.table.geometry.dispose();
      (this.table.material as THREE.Material).dispose();
    }
    // Far larger than the board, so it fills the view behind it from any camera angle.
    const size = Math.max(radius * 12, 200);
    this.table = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      worldTexturedMaterial(this.catalog.texturedTable()),
    );
    this.table.name = 'Table';
    this.table.position.set(center.x, -0.02, center.z); // a hair below the columns' feet
    this.table.receiveShadow = true;
    this.scene.add(this.table);

    // The sun stands back along its own direction from the board's center; its shadow box covers the board.
    const dir = sunDirection();
    const reach = radius + 6;
    this.sun.target.position.set(center.x, 0, center.z);
    this.sun.position.set(center.x - dir.x * reach * 2, -dir.y * reach * 2, center.z - dir.z * reach * 2);
    const cam = this.sun.shadow.camera;
    cam.left = -reach;
    cam.right = reach;
    cam.top = reach;
    cam.bottom = -reach;
    cam.near = 0.5;
    cam.far = reach * 4;
    cam.updateProjectionMatrix();

    this.rig.startBehindZone(board, 0);
    return this.terrainGroup;
  }

  /** Runs `cb` every frame with the seconds since the last; returns a function that stops it. */
  onFrame(cb: FrameCallback): () => void {
    this.frames.add(cb);
    return () => this.frames.delete(cb);
  }

  /** The hex whose column is under a pointer at client coordinates, or null. */
  pick(clientX: number, clientY: number): Hex | null {
    return this.pickHit(clientX, clientY)?.hex ?? null;
  }

  /** As `pick`, with the distance from the camera to where the ray enters that column (to compare with a figure hit). */
  pickHit(clientX: number, clientY: number): { readonly hex: Hex; readonly distance: number } | null {
    const board = this.terrainGroup?.board;
    if (!board) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    return pickHexHit(board, this.raycaster.ray);
  }

  /** The objects among `objects` under a pointer at client coordinates, nearest first (facing arrows, for picking). */
  intersect(clientX: number, clientY: number, objects: readonly THREE.Object3D[]): THREE.Intersection[] {
    if (objects.length === 0) return [];
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.rig.camera);
    return this.raycaster.intersectObjects([...objects], true);
  }

  /** The window's resize too (a ResizeObserver can wait for the next rendered frame), and a new pixel ratio. */
  private readonly onWindowResize = (): void => {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.resize();
  };

  resize(): void {
    const w = Math.max(1, this.host.clientWidth), h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.rig.setViewSize(w, h);
  }

  dispose(): void {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    this.terrainGroup?.dispose();
    if (this.table) {
      this.table.geometry.dispose();
      (this.table.material as THREE.Material).dispose();
    }
    this.background.dispose();
    this.timer.dispose();
    this.renderer.dispose();
    // Free the WebGL context now: the title, the match and the dice each make one, and browsers cap how many live.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.frames.clear();
  }

  private frame(): void {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    const step = this.paused ? 0 : dt;
    this.terrainGroup?.tick(step);
    for (const cb of this.frames) cb(dt);
    this.renderer.render(this.scene, this.rig.camera);
  }
}

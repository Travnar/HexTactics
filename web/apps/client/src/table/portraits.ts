// Card portraits: each card's own miniature, rendered once into a small picture for its card's art box (the review's
// I3; Godot's cards had an empty art box). One offscreen renderer serves the whole app, made on the first request: a
// small lit scene with the card's FigureView in its owner's colour (a squad as a few of its figures, a large figure on
// its long base), seen from a three-quarter view at chest height. Each picture is cached by card and owner as an object
// URL, and its figures are disposed at once. With no WebGL (jsdom, a blocked GPU) every request gives null and the
// card keeps its gradient.
import * as THREE from 'three';
import { type Figure, type UnitCard, figure } from '@shackle/rules';
import { FigureView } from './figures';
import { directionVector } from './hexMath';
import { SKY_LIGHT_INTENSITY, SUN_INTENSITY, sunDirection } from './scene';
import { threeColor } from './terrain';
import { type Rgba, type VisualCatalog, playerColor, visualCatalog } from './visualCatalog';

/** The picture's size in pixels (the art box shows it with `cover`). */
export const PORTRAIT_WIDTH = 256;
export const PORTRAIT_HEIGHT = 192;
/** A squad's portrait shows at most this many of its figures. */
const SQUAD_SHOWN = 3;
/** The camera: its field of view, how far round from straight ahead it stands, and how far above the chest it looks down. */
const FOV = 28;
const QUARTER_TURN = 35 * THREE.MathUtils.DEG2RAD;
const LOOK_DOWN = 8 * THREE.MathUtils.DEG2RAD;
/** The figures face this way (a hex direction); the camera stands off to one side of it. */
const FACING = 0;

/** Renders a scene to a picture URL, or null if it can't. One per studio. */
export interface PortraitRenderer {
  snap(scene: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<string | null>;
  dispose(): void;
}

/** Makes the view of a figure (tests pass a fake). */
export type PortraitViewFactory = (figure: Figure, card: UnitCard, ownerColor: Rgba) => FigureView;

export type PortraitOptions = {
  /** The renderer, made on the first request; null when there is no WebGL. */
  readonly renderer?: () => PortraitRenderer | null;
  readonly makeView?: PortraitViewFactory;
  readonly catalog?: VisualCatalog;
};

/** Whether this page can make a WebGL context at all (jsdom can't: no WebGL classes). */
function hasWebGl(): boolean {
  return typeof document !== 'undefined' && typeof WebGL2RenderingContext !== 'undefined';
}

/** The real renderer: one small offscreen WebGLRenderer, read back as a PNG blob URL. */
export function webGlPortraitRenderer(): PortraitRenderer | null {
  if (!hasWebGl()) return null;
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(PORTRAIT_WIDTH, PORTRAIT_HEIGHT, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  return {
    snap: (scene, camera) => {
      renderer.render(scene, camera);
      // toBlob copies the canvas as it is now, so the next render can't change this picture.
      return new Promise((done) => {
        renderer.domElement.toBlob((blob) => done(blob === null ? null : URL.createObjectURL(blob)), 'image/png');
      });
    },
    dispose: () => {
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}

/** The figures a card's portrait shows: one, or a few of a squad side by side; a large figure with its tail behind. */
function portraitFigures(card: UnitCard): Figure[] {
  const shown = card.kind === 'Squad' ? Math.min(card.figureCount, SQUAD_SHOWN) : 1;
  return Array.from({ length: shown }, (_, i) =>
    figure(i + 1, 'portrait', { q: 0, r: 0 }, 0, card.size > 1 ? { q: -1, r: 0 } : null, FACING));
}

/** Points `camera` at `group` from the front, a quarter turn round, at chest height, with all of it in view. */
export function framePortrait(group: THREE.Object3D, camera: THREE.PerspectiveCamera): void {
  group.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(group);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());
  const target = new THREE.Vector3(center.x, box.min.y + size.y * 0.55, center.z);
  const ahead = directionVector(FACING);
  const yaw = Math.atan2(ahead.x, ahead.z) + QUARTER_TURN;
  const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(LOOK_DOWN), Math.sin(LOOK_DOWN), Math.cos(yaw) * Math.cos(LOOK_DOWN));
  const halfV = Math.tan((FOV * THREE.MathUtils.DEG2RAD) / 2);
  const aspect = PORTRAIT_WIDTH / PORTRAIT_HEIGHT;
  const wide = Math.max(size.x, size.z);
  // Far enough that the figure's height, and its width across the picture, both fit with a little room.
  const distance = Math.max((size.y * 0.64) / halfV, (wide * 0.6) / (halfV * aspect)) + wide / 2;
  camera.fov = FOV;
  camera.aspect = aspect;
  camera.near = Math.max(0.01, distance / 50);
  camera.far = distance * 4;
  camera.position.copy(target).addScaledVector(dir, distance);
  camera.lookAt(target);
  camera.updateProjectionMatrix();
}

/**
 * The app's portrait maker. `cached` gives a picture already made; `portrait` makes one (or waits for the one being
 * made). Pictures are made one at a time on the one renderer. `dispose` frees the renderer and every picture.
 */
export class PortraitStudio {
  private readonly done = new Map<string, string | null>();
  private readonly making = new Map<string, Promise<string | null>>();
  private renderer: PortraitRenderer | null | undefined = undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;
  private readonly makeRenderer: () => PortraitRenderer | null;
  private readonly makeView: PortraitViewFactory;
  private readonly catalog: VisualCatalog;

  constructor(options: PortraitOptions = {}) {
    this.makeRenderer = options.renderer ?? webGlPortraitRenderer;
    this.makeView = options.makeView ?? ((f, card, color) => new FigureView(f, card, color, this.catalog));
    this.catalog = options.catalog ?? visualCatalog;
  }

  static key(cardId: string, owner: number): string {
    return `${cardId}:${owner}`;
  }

  /** The finished picture for this card and owner, or null (not made yet, or it can't be). */
  cached(cardId: string, owner: number): string | null {
    return this.done.get(PortraitStudio.key(cardId, owner)) ?? null;
  }

  /** The picture for this card in `owner`'s colour, made once; null without WebGL. */
  portrait(card: UnitCard, owner: number): Promise<string | null> {
    const key = PortraitStudio.key(card.id, owner);
    if (this.done.has(key)) return Promise.resolve(this.done.get(key)!);
    const pending = this.making.get(key);
    if (pending !== undefined) return pending;
    const job = this.queue.then(() => this.make(card, owner)).then((url) => {
      this.making.delete(key);
      if (this.disposed) {
        if (url !== null) URL.revokeObjectURL(url);
        return null;
      }
      this.done.set(key, url);
      return url;
    }, (error: unknown) => {
      this.making.delete(key);
      console.warn(`portrait of ${card.id} failed`, error);
      if (!this.disposed) this.done.set(key, null);
      return null;
    });
    this.making.set(key, job);
    this.queue = job;
    return job;
  }

  dispose(): void {
    this.disposed = true;
    for (const url of this.done.values()) if (url !== null) URL.revokeObjectURL(url);
    this.done.clear();
    this.renderer?.dispose();
    this.renderer = null;
  }

  private async make(card: UnitCard, owner: number): Promise<string | null> {
    if (this.disposed) return null;
    if (this.renderer === undefined) this.renderer = this.makeRenderer();
    const renderer = this.renderer;
    if (renderer === null) return null;
    const c = this.catalog;
    const scene = new THREE.Scene();
    const skyColor = threeColor(c.SKY_TOP).lerp(threeColor(c.SKY_HORIZON), 0.5);
    scene.add(new THREE.HemisphereLight(skyColor, threeColor(c.GROUND_HORIZON), SKY_LIGHT_INTENSITY));
    const sun = new THREE.DirectionalLight(threeColor(c.SUN_COLOR), SUN_INTENSITY);
    const dir = sunDirection();
    sun.position.set(-dir.x * 10, -dir.y * 10, -dir.z * 10);
    scene.add(sun, sun.target);
    // A soft light from the camera's side, so the face the card shows is never in the sun's shadow.
    const fill = new THREE.DirectionalLight(threeColor(c.SUN_COLOR), SUN_INTENSITY * 0.35);
    scene.add(fill, fill.target);

    const figures = portraitFigures(card);
    const views = figures.map((f) => this.makeView(f, card, playerColor(owner)));
    try {
      const group = new THREE.Group();
      const ahead = directionVector(FACING);
      // A squad stands in a shallow arc across the picture, the middle one a little ahead.
      const across = { x: ahead.z, z: -ahead.x };
      views.forEach((v, i) => {
        const k = i - (views.length - 1) / 2;
        const gap = v.radius * 2.3;
        v.position.set(across.x * k * gap - ahead.x * Math.abs(k) * gap * 0.35, 0, across.z * k * gap - ahead.z * Math.abs(k) * gap * 0.35);
        group.add(v);
      });
      scene.add(group);
      await Promise.all(views.map((v) => v.ready));
      if (this.disposed) return null;
      for (const v of views) v.tick(0);
      const camera = new THREE.PerspectiveCamera();
      framePortrait(group, camera);
      fill.position.copy(camera.position);
      fill.target.position.set(0, 0, 0);
      return await renderer.snap(scene, camera);
    } finally {
      for (const v of views) v.dispose();
    }
  }
}

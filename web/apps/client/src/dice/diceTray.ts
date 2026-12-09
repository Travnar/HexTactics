// The dice tray, ported from Godot DiceTray.cs, DiceStage.cs and InitiativePanel.cs: a small felt-lined tray with a
// wooden rim, drawn in its own Three.js scene on a canvas inside a HUD panel, where real-looking dice are thrown. The
// rules have already rolled every result; a throw only animates each die tumbling in, bouncing twice and settling with
// the rolled face up (dieMath.ts). Combat: the attack dice come from the left into the back row, the defense dice from
// the right into the front row; when a human defends, the defense dice shake in the hand until a click on the tray or
// Roll defense. Dice whose face doesn't count grey out. Initiative: one d20 per player in their color, thrown on Roll for
// initiative, then the turn order and Begin. Every wait is a promise; pressRoll()/pressBegin() press the buttons and
// `autoAdvance` skips them (autoplay). Time runs on tick(dt), scaled by `speed`, so pausing playback pauses the tray.
import * as THREE from 'three';
import { type DieFace, type PlayerId, blades, shields } from '@shackle/rules';
import { DIE_STAGGER, INITIATIVE_DIE_STAGGER, RESULT_HOLD } from '../playback/pacing';
import { threeColor } from '../table/terrain';
import { type Rgba, type VisualCatalog, darkened, visualCatalog } from '../table/visualCatalog';
import { type DieKind, type Keyframe, type Vec3, faceIndex, faceUpRotation, poseAt, throwJitter, throwPath } from './dieMath';
import { DieView } from './dieView';

// ---------- the stage (DiceStage.cs) ----------

/** The camera's angle down from the horizontal, in degrees. */
const ELEVATION = 70;
/** The tray's floor seen front to back, in world units (a d6 is 1 across). */
export const STAGE_DEPTH = 4.2;
/** The tray canvas's width over its height (Godot's 420 × 150 stage). */
export const TRAY_ASPECT = 420 / 150;
const VIEW_HEIGHT = STAGE_DEPTH * Math.sin((ELEVATION * Math.PI) / 180);
/** The tray's floor seen left to right, in world units. */
export const STAGE_WIDTH = VIEW_HEIGHT * TRAY_ASPECT;

const BACK_ROW = -0.7;
const FRONT_ROW = 0.85;
const SLOT = 1.3;
/** Seed indices: each die of a roll gets its own, so a roll looks the same every time it is shown. */
const SEED = { attack: 0, defense: 100, omen: 200, initiative: 300 } as const;

/** Which roll a face is part of; `counts` answers whether the face scores on it. */
export type RollSide = 'attack' | 'defense';
/** Whether `face` counts on its roll: a hit on attack, a block on defense. */
export type CountsFn = (face: DieFace, roll: RollSide) => boolean;
/** The rules' own answer: Blade and Crest hit, Shield and Crest block (`blades`/`shields` from @shackle/rules). */
export const rulesCounts: CountsFn = (face, roll) => (roll === 'attack' ? blades([face]) : shields([face])) > 0;

export type CombatOptions = {
  /** The tray's heading, e.g. "Warden attacks Ruinmaw". */
  readonly title?: string;
  /** The wounds the rules dealt, shown once the dice settle. Leave out to show no result line. */
  readonly wounds?: number;
};
export type OmenOptions = { readonly title?: string; readonly success?: boolean };
export type InitiativeRoll = { readonly player: PlayerId; readonly value: number; readonly color: Rgba; readonly name?: string };
export type InitiativeOptions = { readonly turnOrder?: readonly PlayerId[] };

/** Where the tray's panel goes on screen, in CSS pixels of its host. */
export type TrayRect = { readonly left: number; readonly top: number; readonly width: number; readonly height: number };

/** The text and buttons the tray shows; the DOM panel is drawn from this, and tests read it. */
export type TrayState = {
  readonly visible: boolean;
  readonly mode: 'combat' | 'omen' | 'initiative' | null;
  readonly title: string;
  readonly attackLine: string;
  readonly defenseLine: string;
  readonly result: { readonly text: string; readonly tone: 'wounds' | 'omen' | 'plain' } | null;
  readonly rows: readonly { readonly name: string; readonly color: Rgba; readonly value: string }[];
  readonly order: string | null;
  /** The button a click is waited for: Roll defense / Roll for initiative ('roll'), or Begin. */
  readonly waiting: 'roll' | 'begin' | null;
};

const EMPTY: TrayState = {
  visible: false, mode: null, title: '', attackLine: '', defenseLine: '', result: null, rows: [], order: null, waiting: null,
};

type Flight = {
  readonly die: DieView;
  readonly face: number;
  readonly path: Keyframe[];
  readonly delay: number;
  elapsed: number;
  bounced: boolean;
  readonly landed: () => void;
};
type Held = { readonly die: DieView; readonly at: Vec3; readonly phase: number };
type Timer = { at: number; readonly fire: () => void };

const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`;
const css = (c: Rgba): string => `rgba(${Math.round(c.r * 255)}, ${Math.round(c.g * 255)}, ${Math.round(c.b * 255)}, ${c.a})`;

/** Where the tray's frames come from: requestAnimationFrame in a page; tests pass their own. */
export type FrameSource = {
  now(): number;
  request(step: (now: number) => void): number;
  cancel(id: number): void;
};
export const animationFrames: FrameSource = {
  now: () => performance.now(),
  request: (step) => requestAnimationFrame(step),
  cancel: (id) => cancelAnimationFrame(id),
};
export type DiceTrayOptions = {
  readonly catalog?: VisualCatalog;
  /** The frame loop; by default requestAnimationFrame when the tray has a host, none (call tick() by hand) without one. */
  readonly frames?: FrameSource | null;
};

/** The panel height that fits a tray `width` CSS pixels wide: the stage plus about six lines of text and a button. */
export function preferredTrayHeight(width: number): number {
  return Math.round((width - 24) / TRAY_ASPECT + 170);
}

export class DiceTray {
  /** The panel (null when the tray was made without a host, as in tests). */
  readonly element: HTMLElement | null;
  /** Game speed: throws and holds run this much faster. */
  speed = 1;
  /** Called as a die first hits the felt; the sound bank plays a `die-throw-*` sample for 'dice'. */
  onSound: ((id: 'dice') => void) | null = null;
  /** How many dice of each kind came to rest, and how many showed the wrong face (DiceStage.cs `Tally`; autoplay checks). */
  readonly tally: Record<DieKind, { thrown: number; wrong: number }> = { combat: { thrown: 0, wrong: 0 }, d20: { thrown: 0, wrong: 0 } };

  private stateValue: TrayState = EMPTY;
  private readonly listeners = new Set<(s: TrayState) => void>();
  private auto = false;
  private generation = 0;
  private clock = 0;
  private shakeClock = 0;
  private readonly owned: DieView[] = [];
  private flights: Flight[] = [];
  private held: Held[] = [];
  private timers: Timer[] = [];
  private waitResolve: (() => void) | null = null;
  /** Every promise still open, resolved at once by abort(). */
  private readonly pending = new Set<() => void>();

  readonly scene = new THREE.Scene();
  private readonly root = new THREE.Group();
  readonly camera: THREE.OrthographicCamera;
  private renderer: THREE.WebGLRenderer | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private dom: Record<'title' | 'attack' | 'defense' | 'rows' | 'roll' | 'order' | 'begin' | 'result', HTMLElement> | null = null;
  private sun: THREE.DirectionalLight | null = null;
  private readonly catalog: VisualCatalog;
  private readonly frames: FrameSource | null;
  private frame = 0;
  private looping = false;
  private lastFrame = 0;
  private disposed = false;
  /** Only the stage shows: another panel (the initiative panel) draws the text and buttons around it. */
  private bare = false;

  constructor(host: HTMLElement | null, options: DiceTrayOptions = {}) {
    this.catalog = options.catalog ?? visualCatalog;
    this.frames = options.frames !== undefined ? options.frames : host ? animationFrames : null;
    this.camera = new THREE.OrthographicCamera(-STAGE_WIDTH / 2, STAGE_WIDTH / 2, VIEW_HEIGHT / 2, -VIEW_HEIGHT / 2, 0.1, 60);
    const e = (ELEVATION * Math.PI) / 180;
    this.camera.position.set(0, 20 * Math.sin(e), 20 * Math.cos(e));
    this.camera.lookAt(0, 0, 0);
    this.buildStage();
    this.element = host ? this.buildPanel(host) : null;
  }

  // ---------- public API ----------

  /**
   * Throws the attack dice from the left into the back row, then the defense dice from the right into the front row,
   * greys the faces that don't count, shows the wounds and holds. With `waitForDefenseClick` (a human defends) the
   * defense dice shake in the hand until a click on the tray, Roll defense or pressRoll(). An empty or null `defense` is
   * shown as no defense roll. Resolves once the result has been held (or at once on abort()).
   */
  async rollCombat(
    attack: readonly DieFace[], defense: readonly DieFace[] | null, counts: CountsFn, waitForDefenseClick: boolean,
    options: CombatOptions = {},
  ): Promise<void> {
    const gen = this.begin({ mode: 'combat', title: options.title ?? '', attackLine: 'Attack' });
    const def = defense && defense.length > 0 ? defense : null;
    this.update({ defenseLine: def ? 'Defense' : 'No defense roll' });
    const attackDice = attack.map(() => this.add(DieView.combat(this.catalog)));
    const defenseDice = (def ?? []).map(() => this.add(DieView.combat(this.catalog)));
    const wait = def !== null && waitForDefenseClick;
    if (wait) this.holdInHand(defenseDice);

    await this.throwRow(attackDice, attack, BACK_ROW, true, SEED.attack);
    if (gen !== this.generation) return;
    this.grey(attackDice, attack, 'attack', counts);
    this.update({ attackLine: `Attack: ${plural(attack.filter((f) => counts(f, 'attack')).length, 'hit')}` });
    if (def) {
      if (wait) {
        await this.waitFor('roll');
        if (gen !== this.generation) return;
      }
      await this.throwRow(defenseDice, def, FRONT_ROW, false, SEED.defense);
      if (gen !== this.generation) return;
      this.grey(defenseDice, def, 'defense', counts);
      this.update({ defenseLine: `Defense: ${plural(def.filter((f) => counts(f, 'defense')).length, 'block')}` });
    }
    if (options.wounds !== undefined) {
      const w = options.wounds;
      this.update({ result: w > 0 ? { text: plural(w, 'wound'), tone: 'wounds' } : { text: 'No damage', tone: 'plain' } });
    }
    await this.hold(RESULT_HOLD);
  }

  /** Throws the omen d20 showing `value` for an ability that needs `needed` or more, shows the verdict, and holds. */
  async rollOmen(value: number, needed: number, options: OmenOptions = {}): Promise<void> {
    const gen = this.begin({ mode: 'omen', title: options.title ?? '', attackLine: `The omen die: needs ${needed} or more` });
    const die = this.add(DieView.d20(darkened(this.catalog.OMEN_COLOR, this.catalog.OMEN_DIE_DARKEN), this.catalog));
    die.size = 1.5;
    await this.throwDie(die, value, { x: -STAGE_WIDTH / 2 - 1, y: 2.4, z: 0.2 }, { x: 0, y: die.restHeight, z: 0.1 }, 0, SEED.omen);
    if (gen !== this.generation) return;
    const s = options.success;
    this.update({
      result: s === undefined ? { text: String(value), tone: 'plain' }
        : s ? { text: `${value}: it holds`, tone: 'omen' } : { text: `${value}: it fails`, tone: 'plain' },
    });
    await this.hold(RESULT_HOLD);
  }

  /**
   * One d20 per player in their color, shaking in the hand until Roll for initiative (or a click on the tray, or
   * pressRoll()); each value shows as its die lands, then the turn order and Begin (pressBegin()). Resolves on Begin.
   * Tied players are re-rolled by the rules, but only the rolls given are shown; the turn order line is authoritative.
   */
  async rollInitiative(rolls: readonly InitiativeRoll[], options: InitiativeOptions = {}): Promise<void> {
    const nameOf = (r: InitiativeRoll): string => r.name ?? `Player ${r.player + 1}`;
    const gen = this.begin({
      mode: 'initiative', title: 'Initiative',
      rows: rolls.map((r) => ({ name: nameOf(r), color: r.color, value: '–' })),
    });
    const order = options.turnOrder
      ? `Turn order: ${options.turnOrder.map((p) => { const r = rolls.find((x) => x.player === p); return r ? nameOf(r) : `Player ${p + 1}`; }).join(', ')}`
      : null;
    const n = rolls.length;
    const size = Math.min(1.1, (STAGE_WIDTH - 1) / Math.max(1, n) / 1.6);
    const dice = rolls.map((r) => {
      const die = this.add(DieView.d20(darkened(r.color, this.catalog.INITIATIVE_DIE_DARKEN), this.catalog));
      die.size = size * 0.8;
      return die;
    });
    dice.forEach((die, i) => this.hold3d(die, { x: -STAGE_WIDTH / 2 + 0.9 + i * 0.7, y: 1.4, z: 0 }, i));
    await this.waitFor('roll');
    if (gen !== this.generation) return;
    const spacing = Math.min(1.6, (STAGE_WIDTH - 1) / Math.max(1, n));
    await Promise.all(dice.map(async (die, i) => {
      die.size = size;
      const j = throwJitter(SEED.initiative + i);
      const to = { x: (i - (n - 1) / 2) * spacing, y: die.restHeight, z: j.drift * 0.25 };
      await this.throwDie(die, rolls[i]!.value, die.position, to, INITIATIVE_DIE_STAGGER * i, SEED.initiative + i);
      if (gen !== this.generation) return;
      this.update({ rows: this.stateValue.rows.map((row, k) => (k === i ? { ...row, value: String(rolls[i]!.value) } : row)) });
    }));
    if (gen !== this.generation) return;
    this.update({ order });
    if (this.auto) await this.hold(RESULT_HOLD);
    if (gen !== this.generation) return;
    await this.waitFor('begin');
    if (gen !== this.generation) return;
    this.update({ visible: false });
  }

  /** Presses Roll defense / Roll for initiative: throws the dice in the hand. False when nothing waits for it. */
  pressRoll(): boolean {
    return this.press('roll');
  }

  /** Presses Begin after the initiative roll. False when nothing waits for it. */
  pressBegin(): boolean {
    return this.press('begin');
  }

  /**
   * Shows only the stage, on no panel: the initiative panel (ui/InitiativePanel) draws the title, rows and buttons
   * around it from `state`. Off again for combat and omen rolls.
   */
  setBare(bare: boolean): void {
    if (this.bare === bare) return;
    this.bare = bare;
    this.renderPanel();
  }

  get isBare(): boolean {
    return this.bare;
  }

  /** Autoplay: never wait for a click (Roll defense, Roll for initiative, Begin are pressed at once). */
  get autoAdvance(): boolean {
    return this.auto;
  }

  set autoAdvance(on: boolean) {
    this.auto = on;
    if (on && this.stateValue.waiting) this.press(this.stateValue.waiting);
  }

  /** Hides the tray once its roll has finished; a roll still playing is left alone. */
  dismiss(): void {
    if (this.pending.size === 0) this.update({ visible: false });
  }

  /** Hides the tray and drops the roll in progress: its promise resolves at once and nothing more happens. */
  abort(): void {
    this.generation++;
    this.clear();
    this.stateValue = EMPTY;
    this.emit();
    this.releasePending();
  }

  get state(): TrayState {
    return this.stateValue;
  }

  /** Calls `listener` on every change of the tray's text and buttons; returns the unsubscribe. */
  onChange(listener: (s: TrayState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** The dice on the tray now (tests and autoplay read where they lie). */
  get dice(): readonly DieView[] {
    return this.owned;
  }

  /** Puts the panel at `rect` in its host (Task 6's layout). The stage keeps its aspect; the text sits under it. */
  setRect(rect: TrayRect): void {
    const el = this.element;
    if (!el) return;
    Object.assign(el.style, {
      left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px`,
      right: 'auto', bottom: 'auto',
    });
    this.resize(rect.width);
  }

  /** Advances throws, shaking and holds by `dt` real seconds (game time is `dt × speed`). Drawn by its own frame loop when it has a host. */
  tick(dt: number): void {
    const scaled = dt * this.speed;
    this.clock += scaled;
    this.shakeClock += dt;
    for (const h of this.held) this.shake(h);
    for (const f of this.flights) {
      f.elapsed += scaled;
      const t = f.elapsed - f.delay;
      if (t < 0) continue;
      const pose = poseAt(f.path, t);
      f.die.position.set(pose.position.x, pose.position.y, pose.position.z);
      f.die.quaternion.set(pose.rotation.x, pose.rotation.y, pose.rotation.z, pose.rotation.w);
      const firstBounce = f.path.find((k) => k.bounce)!.time;
      if (!f.bounced && t >= firstBounce) {
        f.bounced = true;
        this.onSound?.('dice');
      }
    }
    const done = this.flights.filter((f) => f.elapsed - f.delay >= f.path[f.path.length - 1]!.time);
    this.flights = this.flights.filter((f) => !done.includes(f));
    for (const f of done) this.land(f);
    const due = this.timers.filter((t) => t.at <= this.clock);
    this.timers = this.timers.filter((t) => t.at > this.clock);
    for (const t of due) t.fire();
  }

  /** Drops the roll, stops the frame loop, frees the stage's GPU resources and the WebGL context, and removes the panel. */
  dispose(): void {
    this.disposed = true;
    this.abort();
    if (this.looping) this.frames?.cancel(this.frame);
    this.looping = false;
    this.frame = 0;
    this.listeners.clear();
    this.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) (m as THREE.Material).dispose();
    });
    this.sun?.shadow.map?.dispose();
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer = null;
    }
    this.element?.remove();
  }

  // ---------- rolls ----------

  /** Starts a roll; one still playing is dropped, as by abort() (its promise resolves at once). */
  private begin(patch: Partial<TrayState>): number {
    this.generation++;
    this.clear();
    this.releasePending();
    this.stateValue = { ...EMPTY, visible: true, ...patch };
    this.emit();
    return this.generation;
  }

  private update(patch: Partial<TrayState>): void {
    this.stateValue = { ...this.stateValue, ...patch };
    this.emit();
  }

  private emit(): void {
    this.renderPanel();
    this.wake(); // a redraw at least
    for (const l of this.listeners) l(this.stateValue);
  }

  private releasePending(): void {
    for (const resolve of [...this.pending]) resolve(); // each removes itself
  }

  /** A promise that abort() also resolves. */
  private pend(start: (resolve: () => void) => void): Promise<void> {
    return new Promise<void>((resolve) => {
      const once = (): void => {
        if (!this.pending.delete(once)) return;
        resolve();
      };
      this.pending.add(once);
      start(once);
    });
  }

  private hold(seconds: number): Promise<void> {
    return this.pend((resolve) => {
      this.timers.push({ at: this.clock + seconds, fire: resolve });
      this.wake();
    });
  }

  private waitFor(button: 'roll' | 'begin'): Promise<void> {
    return this.pend((resolve) => {
      this.waitResolve = resolve;
      this.update({ waiting: button });
      if (this.auto) this.press(button);
    });
  }

  private press(button: 'roll' | 'begin'): boolean {
    if (this.stateValue.waiting !== button || !this.waitResolve) return false;
    const resolve = this.waitResolve;
    this.waitResolve = null;
    this.update({ waiting: null });
    resolve();
    return true;
  }

  private grey(dice: readonly DieView[], faces: readonly DieFace[], roll: RollSide, counts: CountsFn): void {
    dice.forEach((die, i) => die.setDim(!counts(faces[i]!, roll)));
  }

  private rowSpacing(count: number): number {
    return count <= 1 ? SLOT : Math.min(SLOT, (STAGE_WIDTH - 1.2) / count);
  }

  /** Dice waiting in the defender's hand, bunched at the right of the front row. */
  private holdInHand(dice: readonly DieView[]): void {
    const right = STAGE_WIDTH / 2 - 0.9;
    dice.forEach((die, i) => {
      die.size = Math.min(die.size, 0.75);
      this.hold3d(die, { x: right - (i % 3) * 0.75, y: 0.9, z: FRONT_ROW - 0.35 + Math.floor(i / 3) * 0.6 }, i);
    });
  }

  private throwRow(dice: readonly DieView[], faces: readonly DieFace[], row: number, fromLeft: boolean, seed: number): Promise<unknown> {
    const edge = STAGE_WIDTH / 2 + 1;
    const spacing = this.rowSpacing(dice.length);
    const size = Math.min(1, spacing / SLOT);
    return Promise.all(dice.map((die, i) => {
      const wasHeld = this.held.some((h) => h.die === die);
      die.size = size;
      const to = { x: (i - (dice.length - 1) / 2) * spacing, y: die.restHeight, z: row };
      const j = throwJitter(seed + i);
      const from = wasHeld ? die.position : { x: fromLeft ? -edge : edge, y: 2.2 + j.lift * 0.6, z: row + j.drift * 0.5 };
      return this.throwDie(die, faces[i]!, from, to, DIE_STAGGER * i, seed + i);
    }));
  }

  /** Throws `die` (from the hand, if held) to rest at `to` with `face` up, after `delay` game seconds. */
  private throwDie(die: DieView, face: DieFace | number, from: Vec3, to: Vec3, delay: number, seed: number): Promise<void> {
    this.held = this.held.filter((h) => h.die !== die);
    this.updateCursor();
    const index = faceIndex(die.kind, face);
    const rotation = faceUpRotation(die.kind, face, throwJitter(seed).twist);
    const path = throwPath({ x: from.x, y: from.y, z: from.z }, { position: to, rotation }, seed);
    return this.pend((landed) => {
      const start = path[0]!;
      die.visible = true;
      die.position.set(start.position.x, start.position.y, start.position.z);
      die.quaternion.set(start.rotation.x, start.rotation.y, start.rotation.z, start.rotation.w);
      this.flights.push({ die, face: index, path, delay, elapsed: 0, bounced: false, landed });
      this.wake();
    });
  }

  private land(f: Flight): void {
    const end = f.path[f.path.length - 1]!;
    f.die.position.set(end.position.x, end.position.y, end.position.z);
    f.die.quaternion.set(end.rotation.x, end.rotation.y, end.rotation.z, end.rotation.w);
    const shown = f.die.faceUp();
    const t = this.tally[f.die.kind];
    t.thrown++;
    if (shown !== f.face) {
      t.wrong++;
      console.error(`Dice: a ${f.die.kind} meant to show face ${f.face} came to rest on ${shown}.`);
    }
    if (f.die.kind === 'd20') f.die.highlight(shown);
    f.landed();
  }

  // ---------- the 3D stage ----------

  private buildStage(): void {
    const c = this.catalog;
    this.scene.background = threeColor(c.DICE_FELT);
    this.scene.add(this.root);
    this.scene.add(new THREE.AmbientLight(threeColor(c.DICE_AMBIENT), 1.6));
    const sun = new THREE.DirectionalLight(threeColor(c.DICE_SUN), 2.4);
    sun.position.set(-3, 8, 4);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const cam = sun.shadow.camera;
    cam.left = -STAGE_WIDTH / 2 - 1; cam.right = STAGE_WIDTH / 2 + 1; cam.top = STAGE_DEPTH; cam.bottom = -STAGE_DEPTH;
    cam.near = 1; cam.far = 25;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);
    this.sun = sun;
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({ color: threeColor(c.DICE_FELT), roughness: 1 }));
    felt.rotation.x = -Math.PI / 2;
    felt.receiveShadow = true;
    felt.name = 'Felt';
    this.scene.add(felt);
    // A low wooden rim just inside the view, so it reads as a dice tray on the table.
    const rim = new THREE.MeshStandardMaterial({ color: threeColor(c.DICE_TRAY_RIM), roughness: 0.7 });
    const w = STAGE_WIDTH - 0.3, d = STAGE_DEPTH - 0.1, t = 0.22, h = 0.28;
    for (const [sx, sz, x, z] of [[w, t, 0, -d / 2], [w, t, 0, d / 2], [t, d, -w / 2, 0], [t, d, w / 2, 0]] as const) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, h, sz), rim);
      bar.position.set(x, h / 2, z);
      bar.castShadow = true;
      bar.receiveShadow = true;
      bar.name = 'TrayRim';
      this.scene.add(bar);
    }
  }

  private add(die: DieView): DieView {
    die.visible = false;
    this.root.add(die);
    this.owned.push(die);
    return die;
  }

  private hold3d(die: DieView, at: Vec3, i: number): void {
    die.visible = true;
    die.position.set(at.x, at.y, at.z);
    this.held.push({ die, at, phase: (i * 2.399) % (Math.PI * 2) });
    this.shake(this.held[this.held.length - 1]!);
    this.updateCursor();
    this.wake();
  }

  /** Shaking in a closed hand: a quick jiggle and a slow turn (DiceStage.cs). */
  private shake(h: Held): void {
    const t = this.shakeClock * 9 + h.phase;
    h.die.position.set(h.at.x + Math.sin(t) * 0.06, h.at.y + Math.abs(Math.sin(t * 1.3)) * 0.12, h.at.z + Math.cos(t * 0.8) * 0.05);
    const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0.6, 0.3).normalize(), this.shakeClock * 2.2 + h.phase);
    h.die.quaternion.copy(turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.sin(t) * 0.4)));
  }

  private clear(): void {
    for (const die of this.owned) {
      this.root.remove(die);
      die.dispose();
    }
    this.owned.length = 0;
    this.flights = [];
    this.held = [];
    this.timers = [];
    this.waitResolve = null;
    this.updateCursor();
  }

  // ---------- the DOM panel ----------

  private buildPanel(host: HTMLElement): HTMLElement {
    const c = this.catalog;
    const el = document.createElement('div');
    el.className = 'dice-tray';
    Object.assign(el.style, {
      position: 'absolute', right: '16px', bottom: '16px', width: '420px', boxSizing: 'border-box', padding: '10px 12px',
      display: 'none', flexDirection: 'column', gap: '6px', background: css(c.DICE_PANEL), color: css(c.DICE_PANEL_TEXT),
      border: '1px solid rgba(234, 223, 200, 0.25)', borderRadius: '8px', boxShadow: '0 6px 24px rgba(0,0,0,0.5)',
      font: '16px Georgia, serif', pointerEvents: 'none', userSelect: 'none', overflow: 'hidden',
    });
    const line = (size: number, extra: Partial<CSSStyleDeclaration> = {}): HTMLElement => {
      const d = document.createElement('div');
      Object.assign(d.style, { fontSize: `${size}px`, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', ...extra });
      return d;
    };
    const button = (text: string, onClick: () => void): HTMLElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      Object.assign(b.style, {
        alignSelf: 'center', pointerEvents: 'auto', font: '16px Georgia, serif', padding: '4px 16px', cursor: 'pointer',
        color: css(c.DICE_PANEL_TEXT), background: 'rgba(90, 60, 40, 0.9)', border: '1px solid rgba(234, 223, 200, 0.4)', borderRadius: '5px',
      });
      b.addEventListener('click', onClick);
      return b;
    };
    const title = line(18, { fontWeight: 'bold' });
    const canvas = document.createElement('canvas');
    Object.assign(canvas.style, { display: 'block', width: '100%', borderRadius: '4px', pointerEvents: 'auto' });
    canvas.addEventListener('pointerdown', (e) => {
      if (e.button === 0 && this.held.length > 0) this.pressRoll();
    });
    const rows = document.createElement('div');
    Object.assign(rows.style, { display: 'flex', flexDirection: 'column', gap: '4px' });
    const attack = line(16);
    const defense = line(16);
    const roll = button('Roll defense', () => this.pressRoll());
    const order = line(17, { textAlign: 'center' });
    const begin = button('Begin', () => this.pressBegin());
    const result = line(18, { fontWeight: 'bold' });
    el.append(title, canvas, rows, attack, defense, roll, order, begin, result);
    host.appendChild(el);
    this.canvas = canvas;
    this.dom = { title, attack, defense, rows, roll, order, begin, result };
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    } catch (err) {
      console.error('Dice tray: no WebGL', err);
    }
    this.resize(420);
    return el;
  }

  private resize(width: number): void {
    if (!this.renderer || !this.canvas) return;
    const w = Math.max(60, width - 24);
    this.renderer.setSize(w, Math.round(w / TRAY_ASPECT), false);
    this.canvas.style.height = `${Math.round(w / TRAY_ASPECT)}px`;
    this.wake();
  }

  private updateCursor(): void {
    if (this.canvas) this.canvas.style.cursor = this.held.length > 0 ? 'pointer' : 'default';
  }

  private renderPanel(): void {
    const el = this.element;
    const d = this.dom;
    if (!el || !d) return;
    const s = this.stateValue;
    const c = this.catalog;
    el.style.display = s.visible ? 'flex' : 'none';
    const show = (node: HTMLElement, on: boolean): void => { node.style.display = on ? '' : 'none'; };
    d.title.textContent = s.title;
    d.title.style.fontSize = s.mode === 'initiative' ? '24px' : '18px';
    d.title.style.textAlign = s.mode === 'initiative' ? 'center' : 'left';
    d.attack.textContent = s.attackLine;
    d.defense.textContent = s.defenseLine;
    show(d.attack, s.mode !== 'initiative');
    show(d.defense, s.mode === 'combat');
    d.roll.textContent = s.mode === 'initiative' ? 'Roll for initiative' : 'Roll defense';
    show(d.roll, s.waiting === 'roll');
    show(d.begin, s.waiting === 'begin');
    show(d.order, s.order !== null);
    d.order.textContent = s.order ?? '';
    show(d.rows, s.rows.length > 0);
    d.rows.replaceChildren(...s.rows.map((r) => {
      const row = document.createElement('div');
      Object.assign(row.style, { display: 'flex', gap: '10px', alignItems: 'center', fontSize: '17px' });
      const name = document.createElement('span');
      Object.assign(name.style, { flex: '1', color: css(r.color) });
      name.textContent = r.name;
      const cap = document.createElement('span');
      Object.assign(cap.style, { fontSize: '13px', color: css(c.DICE_CAPTION_TEXT) });
      cap.textContent = 'd20';
      const value = document.createElement('span');
      Object.assign(value.style, { minWidth: '36px', textAlign: 'right', fontSize: '18px' });
      value.textContent = r.value;
      row.append(name, cap, value);
      return row;
    }));
    show(d.result, s.result !== null);
    d.result.textContent = s.result?.text ?? '';
    d.result.style.color = s.result?.tone === 'wounds' ? css(c.DICE_WOUNDS_TEXT)
      : s.result?.tone === 'omen' ? css(c.OMEN_COLOR) : css(c.DICE_PANEL_TEXT);
    Object.assign(el.style, this.bare
      ? { background: 'transparent', border: 'none', boxShadow: 'none' }
      : { background: css(c.DICE_PANEL), border: '1px solid rgba(234, 223, 200, 0.25)', boxShadow: '0 6px 24px rgba(0,0,0,0.5)' });
    if (this.bare) {
      for (const node of Object.values(d)) node.style.display = 'none';
      return;
    }
    d.title.style.display = ''; // the rest show or hide above; the title always shows unless bare
    if (s.waiting === 'roll') (d.roll as HTMLButtonElement).focus({ preventScroll: true });
    if (s.waiting === 'begin') (d.begin as HTMLButtonElement).focus({ preventScroll: true });
  }

  /** Whether anything still needs frames: a die in the air, dice shaking in the hand, or a hold counting down. */
  private busy(): boolean {
    return this.flights.length > 0 || this.held.length > 0 || this.timers.length > 0;
  }

  /**
   * Runs tick() and draws (when the tray shows and WebGL works) while anything is busy, then draws once more and sleeps
   * until something wakes it. Without a renderer it still ticks, so every roll's promise resolves.
   */
  private wake(): void {
    const frames = this.frames;
    if (!frames || this.looping || this.disposed) return;
    this.looping = true;
    this.lastFrame = frames.now();
    const step = (now: number): void => {
      const dt = Math.min(0.1, Math.max(0, now - this.lastFrame) / 1000);
      this.lastFrame = now;
      this.tick(dt);
      if (this.renderer && this.stateValue.visible) this.renderer.render(this.scene, this.camera);
      this.looping = this.busy() && !this.disposed;
      this.frame = this.looping ? frames.request(step) : 0;
    };
    this.frame = frames.request(step);
  }
}

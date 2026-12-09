// Runs a timeline (timeline.ts) against the table, the HUD, the dice tray and the sounds, one step after another, as
// Godot's EventPlayer does. It moves nothing on its own: it tweens through narrow actor interfaces (TableActor, HudActor,
// DiceActor, SoundActor), so it runs against fakes in node; adapters.ts wraps the real FigureView, DiceTray and HUD.
//
// Time is the player's own clock, advanced by `tick(dt)` from the table's frame loop. Every wait and tween is scaled by
// the game speed (pacing.ts) and holds while `paused`. `skip()` finishes the batch at once (every step at its end pose,
// every log line written, no sounds, no dice); `cancel()` drops it (a restart or leaving the match). Every await re-checks
// the run's generation, so nothing from a cancelled run touches the table again.
//
// `drivePlayback` connects a Player to a MatchModel: it plays the head batch from the view the model shows, then calls
// `playbackFinished()` exactly once (also after a skip), and never for a batch of a game the model has left.
import {
  type DieFace, type GameState, type Hex, type PlayerId, type Shrine, blades, shields,
} from '@shackle/rules';
import { type SoundId } from '../audio/soundBank';
import { type MatchModel } from '../match/matchModel';
import { directionVector } from '../table/hexMath';
import { type Rgba, playerColor } from '../table/visualCatalog';
import { type LogLine } from '../ui/Log';
import { type SeatNames } from '../ui/names';
import {
  CARRY_LIFT, FLIGHT_CLEARANCE, FLOAT_HOLD_SHARE, FLOAT_RISE, HOP_HEIGHT, LUNGE_REACH, PACING, SINK_DEPTH, TOPPLE_DEGREES,
  scaled,
} from './pacing';
import { type FloatText, type Pose, type Step, timeline, turnOverStep } from './timeline';

export type Vec3 = { readonly x: number; readonly y: number; readonly z: number };

/** A shot or floating words on the table, moved by the player and removed when done. */
export interface EffectHandle {
  set(p: Vec3, alpha: number): void;
  remove(): void;
}

/** The table as playback drives it: figures by id, and a few effects. Calls on a figure not on the table do nothing. */
export interface TableActor {
  /** Where a figure stands on a hex: the top of its column. */
  top(hex: Hex): Vec3;
  /** Where a figure stands on `hex` with its tail on `tail` (a large figure stands between them). */
  spot(hex: Hex, tail: Hex | null): Vec3;
  /** A figure's position now, or null if it isn't on the table. */
  position(id: number): Vec3 | null;
  /** The top of a figure's model above its base. */
  height(id: number): number;
  /** The yaw its model faces now (0 faces +z), or null. */
  yaw(id: number): number | null;
  moveTo(id: number, p: Vec3): void;
  /** Turns the model (not its base) to `yaw`. */
  setYaw(id: number, yaw: number): void;
  /** Turns the model (not its base) toward a table point. */
  faceToward(id: number, p: Vec3): void;
  /** Stands it at `pose`: base, facing notch and model, upright and at full size. */
  setPose(id: number, pose: Pose): void;
  setScale(id: number, s: number): void;
  /** Tips the model backward by `radians` (a primitive figure toppling). */
  tilt(id: number, radians: number): void;
  /** Gone from the table (destroyed). */
  hide(id: number): void;
  /** Whether its model has its own death animation. */
  animated(id: number): boolean;
  /** How long its death animation takes at game speed 1. */
  deathSeconds(id: number): number;
  play(id: number, anim: 'idle' | 'walk' | 'hit' | 'death'): void;
  flash(id: number, color: Rgba): void;
  /** A small bright shot. */
  shot(): EffectHandle;
  /** Words that rise and fade. */
  floatText(text: FloatText): EffectHandle;
  /** Lights a special attack's area (null clears it). */
  highlight(area: readonly Hex[] | null): void;
  /** A sealed coffer on `at` has broken open; its stone may have made the hex a shrine ('None' if not). */
  openCoffer(at: Hex, shrine: Shrine): void;
  /** A fallen figure stands again on `at`, facing `facing`; false if it can't be shown. */
  raise(id: number, at: Hex, facing: number): boolean;
  /** The game speed the figures' own animations run at (0 while paused). */
  setSpeed(speed: number): void;
}

export interface HudActor {
  log(line: LogLine): void;
  /** Puts up a banner, or (null) takes it down. */
  banner(text: string | null, color?: string | null): void;
  /** An order's marker turns face up (its turn started, or was skipped): MatchModel.revealMarker. */
  reveal?(player: PlayerId, orderIndex: number, skipped: boolean, unitId?: string): void;
}

/** The dice tray as playback drives it (DiceTray has exactly these). */
export interface DiceActor {
  speed: number;
  autoAdvance: boolean;
  rollCombat(
    attack: readonly DieFace[], defense: readonly DieFace[] | null, counts: (face: DieFace, roll: 'attack' | 'defense') => boolean,
    waitForDefenseClick: boolean, options?: { title?: string; wounds?: number },
  ): Promise<void>;
  rollOmen(value: number, needed: number, options?: { title?: string; success?: boolean }): Promise<void>;
  rollInitiative(
    rolls: { player: PlayerId; value: number; color: Rgba; name?: string }[], options?: { turnOrder?: readonly PlayerId[] },
  ): Promise<void>;
  abort(): void;
}

export interface SoundActor {
  play(id: SoundId): void;
}

/** Plays nothing. */
export const SILENT: SoundActor = { play: () => {} };

/** Whether a die face counts for its roll, as the rules count it. */
const counts = (face: DieFace, roll: 'attack' | 'defense'): boolean => (roll === 'attack' ? blades([face]) : shields([face])) > 0;

// ---------- easing (Godot's Tween transitions) ----------
const linear = (t: number): number => t;
const quadIn = (t: number): number => t * t;
const quadOut = (t: number): number => 1 - (1 - t) * (1 - t);
const quadInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const sineInOut = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2;
const BACK = 1.70158;
const backOut = (t: number): number => 1 + (BACK + 1) * (t - 1) ** 3 + BACK * (t - 1) ** 2;

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
const up = (p: Vec3, dy: number): Vec3 => ({ x: p.x, y: p.y + dy, z: p.z });
/** A point on a hop or shot from `a` to `b`, `height` above the straight line at its middle (EventPlayer.Arc). */
const arc = (a: Vec3, b: Vec3, height: number, t: number): Vec3 => up(lerp(a, b, t), height * 4 * t * (1 - t));
/** The yaw a facing turns the model to (FigureView: 0 faces +z). */
export const facingYaw = (facing: number): number => { const d = directionVector(facing); return Math.atan2(d.x, d.z); };
const angleDiff = (from: number, to: number): number => {
  const d = (to - from) % (Math.PI * 2);
  return ((2 * d) % (Math.PI * 2)) - d;
};

type Timer = {
  readonly start: number;
  readonly duration: number;
  readonly fn: ((t: number) => void) | null;
  readonly ease: (t: number) => number;
  readonly resolve: () => void;
  readonly background: boolean;
};

export type PlayerOptions = {
  /** Game speed: every wait is divided by it (pacing.ts). */
  readonly speed?: number;
  /** A human seat is playing: its defense rolls and the initiative roll wait for its click. False in autoplay. */
  readonly interactive?: boolean;
  /** Every batch plays as if skipped (tests, or a hidden table). */
  readonly instant?: boolean;
};

export class Player {
  interactive: boolean;
  instant: boolean;
  private _speed: number;
  private _paused = false;
  private time = 0;
  private readonly timers = new Set<Timer>();
  private readonly effects = new Set<EffectHandle>();
  private generation = 0;
  private running = false;
  private skipping = false;
  private _step: Step | null = null;
  private actors: { table: TableActor; hud: HudActor; dice: DiceActor; sound: SoundActor } | null = null;

  constructor(options: PlayerOptions = {}) {
    this._speed = options.speed ?? 1;
    this.interactive = options.interactive ?? false;
    this.instant = options.instant ?? false;
  }

  /** A batch is playing. */
  get busy(): boolean { return this.running; }

  /** The step playing now, or null (for the dev pages and autoplay checks). */
  get step(): Step | null { return this._step; }

  get speed(): number { return this._speed; }
  set speed(s: number) {
    this._speed = s;
    this.applySpeed();
  }

  /** While paused no timer runs, the dice tray and the figures' animations stand still. */
  get paused(): boolean { return this._paused; }
  set paused(p: boolean) {
    this._paused = p;
    this.applySpeed();
  }

  /** Advances the clock by `dt` real seconds (nothing while paused). */
  tick(dt: number): void {
    if (this._paused || dt <= 0 || this.timers.size === 0) return;
    this.time += dt;
    for (const t of [...this.timers]) {
      const k = Math.min(1, (this.time - t.start) / t.duration);
      t.fn?.(t.ease(k));
      if (k >= 1) {
        this.timers.delete(t);
        t.resolve();
      }
    }
  }

  /** Finishes the batch now: the rest plays at its end poses with no waits, sounds or dice; the run then resolves true. */
  skip(): void {
    if (!this.running) {
      this.finishTimers(true);
      return;
    }
    this.skipping = true;
    this.actors?.hud.banner(null);
    this.actors?.dice.abort();
    this.finishTimers(true);
  }

  /** Drops the batch (a restart, a new game, leaving): the run resolves false and nothing more is done to the table. */
  cancel(): void {
    this.generation++;
    const a = this.actors;
    this.running = false;
    this.skipping = false;
    this._step = null;
    this.finishTimers(false);
    for (const e of this.effects) e.remove();
    this.effects.clear();
    if (a !== null) {
      a.dice.abort();
      a.hud.banner(null);
      a.table.highlight(null);
    }
    this.actors = null;
  }

  /**
   * Plays `steps`. Resolves true once every step has played (or been skipped), false if cancelled first. A run started
   * while another plays cancels that one.
   */
  async run(steps: readonly Step[], table: TableActor, hud: HudActor, dice: DiceActor, sound: SoundActor = SILENT): Promise<boolean> {
    if (this.running) this.cancel();
    const gen = ++this.generation;
    this.running = true;
    this.skipping = this.instant;
    this.actors = { table, hud, dice, sound };
    dice.autoAdvance = !this.interactive;
    this.applySpeed();
    try {
      for (const step of steps) {
        if (gen !== this.generation) return false;
        this._step = step;
        await this.play(step, gen);
      }
      return gen === this.generation;
    } finally {
      if (gen === this.generation) {
        if (this.skipping) table.highlight(null);
        this._step = null;
        this.running = false;
        this.skipping = false;
      }
    }
  }

  // ---------- the clock ----------

  private applySpeed(): void {
    const a = this.actors;
    if (a === null) return;
    const s = this._paused ? 0 : this._speed;
    a.dice.speed = s;
    a.table.setSpeed(s);
  }

  /** Waits `base` seconds at game speed 1. */
  private wait(base: number): Promise<void> {
    return this.tween(base, null);
  }

  /** Runs `fn` from 0 to 1 over `base` seconds at game speed 1, eased; at once (at 1) while skipping. */
  private tween(base: number, fn: ((t: number) => void) | null, ease: (t: number) => number = linear, background = false): Promise<void> {
    if (base <= 0 || this.skipping) {
      fn?.(1);
      return Promise.resolve();
    }
    fn?.(0);
    return new Promise((resolve) => {
      this.timers.add({ start: this.time, duration: scaled(base, this._speed), fn, ease, resolve, background });
    });
  }

  private finishTimers(apply: boolean): void {
    const all = [...this.timers];
    this.timers.clear();
    for (const t of all) {
      if (apply) t.fn?.(t.ease(1));
      t.resolve();
    }
  }

  // ---------- the steps ----------

  private floatOver(table: TableActor, id: number, text: FloatText): void {
    const p = table.position(id);
    if (p === null || this.skipping) return;
    const at = up(p, table.height(id) + 0.45);
    const handle = table.floatText(text);
    this.effects.add(handle);
    void this.tween(PACING.FLOAT_TEXT, (t) => {
      const fade = t <= FLOAT_HOLD_SHARE ? 1 : 1 - (t - FLOAT_HOLD_SHARE) / (1 - FLOAT_HOLD_SHARE);
      handle.set(up(at, FLOAT_RISE * quadOut(t)), Math.max(0, fade));
      if (t >= 1) {
        handle.remove();
        this.effects.delete(handle);
      }
    }, linear, true);
  }

  private async play(step: Step, gen: number): Promise<void> {
    const { table, hud, dice, sound } = this.actors!;
    const live = (): boolean => gen === this.generation;
    const id = 'figureId' in step ? step.figureId : null;

    if (step.kind === 'raise') table.raise(step.figureId, step.at, step.facing);
    if (step.log !== undefined) {
      hud.log({
        text: step.log, ...(step.logColor !== undefined ? { color: step.logColor } : {}), ...(step.logStrong ? { strong: true } : {}),
      });
    }
    // A hop's or a landing's sound plays as it lands; every other step's as it starts.
    const soundAtEnd = step.kind === 'hop' || step.kind === 'glide';
    if (step.sound !== undefined && !soundAtEnd && !this.skipping) sound.play(step.sound);
    if (step.flash !== undefined && id !== null) {
      table.flash(id, step.flash);
      if (step.kind === 'swap') table.flash(step.otherId, step.flash);
    }
    if (step.float !== undefined && id !== null) this.floatOver(table, id, step.float);

    switch (step.kind) {
      case 'log': case 'shrine': case 'heal': case 'mend': case 'omen': case 'burn': case 'result': case 'raise':
        await this.wait(step.durationSec);
        break;
      case 'coffer':
        table.openCoffer(step.at, step.shrine);
        await this.wait(step.durationSec);
        break;
      case 'wound':
        table.play(step.figureId, 'hit');
        await this.wait(step.durationSec);
        break;
      case 'anim':
        table.play(step.figureId, step.anim);
        break;
      case 'hop': {
        const [from, to] = step.path;
        const a = table.position(step.figureId) ?? table.spot(from, null);
        let b: Vec3;
        if (step.large) {
          // A large figure turns as it goes: its head onto the next hex, its tail onto the one the head left.
          table.setPose(step.figureId, { hex: to, tail: step.tail, facing: step.facing });
          b = table.spot(to, step.tail);
        } else {
          b = table.top(to);
          table.faceToward(step.figureId, b);
        }
        const height = (step.large ? HOP_HEIGHT * 0.5 : HOP_HEIGHT) + Math.abs(b.y - a.y);
        await this.tween(step.durationSec, (t) => table.moveTo(step.figureId, arc(a, b, height, t)));
        if (live() && !this.skipping && step.sound !== undefined) sound.play(step.sound);
        break;
      }
      case 'glide': {
        const a = table.position(step.figureId) ?? table.spot(step.pose.hex, step.pose.tail);
        const cruise = Math.max(a.y, ...step.over.map((h) => table.top(h).y)) + FLIGHT_CLEARANCE;
        if (step.phase === 'down') {
          const b = table.spot(step.to, step.pose.tail);
          await this.tween(step.durationSec, (t) => table.moveTo(step.figureId, lerp(a, b, t)));
          if (!live()) return;
          if (step.pose.tail !== null) table.setPose(step.figureId, step.pose);
          if (!this.skipping && step.sound !== undefined) sound.play(step.sound);
        } else {
          const top = table.top(step.to);
          const b = { x: top.x, y: cruise, z: top.z };
          if (step.phase === 'across') table.faceToward(step.figureId, b);
          await this.tween(step.durationSec, (t) => table.moveTo(step.figureId, lerp(a, b, t)));
        }
        break;
      }
      case 'turn': {
        const a = table.position(step.figureId);
        if (a === null) break;
        if (step.pivot) {
          // A large figure pivots on its head: its tail swings round behind its facing.
          const b = table.spot(step.pose.hex, step.pose.tail);
          await this.tween(step.durationSec, (t) => table.moveTo(step.figureId, lerp(a, b, t)));
        } else {
          const from = table.yaw(step.figureId) ?? 0, to = facingYaw(step.pose.facing);
          const d = angleDiff(from, to);
          if (Math.abs(d) >= 0.01) await this.tween(step.durationSec, (t) => table.setYaw(step.figureId, from + d * t));
        }
        if (live()) table.setPose(step.figureId, step.pose);
        break;
      }
      case 'lunge': {
        const home = table.position(step.figureId), target = table.position(step.targetId);
        if (home === null || target === null) break;
        table.faceToward(step.figureId, target);
        const dx = target.x - home.x, dz = target.z - home.z;
        const len = Math.hypot(dx, dz);
        const reach = Math.min(LUNGE_REACH, len * 0.4);
        const tip = len > 0.01 ? { x: home.x + (dx / len) * reach, y: home.y, z: home.z + (dz / len) * reach } : home;
        await this.tween(step.durationSec / 2, (t) => table.moveTo(step.figureId, lerp(home, tip, t)), backOut);
        if (!live()) return;
        await this.tween(step.durationSec / 2, (t) => table.moveTo(step.figureId, lerp(tip, home, t)), quadInOut);
        if (live()) table.setPose(step.figureId, step.pose);
        break;
      }
      case 'projectile': {
        const from = table.position(step.figureId), target = table.position(step.targetId);
        if (from === null || target === null) break;
        table.faceToward(step.figureId, target);
        const start = up(from, table.height(step.figureId) * 0.7);
        const end = up(target, table.height(step.targetId) * 0.55);
        const height = 0.3 + 0.15 * step.distance;
        const shot = this.skipping ? null : table.shot();
        if (shot !== null) this.effects.add(shot);
        await this.tween(step.durationSec, (t) => shot?.set(arc(start, end, height, t), 1));
        if (shot !== null) { shot.remove(); this.effects.delete(shot); }
        if (live()) table.setPose(step.figureId, step.pose);
        break;
      }
      case 'aim':
        if (step.toward !== null) {
          table.highlight(step.area);
          if (step.figureId !== null) table.faceToward(step.figureId, table.top(step.toward));
        } else {
          table.highlight(null);
          if (step.figureId !== null && step.pose !== null) table.setPose(step.figureId, step.pose);
          await this.wait(step.durationSec);
        }
        break;
      case 'dice': {
        if (this.skipping) break;
        const d = step.dice;
        if (d.mode === 'combat') {
          const wait = this.interactive && d.defenderMine && d.defense !== null;
          await dice.rollCombat(d.attack, d.defense, counts, wait, { title: d.title, wounds: d.wounds });
        } else if (d.mode === 'omen') {
          await dice.rollOmen(d.value, d.needed, { title: d.title, success: d.success });
        } else {
          // A roll the viewer isn't in (they are out of the game) throws and begins on its own.
          const auto = dice.autoAdvance;
          dice.autoAdvance = !this.interactive || !d.mine;
          try {
            await dice.rollInitiative(d.rolls.map((r) => ({ player: r.player, value: r.value, color: playerColor(r.player), name: r.name })),
              { turnOrder: d.turnOrder });
          } finally {
            dice.autoAdvance = auto;
          }
        }
        break;
      }
      case 'pull': case 'blink': case 'carry': {
        const a = table.position(step.figureId);
        if (a === null) break;
        const b = table.spot(step.pose.hex, step.pose.tail);
        if (step.kind === 'pull') {
          await this.tween(step.durationSec, (t) => table.moveTo(step.figureId, lerp(a, b, t)));
        } else if (step.kind === 'blink') {
          await this.tween(step.durationSec / 2, (t) => table.setScale(step.figureId, 1 - 0.95 * t), quadIn);
          if (!live()) return;
          table.setPose(step.figureId, step.pose);
          await this.tween(step.durationSec / 2, (t) => table.setScale(step.figureId, 0.05 + 0.95 * t), quadOut);
        } else {
          // Up off its hex, across, and down beside its carrier.
          const lift = up(table.top(step.from), CARRY_LIFT), over = up(b, CARRY_LIFT);
          const leg = step.durationSec / 3;
          await this.tween(leg, (t) => table.moveTo(step.figureId, lerp(a, lift, t)), sineInOut);
          if (!live()) return;
          await this.tween(leg, (t) => table.moveTo(step.figureId, lerp(lift, over, t)), sineInOut);
          if (!live()) return;
          await this.tween(leg, (t) => table.moveTo(step.figureId, lerp(over, b, t)), sineInOut);
        }
        if (live()) table.setPose(step.figureId, step.pose);
        break;
      }
      case 'swap': {
        const a = table.position(step.figureId), b = table.position(step.otherId);
        const ta = table.spot(step.pose.hex, step.pose.tail), tb = table.spot(step.otherPose.hex, step.otherPose.tail);
        await this.tween(step.durationSec, (t) => {
          if (a !== null) table.moveTo(step.figureId, lerp(a, ta, t));
          if (b !== null) table.moveTo(step.otherId, lerp(b, tb, t));
        }, sineInOut);
        if (!live()) return;
        table.setPose(step.figureId, step.pose);
        table.setPose(step.otherId, step.otherPose);
        break;
      }
      case 'topple': {
        const p = table.position(step.figureId);
        if (p === null) break;
        // It turns to the one who struck it, so it falls backward, away from them.
        if (step.from !== null) table.faceToward(step.figureId, table.top(step.from));
        const half = step.durationSec / 2;
        if (table.animated(step.figureId)) {
          table.play(step.figureId, 'death');
          await this.wait(table.deathSeconds(step.figureId));
        } else {
          const tip = (TOPPLE_DEGREES * Math.PI) / 180;
          await this.tween(half, (t) => table.tilt(step.figureId, tip * t), quadIn);
        }
        if (!live()) return;
        await this.tween(half, (t) => table.moveTo(step.figureId, up(p, -SINK_DEPTH * t)), quadIn);
        if (live()) table.hide(step.figureId);
        break;
      }
      case 'banner':
        if (step.reveal !== null) hud.reveal?.(step.reveal.player, step.reveal.orderIndex, step.reveal.skipped, step.reveal.unitId);
        if (this.skipping) break;
        hud.banner(step.text, step.color);
        await this.wait(step.durationSec);
        if (live()) hud.banner(null);
        break;
    }
  }
}

export type PlaybackActors = { readonly table: TableActor; readonly hud: HudActor; readonly dice: DiceActor; readonly sound?: SoundActor };

export type DriveOptions = {
  /** Whose eyes the batch is seen through: the seat, or null when watching the computer play. */
  readonly me?: () => PlayerId | null;
  /**
   * The table should show `view` exactly: a played batch's view (before the model shows it and acks), or a view the
   * model showed without playback (a new game, an empty batch). Sync figures, life and markers here.
   */
  readonly onShown?: (view: GameState) => void;
  /** Players' own names (online), for the log and banners. */
  readonly names?: SeatNames;
};

/**
 * Plays every batch the model queues, one at a time, from the view the model shows, and acks each exactly once with
 * `playbackFinished()`. A batch of a game the model has left (restart) is cancelled and never acked. Returns a stop
 * function, which also cancels the batch playing.
 */
export function drivePlayback(model: MatchModel, player: Player, actors: PlaybackActors, options: DriveOptions = {}): () => void {
  let playing: { batch: unknown; gameId: number | null } | null = null;
  let lastView: GameState | null = null;
  let stopped = false;
  const me = options.me ?? (() => model.seat);

  const pump = (): void => {
    if (stopped) return;
    if (playing !== null && playing.gameId !== model.gameId) {
      // The model left the game this batch belongs to.
      playing = null;
      player.cancel();
    }
    if (playing !== null) return;
    const view = model.view;
    if (view !== null && view !== lastView) {
      lastView = view;
      options.onShown?.(view);
    }
    const head = model.queue[0];
    if (head === undefined || view === null) return;
    const mine = { batch: head as unknown, gameId: model.gameId };
    playing = mine;
    const steps = timeline(head.events, view, me(), options.names);
    // The human ended an activation: say so before the next turn's banner (Godot plays it only when interactive).
    if (head.endedUnit !== undefined && player.interactive) steps.unshift(turnOverStep(view, me(), head.endedUnit, options.names));
    void player.run(steps, actors.table, actors.hud, actors.dice, actors.sound ?? SILENT).then((done) => {
      if (playing !== mine) return;
      playing = null;
      if (stopped) return;
      if (done && model.gameId === mine.gameId && model.queue[0] === head) {
        lastView = head.viewAfter;
        options.onShown?.(head.viewAfter);
        model.playbackFinished();
      } else pump();
    }, (e: unknown) => {
      console.error('Playback failed:', e);
      if (playing !== mine) return;
      playing = null;
      // Show the batch's view anyway, so the match goes on.
      if (!stopped && model.gameId === mine.gameId && model.queue[0] === head) {
        lastView = head.viewAfter;
        options.onShown?.(head.viewAfter);
        model.playbackFinished();
      }
    });
  };

  const off = model.subscribe(pump);
  pump();
  return () => {
    stopped = true;
    off();
    if (playing !== null) player.cancel();
    playing = null;
  };
}

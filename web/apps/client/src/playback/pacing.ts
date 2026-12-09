// Every playback duration, copied verbatim from godot/scripts/Pacing.cs. Base values are seconds at game speed 1;
// `scaled` (Pacing.Scaled) divides one by the game-speed setting, never going under MIN_SECONDS. Values Pacing.cs marks
// "not scaled" are plain constants and are never passed through `scaled`.

/** The shortest any scaled wait or tween gets, so none is ever zero or negative (Pacing.MinSeconds). */
export const MIN_SECONDS = 0.01;

/** A base duration divided by the game speed, never shorter than MIN_SECONDS (Pacing.Scaled). */
export function scaled(seconds: number, gameSpeed: number): number {
  return Math.max(seconds / Math.max(0.01, gameSpeed), MIN_SECONDS);
}

/** The scaled playback waits of Pacing.cs, in seconds at game speed 1. */
export const PACING = {
  /** Time the roll result stays up after the last die. */
  RESULT_HOLD: 1.2,
  /** Time a turn banner stays up. */
  BANNER: 1.2,
  /** Shortest time a computer action takes, so you can follow it. */
  AI_MIN_THINK: 0.6,
  /** The computer's pause before each pick in a turn draft, so you can see what it took. */
  DRAFT_PICK: 0.8,
  /** Time a figure takes to be dragged down a level. */
  PULL: 0.3,
  /** Pause after a figure flashes for a wound. */
  WOUND_FLASH: 0.2,
  /** Time a figure's flash colour takes to fade back. */
  FLASH_FADE: 0.5,
  /** Time a moving figure takes to hop one hex. */
  HOP_PER_HEX: 0.22,
  /** Time a melee attacker takes to lunge toward its target, and again to step back. */
  LUNGE: 0.14,
  /** Time a ranged shot takes to fly from attacker to target. */
  PROJECTILE: 0.35,
  /** Time a destroyed figure takes to topple, and again to sink out of sight. */
  TOPPLE: 0.45,
  /** Time a floating "-N" or "Blocked" takes to rise and fade. */
  FLOAT_TEXT: 1.1,
  /** Time a figure burned by lava shows its orange flash before the wound plays. */
  BURN: 0.3,
  /** The hold after a sealed coffer breaks open, so its contents can be read. */
  COFFER: 0.7,
  /** Two figures trading places by an Exchange. */
  SWAP: 0.45,
  /** Each half of a Blink: shrinking away, then growing back on the new hex. */
  BLINK: 0.18,
  /** The hold after a fallen figure is raised. */
  RAISE: 0.6,
  /** Each of the three legs of a carried figure's ride: up off its hex, across, and down beside its carrier. */
  CARRY: 0.22,
  /** A figure turning to its facing as it lands, or turning in place. */
  TURN: 0.2,
} as const;

export type PacingName = keyof typeof PACING;

/** Every scaled wait of PACING at game speed `gameSpeed`. */
export function paced(gameSpeed: number): Record<PacingName, number> {
  const out = {} as Record<PacingName, number>;
  for (const k of Object.keys(PACING) as PacingName[]) out[k] = scaled(PACING[k], gameSpeed);
  return out;
}

/** LocalRoom's pacing at a game speed: the computer's shortest think and its draft-pick pause, in milliseconds. */
export function roomPacing(gameSpeed: number): { minThinkMs: number; draftPickMs: number } {
  return { minThinkMs: scaled(PACING.AI_MIN_THINK, gameSpeed) * 1000, draftPickMs: scaled(PACING.DRAFT_PICK, gameSpeed) * 1000 };
}

/** How high a hop arcs over level ground, in world units (not a time); a hop up or down arcs higher by the height difference. */
export const HOP_HEIGHT = 0.35;
/** How far above the highest column on its path a flying figure glides, in world units (not a time). */
export const FLIGHT_CLEARANCE = 1.6;
/** A large figure's hops are this much slower than a small one's: it is heavier. */
export const LARGE_HOP_FACTOR = 1.4;
/** How high a carried figure rides above the board, in world units. */
export const CARRY_LIFT = 0.9;
/** How fast the camera circles the board behind the title screen, in degrees per second (not scaled). */
export const TITLE_ORBIT_DEGREES_PER_SECOND = 4;
/** Unscaled wait before a dev option opens a popup, so the panel behind it has laid out. */
export const DEV_POPUP_DELAY = 0.3;

/** One slow pulse of the lava's glow, in seconds (not scaled by game speed; it stops while the game is paused). */
export const LAVA_PULSE_PERIOD = 3.5;

/** One full idle bob of a primitive figure, up and down, in seconds (not scaled). */
export const IDLE_BOB_PERIOD = 2;
/** One pulse of the ring under the active unit's figures, in seconds (not scaled). */
export const ACTIVE_RING_PULSE = 1.2;
/** Time a figure's flash colour takes to fade back, in seconds at game speed 1 (Godot `Pacing.FlashFade`). */
export const FLASH_FADE = PACING.FLASH_FADE;
/**
 * How long a KayKit figure blends into each animation, in seconds at game speed 1 (SceneModels.cs `Animator.Play`).
 * A hit plays once and blends back to idle; death holds its last frame.
 */
export const ANIM_BLEND = { idle: 0.15, walk: 0.1, hit: 0.05, death: 0.05 } as const;
/** The share of the death clip playback waits for before the figure counts as fallen (SceneModels.cs `DeathSeconds`). */
export const DEATH_CLIP_SHARE = 0.8;

/** One die's throw, from leaving the hand to rest, in seconds at game speed 1: each throw draws its length in this range (DiceStage.cs). */
export const DIE_THROW_SECONDS = { min: 0.85, max: 1.05 } as const;
/** The gap between one combat die of a row leaving the hand and the next, in seconds at game speed 1 (DiceTray.cs). */
export const DIE_STAGGER = 0.06;
/** The gap between one initiative d20 and the next, in seconds at game speed 1 (InitiativePanel.cs). */
export const INITIATIVE_DIE_STAGGER = 0.08;
/** How long a roll's result stays up before playback moves on, in seconds at game speed 1 (Pacing.cs `ResultHold`). */
export const RESULT_HOLD = PACING.RESULT_HOLD;

/** Seconds the pointer rests on a small card before the large card shows (Pacing.cs `CardPreviewDelay`; not scaled). */
export const CARD_PREVIEW_DELAY = 0.3;
/** How long a turn banner stays up, in seconds at game speed 1 (Pacing.cs `Banner`). */
export const BANNER = PACING.BANNER;

/** How far a melee lunge reaches toward its target, at most, in world units (EventPlayer.LungeReach). */
export const LUNGE_REACH = 0.4;
/** How far a destroyed figure sinks once it has toppled (EventPlayer.SinkDepth), in world units. */
export const SINK_DEPTH = 0.7;
/** How far a primitive figure tips over when destroyed, in degrees (EventPlayer.ToppleDegrees). */
export const TOPPLE_DEGREES = 80;
/** How far floating text rises while it fades, in world units (FloatingText.Rise). */
export const FLOAT_RISE = 0.8;
/** The share of FLOAT_TEXT the text holds full colour before fading (FloatingText.HoldShare). */
export const FLOAT_HOLD_SHARE = 0.4;

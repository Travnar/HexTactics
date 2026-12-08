// Every playback duration, copied from godot/scripts/Pacing.cs. Task 7 adds the scaled playback values; this file
// starts with the one the table needs.

/** One slow pulse of the lava's glow, in seconds (not scaled by game speed; it stops while the game is paused). */
export const LAVA_PULSE_PERIOD = 3.5;

/** One full idle bob of a primitive figure, up and down, in seconds (not scaled). */
export const IDLE_BOB_PERIOD = 2;
/** One pulse of the ring under the active unit's figures, in seconds (not scaled). */
export const ACTIVE_RING_PULSE = 1.2;
/** Time a figure's flash colour takes to fade back, in seconds at game speed 1 (Godot `Pacing.FlashFade`). */
export const FLASH_FADE = 0.5;
/**
 * How long a KayKit figure blends into each animation, in seconds at game speed 1 (SceneModels.cs `Animator.Play`).
 * A hit plays once and blends back to idle; death holds its last frame.
 */
export const ANIM_BLEND = { idle: 0.15, walk: 0.1, hit: 0.05, death: 0.05 } as const;
/** The share of the death clip playback waits for before the figure counts as fallen (SceneModels.cs `DeathSeconds`). */
export const DEATH_CLIP_SHARE = 0.8;

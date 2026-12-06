using System;

namespace Tactics.Game;

/// <summary>
/// Every playback wait, in seconds, divided by <see cref="Settings.GameSpeed"/> (the speed setting, or --speed) through
/// <see cref="Scaled"/>. Timers and tweens that use these stop while the game is paused.
/// </summary>
public static class Pacing
{
    /// <summary>The shortest any scaled wait or tween gets, so none is ever zero or negative.</summary>
    public const float MinSeconds = 0.01f;

    /// <summary>A base duration divided by the game speed, never shorter than <see cref="MinSeconds"/>.</summary>
    public static float Scaled(float seconds) => Math.Max(seconds / Math.Max(0.01f, Settings.GameSpeed), MinSeconds);

    /// <summary>Unscaled wait before --open=draft-maps opens the map list or --pick-map picks a map, so the draft panel has laid out.</summary>
    public const float DevPopupDelay = 0.3f;
    /// <summary>Seconds the pointer rests on a small card before its full card shows beside it.</summary>
    public const float CardPreviewDelay = 0.3f;
    /// <summary>Time between dice appearing in the tray.</summary>
    public static float DieReveal => Scaled(0.25f);
    /// <summary>Time the roll result stays up after the last die.</summary>
    public static float ResultHold => Scaled(1.2f);
    /// <summary>Time a turn banner stays up.</summary>
    public static float Banner => Scaled(1.2f);
    /// <summary>Shortest time a computer action takes, so you can follow it.</summary>
    public static float AiMinThink => Scaled(0.6f);
    /// <summary>Time a figure takes to be dragged down a level.</summary>
    public static float Pull => Scaled(0.3f);
    /// <summary>Pause after a figure flashes for a wound.</summary>
    public static float WoundFlash => Scaled(0.2f);
    /// <summary>Time a figure's flash colour takes to fade back.</summary>
    public static float FlashFade => Scaled(0.5f);
    /// <summary>Time a moving figure takes to hop one hex.</summary>
    public static float HopPerHex => Scaled(0.22f);
    /// <summary>Time a melee attacker takes to lunge toward its target, and again to step back.</summary>
    public static float Lunge => Scaled(0.14f);
    /// <summary>Time a ranged shot takes to fly from attacker to target.</summary>
    public static float Projectile => Scaled(0.35f);
    /// <summary>Time a destroyed figure takes to topple, and again to sink out of sight.</summary>
    public static float Topple => Scaled(0.45f);
    /// <summary>Time a floating "-N" or "Blocked" takes to rise and fade.</summary>
    public static float FloatText => Scaled(1.1f);

    /// <summary>How high a hop arcs over level ground, in world units (not a time); a hop up or down arcs higher by the height difference.</summary>
    public const float HopHeight = 0.35f;
    /// <summary>How far above the highest column on its path a flying figure glides, in world units (not a time).</summary>
    public const float FlightClearance = 1.6f;

    /// <summary>How fast the camera circles the board behind the title screen, in degrees per second (not scaled).</summary>
    public const float TitleOrbitDegreesPerSecond = 4f;
    /// <summary>One full idle bob of a figure, up and down, in seconds (not scaled).</summary>
    public const float IdleBobPeriod = 2f;
    /// <summary>One pulse of the ring under the active unit's figures, in seconds (not scaled).</summary>
    public const float ActiveRingPulse = 1.2f;
    /// <summary>One slow pulse of the lava's glow, in seconds (not scaled; it stops while the game is paused).</summary>
    public const float LavaPulsePeriod = 3.5f;
    /// <summary>Time a figure burned by lava shows its orange flash before the wound plays.</summary>
    public static float Burn => Scaled(0.3f);

    /// <summary>How long an omen die result shows before playback goes on.</summary>
    public static float Omen => Scaled(0.6f);
    /// <summary>The hold after a sealed coffer breaks open, so its contents can be read.</summary>
    public static float Coffer => Scaled(0.7f);
    /// <summary>Two figures trading places by an Exchange.</summary>
    public static float Swap => Scaled(0.45f);
    /// <summary>Each half of a Blink: shrinking away, then growing back on the new hex.</summary>
    public static float Blink => Scaled(0.18f);
    /// <summary>The hold after a fallen figure is raised.</summary>
    public static float Raise => Scaled(0.6f);
    /// <summary>Each of the three legs of a carried figure's ride: up off its hex, across, and down beside its carrier.</summary>
    public static float Carry => Scaled(0.22f);
    /// <summary>A figure turning to its facing as it lands, or turning in place.</summary>
    public static float Turn => Scaled(0.2f);
    /// <summary>A large figure's hops are this much slower than a small one's: it is heavier.</summary>
    public const float LargeHopFactor = 1.4f;
    /// <summary>How high a carried figure rides above the board.</summary>
    public const float CarryLift = 0.9f;
}

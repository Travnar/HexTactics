using System;

namespace Tactics.Game;

/// <summary>
/// Every playback wait, in seconds, divided by <see cref="Settings.GameSpeed"/> (the speed setting, or --speed).
/// Timers and tweens that use these stop while the game is paused.
/// </summary>
public static class Pacing
{
    private static float Scaled(float seconds) => seconds / Math.Max(0.01f, Settings.GameSpeed);

    /// <summary>Time between dice appearing in the tray.</summary>
    public static float DieReveal => Scaled(0.25f);
    /// <summary>Time the roll result stays up after the last die.</summary>
    public static float ResultHold => Scaled(1.2f);
    /// <summary>Time a turn banner stays up.</summary>
    public static float Banner => Scaled(1.2f);
    /// <summary>Shortest time a computer action takes, so you can follow it.</summary>
    public static float AiMinThink => Scaled(0.6f);
    /// <summary>Time a figure takes to step one hex.</summary>
    public static float MoveStep => Scaled(0.15f);
    /// <summary>Time a figure takes to be dragged down a level.</summary>
    public static float Pull => Scaled(0.3f);
    /// <summary>Pause after a figure flashes for a wound.</summary>
    public static float WoundFlash => Scaled(0.2f);
    /// <summary>Time a destroyed figure takes to shrink away.</summary>
    public static float Destroy => Scaled(0.3f);
    /// <summary>Time a figure's flash colour takes to fade back.</summary>
    public static float FlashFade => Scaled(0.5f);

    /// <summary>How fast the camera circles the board behind the title screen, in degrees per second (not scaled).</summary>
    public const float TitleOrbitDegreesPerSecond = 4f;
    /// <summary>One full idle bob of a figure, up and down, in seconds (not scaled).</summary>
    public const float IdleBobPeriod = 2f;
    /// <summary>One pulse of the ring under the active unit's figures, in seconds (not scaled).</summary>
    public const float ActiveRingPulse = 1.2f;
}

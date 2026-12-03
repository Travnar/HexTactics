namespace Tactics.Game;

/// <summary>Every playback wait, in seconds. Scene-tree timers run on game time, so --speed scales them all.</summary>
public static class Pacing
{
    /// <summary>Time between dice appearing in the tray.</summary>
    public const float DieReveal = 0.25f;
    /// <summary>Time the roll result stays up after the last die.</summary>
    public const float ResultHold = 1.2f;
    /// <summary>Time a turn banner stays up.</summary>
    public const float Banner = 1.2f;
    /// <summary>Shortest time a computer action takes, so you can follow it.</summary>
    public const float AiMinThink = 0.6f;
    /// <summary>Time a figure takes to step one hex.</summary>
    public const float MoveStep = 0.15f;
}

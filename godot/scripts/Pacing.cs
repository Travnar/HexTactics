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
    /// <summary>Time a figure takes to be dragged down a level.</summary>
    public const float Pull = 0.3f;
    /// <summary>Pause after a figure flashes for a wound.</summary>
    public const float WoundFlash = 0.2f;
    /// <summary>Time a destroyed figure takes to shrink away.</summary>
    public const float Destroy = 0.3f;
    /// <summary>Time a figure's flash colour takes to fade back.</summary>
    public const float FlashFade = 0.5f;
}

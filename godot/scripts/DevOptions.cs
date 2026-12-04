using System.Collections.Generic;
using System.Globalization;

namespace Tactics.Game;

/// <summary>
/// Dev options, given after "--" on the command line: --autoplay (AI drafts and plays every seat),
/// --start=ironbound|unfettered (skip the draft screen with that preset army; the computer still drafts), --speed=N,
/// --screenshot=path.png --frames=N (save a screenshot after N frames and quit; with --frames=0, F12 saves one).
/// </summary>
public sealed record DevOptions
{
    public bool Autoplay { get; init; }
    public string? StartArmy { get; init; }
    /// <summary>The game speed (Engine.TimeScale), or null to leave it alone.</summary>
    public double? Speed { get; init; }
    public string? ScreenshotPath { get; init; }
    public int ScreenshotFrames { get; init; } = 120;

    public static DevOptions Parse(IEnumerable<string> args)
    {
        var options = new DevOptions();
        foreach (var arg in args)
        {
            if (arg == "--autoplay") options = options with { Autoplay = true };
            else if (arg.StartsWith("--start=")) options = options with { StartArmy = arg["--start=".Length..] };
            else if (arg.StartsWith("--screenshot=")) options = options with { ScreenshotPath = arg["--screenshot=".Length..] };
            else if (arg.StartsWith("--frames=")) options = options with { ScreenshotFrames = int.Parse(arg["--frames=".Length..]) };
            else if (arg.StartsWith("--speed=")) options = options with { Speed = double.Parse(arg["--speed=".Length..], CultureInfo.InvariantCulture) };
        }
        return options;
    }
}

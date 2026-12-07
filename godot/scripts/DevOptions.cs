using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;

namespace Tactics.Game;

/// <summary>
/// Dev options, given after "--" on the command line: --autoplay (AI drafts and plays every seat),
/// --start=ironbound|unfettered (skip the draft screen with that preset army; the computer still drafts; or a comma list of
/// card ids to play instead), --match-script=<file> (with --start, or from the draft screen with --open=draft: play the human's side from the commands in that file;
/// see <see cref="MatchScript"/>), --speed=N,
/// --screenshot=path.png --frames=N (save a screenshot after N frames and quit; with --frames=0, F12 saves one),
/// --screenshot-screen=title|draft|match|paused|result (count the screenshot frames only once that screen is up),
/// --screenshot-event=AttackResolved|FigureMoved|FigureDestroyed|... (count them only once a rules event of that type plays),
/// --open=settings|howto|draft|draft-maps|builder|online|lobby|lobby-draft|cards|dice|match-setup (open that panel over the title screen, or go on to
/// the draft screen, with draft-maps also opening its map list, or to the map builder, the Play online screen, or with --host
/// the lobby, or the lobby's draft screen), --builder-map=<id> (with --open=builder: load that map into
/// the builder, a built-in one as a copy), --builder-script=<file> (with --open=builder: replay the builder commands in that
/// file, one per line; see <see cref="BuilderScript"/>), --pause-at-frame=N
/// (open the pause menu at frame N, counted from app start, if a match is up; ignored under --autoplay),
/// --restart-at-frame=N (choose Restart match at frame N, counted from app start, once a match is up) and --start-at-frame=N (start the match
/// with the drafted army after N frames on the title or draft screen), --camera-focus=<figureId> or --camera-focus=<col>,<row>
/// (start a match with the camera close on that figure, or on that hex in the map's rows and columns) and --camera-distance=N (how close, default 7), --players=N (with --autoplay: an N-seat
/// free-for-all on the map's start zones 1 to N, 2 to Constants.MaxPlayers), --map=<id> (the map to play and to show picked on the
/// draft screen: a built-in id from data/maps or a saved map id from user://maps, file name without ".json"; default
/// ridge, for every match: autoplay, --start and screenshots; an unknown or broken map falls back to ridge), --pick-map=<id> (with --open=draft: pick that map from the draft screen's list, as
/// a player would), --dump-sfx=<dir> (write every synthesized sound effect to
/// that directory as a .wav file and quit), --host[=port] (host an online game on that port, default 24680, with the map from
/// --map), --join=address[:port] (join one), --net-name=<name> (the player's name online), --net-password=<p> (the room
/// password to host or join with), --net-seats=N (host: N seats,
/// seat 2 open for a player and the rest played by the computer), --net-game-version=<v> (pretend to be another version
/// of the game, to see the host refuse it). With --autoplay online, the computer drafts, readies and plays this
/// player's seat, the host starts once everyone is ready, and each computer prints "Online game over: ..., hash ...".
/// --net-armies-shown: the host shows armies while drafting. --net-teams=1,2,2: the host's seats' teams, in seat order.
/// --net-open-seat=N: the host leaves seat N (2 to --net-seats) open for the player instead of seat 2.
/// --net-back-to-lobby: with --autoplay, the host goes back to the lobby when the match ends, and a client quits once it's there.
/// Both --autoplay and --start skip the title screen; --start is ignored under --autoplay, which drafts every army.
/// </summary>
public sealed record DevOptions
{
    public bool Autoplay { get; init; }
    public string? StartArmy { get; init; }
    /// <summary>
    /// --draft-query=text|chips: with --open=draft, types the text in the draft's search box and turns on the chips, a comma
    /// list of ironbound, unfettered (any faction name), hero, squad, ranged, special, flying and max=N.
    /// </summary>
    public string? DraftQuery { get; init; }
    /// <summary>A game speed that overrides the saved setting for this run (Settings.OverrideSpeed, which scales Pacing), or null.</summary>
    public double? Speed { get; init; }
    public string? ScreenshotPath { get; init; }
    public int ScreenshotFrames { get; init; } = 120;
    public Screen? ScreenshotScreen { get; init; }
    /// <summary>A rules event type name; the screenshot frames are counted only once one of these starts playing.</summary>
    public string? ScreenshotEvent { get; init; }
    /// <summary>"settings", "howto", "draft", "draft-maps", "builder" "cards" (every card size and state) or "dice" (a combat, omen and initiative roll): a panel to open over the title screen at start, or the draft screen (with its map list open), or the map builder.</summary>
    public string? Open { get; init; }
    public int PauseAtFrame { get; init; }
    public int RestartAtFrame { get; init; }
    public int StartAtFrame { get; init; }
    /// <summary>A map id to pick from the draft screen's list after --open=draft, as a player would, or null.</summary>
    public string? PickMap { get; init; }
    /// <summary>A map id to load into the builder after --open=builder, or null.</summary>
    public string? BuilderMap { get; init; }
    /// <summary>A file of map builder commands to replay after --open=builder (see <see cref="BuilderScript"/>), or null.</summary>
    public string? BuilderScript { get; init; }
    /// <summary>A file of match commands to play the human's side with, after --start (see <see cref="MatchScript"/>), or null.</summary>
    public string? MatchScript { get; init; }
    /// <summary>A figure id to center the camera on when a match starts, for close-up screenshots, or null.</summary>
    public int? CameraFocus { get; init; }
    /// <summary>A hex (map column and row) to center the camera on when a match starts, for close-ups of the terrain, or null.</summary>
    public (int Col, int Row)? CameraFocusHex { get; init; }
    public float CameraFocusDistance { get; init; } = 7f;
    /// <summary>Seats in an --autoplay match (each its own team), or null for the usual two.</summary>
    public int? Players { get; init; }
    /// <summary>--rounds=N, --points=N and --draft-style=copies|one-per-army|one-per-match: the rules of matches against the computer, or null for the defaults.</summary>
    public Tactics.Rules.MatchRules? Rules { get; init; }
    /// <summary>The map to play: a <see cref="MapCatalog"/> id (a file name in data/maps or user://maps without ".json").</summary>
    public string Map { get; init; } = MapCatalog.DefaultId;
    /// <summary>A directory to write the synthesized sound effects to (as .wav files) before quitting, or null.</summary>
    public string? DumpSfx { get; init; }
    /// <summary>The port to host an online game on, or null.</summary>
    public int? Host { get; init; }
    /// <summary>The address (and port) of an online game to join, or null.</summary>
    public string? Join { get; init; }
    public string? NetName { get; init; }
    public string? NetPassword { get; init; }
    public int? NetSeats { get; init; }
    public string? NetGameVersion { get; init; }
    public bool NetArmiesShown { get; init; }
    /// <summary>Teams (1 to 8) for the host's seats in order, or null for a team each.</summary>
    public int[]? NetTeams { get; init; }
    /// <summary>The host's seat (from 0) left open for a player, or null for seat 1.</summary>
    public int? NetOpenSeat { get; init; }
    public bool NetBackToLobby { get; init; }

    /// <summary>The rules event type names --screenshot-event accepts.</summary>
    private static readonly HashSet<string> EventNames = typeof(Tactics.Rules.GameEvent).Assembly.GetTypes()
        .Where(t => t.IsSubclassOf(typeof(Tactics.Rules.GameEvent)) && !t.IsAbstract)
        .Select(t => t.Name)
        .ToHashSet();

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
            else if (arg.StartsWith("--screenshot-screen=") && Enum.TryParse<Screen>(arg["--screenshot-screen=".Length..], true, out var screen))
                options = options with { ScreenshotScreen = screen };
            else if (arg.StartsWith("--screenshot-event="))
            {
                string name = arg["--screenshot-event=".Length..];
                if (EventNames.Contains(name)) options = options with { ScreenshotEvent = name };
                else Godot.GD.PrintErr($"Unknown --screenshot-event '{name}', ignored. Choose one of: {string.Join(", ", EventNames.Order())}.");
            }
            else if (arg.StartsWith("--open=")) options = options with { Open = arg["--open=".Length..] };
            else if (arg.StartsWith("--rounds=") || arg.StartsWith("--points=") || arg.StartsWith("--draft-style="))
            {
                var rules = options.Rules ?? Tactics.Rules.MatchRules.Default;
                string value = arg[(arg.IndexOf('=') + 1)..];
                Tactics.Rules.MatchRules? next = arg.StartsWith("--draft-style=")
                    ? value switch
                    {
                        "copies" => rules with { DraftStyle = Tactics.Rules.DraftStyle.Copies },
                        "one-per-army" => rules with { DraftStyle = Tactics.Rules.DraftStyle.OnePerArmy },
                        "one-per-match" => rules with { DraftStyle = Tactics.Rules.DraftStyle.OnePerMatch },
                        _ => null,
                    }
                    : int.TryParse(value, out int n) ? (arg.StartsWith("--rounds=") ? rules with { Rounds = n } : rules with { ArmyPoints = n }) : null;
                if (next is not null && next.Validate() is null) options = options with { Rules = next };
                else Godot.GD.PrintErr($"'{arg}' ignored: {next?.Validate() ?? "use --rounds=N, --points=N or --draft-style=copies|one-per-army|one-per-match"}");
            }
            else if (arg.StartsWith("--draft-query=")) options = options with { DraftQuery = arg["--draft-query=".Length..] };
            else if (arg.StartsWith("--pause-at-frame=")) options = options with { PauseAtFrame = int.Parse(arg["--pause-at-frame=".Length..]) };
            else if (arg.StartsWith("--start-at-frame=")) options = options with { StartAtFrame = int.Parse(arg["--start-at-frame=".Length..]) };
            else if (arg.StartsWith("--camera-focus="))
            {
                var parts = arg["--camera-focus=".Length..].Split(',');
                options = parts.Length == 2
                    ? options with { CameraFocusHex = (int.Parse(parts[0]), int.Parse(parts[1])) }
                    : options with { CameraFocus = int.Parse(parts[0]) };
            }
            else if (arg.StartsWith("--camera-distance=")) options = options with { CameraFocusDistance = float.Parse(arg["--camera-distance=".Length..], CultureInfo.InvariantCulture) };
            else if (arg.StartsWith("--players="))
            {
                if (int.TryParse(arg["--players=".Length..], out int n) && n >= Tactics.Rules.Constants.MinPlayers && n <= Tactics.Rules.Constants.MaxPlayers)
                    options = options with { Players = n };
                else Godot.GD.PrintErr($"--players must be {Tactics.Rules.Constants.MinPlayers} to {Tactics.Rules.Constants.MaxPlayers}; '{arg}' ignored.");
            }
            else if (arg.StartsWith("--map="))
            {
                string id = arg["--map=".Length..];
                // A bare file name only, so the option can't reach outside the map folders.
                if (id.Length > 0 && id.All(c => char.IsAsciiLetterOrDigit(c) || c is '_' or '-')) options = options with { Map = id };
                else Godot.GD.PrintErr($"--map takes a map id (a file name in data/maps or user://maps without \".json\"); '{arg}' ignored.");
            }
            else if (arg.StartsWith("--pick-map=")) options = options with { PickMap = arg["--pick-map=".Length..] };
            else if (arg.StartsWith("--builder-map=")) options = options with { BuilderMap = arg["--builder-map=".Length..] };
            else if (arg.StartsWith("--builder-script=")) options = options with { BuilderScript = arg["--builder-script=".Length..] };
            else if (arg.StartsWith("--match-script=")) options = options with { MatchScript = arg["--match-script=".Length..] };
            else if (arg == "--host") options = options with { Host = Tactics.Net.Protocol.DefaultPort };
            else if (arg.StartsWith("--host="))
            {
                if (int.TryParse(arg["--host=".Length..], out int port) && port is > 0 and < 65536) options = options with { Host = port };
                else Godot.GD.PrintErr($"--host takes a port from 1 to 65535; '{arg}' ignored.");
            }
            else if (arg.StartsWith("--join=")) options = options with { Join = arg["--join=".Length..] };
            else if (arg.StartsWith("--net-teams="))
            {
                var teams = arg["--net-teams=".Length..].Split(',').Select(t => int.TryParse(t, out int n) ? n : 0).ToArray();
                if (teams.All(t => t is >= 1 and <= Tactics.Rules.Constants.MaxPlayers)) options = options with { NetTeams = teams };
                else Godot.GD.PrintErr($"--net-teams takes teams 1 to {Tactics.Rules.Constants.MaxPlayers}, such as 1,2,2; '{arg}' ignored.");
            }
            else if (arg.StartsWith("--net-open-seat="))
            {
                if (int.TryParse(arg["--net-open-seat=".Length..], out int n) && n >= 2 && n <= Tactics.Rules.Constants.MaxPlayers)
                    options = options with { NetOpenSeat = n - 1 };
                else Godot.GD.PrintErr($"--net-open-seat must be 2 to {Tactics.Rules.Constants.MaxPlayers}; '{arg}' ignored.");
            }
            else if (arg == "--net-back-to-lobby") options = options with { NetBackToLobby = true };
            else if (arg == "--net-armies-shown") options = options with { NetArmiesShown = true };
            else if (arg.StartsWith("--net-name=")) options = options with { NetName = arg["--net-name=".Length..] };
            else if (arg.StartsWith("--net-password=")) options = options with { NetPassword = arg["--net-password=".Length..] };
            else if (arg.StartsWith("--net-game-version=")) options = options with { NetGameVersion = arg["--net-game-version=".Length..] };
            else if (arg.StartsWith("--net-seats="))
            {
                if (int.TryParse(arg["--net-seats=".Length..], out int n) && n >= Tactics.Rules.Constants.MinPlayers && n <= Tactics.Rules.Constants.MaxPlayers)
                    options = options with { NetSeats = n };
                else Godot.GD.PrintErr($"--net-seats must be {Tactics.Rules.Constants.MinPlayers} to {Tactics.Rules.Constants.MaxPlayers}; '{arg}' ignored.");
            }
            else if (arg.StartsWith("--dump-sfx=")) options = options with { DumpSfx = arg["--dump-sfx=".Length..] };
            else if (arg.StartsWith("--restart-at-frame=")) options = options with { RestartAtFrame = int.Parse(arg["--restart-at-frame=".Length..]) };
        }
        if (options.Autoplay && options.PauseAtFrame > 0 && options.Host is null && options.Join is null)
        {
            // Under --autoplay nobody could resume, so the run would stay paused forever.
            Godot.GD.PrintErr("--pause-at-frame can't be used with --autoplay (nobody could resume); ignored.");
            options = options with { PauseAtFrame = 0 };
        }
        if (options.Host is not null && options.Join is not null)
        {
            Godot.GD.PrintErr("--host and --join can't be used together; joining.");
            options = options with { Host = null };
        }
        if (options.Autoplay && options.StartArmy is not null)
            Godot.GD.PrintErr($"Warning: --start={options.StartArmy} is ignored under --autoplay: the computer drafts every army.");
        return options;
    }
}

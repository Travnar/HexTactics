using System;
using System.IO;
using System.Linq;
using Godot;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The --builder-script dev option: replays map builder commands from a file, one per line, a few frames apart, through
/// the same calls the builder's buttons and mouse use. Blank lines and lines starting with '#' are skipped. Hexes are
/// "col,row" in the map's offset rows and columns. Commands:
/// new W H · load &lt;id&gt; · brush &lt;height|grass|rock|water|lava|ice|tree|boulder|mountain|clear|ember|iron|wind|clearshrine|add|remove|zone1..zone4|erase&gt; ·
/// click C,R · drag C,R C,R ... (one stroke) · rclick C,R · undo · name &lt;text&gt; · save · loadlist · newprompt (open those
/// prompts, as the Load and New buttons do) · ok · cancel (answer the open
/// prompt) · back · testplay · checkpicks (clicks every piece through the camera and checks it picks its own hex) ·
/// checkghosts (with the Add hex brush: clicks every ghost hex through the camera and checks it picks that hex) ·
/// checkmatchpicks (clicks at figure height over every open hex beside a piece with a match's ray and checks the piece
/// never takes it) ·
/// print · wait N (frames) · screenshot &lt;path&gt; · quit. Every command and its result is printed.
/// </summary>
public partial class BuilderScript : Node
{
    private const int FramesBetween = 3;

    private string[] _lines = Array.Empty<string>();
    private int _next, _wait = FramesBetween;
    private MapBuilder _builder = null!;
    private Hud _hud = null!;
    private AppFlow _flow = null!;

    public static void Attach(Node parent, string path, MapBuilder builder, Hud hud, AppFlow flow)
    {
        string[] lines;
        try { lines = File.ReadAllLines(path); }
        catch (Exception e)
        {
            GD.PrintErr($"--builder-script={path}: can't read it: {e.Message}");
            return;
        }
        parent.AddChild(new BuilderScript
        {
            Name = "BuilderScript", ProcessMode = ProcessModeEnum.Always, _lines = lines, _builder = builder, _hud = hud, _flow = flow,
        });
    }

    public override void _Process(double delta)
    {
        if (--_wait > 0) return;
        _wait = FramesBetween;
        while (_next < _lines.Length)
        {
            string line = _lines[_next++].Trim();
            if (line.Length == 0 || line.StartsWith('#')) continue;
            GD.Print($"builder> {line}");
            ulong start = Time.GetTicksUsec();
            try { Run(line); }
            catch (Exception e) { GD.PrintErr($"builder> '{line}' failed: {e.Message}"); }
            GD.Print($"builder: took {(Time.GetTicksUsec() - start) / 1000.0:0.0} ms");
            return;
        }
        SetProcess(false);
        GD.Print("builder> script done");
    }

    private void Run(string line)
    {
        var parts = line.Split(' ', StringSplitOptions.RemoveEmptyEntries);
        string rest = line.Length > parts[0].Length ? line[parts[0].Length..].Trim() : "";
        switch (parts[0])
        {
            case "new": _builder.NewMap(int.Parse(parts[1]), int.Parse(parts[2])); break;
            case "load":
                var entry = MapCatalog.Find(rest) ?? throw new ArgumentException($"no map '{rest}'");
                _builder.Load(entry);
                break;
            case "brush":
                _builder.PickBrush(Brush.All.FirstOrDefault(b => b.ScriptName == rest) ?? throw new ArgumentException($"no brush '{rest}'"));
                break;
            case "click":
                _builder.BeginStroke();
                _builder.Paint(Hex(parts[1]));
                _builder.EndStroke();
                break;
            case "drag":
                _builder.BeginStroke();
                foreach (var p in parts.Skip(1)) _builder.Paint(Hex(p));
                _builder.EndStroke();
                break;
            case "rclick": _builder.RightClick(Hex(parts[1])); break;
            case "undo": _builder.Undo(); break;
            case "name": _hud.Builder.MapName = rest; _builder.Map.Name = rest; break;
            case "save": _builder.Save(_hud.Builder.MapName); break;
            case "loadlist": _hud.Builder.OpenLoad(MapCatalog.List(), _builder.Unsaved); break;
            case "newprompt": _hud.Builder.OpenNew(_builder.Unsaved); break;
            case "ok": _hud.Builder.PressPromptOk(); break;
            case "cancel": _hud.Builder.ClosePrompt(); break;
            case "back": _builder.Escape(); break;
            case "testplay": _builder.TestPlay(); break;
            case "checkpicks": CheckPicks(); break;
            case "checkghosts": CheckGhosts(); break;
            case "checkmatchpicks": CheckMatchPicks(); break;
            case "print": break;
            case "wait": _wait = int.Parse(parts[1]); break;
            case "screenshot":
                GetViewport().GetTexture().GetImage().SavePng(rest);
                GD.Print($"Saved screenshot to {rest}");
                break;
            case "quit": GetTree().Quit(); break;
            default: throw new ArgumentException("unknown command");
        }
        GD.Print($"builder: screen {_flow.Current}, {_builder.Map.Tiles.Count} hexes, revision {_builder.Map.Revision}, " +
                 $"unsaved {_builder.Unsaved}, prompt {_hud.Builder.PromptOpen}, problems: " +
                 (_builder.Problems.Count == 0 ? "none" : string.Join(" | ", _builder.Problems)));
    }

    private static Hex Hex(string colRow)
    {
        var p = colRow.Split(',');
        return Tactics.Rules.Hex.FromOffsetOddR(int.Parse(p[0]), int.Parse(p[1]));
    }

    /// <summary>
    /// Where a figure would stand on an open hex beside a piece (a point <see cref="FigureHeight"/> above its top), a click
    /// with a match's ray (<see cref="HumanTurnController.PickMask"/>) must never hit a piece's pick body: it picks the hex
    /// itself, or a column in front of it. Also counts the clicks on the hex itself that a piece would have taken if its
    /// pick body were on that mask (the bug this layer split fixes).
    /// </summary>
    private void CheckMatchPicks()
    {
        var cam = GetViewport().GetCamera3D();
        var rect = GetViewport().GetVisibleRect();
        var space = cam.GetWorld3D().DirectSpaceState;
        Node? Under(Vector2 screen, uint mask)
        {
            var from = cam.ProjectRayOrigin(screen);
            var hit = space.IntersectRay(PhysicsRayQueryParameters3D.Create(from, from + cam.ProjectRayNormal(screen) * 500f, mask));
            return hit.Count > 0 ? hit["collider"].AsGodotObject() as Node : null;
        }
        bool IsPieceBody(Node? node) => node is CollisionObject3D body && (body.CollisionLayer & BoardView.FeaturePickLayer) != 0;
        var map = _builder.Map.Tiles;
        int own = 0, front = 0, none = 0, offScreen = 0, wrong = 0, rescued = 0;
        foreach (var tile in map.Values.Where(t => t.Feature == Feature.None
                     && Tactics.Rules.Hex.Directions.Any(d => map.TryGetValue(t.Hex + d, out var n) && n.Feature != Feature.None)))
        {
            var point = _builder.Board.TopCenter(tile.Hex) + Vector3.Up * FigureHeight;
            if (cam.IsPositionBehind(point) || !rect.HasPoint(cam.UnprojectPosition(point))) { offScreen++; continue; }
            var screen = cam.UnprojectPosition(point);
            var hit = Under(screen, HumanTurnController.PickMask);
            if (IsPieceBody(hit))
            {
                wrong++;
                GD.PrintErr($"checkmatchpicks: beside a piece, {tile.Hex.ToOffsetOddR()} picked the piece on {BoardView.HexOf(hit!)?.ToOffsetOddR()}");
            }
            else if (hit is null) none++;
            else if (BoardView.HexOf(hit) == tile.Hex)
            {
                own++;
                if (IsPieceBody(Under(screen, HumanTurnController.PickMask | BoardView.FeaturePickLayer))) rescued++;
            }
            else front++; // another hex's column stands in front of the point
        }
        GD.Print($"checkmatchpicks: of the open hexes beside a piece, {own} pick themselves at figure height, {front} are behind " +
                 $"another column, {none} hit nothing, {offScreen} off screen, {wrong} hit a piece; {rescued} of those picking " +
                 "themselves would be taken by a piece if its pick body were on the match's mask");
    }

    /// <summary>How far above a hex's top <see cref="CheckMatchPicks"/> clicks: about the middle of a standing figure.</summary>
    private const float FigureHeight = 0.5f;

    /// <summary>Every ghost hex (the Add hex brush's) must pick as itself where nothing stands in front of it.</summary>
    private void CheckGhosts()
    {
        var cam = GetViewport().GetCamera3D();
        var rect = GetViewport().GetVisibleRect();
        int own = 0, hidden = 0, offScreen = 0, wrong = 0;
        foreach (var hex in _builder.Map.EdgeHexes())
        {
            var point = BoardView.Center(hex) + Vector3.Up * 0.06f;
            if (cam.IsPositionBehind(point) || !rect.HasPoint(cam.UnprojectPosition(point))) { offScreen++; continue; }
            var hit = _builder.HexUnder(cam.UnprojectPosition(point));
            if (hit == hex) own++;
            else if (hit is { } other && _builder.Map.Tiles.ContainsKey(other)) hidden++; // a column in front
            else
            {
                wrong++;
                GD.PrintErr($"checkghosts: the ghost at {hex.ToOffsetOddR()} picked {(hit is { } h ? h.ToOffsetOddR().ToString() : "nothing")}");
            }
        }
        GD.Print($"checkghosts: {own} ghosts pick their own hex, {hidden} behind a column, {offScreen} off screen, {wrong} wrong");
    }

    /// <summary>
    /// For every hex with a piece on it, a click on the piece (projected from a point inside it to the screen) must pick
    /// that hex, so the piece can be cleared. A click hidden behind another piece is counted apart: it can't be seen either.
    /// </summary>
    private void CheckPicks()
    {
        var cam = GetViewport().GetCamera3D();
        var rect = GetViewport().GetVisibleRect();
        int own = 0, hidden = 0, offScreen = 0, wrong = 0;
        foreach (var tile in _builder.Map.Tiles.Values.Where(t => t.Feature != Feature.None))
        {
            var point = _builder.Board.TopCenter(tile.Hex) + Vector3.Up * 0.3f;
            if (cam.IsPositionBehind(point) || !rect.HasPoint(cam.UnprojectPosition(point))) { offScreen++; continue; }
            var hit = _builder.HexUnder(cam.UnprojectPosition(point));
            if (hit == tile.Hex) own++;
            else if (hit is { } other && _builder.Map.Tiles.TryGetValue(other, out var t) && t.Feature != Feature.None) hidden++;
            else
            {
                wrong++;
                GD.PrintErr($"checkpicks: the piece on {tile.Hex.ToOffsetOddR()} picked {(hit is { } h ? h.ToOffsetOddR().ToString() : "nothing")}");
            }
        }
        GD.Print($"checkpicks: {own} pieces pick their own hex, {hidden} hidden behind another piece, {offScreen} off screen, {wrong} wrong");
    }
}

using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

public enum BrushKind { Height, Terrain, Feature, Shrine, Coffer, AddHex, RemoveHex, Zone }

/// <summary>One tool in the map builder's palette. <see cref="ScriptName"/> names it in a --builder-script.</summary>
public sealed record Brush(string Label, string Group, BrushKind Kind, string Hint, string ScriptName,
    Terrain Terrain = Terrain.Ground, Feature Feature = Feature.None, int? Zone = null, Shrine Shrine = Shrine.None)
{
    /// <summary>The number of start zone brushes (zones 1 to 4); maps from files may have more, up to Constants.MaxPlayers.</summary>
    public const int ZoneBrushes = 4;

    public static readonly IReadOnlyList<Brush> All = BuildAll();

    private static List<Brush> BuildAll()
    {
        var all = new List<Brush>
        {
            new("Raise / lower", "Height", BrushKind.Height, "Left click raises a hex, right click lowers it. Drag to raise several.", "height"),
        };
        foreach (var (label, terrain) in new[] { ("Grass", Terrain.Ground), ("Rock", Terrain.Rock), ("Water", Terrain.Water), ("Lava", Terrain.Lava), ("Ice", Terrain.Ice) })
            all.Add(new(label, "Terrain", BrushKind.Terrain, $"Click or drag to paint {label.ToLowerInvariant()}.", label.ToLowerInvariant(), Terrain: terrain));
        foreach (var (label, feature) in new[] { ("Tree", Feature.Tree), ("Boulder", Feature.Boulder), ("Mountain", Feature.Mountain) })
            all.Add(new(label, "Pieces", BrushKind.Feature, $"Click or drag to place a {label.ToLowerInvariant()}. Pieces fill their hex and block movement and sight.",
                label.ToLowerInvariant(), Feature: feature));
        all.Add(new("Clear feature", "Pieces", BrushKind.Feature, "Click or drag to clear trees, boulders and mountains.", "clear"));
        foreach (var shrine in new[] { Shrine.Ember, Shrine.Iron, Shrine.Wind })
            all.Add(new(VisualCatalog.ShrineName(shrine), "Shrines", BrushKind.Shrine,
                $"Click or drag to set an {VisualCatalog.ShrineName(shrine)}. The team standing on it gets +{Constants.ShrineBonus} " +
                (shrine switch { Shrine.Ember => "attack die", Shrine.Iron => "defense die", _ => "move point" }) + ". Needs open ground.",
                shrine.ToString().ToLowerInvariant(), Shrine: shrine));
        all.Add(new("Coffer", "Shrines", BrushKind.Coffer,
            "Click or drag to set a sealed coffer: each game deals it a shrine stone, a salve or a snare, hidden until a figure " +
            "stops on it. Needs open ground outside the start zones.", "coffer"));
        all.Add(new("Clear shrine", "Shrines", BrushKind.Shrine, "Click or drag to remove shrines and coffers.", "clearshrine"));
        all.Add(new("Add hex", "Hexes", BrushKind.AddHex, "Click a faint hex around the edge (or in a hole) to add it.", "add"));
        all.Add(new("Remove hex", "Hexes", BrushKind.RemoveHex, "Click or drag to remove hexes. A removed hex leaves its start zone.", "remove"));
        for (int z = 0; z < ZoneBrushes; z++)
            all.Add(new($"Zone {z + 1}", "Start zones", BrushKind.Zone,
                $"Click or drag to mark start zone {z + 1}. Each zone needs {MapValidator.MinZoneHexes} or more open hexes.", $"zone{z + 1}", Zone: z));
        all.Add(new("Erase zone", "Start zones", BrushKind.Zone, "Click or drag to unmark start zone hexes.", "erase"));
        return all;
    }
}

/// <summary>
/// The map builder: the working copy of the map being built (<see cref="EditableMap"/>), the brush, mouse and key input
/// while the builder screen is up, and keeping the board view and <see cref="MapBuilderPanel"/> in step after each edit
/// (only the edited hexes' columns are rebuilt). A left press starts a stroke, one undo step however many hexes the
/// drag paints; a right click (without a drag, which orbits the camera) lowers a hex with the height brush. The
/// working copy stays between visits to the builder, until it is discarded.
/// Saving goes through <see cref="MapCatalog.Save"/>, so a built-in map is never written.
/// </summary>
public partial class MapBuilder : Node
{
    public BoardView Board { get; init; } = null!;
    public CameraRig Camera { get; init; } = null!;
    public MapBuilderPanel Panel { get; init; } = null!;
    /// <summary>
    /// Called after the whole board is rebuilt: dress the world around it, and with true (entering, New, Load) also
    /// put the camera back to its starting view of it; with false (Undo, a save that moved the map) the view stays.
    /// </summary>
    public Action<bool> BoardReplaced { get; init; } = _ => { };
    /// <summary>Whether the mouse is over the window, so the hover outline isn't left on a hex after the cursor leaves.</summary>
    public Func<bool> MouseInWindow { get; init; } = () => true;

    /// <summary>Back was confirmed: leave for the title screen.</summary>
    public event Action? LeaveRequested;
    /// <summary>Test play: the map (validated), and its saved id if it is saved with no changes since, else null.</summary>
    public event Action<Board, string?>? TestPlayRequested;

    /// <summary>A click within this many pixels of the right press lowers; farther is a camera orbit.</summary>
    private const float ClickSlop = 6f;
    private const int StartWidth = 12, StartHeight = 12;

    public EditableMap Map { get; private set; } = EditableMap.New(StartWidth, StartHeight);
    public Brush Brush { get; private set; } = Brush.All[0];
    public bool Active { get; private set; }

    private int _savedRevision;
    private string _savedName = "";
    private string? _savedId; // the user map this copy was loaded from or last saved as
    private Board _shown = null!;
    private IReadOnlyList<string> _problems = Array.Empty<string>();
    private bool _stroking;
    private readonly HashSet<Hex> _strokeHexes = new();
    private bool _strokeReshaped; // an Add hex or Remove hex stroke changed the board's outline, so the world is redressed when it ends
    private Vector2? _rightPress;

    public bool Unsaved => Map.Revision != _savedRevision || Map.Name != _savedName;
    public IReadOnlyList<string> Problems => _problems;

    public override void _Ready()
    {
        _savedRevision = Map.Revision;
        _savedName = Map.Name;
        Panel.BrushPicked += PickBrush;
        Panel.NewPressed += () => Panel.OpenNew(Unsaved);
        Panel.NewRequested += NewMap;
        Panel.LoadPressed += () => Panel.OpenLoad(MapCatalog.List(), Unsaved);
        Panel.LoadRequested += Load;
        Panel.SaveRequested += () => Save(Panel.MapName);
        Panel.TestPlayRequested += TestPlay;
        Panel.BackRequested += Back;
        Panel.NameChanged += name =>
        {
            Map.Name = name;
            Panel.ShowProblems(_problems, Unsaved); // a rename alone is an unsaved change
        };
    }

    /// <summary>The builder screen is up: show the working copy on the board.</summary>
    public void Enter()
    {
        Active = true;
        Board.ZoneRing = ZoneColor;
        Panel.ShowBrush(Brush);
        Panel.MapName = Map.Name;
        ShowAfresh();
    }

    /// <summary>The builder screen is going away: drop the zone rings, ghosts and any stroke (the board is rebuilt by whoever is next).</summary>
    public void Exit()
    {
        Active = false;
        _stroking = false;
        _strokeReshaped = false;
        _rightPress = null;
        Panel.ClosePrompt();
        Panel.SetMessage("");
        Board.ZoneRing = null;
        Board.ShowGhosts(Array.Empty<Hex>());
        Board.SetHover(null);
    }

    /// <summary>Esc: closes an open prompt, else asks to leave.</summary>
    public void Escape()
    {
        if (!Panel.ClosePrompt()) Back();
    }

    public void PickBrush(Brush brush)
    {
        Brush = brush;
        Panel.ShowBrush(brush);
        ShowGhosts();
    }

    public void NewMap(int width, int height)
    {
        try { Map = EditableMap.New(width, height); }
        catch (ArgumentOutOfRangeException e)
        {
            Panel.SetMessage(Plain(e), error: true);
            return;
        }
        _savedRevision = Map.Revision;
        _savedName = Map.Name;
        _savedId = null;
        Panel.MapName = Map.Name;
        Panel.SetMessage($"New {width} × {height} map.");
        ShowAfresh();
    }

    /// <summary>Loads a map to edit: a built-in one as a copy named "&lt;Name&gt; copy", a saved one as itself.</summary>
    public void Load(MapEntry entry)
    {
        if (entry.Board is null)
        {
            Panel.SetMessage($"{entry.Name} can't be loaded: {entry.Problem}", error: true);
            return;
        }
        Map = EditableMap.FromBoard(entry.Board);
        if (entry.BuiltIn) Map.Name = $"{entry.Board.Name} copy";
        _savedRevision = Map.Revision;
        _savedName = Map.Name;
        _savedId = entry.BuiltIn ? null : entry.Id;
        Panel.MapName = Map.Name;
        Panel.SetMessage(entry.BuiltIn ? $"Loaded a copy of {entry.Name}. Saving it makes a new map; {entry.Name} is never changed." : $"Loaded {entry.Name}.");
        ShowAfresh();
    }

    /// <summary>
    /// Saves the map as <paramref name="name"/> through <see cref="MapCatalog.Save"/>, asking first if that would overwrite
    /// a saved map other than the one being edited. Refused while the map has problems.
    /// </summary>
    public void Save(string name)
    {
        if (_problems.Count > 0)
        {
            Panel.SetMessage($"Can't save yet: {_problems[0]}", error: true);
            return;
        }
        string slug;
        try { slug = MapCatalog.SlugFor(name); }
        catch (ArgumentException e)
        {
            Panel.SetMessage(Plain(e), error: true);
            return;
        }
        if (slug != _savedId && MapCatalog.UserMapExists(slug))
        {
            Panel.Confirm("Overwrite?", $"A saved map already uses the file {slug}.json. Overwrite it with this map?", "Overwrite", () => WriteMap(name));
            return;
        }
        WriteMap(name);
    }

    private void WriteMap(string name)
    {
        // Saving writes the map starting at its top-left corner; move the working copy the same way, so the copy being
        // edited and the file stay the same map in the same coordinates (the camera moves with it, so nothing jumps).
        var shift = Map.Rebase();
        if (shift != new Hex(0, 0))
        {
            Camera.Position += BoardView.Center(shift);
            ShowAfresh(homeCamera: false);
        }
        Map.Name = name.Trim();
        try
        {
            var entry = MapCatalog.Save(Map.ToBoard(), Map.Name);
            _savedRevision = Map.Revision;
            _savedName = Map.Name;
            _savedId = entry.Id;
            Panel.SetMessage($"Saved {entry.Name} as {MapCatalog.UserFolder}/{entry.Id}.json.");
            GD.Print($"Map builder: saved {entry.Name} to {entry.Path}");
        }
        catch (ArgumentException e)
        {
            Panel.SetMessage(Plain(e), error: true);
            GD.PrintErr($"Map builder: save refused: {Plain(e)}");
        }
        RefreshStatus();
    }

    /// <summary>An exception message without the " (Parameter 'x')" .NET adds.</summary>
    private static string Plain(Exception e)
    {
        int cut = e.Message.IndexOf(" (Parameter '", StringComparison.Ordinal);
        return cut >= 0 ? e.Message[..cut] : e.Message;
    }

    public void TestPlay()
    {
        if (_problems.Count > 0)
        {
            Panel.SetMessage($"Can't play yet: {_problems[0]}", error: true);
            return;
        }
        TestPlayRequested?.Invoke(Map.ToBoard(), Unsaved ? null : _savedId);
    }

    private void Back()
    {
        if (!Unsaved)
        {
            LeaveRequested?.Invoke();
            return;
        }
        Panel.Confirm("Leave the builder?", "This map has unsaved changes.", "Leave without saving", () =>
        {
            Map = EditableMap.New(StartWidth, StartHeight);
            _savedRevision = Map.Revision;
            _savedName = Map.Name;
            _savedId = null;
            LeaveRequested?.Invoke();
        });
    }

    public void Undo()
    {
        if (!Map.Undo())
        {
            Panel.SetMessage("Nothing to undo.");
            return;
        }
        Panel.SetMessage("");
        ShowAfresh(homeCamera: false);
    }

    // ---------- editing ----------

    /// <summary>Starts a stroke: one undo step for every hex it paints.</summary>
    public void BeginStroke()
    {
        Map.Snapshot();
        _stroking = true;
        _strokeReshaped = false;
        _strokeHexes.Clear();
    }

    public void EndStroke()
    {
        _stroking = false;
        _strokeHexes.Clear();
        if (!_strokeReshaped) return;
        _strokeReshaped = false;
        BoardReplaced(false);
    }

    /// <summary>Paints the brush on a hex, once per stroke (a drag back over a hex doesn't raise it twice).</summary>
    public void Paint(Hex hex)
    {
        if (!_strokeHexes.Add(hex)) return;
        Apply(hex, lower: false);
    }

    /// <summary>A right click: lowers the hex with the height brush (its own undo step); other brushes ignore it.</summary>
    public void RightClick(Hex hex)
    {
        if (Brush.Kind != BrushKind.Height) return;
        Map.Snapshot();
        Apply(hex, lower: true);
    }

    private void Apply(Hex hex, bool lower)
    {
        bool changed = Brush.Kind switch
        {
            BrushKind.Height => lower ? Map.Lower(hex) : Map.Raise(hex),
            BrushKind.Terrain => Map.SetTerrain(hex, Brush.Terrain),
            BrushKind.Feature => Map.SetFeature(hex, Brush.Feature),
            BrushKind.Shrine => Brush.Shrine == Shrine.None ? Map.SetShrine(hex, Shrine.None) | Map.SetCoffer(hex, false) : Map.SetShrine(hex, Brush.Shrine),
            BrushKind.Coffer => Map.SetCoffer(hex, true),
            BrushKind.AddHex => Map.AddHex(hex),
            BrushKind.RemoveHex => Map.RemoveHex(hex),
            BrushKind.Zone => Map.SetZone(hex, Brush.Zone),
            _ => false,
        };
        if (!changed) return;
        Panel.SetMessage("");
        _shown = Map.ToBoard();
        Board.Refresh(_shown, new[] { hex });
        if (Brush.Kind is BrushKind.AddHex or BrushKind.RemoveHex)
        {
            ShowGhosts();
            _strokeReshaped = true;
        }
        RefreshStatus();
    }

    /// <summary>Rebuilds the whole board from the working copy (and with <paramref name="homeCamera"/>, the world and camera around it).</summary>
    private void ShowAfresh(bool homeCamera = true)
    {
        if (!Active) return; // shown on Enter
        _shown = Map.ToBoard();
        Board.Build(_shown);
        ShowGhosts();
        BoardReplaced(homeCamera);
        RefreshStatus();
    }

    private void ShowGhosts() =>
        Board.ShowGhosts(Active && Brush.Kind == BrushKind.AddHex ? Map.EdgeHexes() : Array.Empty<Hex>());

    private void RefreshStatus()
    {
        _problems = MapValidator.Problems(_shown);
        Panel.ShowProblems(_problems, Unsaved);
    }

    private Color? ZoneColor(Hex hex) => Map.ZoneOf(hex) is int zone ? VisualCatalog.PlayerColor(zone) : null;

    // ---------- input ----------

    public override void _Process(double delta)
    {
        if (!Active) return;
        bool overUi = GetViewport().GuiGetHoveredControl() is not null || Panel.PromptOpen;
        Board.SetHover(overUi || !MouseInWindow() ? null : HexUnder(GetViewport().GetMousePosition()));
    }

    public override void _UnhandledInput(InputEvent e)
    {
        if (!Active || Panel.PromptOpen) return;
        switch (e)
        {
            case InputEventKey { Pressed: true, Keycode: Key.Z, CtrlPressed: true }:
                GetViewport().SetInputAsHandled();
                EndStroke();
                Undo();
                break;
            case InputEventMouseButton { ButtonIndex: MouseButton.Left } b:
                if (b.Pressed)
                {
                    GetViewport().GuiReleaseFocus(); // so typing after a board click doesn't go on into the name field
                    BeginStroke();
                    if (HexUnder(b.Position) is { } hex) Paint(hex);
                }
                else EndStroke();
                break;
            case InputEventMouseMotion m when _stroking && (m.ButtonMask & MouseButtonMask.Left) != 0:
                if (HexUnder(m.Position) is { } painted) Paint(painted);
                break;
            case InputEventMouseButton { ButtonIndex: MouseButton.Right } r:
                // The camera orbits on a right drag; only a right click with no drag lowers.
                if (r.Pressed)
                {
                    GetViewport().GuiReleaseFocus();
                    _rightPress = r.Position;
                }
                else if (_rightPress is { } from)
                {
                    _rightPress = null;
                    if (from.DistanceTo(r.Position) <= ClickSlop && HexUnder(r.Position) is { } lowered) RightClick(lowered);
                }
                break;
        }
    }

    /// <summary>
    /// The hex under a screen point: a column, the piece standing on it, or a ghost hex. Only the board's pick layers are
    /// tested, so a figure left on the board never takes the click. A piece picks as its own hex, so it can be cleared.
    /// </summary>
    public Hex? HexUnder(Vector2 screen)
    {
        var cam = Camera.Camera;
        var from = cam.ProjectRayOrigin(screen);
        var query = PhysicsRayQueryParameters3D.Create(from, from + cam.ProjectRayNormal(screen) * 500f,
            BoardView.PickLayer | BoardView.FeaturePickLayer);
        var hit = cam.GetWorld3D().DirectSpaceState.IntersectRay(query);
        return hit.Count > 0 && hit["collider"].AsGodotObject() is Node node ? BoardView.HexOf(node) : null;
    }
}

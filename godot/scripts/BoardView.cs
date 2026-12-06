using System.Linq;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Renders the hex board as stacked columns (a top cap over sides, each with its terrain's material) with the terrain
/// pieces (<see cref="FeatureModels"/>) standing on them, and handles hex highlights and the hover outline. Meshes are
/// shared by height and terrain shape, materials by terrain, height and tint bucket, so a board costs a handful of each
/// however many hexes it has. Every lava top shares one glowing material whose glow pulses (see
/// <see cref="Pacing.LavaPulsePeriod"/>), and stops with the game when it is paused. Each hex is one cell node, so the
/// map builder can rebuild just the hexes an edit changed (<see cref="Refresh"/>); the builder also shows start zones as
/// rings (<see cref="ZoneRing"/>) and the hexes that can be added around the map (<see cref="ShowGhosts"/>).
/// </summary>
public partial class BoardView : Node3D
{
    public const float HexSize = 1f;       // center-to-corner
    public const float LevelHeight = 0.5f; // one height level
    public const string HexQMeta = "hex_q";
    public const string HexRMeta = "hex_r";
    /// <summary>Set on a facing arrow's pick body: the facing it stands for.</summary>
    public const string FacingMeta = "facing";
    /// <summary>
    /// The physics layer bit every hex pick body (and ghost hex) is on besides the default layer, so the builder can pick
    /// hexes alone, never a figure left on the board.
    /// </summary>
    public const uint PickLayer = 1u << 1;
    /// <summary>
    /// The physics layer a piece's (tree, boulder, mountain peak) pick body is on, alone: the builder's ray includes it so a
    /// piece can be clicked and cleared, but a match ray leaves it out, so a tall peak never steals a click from a figure
    /// beside or above it (the hex still picks through its column).
    /// </summary>
    public const uint FeaturePickLayer = 1u << 2;

    private const float ColumnRadius = HexSize * 0.97f;
    private const float WaterBedDepth = 0.12f; // how far below the water surface its bed is drawn
    private const int TintBuckets = 4;
    private const float HighlightLift = 0.03f; // the highlight disk's center above the hex top
    private const float HoverLift = 0.065f;    // the hover ring above the hex top (over the highlight disk)
    private const float ZoneLift = 0.05f;      // a start zone ring above the hex top (under the hover ring)

    private Board? _board;
    private readonly Dictionary<Hex, MeshInstance3D> _highlights = new();
    private readonly Dictionary<Hex, Node3D> _cells = new();
    private readonly List<Node3D> _ghosts = new();
    private MeshInstance3D? _hover;

    // Shared across rebuilds: a new game reuses the same meshes and materials.
    private readonly Dictionary<(int Height, bool Water), ArrayMesh> _columnMeshes = new();
    private readonly Dictionary<(Terrain Terrain, int Height, int Bucket), StandardMaterial3D> _topMaterials = new();
    private readonly Dictionary<Terrain, StandardMaterial3D> _sideMaterials = new();
    private readonly Dictionary<Color, StandardMaterial3D> _highlightMaterials = new();
    private StandardMaterial3D? _waterBed;
    private ShaderMaterial? _lavaTop;
    private double _lavaClock;
    private Mesh? _highlightMesh;
    private Mesh? _rimMesh;
    private Mesh? _hoverMesh;
    private StandardMaterial3D? _hoverMaterial;
    private readonly Dictionary<Color, StandardMaterial3D> _rimMaterials = new();
    private readonly Dictionary<Color, StandardMaterial3D> _zoneMaterials = new();
    private Mesh? _zoneMesh;
    private StandardMaterial3D? _ghostMaterial, _ghostRimMaterial;

    /// <summary>The map builder's start zone ring color for a hex (its zone's player color), or null for none; null in a match.</summary>
    public System.Func<Hex, Color?>? ZoneRing { get; set; }

    /// <summary>The flat unit vector from a hex's center toward its neighbor in direction <paramref name="facing"/>.</summary>
    public static Vector3 DirectionVector(int facing) => Center(Hex.Directions[facing]).Normalized();

    public static Vector3 Center(Hex h) =>
        new(HexSize * Mathf.Sqrt(3f) * (h.Q + h.R / 2f), 0f, HexSize * 1.5f * h.R);

    /// <summary>The hex whose column a world point is over (the inverse of <see cref="Center"/>, ignoring height).</summary>
    public static Hex HexAt(Vector3 p)
    {
        float r = p.Z / (HexSize * 1.5f);
        float q = p.X / (HexSize * Mathf.Sqrt(3f)) - r / 2f;
        float s = -q - r;
        int rq = Mathf.RoundToInt(q), rr = Mathf.RoundToInt(r), rs = Mathf.RoundToInt(s);
        float dq = Mathf.Abs(rq - q), dr = Mathf.Abs(rr - r), ds = Mathf.Abs(rs - s);
        if (dq > dr && dq > ds) rq = -rr - rs;
        else if (dr > ds) rr = -rq - rs;
        return new Hex(rq, rr);
    }

    /// <summary>Where a figure stands on a hex: the top of its column, or the surface of its water.</summary>
    public Vector3 TopCenter(Hex h)
    {
        var c = Center(h);
        c.Y = _board != null && _board.TryGetTile(h, out var t) ? TopY(t) : LevelHeight;
        return c;
    }

    /// <summary>
    /// Where a figure's view stands: <see cref="TopCenter"/> of its hex, or for a large figure halfway between its head and
    /// tail, at the higher of the two tops.
    /// </summary>
    public Vector3 FigureSpot(Hex head, Hex? tail)
    {
        var a = TopCenter(head);
        if (tail is not { } t) return a;
        var b = TopCenter(t);
        var mid = (a + b) / 2f;
        mid.Y = Mathf.Max(a.Y, b.Y);
        return mid;
    }

    private static float LandTop(int height) => (height + 1) * LevelHeight;
    private static float TopY(Tile t) => LandTop(t.Height) - (t.Terrain == Terrain.Water ? VisualCatalog.WaterDrop : 0f);

    public Vector3 BoardCenter
    {
        get
        {
            if (_board == null || _board.Tiles.Count == 0) return Vector3.Zero;
            var sum = Vector3.Zero;
            foreach (var h in _board.Tiles.Keys) sum += Center(h);
            return sum / _board.Tiles.Count;
        }
    }

    /// <summary>The distance from <see cref="BoardCenter"/> to the farthest column edge, on the ground plane.</summary>
    public float BoardRadius
    {
        get
        {
            if (_board == null || _board.Tiles.Count == 0) return 0f;
            var center = BoardCenter;
            float max = 0f;
            foreach (var h in _board.Tiles.Keys) max = Mathf.Max(max, (Center(h) - center).Length());
            return max + HexSize;
        }
    }

    public void Build(Board board)
    {
        _board = board;
        foreach (var child in GetChildren()) child.QueueFree();
        _highlights.Clear();
        _cells.Clear();
        _ghosts.Clear();
        _highlightMesh ??= new CylinderMesh { TopRadius = HexSize * 0.8f, BottomRadius = HexSize * 0.8f, Height = 0.04f, RadialSegments = 6, Rings = 1 };
        _rimMesh ??= HexRing(HexSize * 0.70f, HexSize * 0.80f);
        _hoverMesh ??= HexRing(HexSize * 0.84f, HexSize * 0.95f);
        _hoverMaterial ??= new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.HoverOutline,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            CullMode = BaseMaterial3D.CullModeEnum.Disabled,
            RenderPriority = 2,
        };

        foreach (var tile in board.Tiles.Values) AddCell(tile);

        _hover = new MeshInstance3D
        {
            Name = "HoverOutline",
            Mesh = _hoverMesh,
            MaterialOverride = _hoverMaterial,
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
            Visible = false,
        };
        AddChild(_hover);
    }

    /// <summary>
    /// Shows <paramref name="board"/> after an edit to <paramref name="hexes"/>: only their cells are rebuilt (a removed
    /// hex's cell is dropped, an added one's made). The rest of the board must be unchanged since the last build.
    /// </summary>
    public void Refresh(Board board, IEnumerable<Hex> hexes)
    {
        if (_board is null) { Build(board); return; }
        _board = board;
        foreach (var hex in new HashSet<Hex>(hexes))
        {
            if (_cells.Remove(hex, out var old))
            {
                RemoveChild(old);
                old.QueueFree();
            }
            _highlights.Remove(hex);
            if (board.TryGetTile(hex, out var tile)) AddCell(tile);
        }
    }

    /// <summary>One hex: its column, terrain piece, pick bodies, (hidden) highlight disk and, in the builder, its zone ring.</summary>
    private void AddCell(Tile tile)
    {
        var cell = new Node3D { Name = $"Hex_{tile.Hex.Q}_{tile.Hex.R}" };
        AddChild(cell);
        _cells[tile.Hex] = cell;

        bool water = tile.Terrain == Terrain.Water;
        var column = new MeshInstance3D
        {
            Mesh = ColumnMesh(tile.Height, water),
            Position = Center(tile.Hex),
        };
        column.SetSurfaceOverrideMaterial(0, SideMaterial(tile.Terrain));
        column.SetSurfaceOverrideMaterial(1, TopMaterial(tile.Terrain, tile.Height, TintBucket(tile.Hex)));
        if (water) column.SetSurfaceOverrideMaterial(2, WaterBedMaterial());
        cell.AddChild(column);

        float solid = TopY(tile);
        column.AddChild(PickBody(tile.Hex, solid / 2f, HexSize * 0.9f, solid));

        // A tree, boulders or a mountain peak stands on the top, and picks as its hex like the column does.
        if (FeatureModels.Build(tile.Feature, StableHash(tile.Hex)) is { } piece)
        {
            piece.Root.Position = new Vector3(0, solid, 0);
            column.AddChild(piece.Root);
            column.AddChild(PickBody(tile.Hex, solid + piece.Height / 2f, piece.Radius, piece.Height, FeaturePickLayer));
        }

        if (tile.Shrine != Shrine.None) column.AddChild(ShrineRune(tile.Shrine, solid));
        if (tile.Coffer) column.AddChild(CofferChest(solid, StableHash(tile.Hex)));

        var highlight = new MeshInstance3D
        {
            Mesh = _highlightMesh,
            Position = TopCenter(tile.Hex) + new Vector3(0, HighlightLift, 0),
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
            Visible = false,
        };
        // A darker rim around the disk, so a highlight reads on any terrain color.
        highlight.AddChild(new MeshInstance3D
        {
            Name = "Rim",
            Mesh = _rimMesh,
            Position = new Vector3(0, 0.021f, 0),
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
        });
        cell.AddChild(highlight);
        _highlights[tile.Hex] = highlight;

        if (ZoneRing?.Invoke(tile.Hex) is { } zoneColor)
        {
            _zoneMesh ??= HexRing(HexSize * 0.56f, HexSize * 0.80f);
            cell.AddChild(new MeshInstance3D
            {
                Name = "ZoneRing",
                Mesh = _zoneMesh,
                MaterialOverride = ZoneMaterial(zoneColor),
                Position = TopCenter(tile.Hex) + new Vector3(0, ZoneLift, 0),
                CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
            });
        }
    }

    /// <summary>
    /// Shows faint flat hexes where a hex can be added (the builder's Add hex brush), each picking as its hex; none
    /// replaces the last set. They sit at ground level, off the board's tiles.
    /// </summary>
    public void ShowGhosts(IEnumerable<Hex> hexes)
    {
        foreach (var ghost in _ghosts)
        {
            RemoveChild(ghost);
            ghost.QueueFree();
        }
        _ghosts.Clear();
        _ghostMaterial ??= new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.GhostHex,
            Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
        };
        _ghostRimMaterial ??= new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.GhostHexRim,
            Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            CullMode = BaseMaterial3D.CullModeEnum.Disabled,
        };
        _highlightMesh ??= new CylinderMesh { TopRadius = HexSize * 0.8f, BottomRadius = HexSize * 0.8f, Height = 0.04f, RadialSegments = 6, Rings = 1 };
        _hoverMesh ??= HexRing(HexSize * 0.84f, HexSize * 0.95f);
        foreach (var hex in hexes)
        {
            var ghost = new Node3D { Name = $"Ghost_{hex.Q}_{hex.R}", Position = Center(hex) };
            ghost.AddChild(new MeshInstance3D
            {
                Mesh = _highlightMesh,
                MaterialOverride = _ghostMaterial,
                Position = new Vector3(0, 0.03f, 0),
                CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
            });
            ghost.AddChild(new MeshInstance3D
            {
                Mesh = _hoverMesh,
                MaterialOverride = _ghostRimMaterial,
                Position = new Vector3(0, 0.06f, 0),
                CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
            });
            ghost.AddChild(PickBody(hex, 0.05f, HexSize * 0.9f, 0.1f));
            AddChild(ghost);
            _ghosts.Add(ghost);
        }
    }

    public override void _Process(double delta)
    {
        if (_lavaTop == null) return;
        // Process stops while the game is paused, so the pulse holds still with everything else.
        _lavaClock = (_lavaClock + delta) % Pacing.LavaPulsePeriod;
        float wave = 0.5f + 0.5f * Mathf.Sin((float)(_lavaClock / Pacing.LavaPulsePeriod) * Mathf.Tau);
        _lavaTop.SetShaderParameter("energy", Mathf.Lerp(VisualCatalog.LavaGlowMin, VisualCatalog.LavaGlowMax, wave));
    }

    /// <summary>
    /// An invisible body a ray pick reports as the hex: a cylinder of the given size centered <paramref name="y"/> up, on
    /// <paramref name="layers"/> (by default the default layer and <see cref="PickLayer"/>).
    /// </summary>
    private static StaticBody3D PickBody(Hex hex, float y, float radius, float height, uint layers = 1u | PickLayer)
    {
        var body = new StaticBody3D { Position = new Vector3(0, y, 0), CollisionLayer = layers };
        body.SetMeta(HexQMeta, hex.Q);
        body.SetMeta(HexRMeta, hex.R);
        body.AddChild(new CollisionShape3D { Shape = new CylinderShape3D { Radius = radius, Height = height } });
        return body;
    }

    public void Highlight(IEnumerable<Hex> hexes, Color color)
    {
        var material = HighlightMaterial(color);
        var rim = RimMaterial(color);
        foreach (var h in hexes)
        {
            if (!_highlights.TryGetValue(h, out var m)) continue;
            m.MaterialOverride = material;
            m.GetChild<MeshInstance3D>(0).MaterialOverride = rim;
            m.Visible = true;
        }
    }

    /// <summary>The lit hexes and the color each is lit in (for dev scripts).</summary>
    public IEnumerable<(Hex Hex, Color Color)> Highlights() =>
        _highlights.Where(p => p.Value.Visible)
            .Select(p => (p.Key, _highlightMaterials.FirstOrDefault(m => m.Value == p.Value.MaterialOverride).Key));

    public void ClearHighlights()
    {
        foreach (var m in _highlights.Values) m.Visible = false;
        HideFacingArrows();
    }

    private Node3D? _facingArrows;

    /// <summary>
    /// Arrows just past the edges of <paramref name="at"/>, one per facing in <paramref name="facings"/>, each pointing
    /// out over the neighbor it faces; <paramref name="chosen"/> is drawn brighter. Each has a pick body carrying
    /// <see cref="FacingMeta"/> (see <see cref="FacingOf"/>), so it can be clicked even where no hex lies beyond it.
    /// </summary>
    public void ShowFacingArrows(Hex at, IEnumerable<int> facings, int chosen)
    {
        HideFacingArrows();
        _facingArrows = new Node3D { Name = "FacingArrows" };
        var top = TopCenter(at);
        foreach (int f in facings)
        {
            var dir = DirectionVector(f);
            var material = new StandardMaterial3D
            {
                AlbedoColor = f == chosen ? VisualCatalog.FacingArrowChosen : VisualCatalog.FacingArrow,
                ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
                Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
                NoDepthTest = true,
            };
            float size = f == chosen ? 0.42f : 0.32f;
            var pivot = new Node3D
            {
                Position = FacingArrowSpot(at, f),
                Rotation = new Vector3(0, Mathf.Atan2(dir.X, dir.Z), 0),
            };
            pivot.AddChild(new MeshInstance3D
            {
                Mesh = new PrismMesh { Size = new Vector3(size, size, 0.05f) },
                MaterialOverride = material,
                CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
                Rotation = new Vector3(Mathf.Pi / 2f, 0, 0), // flat, pointing +Z (outward)
            });
            var body = new StaticBody3D();
            body.SetMeta(FacingMeta, f);
            body.AddChild(new CollisionShape3D { Shape = new BoxShape3D { Size = new Vector3(0.5f, 0.2f, 0.5f) } });
            pivot.AddChild(body);
            _facingArrows.AddChild(pivot);
        }
        AddChild(_facingArrows);
    }

    /// <summary>Where a facing arrow (see <see cref="ShowFacingArrows"/>) sits, for dev scripts to aim at.</summary>
    public Vector3 FacingArrowSpot(Hex at, int facing) => TopCenter(at) + DirectionVector(facing) * HexSize + Vector3.Up * 0.15f;

    /// <summary>The facing a facing arrow's pick body stands for, or null for any other node.</summary>
    public static int? FacingOf(Node node) => node.HasMeta(FacingMeta) ? node.GetMeta(FacingMeta).AsInt32() : null;

    /// <summary>How many facing arrows are showing, for dev scripts.</summary>
    public int FacingArrowCount => _facingArrows is { } arrows && IsInstanceValid(arrows) ? arrows.GetChildCount() : 0;

    public void HideFacingArrows()
    {
        _facingArrows?.QueueFree();
        _facingArrows = null;
    }

    /// <summary>Outlines the hex under the cursor with a thin gold ring, or hides the outline (null, or a hex off the board).</summary>
    public void SetHover(Hex? hex)
    {
        if (_hover == null) return;
        if (hex is Hex h && _board != null && _board.TryGetTile(h, out _))
        {
            _hover.Position = TopCenter(h) + new Vector3(0, HoverLift, 0);
            _hover.Visible = true;
        }
        else _hover.Visible = false;
    }

    public static Hex? HexOf(Node node) =>
        node.HasMeta(HexQMeta) ? new Hex(node.GetMeta(HexQMeta).AsInt32(), node.GetMeta(HexRMeta).AsInt32()) : null;

    /// <summary>A stable scrambled number per hex, for its tint jitter and its terrain piece's variation.</summary>
    /// <summary>A shrine's mark on its hex top: a glowing ring around a dim rune disc, in the shrine's color.</summary>
    private static Node3D ShrineRune(Shrine shrine, float top)
    {
        var color = VisualCatalog.ShrineColor(shrine);
        var root = new Node3D { Name = "Shrine", Position = new Vector3(0, top + 0.012f, 0) };
        root.AddChild(new MeshInstance3D
        {
            Mesh = new CylinderMesh { TopRadius = HexSize * 0.5f, BottomRadius = HexSize * 0.5f, Height = 0.01f, RadialSegments = 32, Rings = 1 },
            MaterialOverride = new StandardMaterial3D
            {
                AlbedoColor = color.Darkened(0.6f),
                EmissionEnabled = true, Emission = color, EmissionEnergyMultiplier = 0.35f, Roughness = 0.6f,
            },
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
        });
        root.AddChild(new MeshInstance3D
        {
            Mesh = new TorusMesh { InnerRadius = HexSize * 0.52f, OuterRadius = HexSize * 0.62f, Rings = 32, RingSegments = 6 },
            Scale = new Vector3(1f, 0.25f, 1f),
            MaterialOverride = new StandardMaterial3D
            {
                AlbedoColor = color, ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            },
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
        });
        return root;
    }

    /// <summary>
    /// A sealed coffer: a small iron-bound chest on the hex top, turned a little per hex, with a faint glow at its lock. It is
    /// low enough that a figure can stand on it once it is open (the cell is rebuilt without it).
    /// </summary>
    private static Node3D CofferChest(float top, uint hash)
    {
        var root = new Node3D { Name = "Coffer", Position = new Vector3(0, top, 0), RotationDegrees = new Vector3(0, hash % 60, 0) };
        var wood = new StandardMaterial3D { AlbedoColor = VisualCatalog.CofferWood, Roughness = 0.85f };
        var iron = new StandardMaterial3D { AlbedoColor = VisualCatalog.CofferIron, Metallic = 0.7f, Roughness = 0.45f };
        const float w = 0.46f, d = 0.32f, h = 0.24f;
        root.AddChild(new MeshInstance3D { Mesh = new BoxMesh { Size = new Vector3(w, h, d) }, Position = new Vector3(0, h / 2, 0), MaterialOverride = wood });
        // A rounded lid: half a cylinder lying along the chest's width.
        root.AddChild(new MeshInstance3D
        {
            Mesh = new CylinderMesh { TopRadius = d / 2, BottomRadius = d / 2, Height = w, RadialSegments = 12 },
            Position = new Vector3(0, h, 0), RotationDegrees = new Vector3(0, 0, 90), Scale = new Vector3(1f, 1f, 0.55f), MaterialOverride = wood,
        });
        foreach (float x in new[] { -w * 0.3f, w * 0.3f })
            root.AddChild(new MeshInstance3D
            {
                Mesh = new BoxMesh { Size = new Vector3(0.05f, h + 0.1f, d + 0.02f) }, Position = new Vector3(x, (h + 0.1f) / 2, 0), MaterialOverride = iron,
            });
        root.AddChild(new MeshInstance3D
        {
            Mesh = new BoxMesh { Size = new Vector3(0.07f, 0.08f, 0.02f) },
            Position = new Vector3(0, h * 0.8f, d / 2 + 0.01f),
            MaterialOverride = new StandardMaterial3D
            {
                AlbedoColor = VisualCatalog.CofferGlow, EmissionEnabled = true, Emission = VisualCatalog.CofferGlow, EmissionEnergyMultiplier = 1.5f,
            },
        });
        return root;
    }

    public static uint StableHash(Hex h)
    {
        unchecked
        {
            uint x = (uint)(h.Q * 73856093) ^ (uint)(h.R * 19349663);
            x ^= x >> 13;
            x *= 0x5bd1e995;
            x ^= x >> 15;
            return x;
        }
    }

    /// <summary>A stable small number per hex, for its tint jitter.</summary>
    private static int TintBucket(Hex h) => (int)(StableHash(h) % TintBuckets);

    private Material TopMaterial(Terrain terrain, int height, int bucket)
    {
        if (terrain == Terrain.Lava) return LavaTopMaterial();
        var key = (terrain, height, bucket);
        if (_topMaterials.TryGetValue(key, out var m)) return m;
        var color = VisualCatalog.TerrainTop(terrain);
        float alpha = color.A;
        // Higher ground is a little lighter, and each hex is nudged lighter or darker so the grid doesn't look flat.
        float jitter = (bucket - (TintBuckets - 1) / 2f) * 0.025f;
        color = color.Lightened(height * 0.035f);
        color = jitter >= 0 ? color.Lightened(jitter) : color.Darkened(-jitter);
        color.A = alpha;
        var jitterTint = Colors.White.Lightened(height * 0.035f);
        jitterTint = jitter >= 0 ? jitterTint.Lightened(jitter) : jitterTint.Darkened(-jitter * 2f);
        m = VisualCatalog.TexturedTop(terrain, jitterTint) ?? (terrain == Terrain.Water
            ? new StandardMaterial3D
            {
                AlbedoColor = color,
                Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
                Roughness = VisualCatalog.WaterRoughness,
                MetallicSpecular = 0.7f,
            }
            : terrain == Terrain.Ice
                ? new StandardMaterial3D { AlbedoColor = color, Roughness = VisualCatalog.IceRoughness, MetallicSpecular = 0.8f }
                : new StandardMaterial3D { AlbedoColor = color, Roughness = terrain == Terrain.Rock ? 0.8f : 0.95f });
        _topMaterials[key] = m;
        return m;
    }

    /// <summary>
    /// The one material every lava top shares, so a single parameter pulses all of their glow (see <see cref="_Process"/>):
    /// a dark crust broken into plates by glowing seams, laid out in world space so it flows across neighboring hexes.
    /// </summary>
    private ShaderMaterial LavaTopMaterial()
    {
        if (_lavaTop != null) return _lavaTop;
        _lavaTop = new ShaderMaterial { Shader = new Shader { Code = LavaShader } };
        _lavaTop.SetShaderParameter("crust", VisualCatalog.TerrainTop(Terrain.Lava));
        _lavaTop.SetShaderParameter("glow", VisualCatalog.LavaEmission);
        _lavaTop.SetShaderParameter("energy", VisualCatalog.LavaGlowMin);
        return _lavaTop;
    }

    private const string LavaShader = @"
shader_type spatial;
uniform vec3 crust : source_color;
uniform vec3 glow : source_color;
uniform float energy = 1.0;
varying vec2 ground;

vec2 jitter(vec2 p) {
    p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)));
    return fract(sin(p) * 43758.5453);
}

// How far a point is from the nearest seam between cells (0 on a seam).
float seam(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    float d1 = 8.0, d2 = 8.0;
    for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++) {
        vec2 g = vec2(float(x), float(y));
        float d = length(g + 0.15 + 0.7 * jitter(i + g) - f);
        if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
    return d2 - d1;
}

void vertex() { ground = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xz; }

void fragment() {
    float s = seam(ground * 1.1);
    float vein = 1.0 - smoothstep(0.02, 0.13, s);
    ALBEDO = mix(crust * 0.45, glow, vein);
    ROUGHNESS = mix(0.95, 0.5, vein);
    EMISSION = glow * (0.18 + 1.4 * vein) * energy;
}
";

    private StandardMaterial3D SideMaterial(Terrain terrain)
    {
        if (_sideMaterials.TryGetValue(terrain, out var m)) return m;
        m = VisualCatalog.TexturedSide(terrain) ?? new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.TerrainSide(terrain),
            Roughness = 1f,
            // Seen through the water's surface, a pond's banks show from the inside too.
            CullMode = terrain == Terrain.Water ? BaseMaterial3D.CullModeEnum.Disabled : BaseMaterial3D.CullModeEnum.Back,
        };
        if (terrain == Terrain.Water) m.CullMode = BaseMaterial3D.CullModeEnum.Disabled;
        _sideMaterials[terrain] = m;
        return m;
    }

    private StandardMaterial3D WaterBedMaterial() =>
        _waterBed ??= new StandardMaterial3D { AlbedoColor = VisualCatalog.WaterBed, Roughness = 1f };

    /// <summary>The rim of a highlight: its color, darkened and nearly opaque.</summary>
    private StandardMaterial3D RimMaterial(Color color)
    {
        if (_rimMaterials.TryGetValue(color, out var m)) return m;
        var rim = color.Darkened(0.45f);
        rim.A = 0.95f;
        m = new StandardMaterial3D
        {
            AlbedoColor = rim,
            Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            CullMode = BaseMaterial3D.CullModeEnum.Disabled,
            RenderPriority = 1,
        };
        _rimMaterials[color] = m;
        return m;
    }

    /// <summary>A start zone ring in a player's color, unshaded so it reads on any terrain.</summary>
    private StandardMaterial3D ZoneMaterial(Color color)
    {
        if (_zoneMaterials.TryGetValue(color, out var m)) return m;
        m = new StandardMaterial3D
        {
            AlbedoColor = color,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            CullMode = BaseMaterial3D.CullModeEnum.Disabled,
            RenderPriority = 1,
        };
        _zoneMaterials[color] = m;
        return m;
    }

    private StandardMaterial3D HighlightMaterial(Color color)
    {
        if (_highlightMaterials.TryGetValue(color, out var m)) return m;
        m = new StandardMaterial3D
        {
            AlbedoColor = color,
            Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
            ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            RenderPriority = 1, // drawn after the translucent water it may sit on
        };
        _highlightMaterials[color] = m;
        return m;
    }

    /// <summary>
    /// A column for one height: surface 0 the sides, surface 1 the top cap, and for water surface 2 the bed below the
    /// translucent surface. The column stands on y = 0 at its local origin.
    /// </summary>
    private ArrayMesh ColumnMesh(int height, bool water)
    {
        if (_columnMeshes.TryGetValue((height, water), out var mesh)) return mesh;
        float top = LandTop(height) - (water ? VisualCatalog.WaterDrop : 0f);
        mesh = new ArrayMesh();
        var corners = Corners(ColumnRadius);

        var sides = new SurfaceTool();
        sides.Begin(Mesh.PrimitiveType.Triangles);
        for (int i = 0; i < 6; i++)
        {
            var a = corners[i];
            var b = corners[(i + 1) % 6];
            var n = ((a + b) / 2f).Normalized();
            sides.SetNormal(n);
            var p0 = a; var p1 = b; var p2 = b + Vector3.Up * top; var p3 = a + Vector3.Up * top;
            // Godot's front faces wind clockwise.
            sides.AddVertex(p0); sides.AddVertex(p2); sides.AddVertex(p1);
            sides.AddVertex(p0); sides.AddVertex(p3); sides.AddVertex(p2);
        }
        sides.Commit(mesh);

        AddCap(mesh, corners, top);
        if (water) AddCap(mesh, corners, top - WaterBedDepth);
        _columnMeshes[(height, water)] = mesh;
        return mesh;
    }

    private static void AddCap(ArrayMesh mesh, Vector3[] corners, float y)
    {
        var cap = new SurfaceTool();
        cap.Begin(Mesh.PrimitiveType.Triangles);
        cap.SetNormal(Vector3.Up);
        var center = new Vector3(0, y, 0);
        for (int i = 0; i < 6; i++)
        {
            cap.AddVertex(center);
            cap.AddVertex(corners[(i + 1) % 6] + Vector3.Up * y);
            cap.AddVertex(corners[i] + Vector3.Up * y);
        }
        cap.Commit(mesh);
    }

    /// <summary>A flat hexagonal ring between two corner radii, facing up, at y = 0.</summary>
    private static ArrayMesh HexRing(float inner, float outer)
    {
        var a = Corners(inner);
        var b = Corners(outer);
        var st = new SurfaceTool();
        st.Begin(Mesh.PrimitiveType.Triangles);
        st.SetNormal(Vector3.Up);
        for (int i = 0; i < 6; i++)
        {
            int j = (i + 1) % 6;
            st.AddVertex(a[i]); st.AddVertex(b[j]); st.AddVertex(b[i]);
            st.AddVertex(a[i]); st.AddVertex(a[j]); st.AddVertex(b[j]);
        }
        return st.Commit();
    }

    /// <summary>The six corners of a pointy-top hex (matching <see cref="Center"/>'s layout), from +Z going counterclockwise seen from above.</summary>
    private static Vector3[] Corners(float radius)
    {
        var c = new Vector3[6];
        for (int i = 0; i < 6; i++)
        {
            float angle = Mathf.DegToRad(60f * i);
            c[i] = new Vector3(radius * Mathf.Sin(angle), 0, radius * Mathf.Cos(angle));
        }
        return c;
    }
}

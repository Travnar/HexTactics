using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Renders the hex board as stacked columns (a top cap over sides, each with its terrain's material) and handles hex
/// highlights and the hover outline. Meshes are shared by height and terrain shape, materials by terrain, height and tint
/// bucket, so a board costs a handful of each however many hexes it has.
/// </summary>
public partial class BoardView : Node3D
{
    public const float HexSize = 1f;       // center-to-corner
    public const float LevelHeight = 0.5f; // one height level
    public const string HexQMeta = "hex_q";
    public const string HexRMeta = "hex_r";

    private const float ColumnRadius = HexSize * 0.97f;
    private const float WaterBedDepth = 0.12f; // how far below the water surface its bed is drawn
    private const int TintBuckets = 4;
    private const float HighlightLift = 0.03f; // the highlight disk's center above the hex top
    private const float HoverLift = 0.065f;    // the hover ring above the hex top (over the highlight disk)

    private Board? _board;
    private readonly Dictionary<Hex, MeshInstance3D> _highlights = new();
    private MeshInstance3D? _hover;

    // Shared across rebuilds: a new game reuses the same meshes and materials.
    private readonly Dictionary<(int Height, bool Water), ArrayMesh> _columnMeshes = new();
    private readonly Dictionary<(Terrain Terrain, int Height, int Bucket), StandardMaterial3D> _topMaterials = new();
    private readonly Dictionary<Terrain, StandardMaterial3D> _sideMaterials = new();
    private readonly Dictionary<Color, StandardMaterial3D> _highlightMaterials = new();
    private StandardMaterial3D? _waterBed;
    private Mesh? _highlightMesh;
    private Mesh? _rimMesh;
    private Mesh? _hoverMesh;
    private StandardMaterial3D? _hoverMaterial;
    private readonly Dictionary<Color, StandardMaterial3D> _rimMaterials = new();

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

        foreach (var tile in board.Tiles.Values)
        {
            bool water = tile.Terrain == Terrain.Water;
            var column = new MeshInstance3D
            {
                Mesh = ColumnMesh(tile.Height, water),
                Position = Center(tile.Hex),
            };
            column.SetSurfaceOverrideMaterial(0, SideMaterial(tile.Terrain));
            column.SetSurfaceOverrideMaterial(1, TopMaterial(tile.Terrain, tile.Height, TintBucket(tile.Hex)));
            if (water) column.SetSurfaceOverrideMaterial(2, WaterBedMaterial());
            AddChild(column);

            float solid = TopY(tile);
            var body = new StaticBody3D { Position = new Vector3(0, solid / 2f, 0) };
            body.SetMeta(HexQMeta, tile.Hex.Q);
            body.SetMeta(HexRMeta, tile.Hex.R);
            body.AddChild(new CollisionShape3D { Shape = new CylinderShape3D { Radius = HexSize * 0.9f, Height = solid } });
            column.AddChild(body);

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
            AddChild(highlight);
            _highlights[tile.Hex] = highlight;
        }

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

    public void ClearHighlights()
    {
        foreach (var m in _highlights.Values) m.Visible = false;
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

    /// <summary>A stable small number per hex, for its tint jitter.</summary>
    private static int TintBucket(Hex h)
    {
        unchecked
        {
            uint x = (uint)(h.Q * 73856093) ^ (uint)(h.R * 19349663);
            x ^= x >> 13;
            x *= 0x5bd1e995;
            x ^= x >> 15;
            return (int)(x % TintBuckets);
        }
    }

    private StandardMaterial3D TopMaterial(Terrain terrain, int height, int bucket)
    {
        var key = (terrain, height, bucket);
        if (_topMaterials.TryGetValue(key, out var m)) return m;
        var color = VisualCatalog.TerrainTop(terrain);
        float alpha = color.A;
        // Higher ground is a little lighter, and each hex is nudged lighter or darker so the grid doesn't look flat.
        float jitter = (bucket - (TintBuckets - 1) / 2f) * 0.025f;
        color = color.Lightened(height * 0.035f);
        color = jitter >= 0 ? color.Lightened(jitter) : color.Darkened(-jitter);
        color.A = alpha;
        m = terrain == Terrain.Water
            ? new StandardMaterial3D
            {
                AlbedoColor = color,
                Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
                Roughness = VisualCatalog.WaterRoughness,
                MetallicSpecular = 0.7f,
            }
            : new StandardMaterial3D { AlbedoColor = color, Roughness = terrain == Terrain.Rock ? 0.8f : 0.95f };
        _topMaterials[key] = m;
        return m;
    }

    private StandardMaterial3D SideMaterial(Terrain terrain)
    {
        if (_sideMaterials.TryGetValue(terrain, out var m)) return m;
        m = new StandardMaterial3D
        {
            AlbedoColor = VisualCatalog.TerrainSide(terrain),
            Roughness = 1f,
            // Seen through the water's surface, a pond's banks show from the inside too.
            CullMode = terrain == Terrain.Water ? BaseMaterial3D.CullModeEnum.Disabled : BaseMaterial3D.CullModeEnum.Back,
        };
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

using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>Renders the hex board as stacked columns and handles hex highlights.</summary>
public partial class BoardView : Node3D
{
    public const float HexSize = 1f;       // center-to-corner
    public const float LevelHeight = 0.5f; // one height level
    public const string HexQMeta = "hex_q";
    public const string HexRMeta = "hex_r";

    private Board? _board;
    private readonly Dictionary<Hex, MeshInstance3D> _highlights = new();

    public static Vector3 Center(Hex h) =>
        new(HexSize * Mathf.Sqrt(3f) * (h.Q + h.R / 2f), 0f, HexSize * 1.5f * h.R);

    public Vector3 TopCenter(Hex h)
    {
        var c = Center(h);
        int height = _board != null && _board.TryGetTile(h, out var t) ? t.Height : 0;
        c.Y = (height + 1) * LevelHeight;
        return c;
    }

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

    public void Build(Board board)
    {
        _board = board;
        foreach (var child in GetChildren()) child.QueueFree();
        _highlights.Clear();

        foreach (var tile in board.Tiles.Values)
        {
            float height = (tile.Height + 1) * LevelHeight;
            var column = new MeshInstance3D
            {
                Mesh = new CylinderMesh
                {
                    TopRadius = HexSize * 0.97f,
                    BottomRadius = HexSize * 0.97f,
                    Height = height,
                    RadialSegments = 6,
                    Rings = 1,
                },
                MaterialOverride = new StandardMaterial3D
                {
                    AlbedoColor = VisualCatalog.TerrainColor(tile.Terrain).Lightened(tile.Height * 0.06f),
                    Roughness = 0.9f,
                },
                Position = Center(tile.Hex) + new Vector3(0, height / 2f, 0),
            };
            AddChild(column);

            var body = new StaticBody3D();
            body.SetMeta(HexQMeta, tile.Hex.Q);
            body.SetMeta(HexRMeta, tile.Hex.R);
            body.AddChild(new CollisionShape3D { Shape = new CylinderShape3D { Radius = HexSize * 0.9f, Height = height } });
            column.AddChild(body);

            var highlight = new MeshInstance3D
            {
                Mesh = new CylinderMesh { TopRadius = HexSize * 0.8f, BottomRadius = HexSize * 0.8f, Height = 0.04f, RadialSegments = 6, Rings = 1 },
                Position = TopCenter(tile.Hex) + new Vector3(0, 0.03f, 0),
                Visible = false,
            };
            AddChild(highlight);
            _highlights[tile.Hex] = highlight;
        }
    }

    public void Highlight(IEnumerable<Hex> hexes, Color color)
    {
        foreach (var h in hexes)
        {
            if (!_highlights.TryGetValue(h, out var m)) continue;
            m.MaterialOverride = new StandardMaterial3D
            {
                AlbedoColor = color,
                Transparency = BaseMaterial3D.TransparencyEnum.Alpha,
                ShadingMode = BaseMaterial3D.ShadingModeEnum.Unshaded,
            };
            m.Visible = true;
        }
    }

    public void ClearHighlights()
    {
        foreach (var m in _highlights.Values) m.Visible = false;
    }

    public static Hex? HexOf(Node node) =>
        node.HasMeta(HexQMeta) ? new Hex(node.GetMeta(HexQMeta).AsInt32(), node.GetMeta(HexRMeta).AsInt32()) : null;
}

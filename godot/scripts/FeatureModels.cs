using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>A built terrain piece: its root (standing on y = 0), and the height and radius of the space it fills, for picking.</summary>
public sealed record FeatureModel(Node3D Root, float Height, float Radius);

/// <summary>
/// Low-poly terrain pieces that stand on a hex top, built from primitive meshes like <see cref="FigureModels"/>: a pine
/// (a trunk under two or three stacked cones), a cluster of two or three squashed boulders, and a mountain peak (a tall
/// jagged spire of rock with a snow cap and lower crags beside it). Each piece varies its size and turn by a stable hash
/// of its hex, so a map always looks the same. Meshes and materials are shared by every piece (pieces never flash).
/// Built and read on the main thread only.
/// </summary>
public static class FeatureModels
{
    private static readonly Dictionary<(string Shape, float A, float B, float C), Mesh> MeshCache = new();
    private static readonly Dictionary<(Color, float), StandardMaterial3D> MaterialCache = new();

    /// <summary>The piece for a hex's feature, or null for none. <paramref name="hash"/> picks its stable variation.</summary>
    public static FeatureModel? Build(Feature feature, uint hash) => SceneModels.BuildFeature(feature, hash) ?? feature switch
    {
        Feature.Tree => Tree(hash),
        Feature.Boulder => Boulders(hash),
        Feature.Mountain => Peak(hash),
        _ => null,
    };

    /// <summary>A number from 0 to 1 from one byte of the hash.</summary>
    private static float Roll(uint hash, int index) => ((hash >> (index * 8)) & 0xFF) / 255f;

    private static Node3D NewRoot(Feature feature, uint hash) =>
        new() { Name = feature.ToString(), Rotation = new Vector3(0, Roll(hash, 0) * Mathf.Tau, 0) };

    /// <summary>A pine: a trunk under two or three stacked cones, 1.4 to 2 tall.</summary>
    private static FeatureModel Tree(uint hash)
    {
        var root = NewRoot(Feature.Tree, hash);
        float scale = 0.85f + 0.3f * Roll(hash, 1);
        int cones = Roll(hash, 2) < 0.45f ? 2 : 3;
        var trunk = Material(VisualCatalog.TreeTrunk);
        var needles = Material(VisualCatalog.TreeNeedles);
        Add(root, Cylinder(0.07f, 0.1f, 0.5f), trunk, new Vector3(0, 0.25f, 0));
        float top = 0f;
        for (int i = 0; i < cones; i++)
        {
            float radius = 0.56f - i * 0.14f, height = 0.78f - i * 0.12f, y = 0.38f + i * 0.4f;
            Add(root, Cylinder(0f, radius, height, segments: 7), needles, new Vector3(0, y + height / 2f, 0));
            top = y + height;
        }
        root.Scale = Vector3.One * scale;
        return new FeatureModel(root, top * scale, 0.5f * scale);
    }

    /// <summary>Two or three squashed rocks, about half a hex high.</summary>
    private static FeatureModel Boulders(uint hash)
    {
        var root = NewRoot(Feature.Boulder, hash);
        var stone = Material(VisualCatalog.BoulderStone);
        int count = Roll(hash, 1) < 0.5f ? 2 : 3;
        float squash = 0.55f + 0.15f * Roll(hash, 2);
        Add(root, Sphere(0.42f), stone, new Vector3(-0.12f, 0.42f * squash * 0.8f, 0.05f), scale: new Vector3(1.1f, squash, 0.9f));
        Add(root, Sphere(0.3f), Darker(stone), new Vector3(0.3f, 0.3f * squash * 0.8f, -0.2f), scale: new Vector3(0.9f, squash * 1.1f, 1.15f),
            rotation: new Vector3(0, 40, 0));
        if (count == 3)
            Add(root, Sphere(0.22f), stone, new Vector3(0.18f, 0.22f * squash * 0.8f, 0.36f), scale: new Vector3(1f, squash, 1f));
        return new FeatureModel(root, 0.42f * squash * 1.8f, 0.6f);
    }

    /// <summary>A mountain peak: a jagged spire 2.5 to 2.9 tall with a snow cap, and two lower crags leaning against it.</summary>
    private static FeatureModel Peak(uint hash)
    {
        var root = NewRoot(Feature.Mountain, hash);
        var rock = Material(VisualCatalog.MountainStone);
        var snow = Material(VisualCatalog.MountainSnow, roughness: 0.6f);
        float height = 2.5f + 0.4f * Roll(hash, 1);
        const float baseRadius = 0.7f;
        float lean = (Roll(hash, 2) - 0.5f) * 8f; // degrees
        var spire = new Node3D { Rotation = new Vector3(Mathf.DegToRad(lean), 0, Mathf.DegToRad(-lean * 0.6f)) };
        root.AddChild(spire);
        Add(spire, Cylinder(0.03f, baseRadius, height, segments: 5), rock, new Vector3(0, height / 2f, 0));
        // The snow cap: a slightly wider cone over the top quarter, so it reads as a white tip.
        float capHeight = height * 0.26f;
        float capRadius = baseRadius * capHeight / height + 0.03f;
        Add(spire, Cylinder(0.035f, capRadius, capHeight, segments: 5), snow, new Vector3(0, height - capHeight / 2f + 0.01f, 0));
        // Two lower crags against its foot, on opposite sides, for a broken outline.
        float crag = 1.1f + 0.5f * Roll(hash, 3);
        Add(root, Cylinder(0.04f, 0.42f, crag, segments: 5), rock, new Vector3(0.36f, crag / 2f, 0.12f), rotation: new Vector3(0, 20, -12));
        Add(root, Cylinder(0.04f, 0.34f, crag * 0.7f, segments: 4), Darker(rock), new Vector3(-0.32f, crag * 0.35f, -0.2f), rotation: new Vector3(10, 0, 14));
        return new FeatureModel(root, height, baseRadius);
    }

    // ---------- shared meshes and materials ----------

    private static Mesh Shared((string, float, float, float) key, System.Func<Mesh> make)
    {
        if (!MeshCache.TryGetValue(key, out var mesh)) MeshCache[key] = mesh = make();
        return mesh;
    }

    private static Mesh Cylinder(float top, float bottom, float height, int segments = 8) =>
        Shared(("cylinder" + segments, top, bottom, height), () => new CylinderMesh
        {
            TopRadius = top, BottomRadius = bottom, Height = height, RadialSegments = segments, Rings = 1,
        });

    private static Mesh Sphere(float radius) =>
        Shared(("sphere", radius, 0, 0), () => new SphereMesh { Radius = radius, Height = radius * 2f, RadialSegments = 9, Rings = 5 });

    private static StandardMaterial3D Material(Color color, float roughness = 0.95f)
    {
        if (MaterialCache.TryGetValue((color, roughness), out var m)) return m;
        m = new StandardMaterial3D { AlbedoColor = color, Roughness = roughness };
        MaterialCache[(color, roughness)] = m;
        return m;
    }

    /// <summary>The same material a shade darker, shared like any other.</summary>
    private static StandardMaterial3D Darker(StandardMaterial3D m) => Material(m.AlbedoColor.Darkened(0.18f), m.Roughness);

    private static void Add(Node3D parent, Mesh mesh, StandardMaterial3D m, Vector3 at, Vector3? rotation = null, Vector3? scale = null)
    {
        var mi = new MeshInstance3D { Mesh = mesh, MaterialOverride = m, Position = at };
        if (rotation is { } r) mi.RotationDegrees = r;
        if (scale is { } s) mi.Scale = s;
        parent.AddChild(mi);
    }
}

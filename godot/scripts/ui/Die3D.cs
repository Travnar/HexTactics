using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

public enum DieKind { D6, D20 }

/// <summary>
/// One die on a <see cref="DiceStage"/>: the Shackle combat d6 (Blade, Blade, Shield, Shield, Crest, blank, in
/// <see cref="Dice.Faces"/> order) or a numbered d20 (opposite faces sum to 21). It only knows its own shape: which way
/// each face points, how to lie with a given face up (<see cref="Resting"/>), and which face is up now (<see cref="FaceUp"/>).
/// </summary>
public partial class Die3D : Node3D
{
    public DieKind Kind { get; }
    /// <summary>The number of faces: 6 or 20.</summary>
    public int Faces => _normals.Length;
    /// <summary>How big the die is drawn: 1 is a d6 one stage unit across.</summary>
    public float Size { get; set; } = 1;
    /// <summary>How high its centre sits above the floor when it lies flat.</summary>
    public float RestHeight => Size * (Kind == DieKind.D6 ? D6Half : D20Inradius);

    // Per face, in the die's own space: the outward normal, and the way its mark or number reads "up".
    private readonly Vector3[] _normals;
    private readonly Vector3[] _ups;
    private readonly StandardMaterial3D _material;
    private readonly Color _body;

    private Die3D(DieKind kind, Vector3[] normals, Vector3[] ups, StandardMaterial3D material, Color body)
    {
        Kind = kind;
        _normals = normals;
        _ups = ups;
        _material = material;
        _body = body;
    }

    /// <summary>The face index that shows <paramref name="face"/> on the combat die (the first of a pair).</summary>
    public static int D6Index(DieFace face) => Dice.Faces is IList<DieFace> list ? list.IndexOf(face) : 0;

    /// <summary>The face index that shows <paramref name="number"/> (1 to 20) on a d20.</summary>
    public static int D20Index(int number) => Array.IndexOf(D20Shape.Value.Numbers, number);

    /// <summary>The number a d20 face shows.</summary>
    public static int D20Number(int index) => D20Shape.Value.Numbers[index];

    // ---- the combat d6 ----

    private const float D6Half = 0.5f;
    // Face directions, matched to Dice.Faces: Blade, Blade, Shield, Shield, Crest, blank. Each pair sits on opposite sides.
    private static readonly Vector3[] D6Normals = { Vector3.Right, Vector3.Left, Vector3.Up, Vector3.Down, Vector3.Back, Vector3.Forward };
    private static readonly Vector3[] D6Ups = { Vector3.Up, Vector3.Up, Vector3.Forward, Vector3.Back, Vector3.Up, Vector3.Up };

    public static Die3D D6()
    {
        var material = new StandardMaterial3D
        {
            AlbedoTexture = D6Faces.Atlas.Value,
            Roughness = 0.5f,
            CullMode = BaseMaterial3D.CullModeEnum.Disabled,
            TextureFilter = BaseMaterial3D.TextureFilterEnum.LinearWithMipmaps,
        };
        var die = new Die3D(DieKind.D6, D6Normals, D6Ups, material, Colors.White);
        die.AddChild(new MeshInstance3D { Mesh = D6Mesh.Value, MaterialOverride = material });
        return die;
    }

    private static readonly Lazy<ArrayMesh> D6Mesh = new(() =>
    {
        var st = new SurfaceTool();
        st.Begin(Mesh.PrimitiveType.Triangles);
        for (int i = 0; i < 6; i++)
        {
            var n = D6Normals[i];
            var u = D6Ups[i] * D6Half;
            var r = D6Ups[i].Cross(n) * D6Half; // the viewer's right, looking at the face from outside
            var c = n * D6Half;
            var (u0, v0, u1, v1) = D6Faces.Cell(i);
            Vector3 tl = c - r + u, tr = c + r + u, br = c + r - u, bl = c - r - u;
            void V(Vector3 p, float uu, float vv) { st.SetNormal(n); st.SetUV(new Vector2(uu, vv)); st.AddVertex(p); }
            V(tl, u0, v0); V(tr, u1, v0); V(br, u1, v1);
            V(tl, u0, v0); V(br, u1, v1); V(bl, u0, v1);
        }
        return st.Commit();
    });

    // ---- the d20 ----

    /// <summary>A d20 in <paramref name="body"/>'s colour, its numbers in bone.</summary>
    public static Die3D D20(Color body)
    {
        var shape = D20Shape.Value;
        var material = new StandardMaterial3D { AlbedoColor = body, Roughness = 0.4f, Metallic = 0.1f };
        var die = new Die3D(DieKind.D20, shape.Normals, shape.Ups, material, body);
        die.AddChild(new MeshInstance3D { Mesh = shape.Mesh, MaterialOverride = material });
        for (int i = 0; i < shape.Normals.Length; i++)
        {
            int n = shape.Numbers[i];
            var z = shape.Normals[i];
            var y = shape.Ups[i];
            die.AddChild(new Label3D
            {
                Text = n is 6 or 9 ? $"{n}." : n.ToString(),
                Font = UiTheme.DisplayBold,
                FontSize = 64,
                PixelSize = 0.0042f,
                OutlineSize = 10,
                OutlineModulate = new Color(0.08f, 0.06f, 0.05f),
                Modulate = new Color("f1e8d2"),
                Shaded = false,
                DoubleSided = false,
                AlphaCut = Label3D.AlphaCutMode.Discard,
                Transform = new Transform3D(new Basis(y.Cross(z), y, z), shape.Centers[i] * 1.012f),
            });
        }
        return die;
    }

    private const float D20Radius = 0.78f;
    private const float D20Inradius = D20Radius * 0.79465f; // a face's distance from the centre

    private sealed record D20Data(ArrayMesh Mesh, Vector3[] Normals, Vector3[] Ups, Vector3[] Centers, int[] Numbers);

    private static readonly Lazy<D20Data> D20Shape = new(() =>
    {
        float phi = (1 + Mathf.Sqrt(5)) / 2;
        var v = new List<Vector3>();
        foreach (float a in new[] { -1f, 1f })
        foreach (float b in new[] { -phi, phi })
        {
            v.Add(new Vector3(0, a, b));
            v.Add(new Vector3(a, b, 0));
            v.Add(new Vector3(b, 0, a));
        }
        const float radius = D20Radius;
        float scale = radius / v[0].Length();
        var faces = new List<(int A, int B, int C)>();
        for (int i = 0; i < v.Count; i++)
        for (int j = i + 1; j < v.Count; j++)
        for (int k = j + 1; k < v.Count; k++)
            if (Edge(v[i], v[j]) && Edge(v[j], v[k]) && Edge(v[i], v[k])) faces.Add((i, j, k));
        static bool Edge(Vector3 p, Vector3 q) => Mathf.Abs(p.DistanceTo(q) - 2) < 0.01f;

        int count = faces.Count; // 20
        var normals = new Vector3[count];
        var ups = new Vector3[count];
        var centers = new Vector3[count];
        var st = new SurfaceTool();
        st.Begin(Mesh.PrimitiveType.Triangles);
        for (int f = 0; f < count; f++)
        {
            var (a, b, c) = faces[f];
            Vector3 pa = v[a] * scale, pb = v[b] * scale, pc = v[c] * scale;
            var center = (pa + pb + pc) / 3;
            var n = center.Normalized();
            // Wind each triangle clockwise seen from outside, Godot's front face.
            if ((pb - pa).Cross(pc - pa).Dot(n) > 0) (pb, pc) = (pc, pb);
            foreach (var p in new[] { pa, pb, pc }) { st.SetNormal(n); st.AddVertex(p); }
            normals[f] = n;
            centers[f] = center;
            ups[f] = (pa - center).Normalized(); // a number reads toward one corner, as on a real d20
        }
        // Opposite faces sum to 21.
        var numbers = new int[count];
        int next = 1;
        for (int f = 0; f < count; f++)
        {
            if (numbers[f] != 0) continue;
            int opposite = Array.FindIndex(normals, n => n.Dot(normals[f]) < -0.99f);
            numbers[f] = next;
            numbers[opposite] = 21 - next;
            next++;
        }
        return new D20Data(st.Commit(), normals, ups, centers, numbers);
    });

    // ---- resting and reading ----

    /// <summary>
    /// The orientation that lies the die on the floor with face <paramref name="face"/> straight up, its mark reading
    /// away from the viewer (screen up is -Z on the stage), turned <paramref name="twist"/> radians about the vertical.
    /// </summary>
    public Basis Resting(int face, float twist)
    {
        var n = _normals[face];
        var u = _ups[face];
        var local = new Basis(u.Cross(n), u, n);
        var upOnFloor = Vector3.Forward.Rotated(Vector3.Up, twist);
        var target = new Basis(upOnFloor.Cross(Vector3.Up), upOnFloor, Vector3.Up);
        return target * local.Transposed();
    }

    /// <summary>The face pointing most nearly straight up, as the die lies now.</summary>
    public int FaceUp()
    {
        var basis = GlobalBasis.Orthonormalized();
        int best = 0;
        float bestY = float.NegativeInfinity;
        for (int i = 0; i < _normals.Length; i++)
        {
            float y = (basis * _normals[i]).Y;
            if (y > bestY) { bestY = y; best = i; }
        }
        return best;
    }

    /// <summary>On a d20, lights the number on face <paramref name="face"/> in gold and a little larger: the roll, as it lies.</summary>
    public void Highlight(int face)
    {
        int i = 0;
        foreach (var child in GetChildren())
        {
            if (child is not Label3D label) continue;
            bool lit = i++ == face;
            label.Modulate = lit ? new Color("ffd27a") : new Color("f1e8d2");
            label.Scale = Vector3.One * (lit ? 1.3f : 1f);
        }
    }

    /// <summary>Greys the die out (a face that doesn't count for this roll), or brings it back.</summary>
    public void SetDim(bool dim)
    {
        var tint = dim ? new Color(0.42f, 0.42f, 0.42f) : Colors.White;
        _material.AlbedoColor = Kind == DieKind.D6 ? tint : _body * tint;
    }
}

/// <summary>The combat d6's face art, drawn once into a 3×2 atlas: a sword, a heater shield, a five-point crest, and blank bone.</summary>
internal static class D6Faces
{
    private const int CellPx = 128, Cols = 3, Rows = 2, Samples = 3;

    private static readonly Color Bone = new("e6dcc4"), BoneEdge = new("b5a688");
    private static readonly Color BladeInk = new("b23a26"), ShieldInk = new("34598a"), CrestInk = new("a87416");

    public static (float U0, float V0, float U1, float V1) Cell(int face)
    {
        float cw = 1f / Cols, ch = 1f / Rows;
        int cx = face % Cols, cy = face / Cols;
        return (cx * cw, cy * ch, (cx + 1) * cw, (cy + 1) * ch);
    }

    public static readonly Lazy<ImageTexture> Atlas = new(() =>
    {
        var image = Image.CreateEmpty(CellPx * Cols, CellPx * Rows, false, Image.Format.Rgba8);
        for (int face = 0; face < 6; face++)
        {
            var kind = Dice.Faces[face];
            int ox = face % Cols * CellPx, oy = face / Cols * CellPx;
            for (int py = 0; py < CellPx; py++)
            for (int px = 0; px < CellPx; px++)
            {
                // Supersampled, so the marks' edges are smooth.
                var sum = new Color(0, 0, 0, 0);
                for (int sy = 0; sy < Samples; sy++)
                for (int sx = 0; sx < Samples; sx++)
                {
                    float x = (px + (sx + 0.5f) / Samples) / CellPx * 2 - 1;
                    float y = (py + (sy + 0.5f) / Samples) / CellPx * 2 - 1;
                    var c = Shade(kind, x, y);
                    sum = new Color(sum.R + c.R, sum.G + c.G, sum.B + c.B, 1);
                }
                float k = 1f / (Samples * Samples);
                image.SetPixel(ox + px, oy + py, new Color(sum.R * k, sum.G * k, sum.B * k));
            }
        }
        image.GenerateMipmaps();
        return ImageTexture.CreateFromImage(image);
    });

    /// <summary>The colour at (x, y) on a face, both from -1 to 1, y downward.</summary>
    private static Color Shade(DieFace kind, float x, float y)
    {
        float edge = 1 - Mathf.Max(Mathf.Abs(x), Mathf.Abs(y));
        var bone = edge < 0.07f ? BoneEdge.Lerp(Bone, edge / 0.07f) : Bone;
        switch (kind)
        {
            case DieFace.Blade:
            {
                // A sword, point up and to the right.
                float a = Mathf.Pi / 4, rx = x * Mathf.Cos(a) - y * Mathf.Sin(a), ry = x * Mathf.Sin(a) + y * Mathf.Cos(a);
                return Sword(rx, ry * 1.1f) ? BladeInk : bone;
            }
            case DieFace.Shield:
                if (Shield(x / 0.62f, y / 0.8f)) return ShieldInk;
                if (Shield(x / 0.78f, y / 0.96f)) return bone.Lerp(ShieldInk, 0.85f);
                return bone;
            case DieFace.Crest:
                return Star(x / 0.82f, y / 0.82f) ? CrestInk : bone;
            default:
                return bone;
        }
    }

    private static bool Sword(float x, float y)
    {
        if (y >= -0.92f && y < -0.62f) return Mathf.Abs(x) < 0.13f * (y + 0.92f) / 0.3f; // the point
        if (y >= -0.62f && y < 0.32f) return Mathf.Abs(x) < 0.13f;                      // the blade
        if (y >= 0.32f && y < 0.44f) return Mathf.Abs(x) < 0.42f;                       // the crossguard
        if (y >= 0.44f && y < 0.72f) return Mathf.Abs(x) < 0.065f;                      // the grip
        return x * x + (y - 0.8f) * (y - 0.8f) < 0.012f;                                // the pommel
    }

    /// <summary>A heater shield filling [-1, 1]: square-shouldered, curving to a point at the bottom.</summary>
    private static bool Shield(float x, float y)
    {
        if (y < -1 || y > 1) return false;
        if (y < 0) return Mathf.Abs(x) < 1;
        return Mathf.Abs(x) < Mathf.Sqrt(1 - y * y);
    }

    /// <summary>A five-point star, point up, filling [-1, 1].</summary>
    private static bool Star(float x, float y)
    {
        Span<Vector2> poly = stackalloc Vector2[10];
        for (int i = 0; i < 10; i++)
        {
            float r = i % 2 == 0 ? 1f : 0.42f;
            float a = -Mathf.Pi / 2 + i * Mathf.Pi / 5;
            poly[i] = new Vector2(Mathf.Cos(a) * r, Mathf.Sin(a) * r);
        }
        bool inside = false;
        for (int i = 0, j = 9; i < 10; j = i++)
        {
            if ((poly[i].Y > y) != (poly[j].Y > y) &&
                x < (poly[j].X - poly[i].X) * (y - poly[i].Y) / (poly[j].Y - poly[i].Y) + poly[i].X)
                inside = !inside;
        }
        return inside;
    }
}

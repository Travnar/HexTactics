using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// A built figure model. <see cref="Height"/> is the top of the model (for the name label and order markers) and
/// <see cref="Radius"/> its footprint (for picking and the selection rings). <see cref="Materials"/> are every material
/// the model uses, so a flash can tint them all. <see cref="Animator"/> plays the model's own animations, if it has any.
/// </summary>
public sealed record FigureModel(Node3D Root, float Height, float Radius, IReadOnlyList<StandardMaterial3D> Materials,
    IFigureAnimator? Animator = null);

/// <summary>The moments event playback can show with a model's own animations.</summary>
public enum FigureAnim { Idle, Walk, Hit, Death }

/// <summary>Plays a model's own animations. Primitive models have none, and are moved whole instead.</summary>
public interface IFigureAnimator
{
    void Play(FigureAnim anim);
    /// <summary>How long <see cref="FigureAnim.Death"/> takes at the current game speed.</summary>
    float DeathSeconds { get; }
}

/// <summary>
/// Low-poly tabletop miniatures built from primitive meshes, one builder per visual id. Every model stands on a base disc
/// in the owner's color with a darker rim; the figure itself is in the faction palette. Models face +Z.
/// Everything above the base sits under a child named <see cref="BodyName"/>, which <see cref="FigureView"/> bobs.
/// An unknown visual id gets the generic hero or squad figure.
/// </summary>
public static class FigureModels
{
    public const string BodyName = "Body";
    /// <summary>
    /// Primitive meshes by shape and size, shared by every figure that uses them (materials are set per instance,
    /// so sharing a mesh never shares a color). Built and read on the main thread only.
    /// </summary>
    private static readonly Dictionary<(string Shape, float A, float B, float C), Mesh> MeshCache = new();

    private static Mesh Shared((string, float, float, float) key, System.Func<Mesh> make)
    {
        if (!MeshCache.TryGetValue(key, out var mesh)) MeshCache[key] = mesh = make();
        return mesh;
    }
    private const float BaseHeight = 0.065f;

    public static FigureModel Build(string visualId, UnitKind kind, Color owner, Color faction)
    {
        var k = new Kit(owner, faction);
        bool hero = kind == UnitKind.Hero;
        (float height, float radius) = visualId switch
        {
            "warden_halveth" => Halveth(k),
            "chainspeaker_orra" => Orra(k),
            "gaol_sentinels" => Sentinel(k),
            "kesh_brokenchain" => Kesh(k),
            "vell_thornwise" => Vell(k),
            "ashmark_skirmishers" => Skirmisher(k),
            _ => hero ? GenericHero(k) : GenericSquad(k),
        };
        k.AddBase(radius);
        return new FigureModel(k.Root, height, radius, k.Materials);
    }

    // ---------- the units (y = 0 is the base's top, added to by BaseHeight) ----------

    /// <summary>Broad and helmed, behind a tall rectangular shield, with a short sword.</summary>
    private static (float, float) Halveth(Kit k)
    {
        float y = BaseHeight;
        k.Box(new Vector3(0.34f, 0.3f, 0.2f), k.Dark, new Vector3(0, y + 0.15f, 0));               // legs
        k.Box(new Vector3(0.5f, 0.42f, 0.3f), k.Body, new Vector3(0, y + 0.51f, 0));               // torso
        k.Box(new Vector3(0.52f, 0.06f, 0.32f), k.Dark, new Vector3(0, y + 0.34f, 0));             // belt
        k.Sphere(0.14f, k.Metal, new Vector3(0.28f, y + 0.7f, 0));                                 // pauldrons
        k.Sphere(0.14f, k.Metal, new Vector3(-0.28f, y + 0.7f, 0));
        k.Cylinder(0.13f, 0.14f, 0.26f, k.Metal, new Vector3(0, y + 0.85f, 0));                   // great helm
        k.Box(new Vector3(0.2f, 0.035f, 0.03f), k.Black, new Vector3(0, y + 0.87f, 0.135f));       // visor slit
        k.Box(new Vector3(0.05f, 0.12f, 0.26f), k.Owner, new Vector3(0, y + 1.03f, 0));            // crest
        // Tall rectangular shield on the left arm, angled forward.
        k.Box(new Vector3(0.42f, 0.92f, 0.06f), k.Light, new Vector3(0.28f, y + 0.5f, 0.22f), new Vector3(0, 10, 0));
        k.Box(new Vector3(0.08f, 0.92f, 0.07f), k.Dark, new Vector3(0.28f, y + 0.5f, 0.22f), new Vector3(0, 10, 0));
        k.Sphere(0.06f, k.Metal, new Vector3(0.29f, y + 0.55f, 0.26f));                           // shield boss
        // Short sword held low in the right hand.
        k.Cylinder(0.025f, 0.025f, 0.12f, k.Wood, new Vector3(-0.32f, y + 0.4f, 0.12f));
        k.Box(new Vector3(0.14f, 0.03f, 0.05f), k.Metal, new Vector3(-0.32f, y + 0.47f, 0.12f));
        k.Box(new Vector3(0.05f, 0.4f, 0.015f), k.Metal, new Vector3(-0.32f, y + 0.68f, 0.12f));
        return (y + 1.09f, 0.4f);
    }

    /// <summary>A robed cone with a circlet, holding a tall staff topped by a chain ring and a hook.</summary>
    private static (float, float) Orra(Kit k)
    {
        float y = BaseHeight;
        k.Cylinder(0.11f, 0.34f, 0.76f, k.Body, new Vector3(0, y + 0.38f, 0));                    // robe
        k.Torus(0.17f, 0.22f, k.Owner, new Vector3(0, y + 0.52f, 0));                             // sash
        k.Sphere(0.17f, k.Dark, new Vector3(0, y + 0.76f, 0), new Vector3(1.25f, 0.7f, 1f));      // mantle
        k.Sphere(0.11f, k.Skin, new Vector3(0, y + 0.9f, 0));                                     // head
        k.Cylinder(0.12f, 0.1f, 0.06f, k.Metal, new Vector3(0, y + 0.97f, 0));                    // circlet
        k.Cylinder(0.035f, 0.03f, 0.08f, k.Metal, new Vector3(0, y + 1.03f, 0));                  // circlet spike
        k.Cylinder(0.04f, 0.04f, 0.3f, k.Body, new Vector3(-0.22f, y + 0.66f, 0.06f), new Vector3(0, 0, -50)); // arm
        // The staff, with a chain ring at the top and a hook below it.
        var sx = -0.34f;
        k.Cylinder(0.025f, 0.025f, 1.32f, k.Wood, new Vector3(sx, y + 0.66f, 0.08f));
        k.Torus(0.09f, 0.13f, k.Metal, new Vector3(sx, y + 1.42f, 0.08f), new Vector3(90, 0, 0));
        k.Torus(0.03f, 0.05f, k.Metal, new Vector3(sx + 0.06f, y + 1.23f, 0.08f), new Vector3(0, 0, 0));   // hanging links
        k.Torus(0.03f, 0.05f, k.Metal, new Vector3(sx + 0.06f, y + 1.15f, 0.08f), new Vector3(90, 0, 0));
        k.Box(new Vector3(0.2f, 0.035f, 0.035f), k.Metal, new Vector3(sx - 0.1f, y + 1.22f, 0.08f)); // hook arm
        k.Box(new Vector3(0.035f, 0.14f, 0.035f), k.Metal, new Vector3(sx - 0.2f, y + 1.17f, 0.08f));
        k.Prism(new Vector3(0.06f, 0.08f, 0.035f), k.Metal, new Vector3(sx - 0.17f, y + 1.1f, 0.08f), new Vector3(0, 0, 135));
        return (y + 1.55f, 0.38f); // the top of the staff ring (1.42 + its 0.13 outer radius)
    }

    /// <summary>Slim, with a pointed helm, a tall spear and a kite shield.</summary>
    private static (float, float) Sentinel(Kit k)
    {
        float y = BaseHeight;
        k.Box(new Vector3(0.18f, 0.24f, 0.12f), k.Dark, new Vector3(0, y + 0.12f, 0));             // legs
        k.Cylinder(0.12f, 0.09f, 0.3f, k.Body, new Vector3(0, y + 0.39f, 0));                      // torso
        k.Sphere(0.085f, k.Metal, new Vector3(0, y + 0.62f, 0));                                   // helm
        k.Cylinder(0.0f, 0.09f, 0.14f, k.Metal, new Vector3(0, y + 0.72f, 0));                    // helm spike
        k.Box(new Vector3(0.11f, 0.025f, 0.02f), k.Black, new Vector3(0, y + 0.62f, 0.08f));       // eye slit
        // Spear in the right hand: taller than the figure.
        k.Cylinder(0.016f, 0.016f, 1.0f, k.Wood, new Vector3(-0.16f, y + 0.5f, 0.06f));
        k.Prism(new Vector3(0.07f, 0.16f, 0.02f), k.Metal, new Vector3(-0.16f, y + 1.08f, 0.06f));
        k.Cylinder(0.035f, 0.035f, 0.05f, k.Metal, new Vector3(-0.16f, y + 0.4f, 0.06f));         // fist
        // Kite shield on the left arm: a short box over a downward point.
        var at = new Vector3(0.15f, y + 0.4f, 0.1f);
        var turn = new Vector3(0, 25, 0);
        k.Box(new Vector3(0.24f, 0.16f, 0.035f), k.Light, at + new Vector3(0, 0.07f, 0), turn);
        k.Prism(new Vector3(0.24f, 0.24f, 0.035f), k.Light, at + new Vector3(0, -0.13f, 0), turn + new Vector3(0, 0, 180));
        k.Box(new Vector3(0.04f, 0.34f, 0.04f), k.Owner, at + new Vector3(0, -0.02f, 0.01f), turn);
        return (y + 1.16f, 0.3f);
    }

    /// <summary>Bulky and bare-armed, with a double-bitted great axe over the shoulder and broken chains at the wrists.</summary>
    private static (float, float) Kesh(Kit k)
    {
        float y = BaseHeight;
        k.Box(new Vector3(0.16f, 0.32f, 0.18f), k.Dark, new Vector3(0.11f, y + 0.16f, 0));         // legs
        k.Box(new Vector3(0.16f, 0.32f, 0.18f), k.Dark, new Vector3(-0.11f, y + 0.16f, 0));
        k.Sphere(0.3f, k.Body, new Vector3(0, y + 0.58f, 0), new Vector3(1.15f, 0.85f, 0.8f));     // barrel chest
        k.Sphere(0.13f, k.Skin, new Vector3(0.3f, y + 0.72f, 0));                                  // shoulders
        k.Sphere(0.13f, k.Skin, new Vector3(-0.3f, y + 0.72f, 0));
        k.Cylinder(0.08f, 0.07f, 0.34f, k.Skin, new Vector3(0.36f, y + 0.52f, 0.02f), new Vector3(0, 0, 10)); // arms
        k.Cylinder(0.08f, 0.07f, 0.34f, k.Skin, new Vector3(-0.36f, y + 0.52f, 0.02f), new Vector3(0, 0, -10));
        k.Sphere(0.12f, k.Skin, new Vector3(0, y + 0.88f, 0.06f));                                 // head, low and forward
        k.Box(new Vector3(0.05f, 0.08f, 0.22f), k.Owner, new Vector3(0, y + 0.98f, 0.04f));        // crest of hair
        // Broken manacles: a cuff at each wrist with a snapped link hanging off.
        k.Torus(0.07f, 0.11f, k.Metal, new Vector3(0.39f, y + 0.38f, 0.02f));
        k.Torus(0.07f, 0.11f, k.Metal, new Vector3(-0.39f, y + 0.38f, 0.02f));
        k.Torus(0.03f, 0.055f, k.Metal, new Vector3(0.43f, y + 0.28f, 0.02f), new Vector3(90, 0, 20));
        k.Torus(0.03f, 0.055f, k.Metal, new Vector3(-0.43f, y + 0.28f, 0.02f), new Vector3(90, 0, -20));
        // Two-handed axe resting on the right shoulder, the double bit above the head.
        // The haft leans out over the shoulder (20 degrees); each bit's point faces the haft, its edge faces out.
        var haft = new Vector3(-0.16f, y + 0.78f, -0.08f);
        k.Cylinder(0.03f, 0.03f, 1.15f, k.Wood, haft, new Vector3(0, 0, 20));
        var head = haft + new Basis(Vector3.Back, Mathf.DegToRad(20)) * new Vector3(0, 0.46f, 0);
        var across = new Basis(Vector3.Back, Mathf.DegToRad(20)) * new Vector3(0.14f, 0, 0);
        k.Box(new Vector3(0.08f, 0.13f, 0.08f), k.DarkMetal, head, new Vector3(0, 0, 20));
        k.Prism(new Vector3(0.36f, 0.24f, 0.04f), k.Metal, head + across, new Vector3(0, 0, 110));
        k.Prism(new Vector3(0.36f, 0.24f, 0.04f), k.Metal, head - across, new Vector3(0, 0, -70));
        return (y + 1.44f, 0.42f); // the top of the upper axe bit
    }

    /// <summary>Slim and hooded, in a flared cloak, arms out with a dagger in each hand.</summary>
    private static (float, float) Vell(Kit k)
    {
        float y = BaseHeight;
        k.Cylinder(0.045f, 0.05f, 0.4f, k.Dark, new Vector3(0.07f, y + 0.2f, 0));                  // legs
        k.Cylinder(0.045f, 0.05f, 0.4f, k.Dark, new Vector3(-0.07f, y + 0.2f, 0));
        k.Cylinder(0.12f, 0.09f, 0.36f, k.Body, new Vector3(0, y + 0.56f, 0.02f));                 // torso
        k.Cylinder(0.13f, 0.23f, 0.58f, k.Dark, new Vector3(0, y + 0.5f, -0.1f), null, new Vector3(1f, 1f, 0.55f)); // cloak, behind
        k.Sphere(0.13f, k.Dark, new Vector3(0, y + 0.86f, 0));                                    // hood
        k.Cylinder(0.0f, 0.1f, 0.22f, k.Dark, new Vector3(0, y + 1.0f, -0.07f), new Vector3(-35, 0, 0)); // hood peak
        k.Sphere(0.065f, k.Black, new Vector3(0, y + 0.84f, 0.08f));                               // shadowed face
        k.Torus(0.1f, 0.13f, k.Owner, new Vector3(0, y + 0.42f, 0.02f));                          // belt
        // Arms flung out, a dagger in each hand pointing up and outward.
        foreach (int side in new[] { 1, -1 })
        {
            k.Cylinder(0.04f, 0.035f, 0.3f, k.Body, new Vector3(side * 0.23f, y + 0.68f, 0.05f), new Vector3(0, 0, side * 80));
            var hand = new Vector3(side * 0.38f, y + 0.7f, 0.06f);
            k.Sphere(0.04f, k.Skin, hand);
            k.Cylinder(0.02f, 0.02f, 0.09f, k.Black, hand, new Vector3(0, 0, side * -25));
            k.Prism(new Vector3(0.07f, 0.32f, 0.02f), k.Metal, hand + new Vector3(side * 0.08f, 0.17f, 0), new Vector3(0, 0, side * -25));
        }
        return (y + 1.12f, 0.32f);
    }

    /// <summary>Light, with a capped head, a tall bow held out to the side and a quiver of arrows on the back.</summary>
    private static (float, float) Skirmisher(Kit k)
    {
        float y = BaseHeight;
        k.Cylinder(0.035f, 0.04f, 0.26f, k.Dark, new Vector3(0.05f, y + 0.13f, 0));                // legs
        k.Cylinder(0.035f, 0.04f, 0.26f, k.Dark, new Vector3(-0.05f, y + 0.13f, 0));
        k.Cylinder(0.1f, 0.08f, 0.28f, k.Body, new Vector3(0, y + 0.4f, 0));                       // torso
        k.Sphere(0.075f, k.Skin, new Vector3(0, y + 0.6f, 0));                                     // head
        k.Sphere(0.08f, k.Owner, new Vector3(0, y + 0.63f, -0.01f), new Vector3(1f, 0.55f, 1f));   // cap
        k.Cylinder(0.03f, 0.03f, 0.22f, k.Body, new Vector3(0.12f, y + 0.46f, 0.03f), new Vector3(0, 0, -75)); // bow arm
        // The bow, held out on the left: grip, two limbs bending back, and the string.
        float bx = 0.26f, bz = 0.06f, by = y + 0.46f;
        k.Cylinder(0.02f, 0.02f, 0.14f, k.Wood, new Vector3(bx, by, bz));
        k.Cylinder(0.014f, 0.022f, 0.38f, k.Wood, new Vector3(bx - 0.03f, by + 0.25f, bz), new Vector3(0, 0, 10));
        k.Cylinder(0.022f, 0.014f, 0.38f, k.Wood, new Vector3(bx - 0.03f, by - 0.25f, bz), new Vector3(0, 0, -10));
        k.Cylinder(0.007f, 0.007f, 0.84f, k.Light, new Vector3(bx - 0.065f, by, bz));
        // Quiver on the back, tilted, with fletchings sticking out over the shoulder.
        var quiver = new Vector3(-0.06f, y + 0.46f, -0.1f);
        k.Cylinder(0.05f, 0.045f, 0.3f, k.Wood, quiver, new Vector3(0, 0, -20));
        k.Box(new Vector3(0.1f, 0.08f, 0.04f), k.Light, quiver + new Vector3(-0.07f, 0.18f, 0), new Vector3(0, 0, -20));
        return (y + 0.9f, 0.28f); // the bow tip
    }

    private static (float, float) GenericHero(Kit k)
    {
        float y = BaseHeight;
        k.Cylinder(0.16f, 0.28f, 0.75f, k.Body, new Vector3(0, y + 0.375f, 0));
        k.Sphere(0.14f, k.Skin, new Vector3(0, y + 0.88f, 0));
        k.Cylinder(0.15f, 0.15f, 0.06f, k.Owner, new Vector3(0, y + 0.98f, 0));
        return (y + 1.05f, 0.36f);
    }

    private static (float, float) GenericSquad(Kit k)
    {
        float y = BaseHeight;
        k.Cylinder(0.11f, 0.2f, 0.52f, k.Body, new Vector3(0, y + 0.26f, 0));
        k.Sphere(0.1f, k.Skin, new Vector3(0, y + 0.62f, 0));
        return (y + 0.72f, 0.28f);
    }

    // ---------- building blocks ----------

    /// <summary>The model under construction: its root, its body node and its palette of materials.</summary>
    private sealed class Kit
    {
        public readonly Node3D Root = new() { Name = "Model" };
        private readonly Node3D _body = new() { Name = BodyName };
        public readonly List<StandardMaterial3D> Materials = new();

        private readonly Color _owner, _faction;
        private StandardMaterial3D? _ownerMat, _baseRim, _baseTop, _bodyMat, _dark, _light, _metal, _darkMetal, _wood, _skin, _black;

        public Kit(Color owner, Color faction)
        {
            Root.AddChild(_body);
            _owner = owner;
            _faction = faction;
        }

        // The palette: each material is made the first time a builder uses it, and belongs to this figure alone (Flash tints it).
        public StandardMaterial3D Owner => _ownerMat ??= Make(_owner);
        public StandardMaterial3D BaseRim => _baseRim ??= Make(VisualCatalog.FigureBaseRim);
        public StandardMaterial3D BaseTop => _baseTop ??= Make(VisualCatalog.FigureBase);
        public StandardMaterial3D Body => _bodyMat ??= Make(_faction);
        public StandardMaterial3D Dark => _dark ??= Make(_faction.Darkened(0.5f));
        public StandardMaterial3D Light => _light ??= Make(_faction.Lightened(0.35f));
        public StandardMaterial3D Metal => _metal ??= Make(VisualCatalog.ModelMetal, metallic: 0.6f, roughness: 0.45f);
        public StandardMaterial3D DarkMetal => _darkMetal ??= Make(VisualCatalog.ModelMetal.Darkened(0.45f), metallic: 0.6f, roughness: 0.5f);
        public StandardMaterial3D Wood => _wood ??= Make(VisualCatalog.ModelWood);
        public StandardMaterial3D Skin => _skin ??= Make(VisualCatalog.ModelSkin);
        public StandardMaterial3D Black => _black ??= Make(new Color(0.06f, 0.06f, 0.07f));

        private StandardMaterial3D Make(Color color, float metallic = 0f, float roughness = 0.8f)
        {
            var m = new StandardMaterial3D { AlbedoColor = color, Metallic = metallic, Roughness = roughness };
            Materials.Add(m);
            return m;
        }

        /// <summary>The dark gray base disc, on a slightly wider, darker rim. Not part of the bobbing body.</summary>
        public void AddBase(float radius)
        {
            Add(Root, Shared(("base", radius, radius + 0.02f, BaseHeight), () => new CylinderMesh
                { TopRadius = radius, BottomRadius = radius + 0.02f, Height = BaseHeight, RadialSegments = 24, Rings = 1 }),
                BaseRim, new Vector3(0, BaseHeight / 2f, 0));
            Add(Root, Shared(("base", radius - 0.04f, radius - 0.04f, 0.01f), () => new CylinderMesh
                { TopRadius = radius - 0.04f, BottomRadius = radius - 0.04f, Height = 0.01f, RadialSegments = 24, Rings = 1 }),
                BaseTop, new Vector3(0, BaseHeight + 0.004f, 0));
        }

        public void Box(Vector3 size, StandardMaterial3D m, Vector3 at, Vector3? rotation = null) =>
            Add(_body, Shared(("box", size.X, size.Y, size.Z), () => new BoxMesh { Size = size }), m, at, rotation);

        public void Cylinder(float top, float bottom, float height, StandardMaterial3D m, Vector3 at, Vector3? rotation = null, Vector3? scale = null) =>
            Add(_body, Shared(("cylinder", top, bottom, height), () => new CylinderMesh
                { TopRadius = top, BottomRadius = bottom, Height = height, RadialSegments = 12, Rings = 1 }), m, at, rotation, scale);

        public void Sphere(float radius, StandardMaterial3D m, Vector3 at, Vector3? scale = null) =>
            Add(_body, Shared(("sphere", radius, 0f, 0f), () => new SphereMesh
                { Radius = radius, Height = radius * 2f, RadialSegments = 12, Rings = 6 }), m, at, null, scale);

        /// <summary>A triangular prism: point up (+Y), the flat side down, before rotation.</summary>
        public void Prism(Vector3 size, StandardMaterial3D m, Vector3 at, Vector3? rotation = null) =>
            Add(_body, Shared(("prism", size.X, size.Y, size.Z), () => new PrismMesh { Size = size }), m, at, rotation);

        /// <summary>A ring lying flat (in the XZ plane) before rotation.</summary>
        public void Torus(float inner, float outer, StandardMaterial3D m, Vector3 at, Vector3? rotation = null) =>
            Add(_body, Shared(("torus", inner, outer, 0f), () => new TorusMesh
                { InnerRadius = inner, OuterRadius = outer, Rings = 12, RingSegments = 6 }), m, at, rotation);

        private static void Add(Node3D parent, Mesh mesh, StandardMaterial3D m, Vector3 at, Vector3? rotation = null, Vector3? scale = null)
        {
            var mi = new MeshInstance3D { Mesh = mesh, MaterialOverride = m, Position = at };
            if (rotation is { } r) mi.RotationDegrees = r;
            if (scale is { } s) mi.Scale = s;
            parent.AddChild(mi);
        }
    }
}

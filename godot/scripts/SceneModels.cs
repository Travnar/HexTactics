using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Figures and terrain pieces from free CC0 model packs (KayKit Adventurers, Kenney Nature Kit) under
/// res://assets/free (see CREDITS.md). Kept by Travis on 2026-12-04 in place of the primitive models. Each builder returns the same record the primitive builders do, so the rest of the view is unchanged.
/// Pass --models=primitive to see the primitive models instead. Returns null for anything without a model, which falls
/// back to the primitive builder.
/// </summary>
public static class SceneModels
{
    private const string Kay = "res://assets/free/kaykit/";
    private const string Ken = "res://assets/free/kenney/";
    private const float BaseHeight = 0.065f;

    public static readonly bool Enabled = !OS.GetCmdlineUserArgs().Contains("--models=primitive");

    /// <summary>Character, right-hand item, left-hand item, and whether it is drawn as a hero (taller, wider base).</summary>
    private static readonly Dictionary<string, (string Body, string? Right, string? Left)> Figures = new()
    {
        ["warden_halveth"] = ("Knight.glb", "sword_1handed.gltf", "shield_badge.gltf"),
        ["chainspeaker_orra"] = ("Mage.glb", "staff.gltf", null),
        ["gaol_sentinels"] = ("Rogue.glb", "sword_1handed.gltf", "shield_round.gltf"),
        ["kesh_brokenchain"] = ("Barbarian.glb", "axe_2handed.gltf", null),
        ["vell_thornwise"] = ("Rogue_Hooded.glb", "dagger.gltf", "dagger.gltf"),
        ["ashmark_skirmishers"] = ("Ranger.glb", null, "bow_withString.gltf"),
    };

    private static readonly Dictionary<string, PackedScene> Scenes = new();
    private static AnimationLibrary? _animations;
    private const string IdleClip = "Idle_A", WalkClip = "Walking_A", HitClip = "Hit_A", DeathClip = "Death_A";

    private static PackedScene Scene(string path) =>
        Scenes.TryGetValue(path, out var s) ? s : Scenes[path] = GD.Load<PackedScene>(path);

    /// <summary>
    /// Figures made from a photo with an image-to-3D model (see CREDITS.md and tools/prepare_generated_model.py): one
    /// unrigged, vertex-colored mesh each, one unit tall, standing on y = 0 and facing +Z.
    /// </summary>
    private const string Generated = "res://assets/generated/";
    private static readonly Dictionary<string, string> GeneratedFigures = new()
    {
        ["linkward_guard"] = "linkward_guard.glb",
        ["ruinmaw"] = "ruinmaw.glb",
    };

    public static FigureModel? BuildFigure(string visualId, UnitKind kind, Color faction)
    {
        if (Enabled && GeneratedFigures.TryGetValue(visualId, out var file)) return BuildGenerated(file, kind);
        if (!Enabled || !Figures.TryGetValue(visualId, out var spec)) return null;
        bool hero = kind == UnitKind.Hero;
        float targetHeight = hero ? 1.15f : 0.85f, radius = hero ? 0.38f : 0.27f;

        var root = new Node3D { Name = "Model" };
        // Not named FigureModels.BodyName: the idle animation already breathes, so FigureView doesn't bob it.
        var body = new Node3D { Name = "Character" };
        root.AddChild(body);
        var character = Scene(Kay + spec.Body).Instantiate<Node3D>();
        body.AddChild(character);

        var skeleton = character.FindChildren("*", nameof(Skeleton3D)).OfType<Skeleton3D>().First();
        Attach(skeleton, "handslot.r", spec.Right);
        Attach(skeleton, "handslot.l", spec.Left);

        // Idle pose from the shared animation rig (same bone names), so figures don't stand in a T-pose.
        var player = new AnimationPlayer { Name = "Anim" };
        character.AddChild(player);
        player.RootNode = new NodePath("..");
        player.AddAnimationLibrary("", _animations ??= LoadAnimations());
        float start = (float)(GD.Randf() * player.GetAnimation(IdleClip).Length);
        player.Ready += () => { player.Play(IdleClip); player.Seek(start, true); };

        // KayKit characters are about 2.4 tall at rest; scale to the board's miniature size.
        float scale = targetHeight / 2.4f;
        character.Scale = Vector3.One * scale;
        character.Position = new Vector3(0, BaseHeight, 0);

        var materials = new List<StandardMaterial3D>();
        OwnMaterials(character, materials, faction);
        AddBase(root, radius, materials);
        return new FigureModel(root, BaseHeight + targetHeight, radius, materials, new Animator(player));
    }

    /// <summary>
    /// A generated figure: no skeleton or animations, so it sits under <see cref="FigureModels.BodyName"/> and
    /// <see cref="FigureView"/> bobs it like a primitive model. Its colors are in the vertices.
    /// </summary>
    private static FigureModel BuildGenerated(string file, UnitKind kind)
    {
        bool hero = kind == UnitKind.Hero;
        float targetHeight = hero ? 1.15f : 0.85f, radius = hero ? 0.38f : 0.27f;

        var root = new Node3D { Name = "Model" };
        var body = new Node3D { Name = FigureModels.BodyName };
        root.AddChild(body);
        var figure = Scene(Generated + file).Instantiate<Node3D>();
        figure.Scale = Vector3.One * targetHeight;
        figure.Position = new Vector3(0, BaseHeight, 0);
        body.AddChild(figure);

        var materials = new List<StandardMaterial3D>();
        foreach (var mesh in figure.FindChildren("*", nameof(MeshInstance3D), true, false).OfType<MeshInstance3D>())
        {
            for (int s = 0; s < mesh.Mesh.GetSurfaceCount(); s++)
            {
                // Each figure gets its own material, so a flash tints this figure only. A model with a baked
                // texture keeps it, made matte and non-metallic: glTF counts a material with no metallic factor as
                // fully metal, which shows only reflections and goes black as the figure turns. One with vertex
                // colors shows those, which come from a photo, so are sRGB.
                StandardMaterial3D m;
                if (mesh.GetActiveMaterial(s) is StandardMaterial3D { AlbedoTexture: not null } textured)
                {
                    m = (StandardMaterial3D)textured.Duplicate();
                    m.Metallic = 0f;
                    m.Roughness = 0.85f;
                }
                else m = new StandardMaterial3D
                    { VertexColorUseAsAlbedo = true, VertexColorIsSrgb = true, Roughness = 0.6f, Metallic = 0.3f };
                mesh.SetSurfaceOverrideMaterial(s, m);
                materials.Add(m);
            }
        }
        AddBase(root, radius, materials);
        return new FigureModel(root, BaseHeight + targetHeight, radius, materials);
    }

    private static void Attach(Skeleton3D skeleton, string bone, string? item)
    {
        if (item is null) return;
        var slot = new BoneAttachment3D { BoneName = bone };
        skeleton.AddChild(slot);
        slot.AddChild(Scene(Kay + item).Instantiate<Node3D>());
    }

    /// <summary>
    /// The clips the view uses, from the two shared KayKit rigs (same bone names as every character): idle, hit and
    /// death from General, walking from MovementBasic. Idle and walk loop.
    /// </summary>
    private static AnimationLibrary LoadAnimations()
    {
        var library = new AnimationLibrary();
        foreach (var (file, clips) in new[]
        {
            ("Rig_Medium_General.glb", new[] { IdleClip, HitClip, DeathClip }),
            ("Rig_Medium_MovementBasic.glb", new[] { WalkClip }),
        })
        {
            var rig = Scene(Kay + file).Instantiate();
            var source = rig.FindChildren("*", nameof(AnimationPlayer)).OfType<AnimationPlayer>().First();
            foreach (var clip in clips)
            {
                var anim = (Animation)source.GetAnimation(clip).Duplicate(true);
                if (clip is IdleClip or WalkClip) anim.LoopMode = Animation.LoopModeEnum.Linear;
                library.AddAnimation(clip, anim);
            }
            rig.Free();
        }
        return library;
    }

    /// <summary>Plays the KayKit clips, at the game speed. A hit plays once and goes back to idle; death holds its last frame.</summary>
    private sealed class Animator(AnimationPlayer player) : IFigureAnimator
    {
        public float DeathSeconds => Pacing.Scaled((float)player.GetAnimation(DeathClip).Length * 0.8f);

        public void Play(FigureAnim anim)
        {
            if (!GodotObject.IsInstanceValid(player) || !player.IsInsideTree()) return;
            player.SpeedScale = 1f / Pacing.Scaled(1f);
            player.ClearQueue();
            switch (anim)
            {
                case FigureAnim.Idle: player.Play(IdleClip, 0.15); break;
                case FigureAnim.Walk: player.Play(WalkClip, 0.1); break;
                case FigureAnim.Hit: player.Play(HitClip, 0.05); player.Queue(IdleClip); break;
                case FigureAnim.Death: player.Play(DeathClip, 0.05); break;
            }
        }
    }

    /// <summary>
    /// Gives each mesh surface its own copy of its material (so a flash tints this figure only) and collects them.
    /// Capes are tinted with the faction color, so the two sides read apart beyond their bases.
    /// </summary>
    // KayKit's textures are toy-bright; this dulls them toward weathered paint, to sit on the photo-textured board.
    private const bool Grim = true;
    private static readonly Color GrimTint = new(0.66f, 0.6f, 0.55f);

    private static void OwnMaterials(Node node, List<StandardMaterial3D> materials, Color faction)
    {
        foreach (var mesh in node.FindChildren("*", nameof(MeshInstance3D), true, false).OfType<MeshInstance3D>())
        {
            for (int s = 0; s < mesh.GetSurfaceOverrideMaterialCount(); s++)
            {
                if (mesh.GetActiveMaterial(s) is not StandardMaterial3D source) continue;
                var copy = (StandardMaterial3D)source.Duplicate();
                if (mesh.Name.ToString().EndsWith("_Cape")) copy.AlbedoColor = faction.Darkened(Grim ? 0.3f : 0f);
                else if (Grim) { copy.AlbedoColor = GrimTint; copy.Roughness = 0.9f; }
                mesh.SetSurfaceOverrideMaterial(s, copy);
                materials.Add(copy);
            }
        }
    }

    private static void AddBase(Node3D root, float radius, List<StandardMaterial3D> materials)
    {
        var rim = new StandardMaterial3D { AlbedoColor = VisualCatalog.FigureBaseRim, Roughness = 0.8f };
        var top = new StandardMaterial3D { AlbedoColor = VisualCatalog.FigureBase, Roughness = 0.8f };
        materials.Add(rim);
        materials.Add(top);
        root.AddChild(new MeshInstance3D
        {
            Mesh = new CylinderMesh { TopRadius = radius, BottomRadius = radius + 0.02f, Height = BaseHeight, RadialSegments = 24, Rings = 1 },
            MaterialOverride = rim, Position = new Vector3(0, BaseHeight / 2f, 0),
        });
        root.AddChild(new MeshInstance3D
        {
            Mesh = new CylinderMesh { TopRadius = radius - 0.04f, BottomRadius = radius - 0.04f, Height = 0.01f, RadialSegments = 24, Rings = 1 },
            MaterialOverride = top, Position = new Vector3(0, BaseHeight + 0.004f, 0),
        });
    }

    // ---------- terrain pieces ----------

    private static readonly string[] Trees = { "tree_pineTallA_detailed", "tree_pineTallB_detailed", "tree_pineDefaultA", "tree_pineRoundC" };
    private static readonly string[] Rocks = { "rock_largeA", "rock_largeB", "rock_largeC", "stone_largeA" };
    private static readonly string[] Spires = { "rock_tallA", "rock_tallB", "rock_tallC", "rock_tallE" };

    public static FeatureModel? BuildFeature(Feature feature, uint hash)
    {
        if (!Enabled) return null;
        return feature switch
        {
            Feature.Tree => Piece(Trees, hash, height: 1.7f, radius: 0.5f, Recolor(VisualCatalog.BoulderStone, VisualCatalog.TreeNeedles)),
            Feature.Boulder => Piece(Rocks, hash, height: 0.6f, radius: 0.6f, Recolor(VisualCatalog.BoulderStone, VisualCatalog.TerrainTop(Terrain.Ground)), fitWidth: true),
            Feature.Mountain => Piece(Spires, hash, height: 2.8f, radius: 0.7f, Recolor(VisualCatalog.MountainStone, VisualCatalog.MountainSnow), fitWidth: true),
            _ => null,
        };
    }

    /// <summary>One model picked by hash, turned by hash, scaled so its height (or, for squat pieces, its width) fits.</summary>
    private static FeatureModel Piece(string[] names, uint hash, float height, float radius,
        System.Func<string, Color> palette, bool fitWidth = false)
    {
        var model = Scene(Ken + names[hash % names.Length] + ".glb").Instantiate<Node3D>();
        foreach (var mesh in model.FindChildren("*", nameof(MeshInstance3D), true, false).OfType<MeshInstance3D>())
            for (int s = 0; s < mesh.GetSurfaceOverrideMaterialCount(); s++)
                if (mesh.GetActiveMaterial(s) is StandardMaterial3D source)
                    mesh.SetSurfaceOverrideMaterial(s, PieceMaterial(palette(source.ResourceName), IsStone(source.ResourceName)));
        var aabb = Bounds(model);
        float byHeight = height / Mathf.Max(aabb.Size.Y, 0.01f);
        float byWidth = 2f * radius / Mathf.Max(Mathf.Max(aabb.Size.X, aabb.Size.Z), 0.01f);
        float scale = fitWidth ? Mathf.Min(byHeight, byWidth) : byHeight;
        var root = new Node3D { Rotation = new Vector3(0, ((hash >> 8) & 0xFF) / 255f * Mathf.Tau, 0) };
        model.Scale = Vector3.One * scale;
        model.Position = new Vector3(-aabb.GetCenter().X * scale, -aabb.Position.Y * scale, -aabb.GetCenter().Z * scale);
        root.AddChild(model);
        return new FeatureModel(root, aabb.Size.Y * scale, radius);
    }

    /// <summary>
    /// Kenney's own palette (teal leaves, sandy rock) clashes with the board, so pieces are recolored by material name:
    /// bark → trunk, leaves and grass caps → the given cap color, every rock surface → the given stone color.
    /// </summary>
    private static System.Func<string, Color> Recolor(Color stone, Color cap) => name =>
        name.StartsWith("wood") ? VisualCatalog.TreeTrunk
        : name.StartsWith("leaf") || name == "grass" ? cap
        : stone;

    private static bool IsStone(string material) => !material.StartsWith("wood") && !material.StartsWith("leaf") && material != "grass";

    private static readonly Dictionary<(Color, bool), StandardMaterial3D> PieceMaterials = new();

    /// <summary>
    /// One shared material per color. Stone surfaces wear the same photo rock as the rock hexes (tinted by the color),
    /// so boulders and crags read as the board's own stone.
    /// </summary>
    private static StandardMaterial3D PieceMaterial(Color color, bool stone) =>
        PieceMaterials.TryGetValue((color, stone), out var m) ? m
        : PieceMaterials[(color, stone)] = (stone ? VisualCatalog.TexturedStone(color)
            : color == VisualCatalog.MountainSnow ? VisualCatalog.TexturedSnow() : null)
            ?? new StandardMaterial3D { AlbedoColor = color, Roughness = 0.85f };

    private static Aabb Bounds(Node3D model)
    {
        Aabb? box = null;
        foreach (var mesh in model.FindChildren("*", nameof(MeshInstance3D), true, false).OfType<MeshInstance3D>())
        {
            var local = mesh.Transform * mesh.GetAabb();
            box = box is { } b ? b.Merge(local) : local;
        }
        return box ?? new Aabb(Vector3.Zero, Vector3.One);
    }
}

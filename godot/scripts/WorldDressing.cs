using Godot;

namespace Tactics.Game;

/// <summary>
/// The world around the board: a procedural sky with filmic tonemapping and mild ambient light, a sun that casts
/// shadows (so height reads at a glance), and a large dark wood table under the map.
/// </summary>
public static class WorldDressing
{
    /// <summary>Adds the environment, the sun and the table under <paramref name="parent"/>.</summary>
    public static void Build(Node3D parent, Vector3 boardCenter, float boardRadius)
    {
        var sky = new ProceduralSkyMaterial
        {
            SkyTopColor = VisualCatalog.SkyTop,
            SkyHorizonColor = VisualCatalog.SkyHorizon,
            GroundBottomColor = VisualCatalog.GroundBottom,
            GroundHorizonColor = VisualCatalog.GroundHorizon,
            SunAngleMax = 20f,
        };
        var env = new Environment
        {
            BackgroundMode = Environment.BGMode.Sky,
            Sky = new Sky { SkyMaterial = sky },
            AmbientLightSource = Environment.AmbientSource.Sky,
            AmbientLightSkyContribution = 1f,
            AmbientLightEnergy = 0.3f,
            ReflectedLightSource = Environment.ReflectionSource.Sky,
            TonemapMode = Environment.ToneMapper.Agx,
            TonemapExposure = 1.0f,
            AdjustmentEnabled = true,
            AdjustmentSaturation = 1.15f,
        };
        parent.AddChild(new WorldEnvironment { Name = "WorldEnvironment", Environment = env });

        // Low enough in the sky that a one-level step throws a visible shadow onto the hex beside it.
        float shadowRange = boardRadius * 2f + 50f; // covers the board from the farthest zoom
        parent.AddChild(new DirectionalLight3D
        {
            Name = "Sun",
            RotationDegrees = new Vector3(-48f, -40f, 0f),
            LightColor = VisualCatalog.SunColor,
            LightEnergy = 1.25f,
            ShadowEnabled = true,
            ShadowBias = 0.03f,
            ShadowNormalBias = 1f,
            DirectionalShadowMode = DirectionalLight3D.ShadowMode.Parallel2Splits,
            DirectionalShadowMaxDistance = shadowRange,
        });

        // The table: far larger than the board, so it fills the view behind it from any camera angle.
        float size = Mathf.Max(boardRadius * 12f, 200f);
        parent.AddChild(new MeshInstance3D
        {
            Name = "Table",
            Mesh = new PlaneMesh { Size = new Vector2(size, size) },
            // A hair below the columns' feet, so they never fight over the same depth.
            Position = new Vector3(boardCenter.X, -0.02f, boardCenter.Z),
            MaterialOverride = VisualCatalog.TexturedTable() ?? new StandardMaterial3D
            {
                AlbedoTexture = WoodGrain(),
                Roughness = 0.75f,
                // Stretched along X for a wood-grain look, repeated across the table.
                Uv1Scale = new Vector3(size / 60f, size / 12f, 1f),
            },
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
        });
    }

    /// <summary>
    /// The plain table's wood grain, made only when the table has no photo texture. Godot fills a noise texture on a
    /// thread of its own; one made and dropped unused could be collected by .NET while that thread still writes to it,
    /// which crashes the engine (an online player's first match on a board of another size, while the computer thinks).
    /// </summary>
    private static NoiseTexture2D WoodGrain()
    {
        // Smooth, low-frequency noise run through a banded ramp draws contour lines like growth rings,
        // and the table's UV scale stretches them along X into long grain lines.
        var dark = VisualCatalog.TableWood.Darkened(0.18f);
        var light = VisualCatalog.TableWood.Lightened(0.08f);
        var bands = new float[9];
        var colors = new Color[9];
        for (int i = 0; i < bands.Length; i++)
        {
            bands[i] = i / 8f;
            colors[i] = i % 2 == 0 ? dark : light;
        }
        return new NoiseTexture2D
        {
            Width = 1024,
            Height = 1024,
            Seamless = true,
            Noise = new FastNoiseLite { NoiseType = FastNoiseLite.NoiseTypeEnum.Perlin, Frequency = 0.006f, FractalOctaves = 2 },
            ColorRamp = new Gradient { Offsets = bands, Colors = colors },
        };
    }
}

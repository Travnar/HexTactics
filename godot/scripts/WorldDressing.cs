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
            SkyTopColor = new Color(0.30f, 0.45f, 0.70f),
            SkyHorizonColor = new Color(0.68f, 0.72f, 0.76f),
            GroundBottomColor = new Color(0.12f, 0.10f, 0.08f),
            GroundHorizonColor = new Color(0.45f, 0.42f, 0.38f),
            SunAngleMax = 20f,
        };
        var env = new Environment
        {
            BackgroundMode = Environment.BGMode.Sky,
            Sky = new Sky { SkyMaterial = sky },
            AmbientLightSource = Environment.AmbientSource.Sky,
            AmbientLightSkyContribution = 1f,
            AmbientLightEnergy = 0.4f,
            ReflectedLightSource = Environment.ReflectionSource.Sky,
            TonemapMode = Environment.ToneMapper.Filmic,
            TonemapExposure = 1.05f,
        };
        parent.AddChild(new WorldEnvironment { Name = "WorldEnvironment", Environment = env });

        // Low enough in the sky that a one-level step throws a visible shadow onto the hex beside it.
        float shadowRange = boardRadius * 2f + 50f; // covers the board from the farthest zoom
        parent.AddChild(new DirectionalLight3D
        {
            Name = "Sun",
            RotationDegrees = new Vector3(-48f, -40f, 0f),
            LightColor = new Color(1f, 0.95f, 0.86f),
            LightEnergy = 1.4f,
            ShadowEnabled = true,
            ShadowBias = 0.03f,
            ShadowNormalBias = 1f,
            DirectionalShadowMode = DirectionalLight3D.ShadowMode.Parallel2Splits,
            DirectionalShadowMaxDistance = shadowRange,
        });

        // The table: far larger than the board, so it fills the view behind it from any camera angle.
        float size = Mathf.Max(boardRadius * 12f, 200f);
        var grain = new NoiseTexture2D
        {
            Width = 512,
            Height = 512,
            Seamless = true,
            Noise = new FastNoiseLite { NoiseType = FastNoiseLite.NoiseTypeEnum.Perlin, Frequency = 0.02f },
            ColorRamp = new Gradient
            {
                Offsets = new[] { 0f, 1f },
                Colors = new[] { VisualCatalog.TableWood.Darkened(0.25f), VisualCatalog.TableWood.Lightened(0.12f) },
            },
        };
        parent.AddChild(new MeshInstance3D
        {
            Name = "Table",
            Mesh = new PlaneMesh { Size = new Vector2(size, size) },
            // A hair below the columns' feet, so they never fight over the same depth.
            Position = new Vector3(boardCenter.X, -0.02f, boardCenter.Z),
            MaterialOverride = new StandardMaterial3D
            {
                AlbedoTexture = grain,
                Roughness = 0.75f,
                // Stretched along X for a wood-grain look, repeated across the table.
                Uv1Scale = new Vector3(size / 24f, size / 5f, 1f),
            },
            CastShadow = GeometryInstance3D.ShadowCastingSetting.Off,
        });
    }
}

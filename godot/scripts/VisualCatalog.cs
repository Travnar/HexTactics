using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The only place that maps game data to art. Changing the art style means editing this file and adding assets:
/// return a model scene from <see cref="FigureScene"/> and adjust the colors or materials here.
/// </summary>
public static class VisualCatalog
{
    /// <summary>
    /// The color of a column's top cap: green grass, grey rock, translucent blue water (alpha is its opacity), glowing
    /// orange lava (see <see cref="LavaEmission"/>) and pale blue-white ice.
    /// </summary>
    public static Color TerrainTop(Terrain terrain) => terrain switch
    {
        Terrain.Rock => new Color(0.40f, 0.38f, 0.36f),
        Terrain.Water => new Color(0.16f, 0.33f, 0.46f, 0.78f),
        Terrain.Lava => new Color(0.42f, 0.12f, 0.05f),
        Terrain.Ice => new Color(0.80f, 0.90f, 0.97f),
        _ => new Color(0.24f, 0.35f, 0.16f), // a muted moss green, after the logo's earthy palette
    };

    /// <summary>
    /// The color of a column's sides: earth under grass and water, darker stone under rock, a dark cooled crust under lava
    /// and blue-grey packed snow under ice.
    /// </summary>
    public static Color TerrainSide(Terrain terrain) => terrain switch
    {
        Terrain.Rock => new Color(0.30f, 0.29f, 0.28f),
        Terrain.Water => new Color(0.30f, 0.23f, 0.16f),
        Terrain.Lava => new Color(0.16f, 0.11f, 0.10f),
        Terrain.Ice => new Color(0.55f, 0.64f, 0.72f),
        _ => new Color(0.40f, 0.29f, 0.19f),
    };

    /// <summary>
    /// The glow in the seams between a lava top's dark crust plates (the crust is <see cref="TerrainTop"/>'s lava color).
    /// Its strength pulses between <see cref="LavaGlowMin"/> and <see cref="LavaGlowMax"/> (period in Pacing).
    /// </summary>
    public static readonly Color LavaEmission = new(1f, 0.36f, 0.06f);
    public const float LavaGlowMin = 0.75f;
    public const float LavaGlowMax = 1.35f;
    /// <summary>Ice roughness: glossy, so the sun glints off it.</summary>
    public const float IceRoughness = 0.15f;

    /// <summary>Terrain pieces (see <see cref="FeatureModels"/>): pine trunks and needles, boulders, mountain rock and snow.</summary>
    public static readonly Color TreeTrunk = new(0.36f, 0.24f, 0.14f);
    public static readonly Color TreeNeedles = new(0.13f, 0.33f, 0.18f);
    public static readonly Color BoulderStone = new(0.50f, 0.49f, 0.47f);
    public static readonly Color MountainStone = new(0.36f, 0.34f, 0.33f);
    public static readonly Color MountainSnow = new(0.93f, 0.95f, 0.98f);

    /// <summary>A figure burned by lava flashes this before its wound shows.</summary>
    public static readonly Color BurnColor = new(1f, 0.55f, 0.1f);

    /// <summary>The muddy bed seen through a water hex's surface.</summary>
    public static readonly Color WaterBed = new(0.12f, 0.16f, 0.17f);
    /// <summary>Water roughness: low, so the sky glints off it, but not a mirror.</summary>
    public const float WaterRoughness = 0.12f;
    /// <summary>How far a water hex's surface sits below a land column of the same height.</summary>
    public const float WaterDrop = 0.15f;
    /// <summary>The dark wood of the table under the board.</summary>
    public static readonly Color TableWood = new(0.17f, 0.10f, 0.06f);
    /// <summary>The thin ring around the hex under the cursor.</summary>
    public static readonly Color HoverOutline = new(1f, 0.80f, 0.30f);
    /// <summary>The map builder's faint flat hexes around the map, where the Add hex brush can add one, and their outline.</summary>
    public static readonly Color GhostHex = new(0.85f, 0.9f, 1f, 0.12f);
    public static readonly Color GhostHexRim = new(0.85f, 0.9f, 1f, 0.45f);

    /// <summary>
    /// Hand-picked seat colors, far apart in hue so up to 8 players stay distinct (blue, red, green, purple, orange, cyan,
    /// pink, white). No gold: that is the marker and selection color.
    /// </summary>
    private static readonly Color[] SeatColors =
    {
        new(0.2f, 0.45f, 0.95f),
        new(0.9f, 0.3f, 0.25f),
        new(0.3f, 0.78f, 0.32f),
        new(0.66f, 0.38f, 0.92f),
        new(0.96f, 0.56f, 0.14f),
        new(0.2f, 0.8f, 0.86f),
        new(0.95f, 0.45f, 0.72f),
        new(0.88f, 0.88f, 0.86f),
    };

    /// <summary>Distinct color for any player seat: the fixed list, then golden-ratio hue steps past it.</summary>
    public static Color PlayerColor(int seat) =>
        seat >= 0 && seat < SeatColors.Length ? SeatColors[seat] : Color.FromHsv((0.12f + seat * 0.618034f) % 1f, 0.7f, 0.9f);

    /// <summary>A finished turn's chip in the turn strip and a used order in the roster: faded toward the panel.</summary>
    public const float SpentAlpha = 0.35f;

    /// <summary>The color a faction's card names are written in. Unknown factions get a stable hue from their name.</summary>
    public static Color FactionColor(string faction)
    {
        if (faction == "Ironbound") return new Color(0.62f, 0.74f, 0.88f);
        if (faction == "Unfettered") return new Color(0.96f, 0.66f, 0.32f);
        int hash = 0;
        foreach (char c in faction) hash = hash * 31 + c;
        return Color.FromHsv((hash & 0xFFFF) / 65536f, 0.5f, 0.95f);
    }

    /// <summary>A model scene for a unit's figures, by the card's visual id. Null (always, for now) means build the primitive model.</summary>
    public static PackedScene? FigureScene(string visualId) => null;

    /// <summary>
    /// The primitive miniature for a unit's figures (see <see cref="FigureModels"/>): a base in the owner's seat color and a
    /// body in the faction's color. An unknown visual id gets the generic hero or squad figure.
    /// </summary>
    public static FigureModel BuildFigure(UnitCard card, int seat) =>
        SceneModels.BuildFigure(card.VisualId, card.Kind, PlayerColor(seat), FactionColor(card.Faction)) ?? FigureModels.Build(card.VisualId, card.Kind, PlayerColor(seat), FactionColor(card.Faction));

    /// <summary>
    /// Added to a figure's (unit) direction to the board center to choose its facing: a lean toward the default camera
    /// (which looks from +Z), so figures on either side show more of their front.
    /// </summary>
    public static readonly Vector3 FigureCameraLean = new(0, 0, 1.4f);

    /// <summary>Shared model colors: armour and blades, hafts and bows, bare skin.</summary>
    public static readonly Color ModelMetal = new(0.66f, 0.68f, 0.72f);
    public static readonly Color ModelWood = new(0.46f, 0.31f, 0.18f);
    public static readonly Color ModelSkin = new(0.86f, 0.68f, 0.54f);

    public static readonly Color MoveHighlight = new(0.35f, 0.55f, 1f, 0.6f);
    /// <summary>The path of the previewed move: a brighter blue than <see cref="MoveHighlight"/>.</summary>
    public static readonly Color PathHighlight = new(0.55f, 0.85f, 1f, 0.85f);
    public static readonly Color AttackHighlight = new(1f, 0.25f, 0.2f, 0.6f);
    public static readonly Color SelectHighlight = new(1f, 0.9f, 0.3f, 0.6f);
    /// <summary>Gold, for the order markers floating over your figures and the picked order chip.</summary>
    public static readonly Color MarkerColor = new(0.86f, 0.68f, 0.36f); // tarnished gold, the UI accent too
    /// <summary>The ring at the base of the selected figure.</summary>
    public static readonly Color SelectedRing = new(1f, 0.84f, 0.3f);

    /// <summary>A wounded figure's flash and its floating "-N".</summary>
    public static readonly Color WoundColor = new(1f, 0.25f, 0.2f);
    /// <summary>The floating "Blocked" over a figure that took no wounds.</summary>
    public static readonly Color BlockedColor = new(0.45f, 0.7f, 1f);
    /// <summary>The small bright orange shot of a ranged attack.</summary>
    public static readonly Color ShotColor = new(1f, 0.6f, 0.2f);
    /// <summary>The outline around floating text, so it reads over any terrain.</summary>
    public static readonly Color FloatingTextOutline = new(0, 0, 0, 0.85f);

    /// <summary>The procedural sky: a blue zenith, a pale horizon and a dark brown ground below it.</summary>
    public static readonly Color SkyTop = new(0.16f, 0.19f, 0.25f);
    public static readonly Color SkyHorizon = new(0.62f, 0.47f, 0.33f);
    public static readonly Color GroundBottom = new(0.12f, 0.10f, 0.08f);
    public static readonly Color GroundHorizon = new(0.36f, 0.28f, 0.21f);
    /// <summary>The sun: a slightly warm white.</summary>
    public static readonly Color SunColor = new(1f, 0.88f, 0.72f); // warm, late-afternoon gold
}

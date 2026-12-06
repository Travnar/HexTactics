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
        Terrain.Water => new Color(0.11f, 0.22f, 0.26f, 0.84f),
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

    /// <summary>A shrine's display name, for the log, the dice breakdown and How to play.</summary>
    public static string ShrineName(Shrine shrine) => shrine switch
    {
        Shrine.Ember => "Ember Shrine",
        Shrine.Iron => "Iron Shrine",
        Shrine.Wind => "Wind Shrine",
        _ => "",
    };

    /// <summary>The glow of a shrine's rune on its hex: ember orange, cold iron blue, pale wind green.</summary>
    public static Color ShrineColor(Shrine shrine) => shrine switch
    {
        Shrine.Ember => new Color(1f, 0.42f, 0.12f),
        Shrine.Iron => new Color(0.55f, 0.7f, 1f),
        Shrine.Wind => new Color(0.55f, 1f, 0.7f),
        _ => Colors.White,
    };
    public const float LavaGlowMin = 0.75f;
    public const float LavaGlowMax = 1.35f;
    /// <summary>Ice roughness: glossy, so the sun glints off it.</summary>
    public const float IceRoughness = 0.15f;

    /// <summary>Terrain pieces (see <see cref="FeatureModels"/>): pine trunks and needles, boulders, mountain rock and snow.</summary>
    public static readonly Color TreeTrunk = new(0.36f, 0.24f, 0.14f);
    public static readonly Color TreeNeedles = new(0.09f, 0.2f, 0.12f);
    public static readonly Color BoulderStone = new(0.50f, 0.49f, 0.47f);
    public static readonly Color MountainStone = new(0.36f, 0.34f, 0.33f);
    public static readonly Color MountainSnow = new(0.93f, 0.95f, 0.98f);

    // Photo-scanned CC0 ground textures from Poly Haven (res://assets/free/polyhaven/textures; see CREDITS.md). Pass
    // --tiles=flat for the flat colors instead. With a texture, TerrainTop and TerrainSide aren't used for land: the tint
    // multiplies the photo.
    public static readonly bool TexturedTiles = System.Array.IndexOf(OS.GetCmdlineUserArgs(), "--tiles=flat") < 0;
    private const string Tex = "res://assets/free/polyhaven/textures/";

    public static StandardMaterial3D? TexturedTop(Terrain terrain, Color tint) => !TexturedTiles ? null : terrain switch
    {
        Terrain.Ground => Textured("leafy_grass", tint * new Color(0.6f, 0.72f, 0.5f), 0.45f),
        Terrain.Rock => Textured("rock_ground_02", tint * StoneTint, 0.45f),
        Terrain.Ice => Textured("snow_02", tint * new Color(1f, 1.03f, 1.1f), 0.35f),
        _ => null,
    };

    public static StandardMaterial3D? TexturedSide(Terrain terrain) => !TexturedTiles ? null : terrain switch
    {
        Terrain.Rock or Terrain.Ice => Textured("rock_ground", StoneTint * 0.8f, 0.6f),
        Terrain.Ground or Terrain.Water => Textured("excavated_soil_wall", new Color(0.7f, 0.62f, 0.55f), 0.6f),
        _ => null,
    };

    /// <summary>The rock hexes' photo stone for a terrain piece's stone surfaces, toned by its flat color (grey = as is).</summary>
    public static StandardMaterial3D? TexturedStone(Color color) =>
        !TexturedTiles ? null : Textured("rock_ground_02", (color * 2f * StoneTint) with { A = 1f }, 0.6f);

    /// <summary>Takes the scans' brown cast out of the rock, toward the logo's cold gunmetal grey.</summary>
    private static readonly Color StoneTint = new(0.72f, 0.77f, 0.87f);

    /// <summary>The ice hexes' photo snow, for the snow caps on mountain pieces.</summary>
    public static StandardMaterial3D? TexturedSnow() => TexturedTop(Terrain.Ice, Colors.White);

    public static StandardMaterial3D? TexturedTable() => !TexturedTiles ? null : Textured("dark_wooden_planks", new Color(0.55f, 0.48f, 0.42f), 0.25f);

    /// <summary>A photo texture laid in world space from all three sides, so it needs no UVs and runs on across hexes.</summary>
    private static StandardMaterial3D Textured(string name, Color tint, float scale) => new()
    {
        AlbedoTexture = GD.Load<Texture2D>($"{Tex}{name}_diff.jpg"),
        AlbedoColor = tint,
        NormalEnabled = true,
        NormalTexture = GD.Load<Texture2D>($"{Tex}{name}_nor.jpg"),
        RoughnessTexture = GD.Load<Texture2D>($"{Tex}{name}_rough.jpg"),
        Roughness = 1f,
        Uv1Triplanar = true,
        Uv1WorldTriplanar = true,
        Uv1Scale = Vector3.One * scale,
        TextureFilter = BaseMaterial3D.TextureFilterEnum.LinearWithMipmapsAnisotropic,
    };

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
    /// <summary>The inner edge of a faction's unit cards: its <see cref="FactionColor"/>, darkened to sit on dark iron.</summary>
    public static Color CardEdgeColor(string faction) => FactionColor(faction).Darkened(0.35f);

    /// <summary>A card's art, by card id. Null (always, for now): the art box stays empty until there is art.</summary>
    public static Godot.Texture2D? CardArt(string cardId) => null;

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
        SceneModels.BuildFigure(card.VisualId, card.Kind, FactionColor(card.Faction)) ?? FigureModels.Build(card.VisualId, card.Kind, PlayerColor(seat), FactionColor(card.Faction));

    /// <summary>
    /// Added to a figure's (unit) direction to the board center to choose its facing: a lean toward the default camera
    /// (which looks from +Z), so figures on either side show more of their front.
    /// </summary>
    public static readonly Vector3 FigureCameraLean = new(0, 0, 1.4f);

    /// <summary>Shared model colors: armour and blades, hafts and bows, bare skin.</summary>
    public static readonly Color ModelMetal = new(0.66f, 0.68f, 0.72f);
    public static readonly Color ModelWood = new(0.46f, 0.31f, 0.18f);
    public static readonly Color ModelSkin = new(0.86f, 0.68f, 0.54f);
    /// <summary>Every figure's base: dark gray on top, a shade darker round the rim, whoever owns it.</summary>
    public static readonly Color FigureBase = new(0.2f, 0.2f, 0.21f);
    public static readonly Color FigureBaseRim = new(0.12f, 0.12f, 0.13f);

    public static readonly Color MoveHighlight = new(0.35f, 0.55f, 1f, 0.6f);
    /// <summary>The path of the previewed move: a brighter blue than <see cref="MoveHighlight"/>.</summary>
    public static readonly Color PathHighlight = new(0.55f, 0.85f, 1f, 0.85f);
    public static readonly Color AttackHighlight = new(1f, 0.25f, 0.2f, 0.6f);
    public static readonly Color SelectHighlight = new(1f, 0.9f, 0.3f, 0.6f);
    /// <summary>Where a special attack can be aimed.</summary>
    public static readonly Color SpecialHighlight = new(0.7f, 0.45f, 1f, 0.55f);
    /// <summary>Carry: figures that could come along, and where the one being placed could be set down.</summary>
    public static readonly Color CarryHighlight = new(0.95f, 0.6f, 0.25f, 0.6f);
    /// <summary>Carry: a figure already taken along, and the hex it will be set down on.</summary>
    public static readonly Color CarriedHighlight = new(1f, 0.8f, 0.45f, 0.85f);
    /// <summary>Gold, for the order markers floating over your figures and the picked order chip.</summary>
    public static readonly Color MarkerColor = new(0.86f, 0.68f, 0.36f); // tarnished gold, the UI accent too
    /// <summary>The ring at the base of the selected figure.</summary>
    public static readonly Color SelectedRing = new(1f, 0.84f, 0.3f);
    /// <summary>The small wedge on a figure's base that points the way it faces.</summary>
    public static readonly Color FacingMark = new(0.95f, 0.9f, 0.75f);
    /// <summary>The shaded half-disc under a selected figure: what it sees.</summary>
    public static readonly Color FrontArc = new(1f, 0.84f, 0.3f, 0.16f);
    /// <summary>The arrows around a pinned destination, one per facing it can land with, and the one it will land with.</summary>
    public static readonly Color FacingArrow = new(0.85f, 0.8f, 0.65f, 0.75f);
    public static readonly Color FacingArrowChosen = new(1f, 0.84f, 0.3f, 1f);

    /// <summary>A wounded figure's flash and its floating "-N".</summary>
    public static readonly Color WoundColor = new(1f, 0.25f, 0.2f);
    /// <summary>Mend: the healed figure's flash and its "+N".</summary>
    public static readonly Color MendColor = new(0.55f, 0.9f, 0.6f);

    // A sealed coffer: dark wood bound in iron, with a pale glow at the lock.
    public static readonly Color CofferWood = new(0.28f, 0.17f, 0.1f);
    public static readonly Color CofferIron = new(0.32f, 0.32f, 0.34f);
    public static readonly Color CofferGlow = new(0.95f, 0.8f, 0.45f);
    public static readonly Color SnareColor = new(0.85f, 0.35f, 0.3f);

    /// <summary>The flash of a board-changing power: a cold, pale chain-light.</summary>
    public static readonly Color PowerColor = new(0.7f, 0.8f, 1f);

    /// <summary>What a coffer held, for the log and the floating text.</summary>
    public static string CofferFaceName(CofferFace face) => face switch
    {
        CofferFace.Ember => $"an {ShrineName(Shrine.Ember)} stone",
        CofferFace.Iron => $"an {ShrineName(Shrine.Iron)} stone",
        CofferFace.Wind => $"a {ShrineName(Shrine.Wind)} stone",
        CofferFace.Salve => "a salve",
        CofferFace.Snare => "a snare",
        _ => "nothing",
    };
    /// <summary>The omen die: the roller's flash and its "Omen N".</summary>
    public static readonly Color OmenColor = new(0.75f, 0.6f, 1f);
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

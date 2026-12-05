using System.Collections.Immutable;

namespace Tactics.Rules.Tests;

/// <summary>Helpers for building small boards and games in tests.</summary>
internal static class TestGames
{
    public static IReadOnlyDictionary<string, UnitCard> Cards => CardLoader.FromJson(TestData.Read("cards.json"));
    public static IReadOnlyDictionary<string, Army> Armies => ArmyLoader.FromJson(TestData.Read("armies.json"));
    public static Board Ridge => BoardLoader.FromJson(TestData.Read("maps", "ridge.json"));
    public static Board Emberfrost => BoardLoader.FromJson(TestData.Read("maps", "emberfrost.json"));

    public static PlayerId P(int i) => new(i);

    /// <summary>A flat board of the given size (odd-r offsets) with heights from an optional function.</summary>
    public static Board Flat(int width, int height, int zones = 2, Func<int, int, int>? heightAt = null, Func<int, int, Terrain>? terrainAt = null)
    {
        var tiles = new Dictionary<Hex, Tile>();
        for (int r = 0; r < height; r++)
        for (int c = 0; c < width; c++)
        {
            var hex = Hex.FromOffsetOddR(c, r);
            tiles[hex] = new Tile(hex, heightAt?.Invoke(c, r) ?? 0, terrainAt?.Invoke(c, r) ?? Terrain.Ground);
        }
        // zones: one full row each, spread evenly from the top row to the bottom row
        var zs = new List<IReadOnlyList<Hex>>();
        for (int z = 0; z < zones; z++)
        {
            int row = zones == 1 ? 0 : z * (height - 1) / (zones - 1);
            zs.Add(Enumerable.Range(0, width).Select(c => Hex.FromOffsetOddR(c, row)).ToList());
        }
        return new Board("Test", tiles, zs);
    }

    public static IReadOnlyList<PlayerSlot> Slots(params string[] armyIds) =>
        armyIds.Select((a, i) => new PlayerSlot(P(i), new TeamId(i), a, i)).ToList();

    public static GameState TwoPlayer(ulong seed = 1, Board? board = null) =>
        GameSetup.Create(board ?? Ridge, Cards, Armies, Slots("ironbound", "unfettered"), seed);

    /// <summary>Moves a figure to a hex directly (test setup only).</summary>
    public static GameState Place(this GameState s, int figureId, Hex hex) =>
        s with { Figures = s.Figures.SetItem(figureId, s.Figures[figureId] with { Hex = hex }) };

    public static GameState Place(this GameState s, int figureId, int col, int row) => s.Place(figureId, Hex.FromOffsetOddR(col, row));

    /// <summary>Removes all figures except the listed ones.</summary>
    public static GameState Only(this GameState s, params int[] keep) =>
        s with { Figures = s.Figures.Where(kv => keep.Contains(kv.Key)).ToImmutableDictionary() };

    /// <summary>Turns a figure to the direction nearest <paramref name="at"/>; a large figure's tail swings to stay behind it (test setup only).</summary>
    public static GameState FaceToward(this GameState s, int figureId, Hex at) => s.Face(figureId, Facings.Toward(s.Figures[figureId].Hex, at));

    /// <summary>Turns a figure to <paramref name="facing"/>; a large figure's tail swings to stay behind it (test setup only).</summary>
    public static GameState Face(this GameState s, int figureId, int facing)
    {
        var f = s.Figures[figureId];
        return s with { Figures = s.Figures.SetItem(figureId, f with { Facing = facing, Tail = f.IsLarge ? Movement.TailFor(f.Hex, facing) : null }) };
    }

    public static Figure Fig(this GameState s, string unitId, int index = 0) => s.Figures[s.Units[unitId].FigureIds[index]];
}

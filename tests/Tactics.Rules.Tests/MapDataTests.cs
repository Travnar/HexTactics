namespace Tactics.Rules.Tests;

public class MapDataTests
{
    private static Hex H(int col, int row) => Hex.FromOffsetOddR(col, row);

    private static string Zones(params (int col, int row)[][] zones) =>
        "[" + string.Join(",", zones.Select(z => "[" + string.Join(",", z.Select(p => $"[{p.col},{p.row}]")) + "]")) + "]";

    private static (int, int)[] RowZone(int row, int fromCol, int count) =>
        Enumerable.Range(fromCol, count).Select(c => (c, row)).ToArray();

    /// <summary>An 8x6 flat ground map with zones on the top and bottom rows (4 hexes each).</summary>
    private static string Map(string[]? terrain = null, string[]? features = null, string? zones = null)
    {
        var heights = Enumerable.Repeat("00000000", 6).ToArray();
        terrain ??= Enumerable.Repeat("GGGGGGGG", 6).ToArray();
        string Rows(string[] rows) => "[" + string.Join(",", rows.Select(r => $"\"{r}\"")) + "]";
        zones ??= Zones(RowZone(0, 0, 4), RowZone(5, 0, 4));
        var f = features == null ? "" : $", \"features\": {Rows(features)}";
        return $"{{ \"name\": \"T\", \"heights\": {Rows(heights)}, \"terrain\": {Rows(terrain)}{f}, \"startZones\": {zones} }}";
    }

    private static void AssertSameBoard(Board a, Board b)
    {
        Assert.Equal(a.Name, b.Name);
        Assert.Equal(a.Tiles.Count, b.Tiles.Count);
        foreach (var (hex, tile) in a.Tiles)
        {
            Assert.True(b.TryGetTile(hex, out var other), $"missing {hex}");
            Assert.Equal(tile, other);
        }
        Assert.Equal(a.StartZones.Count, b.StartZones.Count);
        for (int i = 0; i < a.StartZones.Count; i++)
            Assert.Equal(a.StartZones[i], b.StartZones[i]);
    }

    [Fact]
    public void Loader_ReadsLavaIceAndFeatures()
    {
        var terrain = new[] { "GLIGGGGG", "GGGGGGGG", "GGGGGGGG", "GGGGGGGG", "GGGGGGGG", "GGGGGGGG" };
        var features = new[] { "........", "TBM.....", "........", "........", "........", "........" };
        var b = BoardLoader.FromJson(Map(terrain, features));
        Assert.Equal(Terrain.Lava, b.Tiles[H(1, 0)].Terrain);
        Assert.Equal(Terrain.Ice, b.Tiles[H(2, 0)].Terrain);
        Assert.Equal(Feature.Tree, b.Tiles[H(0, 1)].Feature);
        Assert.Equal(Feature.Boulder, b.Tiles[H(1, 1)].Feature);
        Assert.Equal(Feature.Mountain, b.Tiles[H(2, 1)].Feature);
        Assert.Equal(Feature.None, b.Tiles[H(3, 1)].Feature);
    }

    [Fact]
    public void Loader_MissingFeatures_AllNone()
    {
        var b = TestGames.Ridge;
        Assert.All(b.Tiles.Values, t => Assert.Equal(Feature.None, t.Feature));
    }

    [Fact]
    public void Loader_RejectsBadFeatureLetter()
    {
        var features = new[] { "........", "...X....", "........", "........", "........", "........" };
        Assert.Throws<FormatException>(() => BoardLoader.FromJson(Map(features: features)));
    }

    [Fact]
    public void Loader_AllowsHeight6_RejectsHeight7()
    {
        Assert.Equal(6, BoardLoader.MaxHeight);
        const string six = """{ "heights": ["06"], "terrain": ["GG"], "startZones": [] }""";
        const string seven = """{ "heights": ["07"], "terrain": ["GG"], "startZones": [] }""";
        Assert.Equal(6, BoardLoader.FromJson(six).Tiles[H(1, 0)].Height);
        Assert.Throws<FormatException>(() => BoardLoader.FromJson(seven));
    }

    [Fact]
    public void Writer_RoundTrips_Chainridge()
    {
        var a = TestGames.Ridge;
        var json = BoardWriter.ToJson(a);
        Assert.DoesNotContain("features", json);
        AssertSameBoard(a, BoardLoader.FromJson(json));
    }

    [Fact]
    public void Writer_RoundTrips_WithHolesAndFeatures()
    {
        const string src = """
        { "name": "Holes \"and\" features",
          "heights": ["0.3456", "12.4.0", "0000.."],
          "terrain": ["G.LIWR", "GI.G.G", "LGWR.."],
          "features": ["..T...", "B...M.", "......"],
          "startZones": [ [[0,0],[0,1]], [[5,1],[3,2]] ] }
        """;
        var a = BoardLoader.FromJson(src);
        var json = BoardWriter.ToJson(a);
        Assert.Contains("\"features\"", json);
        Assert.Contains("[[0,0],[0,1]]", json.Replace(" ", ""));
        AssertSameBoard(a, BoardLoader.FromJson(json));
        Assert.Equal(json, BoardWriter.ToJson(BoardLoader.FromJson(json)));
    }

    [Fact]
    public void Validator_Chainridge_NoProblems()
    {
        Assert.Empty(MapValidator.Problems(TestGames.Ridge));
    }

    [Fact]
    public void Validator_OneZone_Problem()
    {
        var b = BoardLoader.FromJson(Map(zones: Zones(RowZone(0, 0, 4))));
        Assert.Equal(new[] { "Map needs at least 2 start zones." }, MapValidator.Problems(b));
    }

    [Fact]
    public void Validator_SmallZone_Problem()
    {
        var b = BoardLoader.FromJson(Map(zones: Zones(RowZone(0, 0, 4), RowZone(5, 0, 3))));
        Assert.Equal(new[] { "Start zone 2 has only 3 hexes; it needs at least 4." }, MapValidator.Problems(b));
    }

    [Fact]
    public void Validator_ZoneOnLava_Problem()
    {
        var terrain = new[] { "GGGGGGGG", "GGGGGGGG", "GGGGGGGG", "GGGGGGGG", "GGGGGGGG", "GLGGGGGG" };
        var b = BoardLoader.FromJson(Map(terrain));
        Assert.Equal(new[] { "Start zone 2 includes water, lava or a tree/boulder." }, MapValidator.Problems(b));
    }

    [Fact]
    public void Validator_ZoneOnFeature_Problem()
    {
        var features = new[] { "..T.....", "........", "........", "........", "........", "........" };
        var b = BoardLoader.FromJson(Map(features: features));
        Assert.Equal(new[] { "Start zone 1 includes water, lava or a tree/boulder." }, MapValidator.Problems(b));
    }

    [Fact]
    public void Validator_Overlap_Problem()
    {
        var b = BoardLoader.FromJson(Map(zones: Zones(RowZone(0, 0, 4), RowZone(5, 0, 4), RowZone(0, 3, 4))));
        Assert.Equal(new[] { "Start zones 1 and 3 overlap." }, MapValidator.Problems(b));
    }

    [Fact]
    public void Validator_Disconnected_Problem()
    {
        var features = new[] { "........", "........", "BBBBBBBB", "........", "........", "........" };
        var b = BoardLoader.FromJson(Map(features: features));
        Assert.Equal(new[] { "Start zones 1 and 2 aren't connected." }, MapValidator.Problems(b));
    }

    [Fact]
    public void Validator_TooLarge_Problem()
    {
        var b = TestGames.Flat(25, 6);
        Assert.Equal(new[] { "Map is larger than 24×24." }, MapValidator.Problems(b));
        Assert.Empty(MapValidator.Problems(TestGames.Flat(24, 24)));
    }

    [Fact]
    public void Validator_BlockedFirstZone_NoSpuriousConnectionProblems()
    {
        var features = new[] { "BBBB....", "........", "........", "........", "........", "........" };
        var zones = Zones(RowZone(0, 0, 4), RowZone(5, 0, 4), RowZone(3, 0, 4));
        var b = BoardLoader.FromJson(Map(features: features, zones: zones));
        Assert.Equal(new[] { "Start zone 1 includes water, lava or a tree/boulder." }, MapValidator.Problems(b));

        var walled = new[] { "BBBB....", "........", "........", "........", "BBBBBBBB", "........" };
        var b2 = BoardLoader.FromJson(Map(features: walled, zones: zones));
        Assert.Equal(new[]
        {
            "Start zone 1 includes water, lava or a tree/boulder.",
            "Start zones 2 and 3 aren't connected.",
        }, MapValidator.Problems(b2));
    }

    [Fact]
    public void Writer_RoundTrips_OffsetBoard()
    {
        // Offset cols -2..1, rows -3..0: negative coordinates, odd top row, one hole, one feature.
        var tiles = new Dictionary<Hex, Tile>();
        for (int row = -3; row <= 0; row++)
        for (int col = -2; col <= 1; col++)
        {
            if (col == 0 && row == -2) continue; // hole
            var hex = H(col, row);
            var feature = col == 1 && row == -1 ? Feature.Boulder : Feature.None;
            var terrain = col == -2 && row == 0 ? Terrain.Ice : Terrain.Ground;
            tiles[hex] = new Tile(hex, (col + row + 10) % 7, terrain, feature);
        }
        var zone = new List<Hex> { H(-2, -3), H(-1, -3), H(0, -3), H(1, -3) };
        var original = new Board("Offset", tiles, new List<IReadOnlyList<Hex>> { zone });

        var json = BoardWriter.ToJson(original);
        var loaded = BoardLoader.FromJson(json);

        var first = original.StartZones[0][0];
        var moved = loaded.StartZones[0][0];
        var d = new Hex(moved.Q - first.Q, moved.R - first.R);
        Assert.NotEqual(new Hex(0, 0), d); // coordinates are normalized, not preserved

        Assert.Equal(original.Tiles.Count, loaded.Tiles.Count);
        foreach (var (hex, tile) in original.Tiles)
        {
            Assert.True(loaded.TryGetTile(hex + d, out var other), $"missing {hex + d}");
            Assert.Equal(tile with { Hex = hex + d }, other);
        }
        Assert.Single(loaded.StartZones);
        Assert.Equal(zone.Select(h => h + d), loaded.StartZones[0]);

        // Odd top row: the writer keeps one blank row on top.
        Assert.Contains("\"....\"", json);
        Assert.Equal(json, BoardWriter.ToJson(loaded));
    }
}

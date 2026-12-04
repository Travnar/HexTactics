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
    public void Emberfrost_IsValid_FourZonesOfTwelve()
    {
        var b = TestGames.Emberfrost;
        Assert.Equal("Emberfrost Pass", b.Name);
        Assert.Empty(MapValidator.Problems(b));

        var offsets = b.Tiles.Keys.Select(h => h.ToOffsetOddR()).ToList();
        int width = offsets.Max(o => o.col) + 1, height = offsets.Max(o => o.row) + 1;
        Assert.InRange(width, 18, 22);
        Assert.InRange(height, 14, 16);

        Assert.Equal(4, b.StartZones.Count);
        Assert.All(b.StartZones, z => Assert.Equal(12, z.Distinct().Count()));
        // one zone near each corner: north-west, south-east, north-east, south-west
        var corners = new[] { (0, 0), (width - 1, height - 1), (width - 1, 0), (0, height - 1) };
        for (int i = 0; i < 4; i++)
        {
            var corner = Hex.FromOffsetOddR(corners[i].Item1, corners[i].Item2);
            Assert.True(b.StartZones[i].Min(h => h.DistanceTo(corner)) <= 1, $"zone {i + 1} is not at its corner");
        }

        var tiles = b.Tiles.Values.ToList();
        Assert.Contains(tiles, t => t.Terrain == Terrain.Lava);
        Assert.Contains(tiles, t => t.Terrain == Terrain.Ice);
        Assert.Contains(tiles, t => t.Terrain == Terrain.Water);
        Assert.True(tiles.Count(t => t.Feature == Feature.Tree) >= 3);
        Assert.True(tiles.Count(t => t.Feature == Feature.Boulder) >= 2);
        Assert.True(tiles.Count(t => t.Feature == Feature.Mountain) >= 2);
        Assert.Contains(tiles, t => t.Height == 6);
        Assert.Contains(tiles, t => t.Height == 5 && t.Feature == Feature.None); // spine high ground you can stand on

        // A Climb 1 figure can walk from zone 1 to zone 2 without setting foot on lava or water: the lava channel (rows
        // 6-8) has three crossings, the ground causeways at columns 2-3 and 16-17 and the saddle over the spine (columns
        // 6-13), and no one of them is the only way across.
        bool West(Hex h) => Within(h, 2, 3);
        bool Saddle(Hex h) => Within(h, 6, 13);
        bool East(Hex h) => Within(h, 16, 17);
        Assert.True(ZoneTwoReachable(b, _ => false), "zone 2 can't be reached from zone 1");
        Assert.True(ZoneTwoReachable(b, West), "zone 2 can't be reached with the west crossing blocked");
        Assert.True(ZoneTwoReachable(b, East), "zone 2 can't be reached with the east crossing blocked");
        // each causeway alone is enough, even with the saddle blocked too
        Assert.True(ZoneTwoReachable(b, h => West(h) || Saddle(h)), "the east crossing alone doesn't join zones 1 and 2");
        Assert.True(ZoneTwoReachable(b, h => East(h) || Saddle(h)), "the west crossing alone doesn't join zones 1 and 2");
        // and these are all the crossings: blocking the three cuts zone 2 off
        Assert.False(ZoneTwoReachable(b, h => West(h) || Saddle(h) || East(h)), "a crossing other than the three is open");
        // the causeway hexes are ground, between lava
        foreach (var (c, r) in new[] { (2, 6), (3, 6), (2, 7), (2, 8), (3, 8), (16, 6), (17, 6), (16, 7), (16, 8), (17, 8) })
            Assert.Equal(Terrain.Ground, b.Tiles[Hex.FromOffsetOddR(c, r)].Terrain);
    }

    /// <summary>Whether the hex is in rows 6-8 (the lava channel) and columns <paramref name="from"/>-<paramref name="to"/>.</summary>
    private static bool Within(Hex h, int from, int to)
    {
        var (col, row) = h.ToOffsetOddR();
        return row is >= 6 and <= 8 && col >= from && col <= to;
    }

    /// <summary>
    /// Whether a Climb 1 figure can walk from start zone 1 to start zone 2 without stepping on lava, water, a piece or a
    /// <paramref name="blocked"/> hex.
    /// </summary>
    private static bool ZoneTwoReachable(Board b, Func<Hex, bool> blocked)
    {
        bool Walkable(Hex h) => !blocked(h) && b.TryGetTile(h, out var t) && t.Feature == Feature.None
            && t.Terrain is not (Terrain.Lava or Terrain.Water);
        var seen = new HashSet<Hex>(b.StartZones[0]);
        var queue = new Queue<Hex>(seen);
        while (queue.Count > 0)
        {
            var h = queue.Dequeue();
            foreach (var d in Hex.Directions)
                if (Walkable(h + d) && b.Tiles[h + d].Height - b.Tiles[h].Height <= 1 && seen.Add(h + d)) queue.Enqueue(h + d);
        }
        return b.StartZones[1].Any(seen.Contains);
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
        Assert.Equal(new[] { "Start zone 2 includes water, lava or a tree, boulder or mountain peak." }, MapValidator.Problems(b));
    }

    [Fact]
    public void Validator_ZoneOnFeature_Problem()
    {
        var features = new[] { "..T.....", "........", "........", "........", "........", "........" };
        var b = BoardLoader.FromJson(Map(features: features));
        Assert.Equal(new[] { "Start zone 1 includes water, lava or a tree, boulder or mountain peak." }, MapValidator.Problems(b));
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
        Assert.Equal(new[] { "Start zone 1 includes water, lava or a tree, boulder or mountain peak." }, MapValidator.Problems(b));

        var walled = new[] { "BBBB....", "........", "........", "........", "BBBBBBBB", "........" };
        var b2 = BoardLoader.FromJson(Map(features: walled, zones: zones));
        Assert.Equal(new[]
        {
            "Start zone 1 includes water, lava or a tree, boulder or mountain peak.",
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

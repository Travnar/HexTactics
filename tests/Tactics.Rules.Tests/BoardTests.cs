namespace Tactics.Rules.Tests;

public class BoardTests
{
    private const string Small = """
    { "name": "Tiny",
      "heights": ["012", "3.4"],
      "terrain": ["GRW", "G.G"],
      "startZones": [ [[0,0]], [[2,1]] ] }
    """;

    [Fact]
    public void Load_ParsesHeightsAndTerrain()
    {
        var b = BoardLoader.FromJson(Small);
        Assert.Equal("Tiny", b.Name);
        Assert.True(b.TryGetTile(Hex.FromOffsetOddR(2, 1), out var t));
        Assert.Equal(4, t.Height);
        Assert.Equal(Terrain.Ground, t.Terrain);
        Assert.True(b.TryGetTile(Hex.FromOffsetOddR(2, 0), out var w));
        Assert.Equal(Terrain.Water, w.Terrain);
        Assert.Equal(2, w.Height);
        Assert.Equal(5, b.Tiles.Count);
    }

    [Fact]
    public void Load_DotIsHole()
    {
        var b = BoardLoader.FromJson(Small);
        Assert.False(b.TryGetTile(Hex.FromOffsetOddR(1, 1), out _));
    }

    [Fact]
    public void Load_StartZonesAreIndexed()
    {
        var b = BoardLoader.FromJson(Small);
        Assert.Equal(2, b.StartZones.Count);
        Assert.Equal(new[] { Hex.FromOffsetOddR(2, 1) }, b.StartZones[1]);
    }

    [Fact]
    public void Load_RejectsRaggedRows()
    {
        var json = Small.Replace("\"3.4\"", "\"3.\"");
        Assert.Throws<FormatException>(() => BoardLoader.FromJson(json));
    }

    [Fact]
    public void Load_RejectsStartZoneOnHole()
    {
        var json = Small.Replace("[[2,1]]", "[[1,1]]");
        Assert.Throws<FormatException>(() => BoardLoader.FromJson(json));
    }

    [Fact]
    public void Load_RejectsHeightOutOfRange()
    {
        var json = Small.Replace("\"012\"", "\"019\"");
        Assert.Throws<FormatException>(() => BoardLoader.FromJson(json));
    }

    [Fact]
    public void RidgeMap_IsValid()
    {
        var b = BoardLoader.FromJson(TestData.Read("maps", "ridge.json"));
        Assert.Equal(16 * 12, b.Tiles.Count);
        Assert.All(b.Tiles.Values, t => Assert.InRange(t.Height, 0, 4));
        Assert.Equal(4, b.StartZones.Count);
        var all = new HashSet<Hex>();
        foreach (var zone in b.StartZones)
        {
            Assert.True(zone.Count >= 6);
            foreach (var h in zone)
            {
                Assert.True(all.Add(h), $"zones overlap at {h}");
                Assert.NotEqual(Terrain.Water, b.Tiles[h].Terrain);
            }
        }
        Assert.Contains(b.Tiles.Values, t => t.Height == 4);
    }
}

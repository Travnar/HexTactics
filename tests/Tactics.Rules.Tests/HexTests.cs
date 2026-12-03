namespace Tactics.Rules.Tests;

public class HexTests
{
    [Fact]
    public void Distance_IsCubeDistance()
    {
        Assert.Equal(2, new Hex(0, 0).DistanceTo(new Hex(2, -1)));
        Assert.Equal(3, new Hex(0, 0).DistanceTo(new Hex(-3, 3)));
        Assert.Equal(0, new Hex(4, -2).DistanceTo(new Hex(4, -2)));
    }

    [Fact]
    public void Neighbors_AreSixAtDistanceOne()
    {
        var h = new Hex(2, 3);
        var n = h.Neighbors().ToList();
        Assert.Equal(6, n.Count);
        Assert.Equal(6, n.Distinct().Count());
        Assert.All(n, x => Assert.Equal(1, h.DistanceTo(x)));
        Assert.Equal(new Hex(1, 0), Hex.Directions[0]);
    }

    [Fact]
    public void Line_IsInclusiveAndContiguous()
    {
        var line = Hex.Line(new Hex(0, 0), new Hex(3, -1));
        Assert.Equal(4, line.Count);
        Assert.Equal(new Hex(0, 0), line[0]);
        Assert.Equal(new Hex(3, -1), line[^1]);
        for (int i = 1; i < line.Count; i++) Assert.Equal(1, line[i - 1].DistanceTo(line[i]));
    }

    [Fact]
    public void Line_IsDeterministic_OnTies()
    {
        var a = Hex.Line(new Hex(0, 0), new Hex(2, -1));
        var b = Hex.Line(new Hex(0, 0), new Hex(2, -1));
        Assert.Equal(a, b);
        Assert.Equal(new[] { new Hex(0, 0), new Hex(1, 0), new Hex(2, -1) }, a);
    }

    [Fact]
    public void Line_SameHex_IsSingle()
    {
        Assert.Equal(new[] { new Hex(1, 1) }, Hex.Line(new Hex(1, 1), new Hex(1, 1)));
    }

    [Fact]
    public void OddR_RoundTrips()
    {
        for (int col = 0; col < 16; col++)
        for (int row = 0; row < 12; row++)
        {
            var h = Hex.FromOffsetOddR(col, row);
            Assert.Equal((col, row), h.ToOffsetOddR());
        }
    }

    [Fact]
    public void OddR_OddRowsShiftRight()
    {
        // In odd-r, (0,1) is down-right of (0,0): axial (0,1).
        Assert.Equal(new Hex(0, 1), Hex.FromOffsetOddR(0, 1));
        Assert.Equal(new Hex(-1, 2), Hex.FromOffsetOddR(0, 2));
    }

    [Fact]
    public void GameInfo_HasWorkingTitle()
    {
        Assert.Equal("Champions of Shackle", GameInfo.Title);
    }
}

namespace Tactics.Rules.Tests;
using static TestGames;

/// <summary>
/// Facing geometry: a figure faces one of the six hex directions (an index into <see cref="Hex.Directions"/>) and sees
/// the half of the board in front of it, the 90° line included.
/// </summary>
public class FacingTests
{
    private static readonly Hex O = new(0, 0);
    private static Hex D(int i) => Hex.Directions[i];

    [Fact]
    public void InFront_TheFacedNeighborAndTheTwoBesideIt()
    {
        Assert.True(Facings.InFront(O, 0, D(0)));
        Assert.True(Facings.InFront(O, 0, D(1)));
        Assert.True(Facings.InFront(O, 0, D(5)));
        Assert.False(Facings.InFront(O, 0, D(2)));
        Assert.False(Facings.InFront(O, 0, D(3)));
        Assert.False(Facings.InFront(O, 0, D(4)));
    }

    [Fact]
    public void InFront_AHexExactlyOnTheDividingLine_CountsAsInFront()
    {
        Assert.True(Facings.InFront(O, 0, new Hex(1, -2)));
        Assert.True(Facings.InFront(O, 0, new Hex(-1, 2)));
        Assert.False(Facings.InFront(O, 0, new Hex(-1, -1)));
    }

    [Fact]
    public void InFront_HoldsForEveryFacing()
    {
        var eye = new Hex(3, -2);
        for (int f = 0; f < 6; f++)
        {
            Assert.True(Facings.InFront(eye, f, eye + D(f)));
            Assert.False(Facings.InFront(eye, f, eye + D(Facings.Opposite(f))));
            Assert.True(Facings.InFront(eye, f, eye + D(Facings.Clockwise(f))));
            Assert.True(Facings.InFront(eye, f, eye + D(Facings.CounterClockwise(f))));
        }
    }

    [Fact]
    public void Toward_PicksTheNearestDirection()
    {
        Assert.Equal(0, Facings.Toward(O, new Hex(5, -1)));
        Assert.Equal(5, Facings.Toward(O, new Hex(0, 4)));
        Assert.Equal(3, Facings.Toward(O, new Hex(-3, 0)));
        Assert.Equal(0, Facings.Toward(new Hex(2, 2), new Hex(2, 2)));
    }

    [Fact]
    public void DirectionOf_ReturnsTheNeighborIndex_OrNull()
    {
        for (int i = 0; i < 6; i++) Assert.Equal(i, Facings.DirectionOf(O, D(i)));
        Assert.Null(Facings.DirectionOf(O, new Hex(2, 0)));
        Assert.Null(Facings.DirectionOf(O, O));
    }

    [Fact]
    public void Figures_FaceEastUnlessToldOtherwise()
    {
        Assert.Equal(0, new Figure(1, "0:x", O, 0).Facing);
        Assert.Equal(new Hex(-1, 1), new Hex(0, 1) - new Hex(1, 0));
    }

    // ---------- seeing ----------

    private static GameState Board2(int facing1 = 0)
    {
        var s = TwoPlayer(1, Flat(14, 10)).Only(1, 6);
        return s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Hex = new Hex(5, 4), Facing = facing1 }) };
    }

    [Fact]
    public void Sees_AFigure_InFront_NotBehind()
    {
        var s = Board2().Place(6, new Hex(7, 4));
        Assert.True(Facings.Sees(s, s.Figures[1], s.Figures[6]));
        s = s.Place(6, new Hex(3, 4));
        Assert.False(Facings.Sees(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void Sees_ALargeTarget_IfEitherHexIsInFront()
    {
        // Figure 6 stretches across the dividing line: its head behind, its tail in front.
        var s = Board2();
        s = s with { Figures = s.Figures.SetItem(6, s.Figures[6] with { Hex = new Hex(5, 3), Tail = new Hex(6, 3), Facing = 3 }) };
        Assert.False(Facings.InFront(new Hex(5, 4), 0, new Hex(5, 3)));
        Assert.True(Facings.InFront(new Hex(5, 4), 0, new Hex(6, 3)));
        Assert.True(Facings.Sees(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void ALargeViewer_SeesFromItsHead_NotItsTail()
    {
        // Figure 1 is large, head at (5,4) facing east, tail at (4,4). An enemy beside the tail only, behind the head.
        var s = Board2();
        s = s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Tail = new Hex(4, 4) }) };
        s = s.Place(6, new Hex(3, 4));
        Assert.False(Facings.Sees(s, s.Figures[1], s.Figures[6]));
        Assert.False(Facings.SeesHex(s, s.Figures[1], new Hex(3, 5)));
    }

    [Fact]
    public void IsBehind_IsTheDefendersView()
    {
        // 1 faces east; 6 stands behind it (west) facing east too, so 6 sees 1 and 1 doesn't see 6.
        var s = Board2().Place(6, new Hex(4, 4));
        s = s with { Figures = s.Figures.SetItem(6, s.Figures[6] with { Facing = 0 }) };
        Assert.True(Facings.IsBehind(s, s.Figures[6], s.Figures[1]));
        Assert.False(Facings.IsBehind(s, s.Figures[1], s.Figures[6]));
    }
}

namespace Tactics.Rules.Tests;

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
}

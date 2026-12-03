namespace Tactics.Rules.Tests;

public class DiceTests
{
    [Fact]
    public void Rng_SameSeed_SameSequence()
    {
        Rng a = new(123), b = new(123);
        for (int i = 0; i < 100; i++)
        {
            (int x, a) = a.NextInt(1000);
            (int y, b) = b.NextInt(1000);
            Assert.Equal(x, y);
        }
    }

    [Fact]
    public void Rng_DifferentSeeds_Differ()
    {
        var (x, _) = new Rng(1).NextInt(1_000_000);
        var (y, _) = new Rng(2).NextInt(1_000_000);
        Assert.NotEqual(x, y);
    }

    [Fact]
    public void Rng_NextInt_InRange()
    {
        Rng r = new(7);
        var seen = new HashSet<int>();
        for (int i = 0; i < 10_000; i++)
        {
            (int v, r) = r.NextInt(6);
            Assert.InRange(v, 0, 5);
            seen.Add(v);
        }
        Assert.Equal(6, seen.Count);
    }

    [Fact]
    public void Roll_Distribution_IsRoughlyHalfBlades()
    {
        var (faces, _) = Dice.Roll(new Rng(42), 60_000);
        Assert.Equal(60_000, faces.Count);
        double blades = Dice.Blades(faces) / 60_000.0;
        double shields = Dice.Shields(faces) / 60_000.0;
        Assert.InRange(blades, 0.49, 0.51);
        Assert.InRange(shields, 0.49, 0.51);
    }

    [Fact]
    public void Faces_MatchSpec()
    {
        Assert.Equal(new[] { DieFace.Blade, DieFace.Blade, DieFace.Shield, DieFace.Shield, DieFace.Crest, DieFace.Blank }, Dice.Faces);
    }

    [Fact]
    public void Blades_CountsCrest() =>
        Assert.Equal(2, Dice.Blades(new[] { DieFace.Blade, DieFace.Crest, DieFace.Shield, DieFace.Blank }));

    [Fact]
    public void Shields_CountsCrest() =>
        Assert.Equal(2, Dice.Shields(new[] { DieFace.Blade, DieFace.Crest, DieFace.Shield, DieFace.Blank }));

    [Fact]
    public void RollD20_InRange_1To20()
    {
        Rng r = new(9);
        var seen = new HashSet<int>();
        for (int i = 0; i < 5000; i++)
        {
            (int v, r) = Dice.RollD20(r);
            Assert.InRange(v, 1, 20);
            seen.Add(v);
        }
        Assert.Equal(20, seen.Count);
    }

    [Fact]
    public void Roll_Zero_IsEmpty()
    {
        var rng = new Rng(5);
        var (faces, next) = Dice.Roll(rng, 0);
        Assert.Empty(faces);
        Assert.Equal(rng, next);
    }
}

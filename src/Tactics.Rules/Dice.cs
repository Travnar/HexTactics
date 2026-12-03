namespace Tactics.Rules;

public enum DieFace { Blade, Shield, Crest, Blank }

/// <summary>The Shackle die: a custom d6 used for both attack and defense.</summary>
public static class Dice
{
    public static IReadOnlyList<DieFace> Faces { get; } = new[]
    {
        DieFace.Blade, DieFace.Blade, DieFace.Shield, DieFace.Shield, DieFace.Crest, DieFace.Blank,
    };

    public static (IReadOnlyList<DieFace> Faces, Rng Next) Roll(Rng rng, int count)
    {
        var result = new DieFace[Math.Max(0, count)];
        for (int i = 0; i < result.Length; i++)
        {
            (int idx, rng) = rng.NextInt(Faces.Count);
            result[i] = Faces[idx];
        }
        return (result, rng);
    }

    public static (int Value, Rng Next) RollD20(Rng rng)
    {
        var (v, next) = rng.NextInt(Constants.InitiativeDieSides);
        return (v + 1, next);
    }

    public static int Blades(IEnumerable<DieFace> faces) => faces.Count(f => f is DieFace.Blade or DieFace.Crest);

    public static int Shields(IEnumerable<DieFace> faces) => faces.Count(f => f is DieFace.Shield or DieFace.Crest);
}

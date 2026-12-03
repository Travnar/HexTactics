namespace Tactics.Rules;

/// <summary>Immutable, serializable SplitMix64 random generator. Every draw returns the next generator.</summary>
public readonly record struct Rng(ulong State)
{
    private (ulong Value, Rng Next) NextULong()
    {
        ulong s = State + 0x9E3779B97F4A7C15UL;
        ulong z = s;
        z = (z ^ (z >> 30)) * 0xBF58476D1CE4E5B9UL;
        z = (z ^ (z >> 27)) * 0x94D049BB133111EBUL;
        return (z ^ (z >> 31), new Rng(s));
    }

    /// <summary>Uniform integer in [0, maxExclusive), using rejection to avoid modulo bias.</summary>
    public (int Value, Rng Next) NextInt(int maxExclusive)
    {
        if (maxExclusive <= 0) throw new ArgumentOutOfRangeException(nameof(maxExclusive));
        ulong bound = (ulong)maxExclusive;
        ulong limit = ulong.MaxValue - ulong.MaxValue % bound;
        var rng = this;
        while (true)
        {
            (ulong v, rng) = rng.NextULong();
            if (v < limit) return ((int)(v % bound), rng);
        }
    }
}

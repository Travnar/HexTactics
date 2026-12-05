using System.Collections.Concurrent;

namespace Tactics.Ai;

/// <summary>Exact combat odds for the Shackle die (each attack die hits on 3/6, each defense die blocks on 3/6).</summary>
public static class Odds
{
    private const double P = 0.5;
    private static readonly ConcurrentDictionary<(int, int), double[]> Cache = new();

    /// <summary>Probability of each wound count 0..attackDice.</summary>
    public static double[] WoundDistribution(int attackDice, int defenseDice) =>
        Cache.GetOrAdd((Math.Max(0, attackDice), Math.Max(0, defenseDice)), key =>
        {
            var (a, d) = key;
            var pa = Binomial(a);
            var pd = Binomial(d);
            var result = new double[a + 1];
            for (int x = 0; x <= a; x++)
                for (int y = 0; y <= d; y++)
                    result[Math.Max(0, x - y)] += pa[x] * pd[y];
            return result;
        });

    public static double ExpectedWounds(int attackDice, int defenseDice)
    {
        var dist = WoundDistribution(attackDice, defenseDice);
        double e = 0;
        for (int w = 1; w < dist.Length; w++) e += w * dist[w];
        return e;
    }

    /// <summary>Chance the defense rolls more blocks than the attack rolls hits (what provokes Spite).</summary>
    public static double MoreBlocksThanHits(int attackDice, int defenseDice)
    {
        var pa = Binomial(Math.Max(0, attackDice));
        var pd = Binomial(Math.Max(0, defenseDice));
        double p = 0;
        for (int x = 0; x < pa.Length; x++)
            for (int y = x + 1; y < pd.Length; y++)
                p += pa[x] * pd[y];
        return p;
    }

    /// <summary>Expected wounds capped at the target's remaining life, plus the chance of a kill.</summary>
    public static (double Expected, double Kill) Against(int attackDice, int defenseDice, int remainingLife)
    {
        var dist = WoundDistribution(attackDice, defenseDice);
        double e = 0, kill = 0;
        for (int w = 1; w < dist.Length; w++)
        {
            e += Math.Min(w, remainingLife) * dist[w];
            if (w >= remainingLife) kill += dist[w];
        }
        return (e, kill);
    }

    private static double[] Binomial(int n)
    {
        var r = new double[n + 1];
        for (int k = 0; k <= n; k++) r[k] = Choose(n, k) * Math.Pow(P, k) * Math.Pow(1 - P, n - k);
        return r;
    }

    private static double Choose(int n, int k)
    {
        double c = 1;
        for (int i = 1; i <= k; i++) c = c * (n - k + i) / i;
        return c;
    }
}

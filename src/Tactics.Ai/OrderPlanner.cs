using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>
/// Chooses which units get Order markers I, II and III, and where the Feint goes: on a unit with no real order when there
/// is one, so the face-down markers suggest a unit that won't act, picked at random.
/// </summary>
public static class OrderPlanner
{
    public const double ExposureWeight = 0.5;
    public const double RepeatRatio = 1.5;
    public const double Jitter = 0.1;

    public static (AssignOrders Orders, Rng Next) Plan(GameState view, PlayerId me, Rng rng)
    {
        var scored = new List<(string UnitId, double Score)>();
        foreach (var unit in view.Units.Values.Where(u => u.Owner == me).OrderBy(u => u.Id, StringComparer.Ordinal))
        {
            var figs = view.LivingFigures(unit).ToList();
            if (figs.Count == 0) continue;
            double offense = 0, exposure = 0;
            foreach (var f in figs)
            {
                offense += Offense(view, f, me);
                exposure += Evaluation.ThreatAt(view, f, me);
            }
            (int j, rng) = rng.NextInt(1000);
            scored.Add((unit.Id, offense + ExposureWeight * exposure + Jitter * j / 1000.0));
        }
        scored.Sort((a, b) => b.Score.CompareTo(a.Score));
        var ids = new List<string>();
        if (scored.Count == 1) ids.AddRange(Enumerable.Repeat(scored[0].UnitId, Constants.OrdersPerRound));
        else if (scored[0].Score >= RepeatRatio * scored[1].Score && scored[0].Score > Jitter)
            ids.AddRange(new[] { scored[0].UnitId, scored[0].UnitId, scored[1].UnitId });
        else
            for (int k = 0; k < Constants.OrdersPerRound; k++) ids.Add(scored[k < scored.Count ? k : 0].UnitId);
        ids = ids.Take(Constants.OrdersPerRound).ToList();
        var idle = scored.Select(x => x.UnitId).Where(id => !ids.Contains(id)).OrderBy(id => id, StringComparer.Ordinal).ToList();
        var pool = idle.Count > 0 ? idle : ids.Distinct().OrderBy(id => id, StringComparer.Ordinal).ToList();
        (int pick, rng) = rng.NextInt(pool.Count);
        return (new AssignOrders(me, ids, pool[pick]), rng);
    }

    /// <summary>
    /// The best attack the figure could make this activation: from where it stands (turning in place if that helps), or
    /// from anywhere it can move, landing facing the way the opponent would.
    /// </summary>
    internal static double Offense(GameState view, Figure f, PlayerId me)
    {
        double best = Evaluation.BestAttackFrom(view, f, me);
        if (FacingPlanner.FacingFor(view, f, f.Hex, me) is { } turn && turn != f.Facing)
        {
            var turned = FacingPlanner.WithFacing(view, f, f.Hex, turn);
            best = Math.Max(best, Evaluation.BestAttackFrom(turned, turned.Figures[f.Id], me));
        }
        // Lava is ignored here: this only ranks units for Order markers; ActivationPlanner prices lava when it picks a move.
        foreach (var (dest, path) in Movement.Reachable(view, f.Id, Abilities.HasLeap(view.CardOf(f))))
        {
            if (FacingPlanner.FacingFor(view, f, dest, me, path) is not { } fc) continue;
            var moved = FacingPlanner.WithFacing(view, f, dest, fc);
            best = Math.Max(best, Evaluation.BestAttackFrom(moved, moved.Figures[f.Id], me));
        }
        return best;
    }
}

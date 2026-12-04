using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>Chooses which units get Order markers I, II and III.</summary>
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
                double best = Evaluation.BestAttackFrom(view, f, me);
                // Lava is ignored here: this only ranks units for Order markers; ActivationPlanner prices lava when it picks a move.
                foreach (var dest in Movement.Reachable(view, f.Id, Abilities.HasLeap(view.CardOf(f))).Keys)
                    best = Math.Max(best, Evaluation.BestAttackFrom(Evaluation.WithFigureAt(view, f.Id, dest), view.Figures[f.Id] with { Hex = dest }, me));
                offense += best;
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
        return (new AssignOrders(me, ids.Take(Constants.OrdersPerRound).ToList()), rng);
    }
}

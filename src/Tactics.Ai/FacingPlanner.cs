using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>
/// Which way the opponent faces when a figure lands (or turns in place): one pass over the facings the rules allow
/// there, no lookahead.
/// </summary>
internal static class FacingPlanner
{
    /// <summary>
    /// The facing for <paramref name="f"/> standing on <paramref name="destination"/>, among
    /// <see cref="Movement.LandingFacings"/>: first those that see <paramref name="attackTarget"/> (if any do), then those
    /// that don't swing a large figure's tail onto lava, then the one that leaves the least threat behind it (each enemy that could reach a hex beside it next turn, weighted by its
    /// attack dice). Ties go to the facing the move would take anyway: its last step when <paramref name="path"/> is
    /// given, else the figure's current facing; then the lowest index. Null when no facing fits there.
    /// </summary>
    public static int? Best(GameState s, Figure f, Hex destination, Figure? attackTarget, PlayerId me, IReadOnlyList<Hex>? path = null)
    {
        var facings = Movement.LandingFacings(s, f, destination);
        if (facings.Count == 0) return null;
        var placed = facings.Select(fc => (Facing: fc, Figure: Placed(f, destination, fc))).ToList();
        if (attackTarget is not null && placed.Any(p => Facings.Sees(s, p.Figure, attackTarget)))
            placed = placed.Where(p => Facings.Sees(s, p.Figure, attackTarget)).ToList();
        var threats = Evaluation.Enemies(s, me)
            .Where(e => e.Id != f.Id && e.DistanceTo(destination) <= s.CardOf(e).Move + 1)
            .ToList();
        int preferred = path is { Count: > 0 } ? Movement.DefaultFacing(s, f, path) : f.Facing;
        return placed
            .OrderBy(p => p.Figure.Tail is { } tail && Movement.Burns(s, f, tail) ? 1 : 0)
            .ThenBy(p => threats.Where(e => !Facings.Sees(s, p.Figure, e)).Sum(e => s.CardOf(e).Attack))
            .ThenBy(p => p.Facing == preferred ? 0 : 1)
            .ThenBy(p => p.Facing)
            .First().Facing;
    }

    /// <summary>
    /// The enemy the figure would most like to attack after landing on <paramref name="destination"/>, facing whichever
    /// way lets it: the best <see cref="Evaluation.AttackScore"/>, ties to the lower id. Null when none is in reach.
    /// </summary>
    public static Figure? PlannedTarget(GameState s, Figure f, Hex destination, PlayerId me)
    {
        Figure? best = null;
        double bestScore = 0;
        foreach (int fc in Movement.LandingFacings(s, f, destination))
        {
            var moved = Evaluation.WithFigureAt(s, f.Id, destination, f.IsLarge ? Movement.TailFor(destination, fc) : null, fc);
            var mf = moved.Figures[f.Id];
            foreach (var e in Evaluation.Enemies(moved, me).OrderBy(e => e.Id))
            {
                if (!Combat.CanAttack(moved, mf, e)) continue;
                double score = Evaluation.AttackScore(moved, mf, e);
                if (score > bestScore || best is null) (best, bestScore) = (e, score);
            }
        }
        return best;
    }

    /// <summary>The facing the opponent would land with at <paramref name="destination"/>: toward what it means to attack there, else away from the least threat.</summary>
    public static int? FacingFor(GameState s, Figure f, Hex destination, PlayerId me, IReadOnlyList<Hex>? path = null) =>
        Best(s, f, destination, PlannedTarget(s, f, destination, me), me, path);

    /// <summary>The state with the figure standing on <paramref name="at"/> facing <paramref name="facing"/>, a large figure's tail behind it.</summary>
    public static GameState WithFacing(GameState s, Figure f, Hex at, int facing) =>
        Evaluation.WithFigureAt(s, f.Id, at, f.IsLarge ? Movement.TailFor(at, facing) : null, facing);

    private static Figure Placed(Figure f, Hex at, int facing) =>
        f with { Hex = at, Facing = facing, Tail = f.IsLarge ? Movement.TailFor(at, facing) : null };
}

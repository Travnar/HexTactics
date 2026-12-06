using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>Picks the next command during an activation: improve positions first, then attack, then end.</summary>
public static class ActivationPlanner
{
    public const double ThreatWeight = 0.6;
    public const double HeightWeight = 0.2;
    public const double ApproachWeight = 0.15;
    /// <summary>Standing on a shrine: its die or move point helps every figure on the team, so it's worth about a die.</summary>
    public const double ShrineWeight = 1.0;
    /// <summary>What a bellwarden values per friendly figure within reach of its Gaol Bell.</summary>
    public const double BellWeight = 0.25;
    /// <summary>
    /// Ending on an unopened coffer: half the faces are shrine stones worth <see cref="ShrineWeight"/>, two in six a salve,
    /// one in six a snare. A figure the snare would destroy leaves it alone.
    /// </summary>
    public const double CofferWeight = 0.5;
    /// <summary>A mender beside a wounded friend: the wound it heals at the end of the turn, if it doesn't attack.</summary>
    public const double MendWeight = 1.0;
    public const double DisengageCost = 0.5;
    /// <summary>A figure brought back by Raise: about what killing one is worth, plus the wound or so it will deal later.</summary>
    public const double RaiseWeight = 2.0;
    public const double MinImprovement = 0.05;

    public static Command Next(GameState view, PlayerId me)
    {
        var act = view.Current!;
        var unit = view.Units[act.UnitId];
        var figures = view.LivingFigures(unit).OrderBy(f => f.Id).ToList();

        // 1. Movement, only before any attack this activation.
        if (act.Attacked.Count == 0)
        {
            MoveFigure? bestMove = null;
            double bestGain = MinImprovement;
            foreach (var f in figures.Where(f => !act.Moved.Contains(f.Id)))
            {
                double stay = PositionValue(view, f, me);
                bool leap = Abilities.HasLeap(view.CardOf(f));
                var plain = Movement.Reachable(view, f.Id, false);
                var options = plain.Select(kv => (Dest: kv.Key, Path: kv.Value, Leap: false)).ToList();
                if (leap)
                    options.AddRange(Movement.Reachable(view, f.Id, true).Where(kv => !plain.ContainsKey(kv.Key)).Select(kv => (Dest: kv.Key, Path: kv.Value, Leap: true)));
                foreach (var (dest, path, useLeap) in options.OrderBy(o => o.Dest.Q).ThenBy(o => o.Dest.R))
                {
                    // It lands facing what it means to attack, else away from the least threat.
                    if (FacingPlanner.FacingFor(view, f, dest, me, path) is not { } fc) continue;
                    var moved = FacingPlanner.WithFacing(view, f, dest, fc);
                    double value = PositionValue(moved, moved.Figures[f.Id], me) - DisengageCost * RiskDice(view, f, path, fc)
                        - Evaluation.TerrainLoss(view, f, dest, f.IsLarge ? Movement.TailFor(dest, fc) : null);
                    double gain = value - stay;
                    if (gain > bestGain)
                    {
                        bestGain = gain;
                        bestMove = new MoveFigure(me, f.Id, dest, useLeap, Facing: fc);
                    }
                }
            }
            if (bestMove is not null) return WithLoad(view, bestMove, me);

            // 1b. A figure that isn't moving may turn in place: to attack something better, or to face a threat.
            foreach (var f in figures.Where(f => !act.Moved.Contains(f.Id)))
                if (TurnFor(view, f, me) is { } turn) return turn;
        }

        // 2. Best attack available now.
        AttackFigure? bestAttack = null;
        double bestScore = 0;
        foreach (var f in figures)
            foreach (var t in Evaluation.Enemies(view, me).OrderBy(t => t.Id))
            {
                if (!Abilities.MayAttack(view, f, t) || !Combat.CanAttack(view, f, t)) continue;
                double score = Evaluation.AttackScore(view, f, t) - (act.Attacked.Contains(f.Id) ? 0 : MendValue(view, f));
                if (score > bestScore)
                {
                    bestScore = score;
                    bestAttack = new AttackFigure(me, f.Id, t.Id);
                }
            }
        // 2b. A special attack, if one beats the best attack (it uses up all the figure's attacks).
        UseSpecialAttack? bestSpecial = null;
        foreach (var f in figures.Where(f => SpecialAttacks.MayUse(view, f)))
            foreach (var ability in SpecialAttacks.Of(view.CardOf(f)))
                foreach (var target in SpecialAttacks.Targets(view, f, ability))
                {
                    double score = (SpecialAttacks.IsPower(ability) ? PowerScore(view, f, ability, target, me) : Evaluation.SpecialScore(view, f, ability, target, me))
                                   - MendValue(view, f);
                    if (score > bestScore)
                    {
                        bestScore = score;
                        bestSpecial = new UseSpecialAttack(me, f.Id, ability.Id, target);
                    }
                }
        if (bestSpecial is not null) return bestSpecial;
        if (bestAttack is not null) return bestAttack;

        // 3. Nothing worth doing.
        return new EndActivation(me);
    }

    /// <summary>
    /// Whether a figure that isn't moving should turn in place, and which way (see <see cref="FacingPlanner.Best"/>): when
    /// turning lets it attack something worth more than its best attack now, after what a large figure's pivot costs
    /// (disengage strikes it draws, lava under the swung tail); or when an enemy that could reach it next turn stands
    /// behind it and some facing leaves less threat behind at no such cost. Null to stay as it is.
    /// </summary>
    internal static TurnFigure? TurnFor(GameState s, Figure f, PlayerId me)
    {
        Figure? current = null;
        double now = 0;
        foreach (var e in Evaluation.Enemies(s, me).OrderBy(e => e.Id))
            if (Abilities.MayAttack(s, f, e) && Combat.CanAttack(s, f, e) && Evaluation.AttackScore(s, f, e) is var sc && sc > now)
                (current, now) = (e, sc);

        if (FacingPlanner.PlannedTarget(s, f, f.Hex, me) is { } wanted && wanted.Id != current?.Id
            && FacingPlanner.Best(s, f, f.Hex, wanted, me) is { } toward && toward != f.Facing)
        {
            var turned = Evaluation.WithFigureAt(s, f.Id, f.Hex, f.IsLarge ? Movement.TailFor(f.Hex, toward) : null, toward);
            var tf = turned.Figures[f.Id];
            if (Combat.CanAttack(turned, tf, wanted) && Abilities.MayAttack(turned, tf, wanted)
                && Evaluation.AttackScore(turned, tf, wanted) - PivotCost(s, f, toward) > now)
                return new TurnFigure(me, f.Id, toward);
        }

        bool threatBehind = Evaluation.Enemies(s, me).Any(e => e.DistanceTo(f) <= s.CardOf(e).Move + 1 && !Facings.Sees(s, f, e));
        if (threatBehind && FacingPlanner.Best(s, f, f.Hex, current, me) is { } safer && safer != f.Facing && PivotCost(s, f, safer) == 0)
            return new TurnFigure(me, f.Id, safer);
        return null;
    }

    /// <summary>
    /// What turning a large figure in place to <paramref name="facing"/> risks: <see cref="DisengageCost"/> per strike the
    /// pivot draws, plus any lava under the swung tail. 0 for a figure on one hex.
    /// </summary>
    private static double PivotCost(GameState s, Figure f, int facing)
    {
        if (f.Tail is not { } old) return 0;
        var swung = Movement.TailFor(f.Hex, facing);
        int strikes = Abilities.IgnoresDisengage(s.CardOf(f)) ? 0 : Disengage.Strikers(s, f, [f.Hex, old], [f.Hex, swung]).Count;
        return DisengageCost * strikes + (Movement.Burns(s, f, swung) ? Evaluation.TerrainLoss(s, f, f.Hex, swung) : 0);
    }

    /// <summary>
    /// What a board-changing power is worth: for Blink and Exchange, how much better the figures it moves stand afterwards
    /// (less any lava wound); for Raise, <see cref="RaiseWeight"/> plus how well the raised figure would stand.
    /// </summary>
    private static double PowerScore(GameState s, Figure f, CardAbility ability, Hex target, PlayerId me)
    {
        switch (ability.Id)
        {
            case Abilities.Blink:
            {
                var moved = Evaluation.WithFigureAt(s, f.Id, target);
                return PositionValue(moved, moved.Figures[f.Id], me) - PositionValue(s, f, me) - Evaluation.TerrainLoss(s, f, target);
            }
            case Abilities.Exchange:
            {
                var other = s.FigureAt(target)!;
                var swapped = Evaluation.WithFigureAt(Evaluation.WithFigureAt(s, f.Id, target), other.Id, f.Hex);
                return PositionValue(swapped, swapped.Figures[f.Id], me) + PositionValue(swapped, swapped.Figures[other.Id], me)
                       - PositionValue(s, f, me) - PositionValue(s, other, me)
                       - Evaluation.TerrainLoss(s, f, target) - Evaluation.TerrainLoss(s, other, f.Hex);
            }
            case Abilities.Raise when SpecialAttacks.RaiseFrom(s, f) is { } unitId:
            {
                int id = s.Units[unitId].FigureIds.First(i => !s.Figures.ContainsKey(i));
                var raised = s with { Figures = s.Figures.Add(id, new Figure(id, unitId, target, 0)) };
                return RaiseWeight + 0.1 * PositionValue(raised, raised.Figures[id], me);
            }
            default:
                return 0;
        }
    }

    /// <summary>
    /// A carrier's move with its load: every figure it may carry that can be set down nearer an enemy than it stands now,
    /// each on the free hex beside the destination that is nearest an enemy (ties to the lower (Q, R)).
    /// </summary>
    private static MoveFigure WithLoad(GameState s, MoveFigure move, PlayerId me)
    {
        var carrier = s.Figures[move.FigureId];
        if (s.CardOf(carrier).Get(Abilities.Carry) is not { } carry) return move;
        var load = new List<CarriedFigure>();
        foreach (var f in Carrying.Eligible(s, carrier))
        {
            if (load.Count >= Carrying.MaxFigures(carry)) break;
            var lifted = load.Select(c => c.FigureId).Append(f.Id).ToHashSet();
            var taken = load.Select(c => c.SetDown).ToHashSet();
            int now = Evaluation.DistanceToNearestEnemy(s, f.Hex, me);
            var best = Carrying.SetDownHexes(s, carrier, move.Destination, f, lifted, taken)
                .Where(h => Evaluation.DistanceToNearestEnemy(s, h, me) < now)
                .OrderBy(h => Evaluation.DistanceToNearestEnemy(s, h, me)).ThenBy(h => h.Q).ThenBy(h => h.R)
                .Select(h => (Hex?)h).FirstOrDefault();
            if (best is { } hex) load.Add(new CarriedFigure(f.Id, hex));
        }
        return load.Count == 0 ? move : move with { Carried = load };
    }

    private static double PositionValue(GameState s, Figure f, PlayerId me) =>
        Evaluation.BestAttackFrom(s, f, me)
        - ThreatWeight * Evaluation.ThreatAt(s, f, me)
        + HeightWeight * s.HeightOf(f)
        - ApproachWeight * Evaluation.DistanceToNearestEnemy(s, f.Hex, me)
        + ShrineWeight * f.Footprint.Count(h => s.Board.TryGetTile(h, out var t) && t.Shrine != Shrine.None)
        + (f.Footprint.Any(s.Coffers.ContainsKey) && s.CardOf(f).Life - f.Wounds > Constants.CofferSnare ? CofferWeight : 0)
        + (s.CardOf(f).Has(Abilities.GaolBell) ? BellWeight * BellReach(s, f) : 0)
        + MendValue(s, f);

    /// <summary>What a figure with Mend would heal where it stands: <see cref="MendWeight"/> if a friend beside it is wounded.</summary>
    private static double MendValue(GameState s, Figure f) =>
        s.CardOf(f).Has(Abilities.Mend)
        && s.Figures.Values.Any(o => o.Id != f.Id && o.Wounds > 0 && o.DistanceTo(f) == 1 && !s.AreEnemies(s.OwnerOf(o), s.OwnerOf(f)))
            ? MendWeight : 0;

    /// <summary>Friendly figures, other than the bellwarden, within reach of its bell.</summary>
    private static int BellReach(GameState s, Figure bell) =>
        s.Figures.Values.Count(o => o.Id != bell.Id && !s.AreEnemies(s.OwnerOf(o), s.OwnerOf(bell)) && o.DistanceTo(bell) <= Constants.AuraRange
                                    && Abilities.Affects(s.CardOf(bell).Get(Abilities.GaolBell)!.Settings, s.CardOf(o)));

    /// <summary>
    /// Dice the move risks along its path: one per disengage strike (a large figure's landing pivot to
    /// <paramref name="facing"/> included), plus fall dice for hard landings.
    /// </summary>
    private static int RiskDice(GameState s, Figure f, IReadOnlyList<Hex> path, int facing)
    {
        bool strikes = !Abilities.IgnoresDisengage(s.CardOf(f));
        if (Abilities.Flies(s.CardOf(f))) // flyers never fall, and only take-off strikes count
            return strikes && path.Count > 0 ? Disengage.TakeOffStrikers(s, f, path[^1], Movement.LandedTail(s, f, path, facing)).Count : 0;
        int n = 0;
        var at = f.Hex;
        Hex? tail = f.Tail;
        foreach (var step in path)
        {
            if (strikes)
                n += Disengage.Strikers(s, f, tail is { } t ? [at, t] : [at], tail is null ? [step] : [step, at]).Count;
            n += Movement.FallDice(s.HeightAt(at), s.HeightAt(step));
            if (tail is not null) tail = at;
            at = step;
        }
        if (strikes && tail is { } walked && Movement.TailFor(at, facing) is var endTail && endTail != walked)
            n += Disengage.Strikers(s, f, [at, walked], [at, endTail]).Count;
        return n;
    }
}

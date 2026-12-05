using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>Shared scoring helpers. Everything uses expectations, never the (scrubbed) RNG.</summary>
internal static class Evaluation
{
    public const double KillBonus = 1.0;

    public static int RemainingLife(GameState s, Figure f) => s.CardOf(f).Life - f.Wounds;

    /// <summary>Value of attacking now: expected wounds (capped) plus a bonus for the kill chance.</summary>
    public static double AttackScore(GameState s, Figure attacker, Figure target)
    {
        int atk = Combat.AttackDice(s, attacker, target), def = Combat.DefenseDice(s, attacker, target);
        var (e, kill) = Odds.Against(atk, def, RemainingLife(s, target));
        double score = e + KillBonus * kill;
        if (s.CardOf(target).AbilityId == Abilities.Spite && attacker.Hex.DistanceTo(target.Hex) == 1)
        {
            // Spite: the attacker may be wounded back, and destroyed if that's its last life
            double p = Odds.MoreBlocksThanHits(atk, def);
            score -= p * (Math.Min(Constants.SpiteWounds, RemainingLife(s, attacker)) + (Constants.SpiteWounds >= RemainingLife(s, attacker) ? KillBonus : 0));
        }
        return score;
    }

    /// <summary>
    /// What ending a move on <paramref name="dest"/> costs the figure through the ground itself: on lava, one certain
    /// wound (capped at its remaining life), plus <see cref="KillBonus"/> when that wound destroys it, the same
    /// weighting <see cref="AttackScore"/> gives a kill. Works for any path, with or without Leap.
    /// </summary>
    public static double TerrainLoss(GameState s, Figure f, Hex dest)
    {
        if (!Movement.Burns(s, f, dest)) return 0;
        int life = RemainingLife(s, f);
        return Math.Min(Constants.LavaWounds, life) + (Constants.LavaWounds >= life ? KillBonus : 0);
    }

    public static IEnumerable<Figure> Enemies(GameState s, PlayerId me) =>
        s.Figures.Values.Where(f => s.AreEnemies(s.OwnerOf(f), me));

    public static double BestAttackFrom(GameState s, Figure f, PlayerId me)
    {
        double best = 0;
        foreach (var e in Enemies(s, me))
            if (Combat.CanAttack(s, f, e)) best = Math.Max(best, AttackScore(s, f, e));
        return best;
    }

    /// <summary>Rough danger at the figure's hex: expected wounds from each enemy that could plausibly reach it next turn.</summary>
    public static double ThreatAt(GameState s, Figure f, PlayerId me)
    {
        double threat = 0;
        var card = s.CardOf(f);
        int life = RemainingLife(s, f);
        foreach (var e in Enemies(s, me))
        {
            var ec = s.CardOf(e);
            if (e.Hex.DistanceTo(f.Hex) > ec.Move + ec.Range) continue;
            int atk = ec.Attack + (s.HeightAt(e.Hex) > s.HeightAt(f.Hex) ? Constants.HeightBonusDice : 0);
            bool heightDie = s.HeightAt(f.Hex) > s.HeightAt(e.Hex) && !Abilities.IgnoresHeightDefense(ec);
            int def = Math.Max(0, card.Defense + (heightDie ? Constants.HeightBonusDice : 0)
                + Combat.FootingDefense(s, f.Hex) + (Abilities.BellFor(s, f) is not null ? Constants.AuraBonus : 0));
            threat += Odds.Against(atk, def, life).Expected;
        }
        return threat;
    }

    public static int DistanceToNearestEnemy(GameState s, Hex h, PlayerId me)
    {
        int best = int.MaxValue;
        foreach (var e in Enemies(s, me)) best = Math.Min(best, e.Hex.DistanceTo(h));
        return best == int.MaxValue ? 0 : best;
    }

    public static GameState WithFigureAt(GameState s, int figureId, Hex h) =>
        s with { Figures = s.Figures.SetItem(figureId, s.Figures[figureId] with { Hex = h }) };
}

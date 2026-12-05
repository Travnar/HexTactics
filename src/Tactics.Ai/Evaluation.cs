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
        double score = (e + KillBonus * kill) * WardLeft(s, target);
        if (s.CardOf(target).Has(Abilities.Spite) && attacker.DistanceTo(target) == 1)
        {
            // Spite: the attacker may be wounded back, and destroyed if that's its last life
            double p = Odds.MoreBlocksThanHits(atk, def);
            score -= p * (Math.Min(Constants.SpiteWounds, RemainingLife(s, attacker)) + (Constants.SpiteWounds >= RemainingLife(s, attacker) ? KillBonus : 0));
        }
        return score;
    }

    /// <summary>The share of wounds that get through the target's Omen Ward: 1 without one.</summary>
    public static double WardLeft(GameState s, Figure target) =>
        s.CardOf(target).Get(Abilities.OmenWard) is { } ward ? 1 - SpecialAttacks.OmenChance(ward.Settings.Int("needed", Constants.OmenDieSides)) : 1;

    /// <summary>
    /// Value of a special attack aimed at <paramref name="target"/>: for each figure hit, its expected wounds plus the kill
    /// bonus, added for enemies and taken away for friends (an area attack hits both). An omen strike is its chance times
    /// the wounds (capped at the target's life) plus the kill bonus when those wounds destroy it.
    /// </summary>
    public static double SpecialScore(GameState s, Figure attacker, CardAbility ability, Hex target, PlayerId me)
    {
        double score = 0;
        if (ability.Id == Abilities.OmenStrike)
        {
            if (s.FigureAt(target) is not { } victim) return 0;
            int wounds = ability.Settings.Int("wounds", 0), life = RemainingLife(s, victim);
            double p = SpecialAttacks.OmenChance(ability.Settings.Int("needed", Constants.OmenDieSides));
            return p * (Math.Min(wounds, life) + (wounds >= life ? KillBonus : 0)) * WardLeft(s, victim);
        }
        int dice = ability.Settings.Int("dice", 0);
        foreach (var v in SpecialAttacks.Victims(s, attacker, ability, target))
        {
            var (e, kill) = Odds.Against(dice, Combat.DefenseDice(s, attacker, v), RemainingLife(s, v));
            double value = (e + KillBonus * kill) * WardLeft(s, v);
            score += s.AreEnemies(s.OwnerOf(v), me) ? value : -value;
        }
        return score;
    }

    /// <summary>
    /// What ending a move on <paramref name="dest"/> costs the figure through the ground itself: on lava, one certain
    /// wound (capped at its remaining life), plus <see cref="KillBonus"/> when that wound destroys it, the same
    /// weighting <see cref="AttackScore"/> gives a kill. Works for any path, with or without Leap. A large figure burns
    /// once whether its head, its <paramref name="tail"/> or both stand on lava.
    /// </summary>
    public static double TerrainLoss(GameState s, Figure f, Hex dest, Hex? tail = null)
    {
        if (!Movement.Burns(s, f, dest) && !(tail is { } t && Movement.Burns(s, f, t))) return 0;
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
        foreach (var ability in SpecialAttacks.Of(s.CardOf(f)))
        {
            int reach = ability.Settings.Int("radius", 0);
            var enemies = Enemies(s, me).ToList();
            foreach (var target in SpecialAttacks.Targets(s, f, ability))
                if (enemies.Any(e => e.DistanceTo(target) <= reach + ability.Settings.Int("length", 0)))
                    best = Math.Max(best, SpecialScore(s, f, ability, target, me));
        }
        return best;
    }

    /// <summary>
    /// Rough danger at the figure's hex: expected wounds from each enemy that could plausibly reach it next turn, with the
    /// from-behind die for an enemy the figure doesn't see.
    /// </summary>
    public static double ThreatAt(GameState s, Figure f, PlayerId me)
    {
        double threat = 0;
        var card = s.CardOf(f);
        int life = RemainingLife(s, f);
        foreach (var e in Enemies(s, me))
        {
            var ec = s.CardOf(e);
            if (e.DistanceTo(f) > ec.Move + ec.Range) continue;
            int atk = ec.Attack + (s.HeightOf(e) > s.HeightOf(f) ? Constants.HeightBonusDice : 0)
                + (Facings.IsBehind(s, e, f) ? Constants.BehindBonusDice : 0);
            bool heightDie = s.HeightOf(f) > s.HeightOf(e) && !Abilities.IgnoresHeightDefense(ec);
            int def = Math.Max(0, card.Defense + (heightDie ? Constants.HeightBonusDice : 0)
                + Combat.FootingDefense(s, f.Hex) + (Abilities.BellFor(s, f) is not null ? Constants.AuraBonus : 0));
            threat += Odds.Against(atk, def, life).Expected;
        }
        return threat;
    }

    public static int DistanceToNearestEnemy(GameState s, Hex h, PlayerId me)
    {
        int best = int.MaxValue;
        foreach (var e in Enemies(s, me)) best = Math.Min(best, e.DistanceTo(h));
        return best == int.MaxValue ? 0 : best;
    }

    /// <summary>
    /// The state with the figure's head moved to <paramref name="h"/>; a large figure's tail to <paramref name="tail"/>;
    /// facing <paramref name="facing"/> when given.
    /// </summary>
    public static GameState WithFigureAt(GameState s, int figureId, Hex h, Hex? tail = null, int? facing = null)
    {
        var f = s.Figures[figureId];
        return s with { Figures = s.Figures.SetItem(figureId, f with { Hex = h, Tail = f.IsLarge ? tail ?? f.Tail : null, Facing = facing ?? f.Facing }) };
    }
}

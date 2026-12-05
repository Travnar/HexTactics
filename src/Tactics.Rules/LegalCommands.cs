namespace Tactics.Rules;

public static class LegalCommands
{
    /// <summary>
    /// Every legal command for the active player during a turn: each move for each unmoved figure (a Leap variant only
    /// where the destination needs it) and each way it could turn in place instead, each attack, each special attack at each of its targets, and EndActivation. Empty outside the Turns phase.
    /// </summary>
    public static IReadOnlyList<Command> ForTurn(GameState s)
    {
        var result = new List<Command>();
        if (s.Phase != Phase.Turns || s.Current is not { } act) return result;
        var p = s.ActivePlayer;
        var figures = s.LivingFigures(s.Units[act.UnitId]).OrderBy(f => f.Id).ToList();
        if (act.Attacked.Count == 0)
        {
            foreach (var f in figures.Where(f => !act.Moved.Contains(f.Id)))
            {
                var plain = Movement.Reachable(s, f.Id, false);
                foreach (var dest in plain.Keys.OrderBy(h => h.Q).ThenBy(h => h.R))
                    result.Add(new MoveFigure(p, f.Id, dest));
                if (Abilities.HasLeap(s.CardOf(f)))
                    foreach (var dest in Movement.Reachable(s, f.Id, true).Keys.Where(h => !plain.ContainsKey(h)).OrderBy(h => h.Q).ThenBy(h => h.R))
                        result.Add(new MoveFigure(p, f.Id, dest, UseLeap: true));
                foreach (int facing in Movement.LandingFacings(s, f, f.Hex).Where(fc => fc != f.Facing))
                    result.Add(new TurnFigure(p, f.Id, facing));
            }
        }
        foreach (var f in figures)
            foreach (var t in s.Figures.Values.OrderBy(t => t.Id))
                if (Abilities.MayAttack(s, f, t) && Combat.CanAttack(s, f, t))
                    result.Add(new AttackFigure(p, f.Id, t.Id));
        foreach (var f in figures.Where(f => SpecialAttacks.MayUse(s, f)))
            foreach (var a in SpecialAttacks.Of(s.CardOf(f)))
                foreach (var target in SpecialAttacks.Targets(s, f, a))
                    result.Add(new UseSpecialAttack(p, f.Id, a.Id, target));
        result.Add(new EndActivation(p));
        return result;
    }
}

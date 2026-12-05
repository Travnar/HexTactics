namespace Tactics.Rules;

/// <summary>
/// Special attacks: abilities a figure uses in place of all its attacks for the activation. <see cref="Abilities.AreaAttack"/>
/// rolls once against every figure in a line or burst; <see cref="Abilities.OmenStrike"/> rolls the omen die against one enemy.
/// Also the <see cref="Abilities.OmenWard"/> reaction, which can turn aside any attack's wounds.
/// </summary>
public static class SpecialAttacks
{
    public static bool IsSpecial(CardAbility a) => a.Id is Abilities.AreaAttack or Abilities.OmenStrike;

    /// <summary>The figure's special attack abilities, in card order.</summary>
    public static IEnumerable<CardAbility> Of(UnitCard card) => card.Abilities.Where(IsSpecial);

    /// <summary>Whether the figure may use a special attack now: it's in the active unit and hasn't attacked this activation.</summary>
    public static bool MayUse(GameState s, Figure f) =>
        s.Phase == Phase.Turns && s.Current is { } act && act.UnitId == f.UnitId && !act.Attacked.Contains(f.Id);

    /// <summary>
    /// The hexes the ability can be aimed at from where the figure stands. A line: each neighbor its line would reach. A burst:
    /// each hex within range that the figure can see. An omen strike: each enemy's hex within range that it can see.
    /// </summary>
    public static IReadOnlyList<Hex> Targets(GameState s, Figure f, CardAbility a)
    {
        var settings = a.Settings;
        IEnumerable<Hex> hexes = a.Id switch
        {
            Abilities.AreaAttack when settings.Text("shape", "") == "line" =>
                f.Hex.Neighbors().Where(n => Area(s, f, a, n).Count > 0),
            Abilities.AreaAttack =>
                s.Board.Tiles.Keys.Where(h => h != f.Hex && h.DistanceTo(f.Hex) <= settings.Int("range", 0) && LineOfSight.Has(s, f.Hex, h)),
            Abilities.OmenStrike =>
                s.Figures.Values.Where(e => s.AreEnemies(s.OwnerOf(e), s.OwnerOf(f)) && e.Hex.DistanceTo(f.Hex) <= settings.Int("range", 0)
                                            && LineOfSight.Has(s, f.Hex, e.Hex)).Select(e => e.Hex),
            _ => Enumerable.Empty<Hex>(),
        };
        return hexes.OrderBy(h => h.Q).ThenBy(h => h.R).ToList();
    }

    /// <summary>
    /// The hexes an area attack aimed at <paramref name="target"/> hits. A line runs from the neighbor <paramref name="target"/>
    /// outward for up to its length, stopping before a hex that is off the board, holds a terrain piece, or stands more than 1
    /// level above the attacker. A burst is the target hex and every hex within its radius. An omen strike hits only the target.
    /// </summary>
    public static IReadOnlyList<Hex> Area(GameState s, Figure f, CardAbility a, Hex target)
    {
        var settings = a.Settings;
        if (a.Id == Abilities.OmenStrike) return new[] { target };
        if (settings.Text("shape", "") == "burst")
        {
            int radius = settings.Int("radius", 0);
            return s.Board.Tiles.Keys.Where(h => h.DistanceTo(target) <= radius).OrderBy(h => h.Q).ThenBy(h => h.R).ToList();
        }
        var line = new List<Hex>();
        if (target.DistanceTo(f.Hex) != 1) return line;
        var step = new Hex(target.Q - f.Hex.Q, target.R - f.Hex.R);
        int top = s.HeightAt(f.Hex) + 1;
        var h = target;
        for (int i = 0; i < settings.Int("length", 0); i++)
        {
            if (!s.Board.TryGetTile(h, out var tile) || tile.Feature != Feature.None || tile.Height > top) break;
            line.Add(h);
            h += step;
        }
        return line;
    }

    /// <summary>The figures an area attack aimed at <paramref name="target"/> would hit: everyone in its area but the attacker, by id.</summary>
    public static IReadOnlyList<Figure> Victims(GameState s, Figure f, CardAbility a, Hex target)
    {
        var area = Area(s, f, a, target).ToHashSet();
        return s.Figures.Values.Where(v => v.Id != f.Id && area.Contains(v.Hex)).OrderBy(v => v.Id).ToList();
    }

    internal static (GameState, string?) Do(GameState s, UseSpecialAttack c, List<GameEvent> events)
    {
        if (GameRules.CheckOwnFigure(s, c.Player, c.FigureId, out var f) is { } err) return (s, err);
        if (!MayUse(s, f)) return (s, "That figure has already attacked.");
        if (Of(s.CardOf(f)).FirstOrDefault(a => a.Id == c.AbilityId) is not { } ability) return (s, "That figure has no such special attack.");
        if (!Targets(s, f, ability).Contains(c.Target)) return (s, "That special attack can't be aimed there.");

        var act = s.Current!;
        s = s with { Current = act with { Attacked = act.Attacked.Add(f.Id), Specials = act.Specials.Add(f.Id) } };
        return ability.Id == Abilities.OmenStrike ? (Omen(s, f, ability, c.Target, events), null) : (AreaAttack(s, f, ability, c.Target, events), null);
    }

    private static GameState AreaAttack(GameState s, Figure f, CardAbility a, Hex target, List<GameEvent> events)
    {
        var victims = Victims(s, f, a, target);
        var (atk, rng) = Dice.Roll(s.Rng, a.Settings.Int("dice", 0));
        var hits = new List<SpecialHit>();
        foreach (var v in victims)
        {
            var (def, next) = Dice.Roll(rng, Combat.DefenseDice(s, f, v));
            rng = next;
            hits.Add(new SpecialHit(v.Id, def, Combat.Wounds(Dice.Blades(atk), Dice.Shields(def))));
        }
        s = s with { Rng = rng };
        events.Add(new SpecialAttackResolved(f.Id, a.Id, a.Name, target, Area(s, f, a, target), atk, hits));
        foreach (var hit in hits)
        {
            if (s.Phase == Phase.GameOver) break;
            if (!s.Figures.TryGetValue(hit.TargetId, out var v)) continue;
            var (warded, wounds) = Ward(s, v, hit.Wounds, events);
            s = GameRules.ApplyWounds(warded, v.Id, wounds, events);
        }
        return s;
    }

    private static GameState Omen(GameState s, Figure f, CardAbility a, Hex target, List<GameEvent> events)
    {
        var victim = s.FigureAt(target)!;
        int needed = a.Settings.Int("needed", Constants.OmenDieSides);
        var (roll, rng) = Dice.RollD20(s.Rng);
        s = s with { Rng = rng };
        bool success = roll >= needed;
        events.Add(new OmenRolled(f.Id, a.Id, a.Name, roll, needed, success));
        if (!success) return s;
        var (warded, wounds) = Ward(s, victim, a.Settings.Int("wounds", 0), events);
        return GameRules.ApplyWounds(warded, victim.Id, wounds, events);
    }

    /// <summary>
    /// Omen Ward: when <paramref name="wounds"/> (more than 0) would land on a figure with the ward, it rolls the omen die; on the
    /// needed roll the wounds become 0. Returns the state (with the RNG advanced) and the wounds that still land.
    /// </summary>
    internal static (GameState, int) Ward(GameState s, Figure target, int wounds, List<GameEvent> events)
    {
        if (wounds <= 0 || s.CardOf(target).Get(Abilities.OmenWard) is not { } ward) return (s, wounds);
        int needed = ward.Settings.Int("needed", Constants.OmenDieSides);
        var (roll, rng) = Dice.RollD20(s.Rng);
        bool success = roll >= needed;
        events.Add(new OmenRolled(target.Id, ward.Id, ward.Name, roll, needed, success));
        return (s with { Rng = rng }, success ? 0 : wounds);
    }

    /// <summary>The chance the omen die reaches <paramref name="needed"/>.</summary>
    public static double OmenChance(int needed) =>
        Math.Clamp((Constants.OmenDieSides - needed + 1) / (double)Constants.OmenDieSides, 0, 1);
}

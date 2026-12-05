namespace Tactics.Rules;

public static class Combat
{
    public static bool CanAttack(GameState s, Figure attacker, Figure target)
    {
        if (attacker.Id == target.Id) return false;
        if (!s.AreEnemies(s.OwnerOf(attacker), s.OwnerOf(target))) return false;
        if (!Facings.Sees(s, attacker, target)) return false;
        var card = s.CardOf(attacker);
        // A large figure attacks from, and is attacked at, either of its hexes.
        if (card.Range <= 1)
            return attacker.Footprint.Any(a => target.Footprint.Any(t =>
                a.DistanceTo(t) == 1 && Math.Abs(s.HeightAt(a) - s.HeightAt(t)) <= 1 + card.Climb));
        return attacker.DistanceTo(target) <= card.Range && LineOfSight.Between(s, attacker, target);
    }

    /// <summary>
    /// Where each attack die comes from: base, then higher ground, then from behind (the target doesn't see the attacker),
    /// then the attacker's ability bonus, then held Ember shrines.
    /// </summary>
    public static IReadOnlyList<DiceModifier> AttackModifiers(GameState s, Figure attacker, Figure target)
    {
        var card = s.CardOf(attacker);
        var mods = new List<DiceModifier> { new(ModifierKind.Base, card.Attack) };
        if (s.HeightOf(attacker) > s.HeightOf(target)) mods.Add(new(ModifierKind.HigherGround, Constants.HeightBonusDice));
        if (Facings.IsBehind(s, attacker, target)) mods.Add(new(ModifierKind.Behind, Constants.BehindBonusDice));
        foreach (var (name, dice) in Abilities.AttackBonuses(s, attacker, target)) mods.Add(new(ModifierKind.Ability, dice, name));
        int ember = Shrines.Bonus(s, s.OwnerOf(attacker), Shrine.Ember);
        if (ember > 0) mods.Add(new(ModifierKind.Shrine, ember, Shrine: Shrine.Ember));
        return mods;
    }

    /// <summary>
    /// Where each defense die comes from: base, then higher ground (not against Undermine), then the defender's ability bonus, then ice
    /// underfoot (negative). <see cref="DefenseDice"/> is their sum, never below 0.
    /// </summary>
    public static IReadOnlyList<DiceModifier> DefenseModifiers(GameState s, Figure attacker, Figure defender)
    {
        var card = s.CardOf(defender);
        var mods = new List<DiceModifier> { new(ModifierKind.Base, card.Defense) };
        if (s.HeightOf(defender) > s.HeightOf(attacker) && !Abilities.IgnoresHeightDefense(s.CardOf(attacker)))
            mods.Add(new(ModifierKind.HigherGround, Constants.HeightBonusDice));
        foreach (var (name, dice) in Abilities.DefenseBonuses(s, attacker, defender)) mods.Add(new(ModifierKind.Ability, dice, name));
        if (Abilities.BellFor(s, defender) is { } bell) mods.Add(new(ModifierKind.Ability, Constants.AuraBonus, s.CardOf(bell).Get(Abilities.GaolBell)!.Name));
        int iron = Shrines.Bonus(s, s.OwnerOf(defender), Shrine.Iron);
        if (iron > 0) mods.Add(new(ModifierKind.Shrine, iron, Shrine: Shrine.Iron));
        int footing = FootingDefense(s, defender.Hex);
        if (footing != 0) mods.Add(new(ModifierKind.Terrain, footing));
        return mods;
    }

    /// <summary>Defense dice a figure standing on <paramref name="h"/> gains or loses from the ground: -1 on ice, else 0.</summary>
    public static int FootingDefense(GameState s, Hex h) =>
        s.Board.TryGetTile(h, out var t) && t.Terrain == Terrain.Ice ? -Constants.IceDefensePenalty : 0;

    public static int AttackDice(GameState s, Figure attacker, Figure target) =>
        AttackModifiers(s, attacker, target).Sum(m => m.Dice);

    public static int DefenseDice(GameState s, Figure attacker, Figure defender) =>
        Math.Max(0, DefenseModifiers(s, attacker, defender).Sum(m => m.Dice));

    public static int Wounds(int blades, int shields) => Math.Max(0, blades - shields);
}

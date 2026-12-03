namespace Tactics.Rules;

public static class Combat
{
    public static bool CanAttack(GameState s, Figure attacker, Figure target)
    {
        if (attacker.Id == target.Id) return false;
        if (!s.AreEnemies(s.OwnerOf(attacker), s.OwnerOf(target))) return false;
        var card = s.CardOf(attacker);
        int distance = attacker.Hex.DistanceTo(target.Hex);
        if (card.Range <= 1)
            return distance == 1 && Math.Abs(s.HeightAt(attacker.Hex) - s.HeightAt(target.Hex)) <= 1 + card.Climb;
        return distance <= card.Range && LineOfSight.Has(s, attacker.Hex, target.Hex);
    }

    public static int AttackDice(GameState s, Figure attacker, Figure target)
    {
        int dice = s.CardOf(attacker).Attack;
        if (s.HeightAt(attacker.Hex) > s.HeightAt(target.Hex)) dice += Constants.HeightBonusDice;
        return dice + Abilities.AttackBonus(s, attacker, target);
    }

    public static int DefenseDice(GameState s, Figure attacker, Figure defender)
    {
        int dice = s.CardOf(defender).Defense;
        if (s.HeightAt(defender.Hex) > s.HeightAt(attacker.Hex)) dice += Constants.HeightBonusDice;
        return dice + Abilities.DefenseBonus(s, attacker, defender);
    }

    public static int Wounds(int blades, int shields) => Math.Max(0, blades - shields);
}

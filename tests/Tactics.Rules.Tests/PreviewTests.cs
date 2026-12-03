namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class PreviewTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static GameState Game(Func<int, int, int>? heights = null, ulong seed = 1) => TwoPlayer(seed, Flat(14, 10, heightAt: heights));

    private static GameState ActiveTurn(GameState s, PlayerId p, string unit0, string unit1)
    {
        AllOrders(ref s, Three(unit0), Three(unit1));
        EndUntilActive(ref s, p);
        return s;
    }

    [Fact]
    public void AttackModifiers_FlatGround_BaseOnly()
    {
        var s = Game().Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
        Assert.Equal(new[] { new DiceModifier(ModifierKind.Base, 3) }, Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]));
        Assert.Equal(new[] { new DiceModifier(ModifierKind.Base, 2) }, Combat.DefenseModifiers(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void AttackModifiers_HigherGround_Listed()
    {
        var s = Game((c, r) => c == 4 && r == 5 ? 1 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
        Assert.Equal(
            new[] { new DiceModifier(ModifierKind.Base, 3), new DiceModifier(ModifierKind.HigherGround, 1) },
            Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void DefenseModifiers_HoldFast_NamedAfterCard()
    {
        var s = Game((c, r) => c == 5 && r == 5 ? 2 : (c == 6 && r == 5 ? 1 : 0)).Only(1, 6, 7).Place(1, 5, 5).Place(6, 6, 5).Place(7, 13, 0);
        Assert.Equal(
            new[]
            {
                new DiceModifier(ModifierKind.Base, 4),
                new DiceModifier(ModifierKind.HigherGround, 1),
                new DiceModifier(ModifierKind.Ability, 1, "Hold Fast"),
            },
            Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]));
    }

    [Fact]
    public void AttackModifiers_Volley_AfterSquadmateAttacked()
    {
        var s = ActiveTurn(Game(), P(1), "warden_halveth", "ashmark_skirmishers").Only(1, 8, 9).Place(1, 5, 5).Place(8, 8, 5).Place(9, 8, 6);
        Do(ref s, new AttackFigure(P(1), 8, 1));
        if (!s.Figures.ContainsKey(1)) return; // killed outright: nothing to check
        Assert.Equal(new DiceModifier(ModifierKind.Ability, 1, "Volley"), Combat.AttackModifiers(s, s.Figures[9], s.Figures[1])[^1]);
    }

    [Fact]
    public void Dice_AreSumsOfModifiers()
    {
        for (ulong seed = 1; seed <= 5; seed++)
        {
            var s = TwoPlayer(seed);
            foreach (var a in s.Figures.Values)
            foreach (var d in s.Figures.Values)
            {
                if (!s.AreEnemies(s.OwnerOf(a), s.OwnerOf(d))) continue;
                Assert.Equal(Combat.AttackDice(s, a, d), Combat.AttackModifiers(s, a, d).Sum(m => m.Dice));
                Assert.Equal(Combat.DefenseDice(s, a, d), Combat.DefenseModifiers(s, a, d).Sum(m => m.Dice));
            }
        }
    }
}

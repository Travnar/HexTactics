namespace Tactics.Rules.Tests;
using static TestGames;

public class UndermineTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Column 5 stands one level up.
    private static GameState Game(string unit = "warden_halveth")
    {
        var s = TwoPlayer(1, Flat(14, 10, heightAt: (c, _) => c == 5 ? 1 : 0));
        return s with { Cards = s.Cards.SetItem(unit, s.Cards[unit] with { AbilityId = Abilities.Undermine, AbilityName = "Undermine" }) };
    }

    [Fact]
    public void RealCard_RampartHammers_Undermine()
    {
        var card = Cards["rampart_hammers"];
        Assert.Equal(Abilities.Undermine, card.AbilityId);
        Assert.Equal(UnitKind.Squad, card.Kind);
        Assert.Equal("Ironbound", card.Faction);
    }

    [Fact]
    public void DefenderUpHigh_GetsNoHeightDie_AgainstAnUnderminer()
    {
        var s = Game().Place(1, 4, 5).Place(6, 5, 5);
        var mods = Combat.DefenseModifiers(s, s.Figures[1], s.Figures[6]);
        Assert.DoesNotContain(mods, m => m.Kind == ModifierKind.HigherGround);
        Assert.Equal(s.CardOf(s.Figures[6]).Defense, Combat.DefenseDice(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void OtherAttackers_StillFaceTheHeightDie()
    {
        var s = Game().Place(3, 4, 5).Place(6, 5, 5);
        Assert.Contains(Combat.DefenseModifiers(s, s.Figures[3], s.Figures[6]), m => m.Kind == ModifierKind.HigherGround);
    }

    [Fact]
    public void TheUnderminersOwnHeight_StillHelpsItsAttack_AndItsDefense()
    {
        var s = Game().Place(1, 5, 5).Place(6, 6, 5);
        Assert.Contains(Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]), m => m.Kind == ModifierKind.HigherGround);
        Assert.Contains(Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]), m => m.Kind == ModifierKind.HigherGround);
    }

    [Fact]
    public void OtherDefenseDice_StillCount()
    {
        // Kesh up high on ice-free ground, beside a bellwarden teammate: the bell die stays, only the height die goes.
        var s = Game();
        s = s with { Cards = s.Cards.SetItem("vell_thornwise", s.Cards["vell_thornwise"] with { AbilityId = Abilities.GaolBell, AbilityName = "Gaol Bell" }) };
        s = s.Place(1, 4, 5).Place(6, 5, 5).Place(7, 5, 4);
        var mods = Combat.DefenseModifiers(s, s.Figures[1], s.Figures[6]);
        Assert.DoesNotContain(mods, m => m.Kind == ModifierKind.HigherGround);
        Assert.Contains(mods, m => m.Kind == ModifierKind.Ability && m.Dice == Constants.AuraBonus);
    }
}

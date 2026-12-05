namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class AuraTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra is given the Gaol Bell for these tests.
    private static GameState WithBell(GameState s) =>
        s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"] with { AbilityId = Abilities.GaolBell, AbilityName = "Gaol Bell" }) };

    private static GameState Game() => WithBell(TwoPlayer(1, Flat(14, 10)));

    private static DiceModifier? Bell(GameState s, int attacker, int defender) =>
        Combat.DefenseModifiers(s, s.Figures[attacker], s.Figures[defender]).SingleOrDefault(m => m.Kind == ModifierKind.Ability && m.AbilityName == "Gaol Bell");

    [Fact]
    public void RealCard_BellwardenMaud_RingsTheBell()
    {
        var card = Cards["bellwarden_maud"];
        Assert.Equal(Abilities.GaolBell, card.AbilityId);
        Assert.Equal("Ironbound", card.Faction);
    }

    [Theory]
    [InlineData(1, true)]
    [InlineData(2, true)]
    [InlineData(3, false)]
    public void FriendWithinTwo_RollsAnExtraDefenseDie(int distance, bool helped)
    {
        var s = Game().Only(1, 2, 6).Place(2, 3, 5).Place(1, 3 + distance, 5).Place(6, 4 + distance, 5);
        var bell = Bell(s, 6, 1);
        Assert.Equal(helped, bell is not null);
        if (helped) Assert.Equal(Constants.AuraBonus, bell!.Dice);
    }

    [Fact]
    public void TheBellwarden_DoesNotHelpHerself()
    {
        var s = Game().Only(2, 6).Place(2, 3, 5).Place(6, 4, 5);
        Assert.Null(Bell(s, 6, 2));
    }

    [Fact]
    public void Enemies_GetNothing()
    {
        var s = Game().Only(2, 6, 7).Place(2, 3, 5).Place(6, 4, 5).Place(7, 5, 5);
        Assert.Null(Bell(s, 7, 6));
    }

    [Fact]
    public void Attack_IsUnchanged()
    {
        var s = Game().Only(1, 2, 6).Place(2, 3, 5).Place(1, 4, 5).Place(6, 5, 5);
        Assert.DoesNotContain(Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]), m => m.AbilityName == "Gaol Bell");
    }

    [Fact]
    public void DefenseDice_CountTheBell()
    {
        var s = Game().Only(1, 2, 6).Place(2, 3, 5).Place(1, 4, 5).Place(6, 5, 5);
        int without = Combat.DefenseDice(s with { Figures = s.Figures.Remove(2) }, s.Figures[6], s.Figures[1]);
        Assert.Equal(without + Constants.AuraBonus, Combat.DefenseDice(s, s.Figures[6], s.Figures[1]));
    }

    [Fact]
    public void Teammate_IsHelped_InATeamGame()
    {
        // seats 0 and 2 share a team; seat 2's figure stands beside the bellwarden
        var slots = new[]
        {
            new PlayerSlot(P(0), new TeamId(0), "ironbound", 0),
            new PlayerSlot(P(1), new TeamId(1), "unfettered", 1),
            new PlayerSlot(P(2), new TeamId(0), "unfettered", 2),
        };
        var s = WithBell(GameSetup.Create(Flat(14, 10, zones: 3), Cards, Armies, slots, 1));
        var ally = s.LivingFigures(P(2)).First();
        var foe = s.LivingFigures(P(1)).First();
        s = s.Place(2, 3, 5).Place(ally.Id, 4, 5).Place(foe.Id, 5, 5);
        Assert.NotNull(Bell(s, foe.Id, ally.Id));
    }

    [Fact]
    public void TwoBells_DoNotStack()
    {
        // Halveth also rings a bell; Sentinel 3 stands within two of both
        var s = Game();
        s = s with { Cards = s.Cards.SetItem("warden_halveth", s.Cards["warden_halveth"] with { AbilityId = Abilities.GaolBell, AbilityName = "Gaol Bell" }) };
        s = s.Only(1, 2, 3, 6).Place(2, 3, 5).Place(1, 5, 5).Place(3, 4, 5).Place(6, 4, 6);
        Assert.Equal(Constants.AuraBonus, Combat.DefenseModifiers(s, s.Figures[6], s.Figures[3]).Where(m => m.AbilityName == "Gaol Bell").Sum(m => m.Dice));
    }

    [Fact]
    public void ADeadBellwarden_RingsNoMore()
    {
        var s = Game().Only(1, 2, 6).Place(2, 3, 5).Place(1, 4, 5).Place(6, 5, 5);
        s = s with { Figures = s.Figures.Remove(2) };
        Assert.Null(Bell(s, 6, 1));
    }
}

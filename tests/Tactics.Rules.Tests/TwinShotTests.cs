namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class TwinShotTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra is given Twin Quarrels for these tests.
    private static GameState Ready(string ability = Abilities.TwinShot, bool withSkirmisher = false)
    {
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("chainspeaker_orra"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"] with { AbilityId = ability }) };
        // Kesh and Vell both in range, with plenty of life so the first shot can't end the game
        s = withSkirmisher ? s.Only(2, 6, 7, 8).Place(8, 4, 2) : s.Only(2, 6, 7);
        return s.Place(2, 2, 5).Place(6, 5, 5).Place(7, 5, 3);
    }

    [Fact]
    public void RealCard_Wrenna_TwinQuarrels()
    {
        var card = Cards["wrenna_twin_quarrels"];
        Assert.Equal(Abilities.TwinShot, card.AbilityId);
        Assert.Equal(UnitKind.Hero, card.Kind);
        Assert.Equal(2, Abilities.AttacksPerActivation(card));
    }

    [Fact]
    public void AttacksPerActivation_TwoWithTwinQuarrels()
    {
        var orra = Cards["chainspeaker_orra"];
        Assert.Equal(1, Abilities.AttacksPerActivation(orra));
        Assert.Equal(2, Abilities.AttacksPerActivation(orra with { AbilityId = Abilities.TwinShot }));
    }

    [Fact]
    public void AttacksTwice_AtTwoDifferentTargets()
    {
        var s = Ready();
        Do(ref s, new AttackFigure(P(0), 2, 6));
        Assert.Contains(new AttackFigure(P(0), 2, 7), LegalCommands.ForTurn(s));
        Assert.DoesNotContain(new AttackFigure(P(0), 2, 6), LegalCommands.ForTurn(s));
        var events = Do(ref s, new AttackFigure(P(0), 2, 7));
        Assert.Single(events.OfType<AttackResolved>());
        Assert.DoesNotContain(LegalCommands.ForTurn(s), c => c is AttackFigure);
    }

    [Fact]
    public void SameTargetTwice_IsRejected()
    {
        var s = Ready();
        Do(ref s, new AttackFigure(P(0), 2, 6));
        Reject(s, new AttackFigure(P(0), 2, 6));
    }

    [Fact]
    public void AThirdAttack_IsRejected()
    {
        var s = Ready(withSkirmisher: true);
        Do(ref s, new AttackFigure(P(0), 2, 6));
        Do(ref s, new AttackFigure(P(0), 2, 7));
        Reject(s, new AttackFigure(P(0), 2, 8));
    }

    [Fact]
    public void WithoutTheAbility_OneAttackOnly()
    {
        var s = Ready(Abilities.DragDown);
        Do(ref s, new AttackFigure(P(0), 2, 6));
        Reject(s, new AttackFigure(P(0), 2, 7));
    }

    [Fact]
    public void AfterTheFirstShot_TheUnitCanNoLongerMove()
    {
        var s = Ready();
        Do(ref s, new AttackFigure(P(0), 2, 6));
        Assert.DoesNotContain(LegalCommands.ForTurn(s), c => c is MoveFigure);
    }
}

namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class MendTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra is given Mend for these tests.
    private static GameState Ready(ulong seed = 1)
    {
        var s = TwoPlayer(seed, Flat(14, 10));
        AllOrders(ref s, Three("chainspeaker_orra"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"].WithAbility(Abilities.Mend)) };
    }

    private static GameState Hurt(GameState s, int figureId, int wounds) =>
        s with { Figures = s.Figures.SetItem(figureId, s.Figures[figureId] with { Wounds = wounds }) };

    [Fact]
    public void RealCard_SisterCorve_Mends()
    {
        var card = Cards["sister_corve"];
        Assert.True(card.Has(Abilities.Mend));
        Assert.Equal(UnitKind.Hero, card.Kind);
        Assert.Equal("Ironbound", card.Faction);
    }

    [Fact]
    public void EndingTheTurnWithoutAttacking_HealsTheMostWoundedFriendBeside()
    {
        var s = Hurt(Hurt(Ready().Place(2, 4, 5).Place(1, 5, 5).Place(3, 3, 5), 1, 2), 3, 1);
        int life = s.CardOf(s.Figures[1]).Life;
        var events = Do(ref s, new EndActivation(P(0)));
        Assert.Contains(new FigureMended(2, 1, 1, life - 1), events);
        Assert.Equal(1, s.Figures[1].Wounds);
        Assert.Equal(1, s.Figures[3].Wounds); // one friend only
        Assert.True(events.IndexOf(events.OfType<FigureMended>().Single()) < events.FindIndex(e => e is TurnStarted or RoundEnded));
    }

    [Fact]
    public void Moving_StillMends()
    {
        var s = Hurt(Ready().Place(2, 3, 5).Place(1, 5, 5), 1, 1);
        Do(ref s, new MoveFigure(P(0), 2, Hex.FromOffsetOddR(4, 5)));
        Do(ref s, new EndActivation(P(0)));
        Assert.Equal(0, s.Figures[1].Wounds);
    }

    [Fact]
    public void AfterAttacking_NoMend()
    {
        var s = Hurt(Ready().Place(2, 4, 5).Place(1, 5, 5), 1, 1).Place(6, 4, 1).FaceToward(2, Hex.FromOffsetOddR(4, 1));
        Do(ref s, new AttackFigure(P(0), 2, 6));
        if (s.Phase == Phase.GameOver) return;
        var events = Do(ref s, new EndActivation(P(0)));
        Assert.Empty(events.OfType<FigureMended>());
        Assert.Equal(1, s.Figures[1].Wounds);
    }

    [Fact]
    public void NeverHealsAnEnemy_ItselfOrAFriendFarAway()
    {
        var s = Hurt(Hurt(Hurt(Ready().Place(2, 4, 5), 2, 1).Place(6, 5, 5), 6, 2).Place(1, 7, 5), 1, 2);
        var events = Do(ref s, new EndActivation(P(0)));
        Assert.Empty(events.OfType<FigureMended>());
        Assert.Equal((1, 2, 2), (s.Figures[2].Wounds, s.Figures[6].Wounds, s.Figures[1].Wounds));
    }

    [Fact]
    public void Ties_GoToTheLowestFigureNumber()
    {
        var s = Hurt(Hurt(Ready().Place(2, 4, 5).Place(4, 5, 5).Place(3, 3, 5), 3, 1), 4, 1);
        var events = Do(ref s, new EndActivation(P(0)));
        Assert.Equal(3, events.OfType<FigureMended>().Single().FigureId);
    }

    [Fact]
    public void NoWoundedFriend_NoEvent()
    {
        var s = Ready().Place(2, 4, 5).Place(1, 5, 5);
        Assert.Empty(Do(ref s, new EndActivation(P(0))).OfType<FigureMended>());
    }

    [Fact]
    public void HealsATeammatesFigure()
    {
        // Seats 0 and 2 share a team in a three-player game; seat 2's figure stands beside Orra.
        var slots = new[]
        {
            new PlayerSlot(P(0), new TeamId(0), "ironbound", 0),
            new PlayerSlot(P(1), new TeamId(1), "unfettered", 1),
            new PlayerSlot(P(2), new TeamId(0), "unfettered", 2),
        };
        var s = GameSetup.Create(Flat(14, 10, zones: 3), Cards, Armies, slots, 1);
        AllOrders(ref s, Three("chainspeaker_orra"), Three("kesh_brokenchain"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"].WithAbility(Abilities.Mend)) };
        var ally = s.LivingFigures(P(2)).First();
        s = Hurt(s.Place(2, 4, 5).Place(ally.Id, 5, 5), ally.Id, 1);
        var events = Do(ref s, new EndActivation(P(0)));
        Assert.Contains(events, e => e is FigureMended m && m.FigureId == ally.Id);
    }
}

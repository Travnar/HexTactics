namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class SpiteTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Kesh is given Spite for these tests.
    private static GameState Ready(ulong seed, string unit0 = "warden_halveth")
    {
        var s = TwoPlayer(seed, Flat(14, 10));
        AllOrders(ref s, Three(unit0), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s with { Cards = s.Cards.SetItem("kesh_brokenchain", s.Cards["kesh_brokenchain"] with { AbilityId = Abilities.Spite }) };
    }

    [Fact]
    public void RealCard_BrannocTheUnbowed_HasSpite()
    {
        var card = Cards["brannoc_unbowed"];
        Assert.Equal(Abilities.Spite, card.AbilityId);
        Assert.Equal("Unfettered", card.Faction);
    }

    [Fact]
    public void Melee_MoreBlocksThanHits_WoundsTheAttacker()
    {
        int struck = 0, spared = 0;
        for (ulong seed = 1; seed <= 60; seed++)
        {
            var s = Ready(seed).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
            var events = Do(ref s, new AttackFigure(P(0), 1, 6));
            var attack = events.OfType<AttackResolved>().Single();
            var spite = events.OfType<SpiteStruck>().SingleOrDefault();
            if (Dice.Shields(attack.DefenseFaces) > Dice.Blades(attack.AttackFaces))
            {
                Assert.Equal(new SpiteStruck(6, 1, Constants.SpiteWounds), spite);
                Assert.Equal(Constants.SpiteWounds, s.Figures[1].Wounds);
                struck++;
            }
            else
            {
                Assert.Null(spite);
                Assert.Equal(0, s.Figures[1].Wounds);
                spared++;
            }
        }
        Assert.True(struck > 0 && spared > 0, $"struck {struck}, spared {spared}");
    }

    [Fact]
    public void Ranged_NeverProvokesSpite()
    {
        for (ulong seed = 1; seed <= 30; seed++)
        {
            var s = Ready(seed, "chainspeaker_orra").Only(2, 6).Place(2, 2, 5).Place(6, 5, 5);
            var events = Do(ref s, new AttackFigure(P(0), 2, 6));
            Assert.Empty(events.OfType<SpiteStruck>());
        }
    }

    [Fact]
    public void Spite_CanDestroyTheAttacker_AndEndTheGame()
    {
        for (ulong seed = 1; seed <= 60; seed++)
        {
            var s = Ready(seed).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
            s = s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Wounds = s.CardOf(s.Figures[1]).Life - 1 }) };
            var events = Do(ref s, new AttackFigure(P(0), 1, 6));
            if (!events.OfType<SpiteStruck>().Any()) continue;
            Assert.Contains(new FigureDestroyed(1), events);
            Assert.Equal(Phase.GameOver, s.Phase);
            return;
        }
        Assert.Fail("no seed in 1..60 gave Kesh more blocks than hits");
    }

    [Fact]
    public void WithoutSpite_NothingHappens()
    {
        for (ulong seed = 1; seed <= 30; seed++)
        {
            var s = TwoPlayer(seed, Flat(14, 10));
            AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
            EndUntilActive(ref s, P(0));
            s = s.Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
            Assert.Empty(Do(ref s, new AttackFigure(P(0), 1, 6)).OfType<SpiteStruck>());
        }
    }
}

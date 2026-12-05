namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class EmberwalkTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers.
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static Board LavaAt(int col, int row) => Flat(14, 10, terrainAt: (c, r) => (c, r) == (col, row) ? Terrain.Lava : Terrain.Ground);

    private static GameState WithAbility(GameState s, string cardId, string ability) =>
        s with { Cards = s.Cards.SetItem(cardId, s.Cards[cardId] with { AbilityId = ability }) };

    private static GameState Ready(Board board, string unit0, ulong seed = 1)
    {
        var s = TwoPlayer(seed, board);
        AllOrders(ref s, Three(unit0), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s;
    }

    [Fact]
    public void RealCard_CinderbornRaiders_Emberwalk()
    {
        var card = Cards["cinderborn_raiders"];
        Assert.Equal(Abilities.Emberwalk, card.AbilityId);
        Assert.Equal(UnitKind.Squad, card.Kind);
        Assert.Equal("Unfettered", card.Faction);
    }

    [Fact]
    public void EndingAMoveOnLava_DoesNotBurn()
    {
        var s = WithAbility(Ready(LavaAt(4, 5), "warden_halveth"), "warden_halveth", Abilities.Emberwalk)
            .Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(4, 5), false));
        Assert.Empty(events.OfType<TerrainWounded>());
        Assert.Equal(0, s.Figures[1].Wounds);
    }

    [Fact]
    public void Preview_DoesNotWarnOfLava()
    {
        var s = WithAbility(Ready(LavaAt(4, 5), "warden_halveth"), "warden_halveth", Abilities.Emberwalk)
            .Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        Assert.False(Movement.Preview(s, 1, H(4, 5), false)!.EndsOnLava);
        Assert.False(Movement.Burns(s, s.Figures[1], H(4, 5)));
    }

    [Fact]
    public void PulledOntoLava_DoesNotBurn()
    {
        // Orra drags an emberwalking Kesh from (6,5) onto lava at (5,5)
        for (ulong seed = 1; seed < 200; seed++)
        {
            var s = WithAbility(Ready(LavaAt(5, 5), "chainspeaker_orra", seed), "kesh_brokenchain", Abilities.Emberwalk)
                .Only(2, 6).Place(2, 2, 5).Place(6, 6, 5);
            var events = Do(ref s, new AttackFigure(P(0), 2, 6));
            if (!events.OfType<FigurePulled>().Any()) continue;
            Assert.Equal(H(5, 5), s.Figures[6].Hex);
            Assert.Empty(events.OfType<TerrainWounded>());
            return;
        }
        Assert.Fail("no pull found");
    }

    [Fact]
    public void OthersStillBurn()
    {
        var s = Ready(LavaAt(4, 5), "warden_halveth").Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(4, 5), false));
        Assert.Contains(new TerrainWounded(1, Terrain.Lava), events);
        Assert.True(Movement.Burns(s, s.Figures[1], H(4, 5)));
    }
}

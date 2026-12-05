namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class FlyingTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Halveth is given Flying for these tests.
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static GameState WithFlyingHalveth(GameState s) =>
        s with { Cards = s.Cards.SetItem("warden_halveth", s.Cards["warden_halveth"] with { AbilityId = Abilities.Flying, Climb = 0 }) };

    private static GameState Ready(Board board, ulong seed = 1)
    {
        var s = TwoPlayer(seed, board);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return WithFlyingHalveth(s);
    }

    [Fact]
    public void RealCard_GallowsKite_Flies()
    {
        var card = Cards["gallows_kite"];
        Assert.Equal(Abilities.Flying, card.AbilityId);
        Assert.True(Abilities.Flies(card));
        Assert.False(Abilities.Flies(Cards["warden_halveth"]));
    }

    [Fact]
    public void Flying_EveryStepCostsOne_WhateverTheHeight()
    {
        // a wall of height-6 columns down column 4; a walker with Climb 0 can't get onto it at all
        var board = Flat(14, 10, heightAt: (c, _) => c == 4 ? 6 : 0);
        var s = Ready(board).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var preview = Movement.Preview(s, 1, H(4, 5), useLeap: false)!;
        Assert.Equal(2, preview.Cost);
        Assert.Equal(0, preview.FallDice);
        var down = Movement.Preview(s, 1, H(6, 5), useLeap: false)!; // over the wall and down 6 levels
        Assert.Equal(4, down.Cost);
        Assert.Equal(0, down.FallDice);
    }

    [Fact]
    public void Flying_NeverFalls()
    {
        var board = Flat(14, 10, heightAt: (c, r) => (c, r) == (2, 5) ? 6 : 0);
        var s = Ready(board).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(3, 5), false));
        Assert.Empty(events.OfType<FigureFell>());
        Assert.Equal(0, s.Figures[1].Wounds);
    }

    [Fact]
    public void Flying_PassesOverFiguresAndPieces_ButCantLandOnThem()
    {
        // a line of enemies and trees across row 5's path; the flyer goes straight over
        var tiles = Flat(14, 10).Tiles.ToDictionary(kv => kv.Key, kv => kv.Value);
        tiles[H(4, 5)] = tiles[H(4, 5)] with { Feature = Feature.Tree };
        var board = new Board("Trees", tiles, Flat(14, 10).StartZones);
        var s = Ready(board).Only(1, 6, 7).Place(1, 2, 5).Place(6, 3, 5).Place(7, 13, 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.True(reach.ContainsKey(H(5, 5)));
        Assert.False(reach.ContainsKey(H(4, 5))); // the tree's hex
        Assert.False(reach.ContainsKey(H(3, 5))); // Kesh's hex
        Assert.Equal(3, reach[H(5, 5)].Count);
    }

    [Fact]
    public void Flying_WaterDoesNotEndTheMove()
    {
        var board = Flat(14, 10, terrainAt: (c, _) => c == 4 ? Terrain.Water : Terrain.Ground);
        var s = Ready(board).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        Assert.True(Movement.Reachable(s, 1, false).ContainsKey(H(6, 5)));
    }

    [Fact]
    public void Flying_StruckOnlyWhenLeavingWhereItStarted()
    {
        // Kesh stands next to the start; Vell stands beside the flight path further on
        var board = Flat(14, 10);
        var s = Ready(board).Only(1, 6, 7).Place(1, 2, 5).Place(6, 1, 5).Place(7, 5, 4);
        var preview = Movement.Preview(s, 1, H(6, 5), useLeap: false)!;
        Assert.Equal(new[] { 6 }, preview.Strikers);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(6, 5), false));
        var strike = Assert.Single(events.OfType<DisengageStruck>());
        Assert.Equal(6, strike.StrikerId);
    }

    [Fact]
    public void Flying_EndingOnLava_StillBurns()
    {
        var board = Flat(14, 10, terrainAt: (c, r) => (c, r) == (4, 5) ? Terrain.Lava : Terrain.Ground);
        var s = Ready(board).Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(4, 5), false));
        Assert.Contains(new TerrainWounded(1, Terrain.Lava), events);
    }
}

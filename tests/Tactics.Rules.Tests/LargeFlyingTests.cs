namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>
/// A large figure that flies: its head flies hex by hex over anything, one move point a step, and its tail follows
/// onto the hex the head left. Both hexes it lands on must be clear of figures and terrain pieces and level. Only
/// enemies beside the hexes it takes off from, and beside neither hex it lands on, strike it.
/// </summary>
public class LargeFlyingTests
{
    // 1 Halveth (large and flying here, Move 4, Climb 0), 6 Kesh, 7 Vell; everyone else removed.
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    /// <summary>Halveth acting, head at (5,4) and tail at (4,4); Kesh and Vell well away unless a test moves them.</summary>
    private static GameState Ready(Func<int, int, int>? heights = null, Func<int, int, Terrain>? terrain = null, Board? board = null)
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["warden_halveth"] = cards["warden_halveth"].WithAbility(Abilities.Flying) with { Size = 2, Climb = 0 };
        var s = GameSetup.Create(board ?? Flat(14, 10, heightAt: heights, terrainAt: terrain), cards, Armies,
            Slots("ironbound", "unfettered"), 1);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s.Only(1, 6, 7).Place(6, 12, 8).Place(7, 13, 9).WithTail(1, H(5, 4), H(4, 4));
    }

    [Fact]
    public void Loader_LetsALargeFigureFly()
    {
        var card = CardLoader.FromJson("""
            [{ "id": "a", "name": "A", "faction": "F", "kind": "Hero", "figureCount": 1, "life": 1, "move": 1, "range": 1,
               "attack": 1, "defense": 1, "climb": 1, "points": 1, "size": 2, "abilities": [{ "id": "flying" }] }]
            """)["a"];
        Assert.Equal(2, card.Size);
        Assert.True(Abilities.Flies(card));
    }

    [Fact]
    public void RealCard_Ruinmaw_IsLargeAndFlies()
    {
        Assert.Equal(2, Cards["ruinmaw"].Size);
        Assert.True(Abilities.Flies(Cards["ruinmaw"]));
    }

    [Fact]
    public void EveryStepCostsOne_OverAWall_AndItNeverFalls()
    {
        // Column 6 is a height-6 wall; a walker with Climb 0 couldn't cross it at all.
        var s = Ready(heights: (c, _) => c == 6 ? 6 : 0);
        var preview = Movement.Preview(s, 1, H(8, 4), useLeap: false)!;
        Assert.NotNull(preview);
        Assert.Equal(3, preview.Cost);
        Assert.Equal(0, preview.FallDice);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(8, 4), false));
        Assert.Empty(events.OfType<FigureFell>());
        Assert.Equal(H(8, 4), s.Figures[1].Hex);
        Assert.Equal(H(7, 4), s.Figures[1].Tail);
    }

    [Fact]
    public void ItLandsOnlyWhereBothHexesAreClearAndLevel()
    {
        // A tree at (7,4), Kesh at (7,5), and column 9 one level up; it flies over all of them.
        var tiles = Flat(14, 10, heightAt: (c, _) => c == 9 ? 1 : 0).Tiles.ToDictionary(kv => kv.Key, kv => kv.Value);
        tiles[H(7, 4)] = tiles[H(7, 4)] with { Feature = Feature.Tree };
        var s = Ready(board: new Board("Tree", tiles, Flat(14, 10).StartZones)).Place(6, 7, 5);
        var reach = Movement.Reachable(s, 1, false);
        Assert.Contains(H(8, 4), reach.Keys); // past the tree, its tail on some clear hex
        Assert.DoesNotContain(H(7, 4), reach.Keys);
        Assert.DoesNotContain(H(7, 5), reach.Keys);
        Assert.All(reach, kv =>
        {
            var tail = Movement.TailAfter(s, s.Figures[1], kv.Value)!.Value;
            Assert.Equal(Feature.None, s.Board.Tiles[tail].Feature);
            Assert.True(s.FigureAt(tail) is null || s.FigureAt(tail)!.Id == 1);
            Assert.Equal(s.HeightAt(kv.Key), s.HeightAt(tail));
        });
    }

    [Fact]
    public void WaterDoesNotEndTheFlight()
    {
        var s = Ready(terrain: (c, _) => c == 6 ? Terrain.Water : Terrain.Ground);
        Assert.Contains(H(8, 4), Movement.Reachable(s, 1, false).Keys);
    }

    [Fact]
    public void StruckOnlyByEnemiesBesideWhereItTookOff()
    {
        // Kesh stands beside the tail; Vell stands beside the flight path, not beside either end of it.
        var s = Ready().Place(6, 3, 4).Place(7, 6, 5);
        var preview = Movement.Preview(s, 1, H(9, 4), useLeap: false)!;
        Assert.Equal(new[] { 6 }, preview.Strikers);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(9, 4), false));
        Assert.Equal(6, Assert.Single(events.OfType<DisengageStruck>()).StrikerId);
    }

    [Fact]
    public void AnEnemyBesideWhereItLands_DoesNotStrike()
    {
        // Kesh stands beside the tail, and also beside the hex the tail lands on.
        var s = Ready().Place(6, 4, 5);
        var preview = Movement.Preview(s, 1, H(4, 6), useLeap: false);
        Assert.NotNull(preview);
        Assert.Contains(Movement.TailAfter(s, s.Figures[1], preview!.Path)!.Value, H(4, 5).Neighbors());
        Assert.Empty(preview.Strikers);
    }

    [Fact]
    public void LandingWithAChosenFacing_DrawsNoPivotStrike()
    {
        // It flies to (9,4) facing back west, so its tail lands on (10,4), not on (8,4) where the flight's tail would be.
        // Kesh beside (8,4) would strike a walker as it pivoted away from him; a flier only answers to where it took off.
        var s = Ready().Place(6, 7, 4);
        int west = Enumerable.Range(0, 6).Single(i => Movement.TailFor(H(9, 4), i) == H(10, 4));
        var preview = Movement.Preview(s, 1, H(9, 4), useLeap: false, west);
        Assert.NotNull(preview);
        Assert.Equal(H(8, 4), preview!.Path[^2]);
        Assert.Empty(preview.Strikers);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(9, 4), false, Facing: west));
        Assert.Empty(events.OfType<DisengageStruck>());
        Assert.Equal(H(10, 4), s.Figures[1].Tail);
        Assert.Equal(west, s.Figures[1].Facing);
    }
}

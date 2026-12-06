namespace Tactics.Rules.Tests;
using static TestGames;

public class MovementTests
{
    // Figure ids in TwoPlayer: 1 Halveth(move4,climb1), 2 Orra, 3-5 Sentinels, 6 Kesh(move5,climb2), 7 Vell(move6), 8-10 Skirmishers
    private static GameState Game(Func<int, int, int>? heights = null, Func<int, int, Terrain>? terrain = null) =>
        TwoPlayer(board: Flat(12, 10, heightAt: heights, terrainAt: terrain));

    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    [Fact]
    public void StepCost_IsOnePlusGain()
    {
        Assert.Equal(1, Movement.StepCost(0, 0));
        Assert.Equal(2, Movement.StepCost(0, 1));
        Assert.Equal(3, Movement.StepCost(1, 3));
        Assert.Equal(1, Movement.StepCost(4, 0));
    }

    [Fact]
    public void StepUp_CostsOnePlusGain()
    {
        // a single height-1 hex east of Halveth
        var s = Game((c, r) => c == 5 && r == 5 ? 1 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 11, 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.Equal(new[] { H(5, 5) }, reach[H(5, 5)]); // cost 2, reachable
        Assert.True(reach.ContainsKey(H(0, 5)));          // 4 flat steps west
        Assert.False(reach.ContainsKey(H(8, 5)));         // straight east costs 5 through the bump
        Assert.True(reach.ContainsKey(H(7, 5)));          // up (2) + down (1)... = 2+1+1 = 4
    }

    [Fact]
    public void StepUp_BeyondClimb_Blocked()
    {
        var s = Game((c, r) => c == 5 && r == 5 ? 2 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 11, 0);
        Assert.False(Movement.CanStep(s, s.Figures[1], H(4, 5), H(5, 5), leapStep: false));
        Assert.True(Movement.CanStep(s, s.Figures[1], H(4, 5), H(5, 5), leapStep: true));
        Assert.False(Movement.Reachable(s, 1, false).ContainsKey(H(5, 5)));
    }

    [Fact]
    public void StepDown_CostsOne()
    {
        // Halveth on a height-4 hex; can drop to 0 for cost 1
        var s = Game((c, r) => c == 4 && r == 5 ? 4 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 11, 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.True(reach.ContainsKey(H(8, 5)));
    }

    [Fact]
    public void EnemyHex_Blocks()
    {
        // corridor: only row 5 exists effectively? Use enemy directly in front and check it is not an end and not passable
        var s = Game().Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
        var reach = Movement.Reachable(s, 1, false);
        Assert.False(reach.ContainsKey(H(5, 5)));
        Assert.All(reach.Values, path => Assert.DoesNotContain(H(5, 5), path));
    }

    [Fact]
    public void FriendlyHex_PassableNotEndable()
    {
        var s = Game().Only(1, 2, 6).Place(1, 4, 5).Place(2, 5, 5).Place(6, 11, 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.False(reach.ContainsKey(H(5, 5)));
        Assert.Equal(new[] { H(5, 5), H(6, 5) }, reach[H(6, 5)]);
    }

    [Fact]
    public void Water_EndsMovement()
    {
        var s = Game(terrain: (c, r) => c == 5 && r == 5 ? Terrain.Water : Terrain.Ground).Only(1, 6).Place(1, 4, 5).Place(6, 11, 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.True(reach.ContainsKey(H(5, 5)));
        Assert.All(reach.Values, p => { int i = p.ToList().IndexOf(H(5, 5)); Assert.True(i < 0 || i == p.Count - 1); });
    }

    [Fact]
    public void Holes_CannotBeEntered()
    {
        var board = Flat(12, 10);
        var tiles = board.Tiles.Where(kv => kv.Key != H(5, 5)).ToDictionary(kv => kv.Key, kv => kv.Value);
        var holed = new Board("Holed", tiles, board.StartZones);
        var s = TwoPlayer(board: holed).Only(1, 6).Place(1, 4, 5).Place(6, 11, 0);
        Assert.False(Movement.Reachable(s, 1, false).ContainsKey(H(5, 5)));
    }

    [Fact]
    public void Reachable_RespectsMovePoints()
    {
        var s = Game().Only(1, 6).Place(1, 5, 5).Place(6, 11, 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.All(reach.Keys, h => Assert.InRange(h.DistanceTo(H(5, 5)), 1, 4));
        Assert.DoesNotContain(H(5, 5), reach.Keys);
        // on open flat ground every hex within 4 is reachable (minus off-board)
        int expected = s.Board.Tiles.Keys.Count(h => h != H(5, 5) && h.DistanceTo(H(5, 5)) <= 4);
        Assert.Equal(expected, reach.Count);
    }

    [Fact]
    public void Reachable_IsDeterministic()
    {
        var s = Game((c, r) => (c * 7 + r * 3) % 3).Only(1, 6).Place(1, 5, 5).Place(6, 11, 0);
        var a = Movement.Reachable(s, 1, false);
        var b = Movement.Reachable(s, 1, false);
        Assert.Equal(a.Keys.OrderBy(h => (h.Q, h.R)), b.Keys.OrderBy(h => (h.Q, h.R)));
        foreach (var k in a.Keys) Assert.Equal(a[k], b[k]);
    }

    [Fact]
    public void Strikers_OnlyWhenLeavingAdjacency()
    {
        var s = Game().Only(1, 6).Place(1, 4, 5).Place(6, 5, 5).FaceToward(6, H(4, 5));
        var mover = s.Figures[1];
        // from (4,5) to (4,4): (4,4) odd-r neighbours of (5,5)? compute via hex adjacency instead of guessing
        var enemy = H(5, 5);
        var from = H(4, 5);
        foreach (var to in from.Neighbors().Where(s.Board.Tiles.ContainsKey).Where(h => h != enemy))
        {
            var strikers = Disengage.StrikersForStep(s, mover, from, to);
            if (to.DistanceTo(enemy) == 1) Assert.Empty(strikers);
            else Assert.Equal(new[] { 6 }, strikers);
        }
    }

    [Fact]
    public void Strikers_MultipleEnemies_Ascending()
    {
        var from = H(4, 5);
        var s = Game().Only(1, 6, 7).Place(1, from).Place(7, from + Hex.Directions[0]).Place(6, from + Hex.Directions[1])
            .FaceToward(6, from).FaceToward(7, from);
        var away = from + Hex.Directions[3];
        Assert.Equal(new[] { 6, 7 }, Disengage.StrikersForStep(s, s.Figures[1], from, away));
    }

    [Fact]
    public void Strikers_IgnoreTeammates()
    {
        var s = Game().Only(1, 2, 6).Place(1, 4, 5).Place(2, 5, 5).Place(6, 11, 0);
        var away = H(4, 5).Neighbors().First(h => h.DistanceTo(H(5, 5)) > 1);
        Assert.Empty(Disengage.StrikersForStep(s, s.Figures[1], H(4, 5), away));
    }

    [Fact]
    public void Reachable_PrefersPathWithFewerDisengageStrikes()
    {
        // Two equally short routes from B to B+(1,1): via B+(0,1) (passes an enemy, which strikes as we leave it)
        // or via B+(1,0) (no enemy). The safe one must be chosen even though it is not first by (Q, R).
        var b = H(5, 5);
        var s = Game().Only(3, 6).Place(3, b).Place(6, b + new Hex(-1, 2));
        var path = Movement.Reachable(s, 3, false)[b + new Hex(1, 1)];
        Assert.Equal(new[] { b + new Hex(1, 0), b + new Hex(1, 1) }, path);
    }
}

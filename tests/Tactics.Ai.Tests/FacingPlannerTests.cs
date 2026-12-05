namespace Tactics.Ai.Tests;
using static TestGames;
using static Driver;

/// <summary>How the opponent prices a large figure's facing: lava under the tail, strikes drawn by a pivot, and orders.</summary>
public class FacingPlannerTests
{
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    /// <summary>
    /// Halveth made large: head (5,5) facing east, tail (4,5). Its unit is acting; only Halveth and Kesh are left, Kesh at
    /// <paramref name="keshAt"/> facing the tail.
    /// </summary>
    private static GameState LargeHalveth(Hex keshAt, Func<int, int, Terrain>? terrain = null, Func<int, int, int>? heights = null)
    {
        var s = TwoPlayer(1, Flat(14, 10, heightAt: heights, terrainAt: terrain));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Cards = s.Cards.SetItem("warden_halveth", s.Cards["warden_halveth"] with { Size = 2 }) };
        s = s.Only(1, 6).Place(6, keshAt).FaceToward(6, H(4, 5));
        return s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Hex = H(5, 5), Tail = H(4, 5), Facing = 0 }) };
    }

    [Fact]
    public void Best_DoesNotSwingTheTailOntoLava()
    {
        // Kesh three hexes west; the facings that see him (2, 3, 4) would all put the tail on lava.
        var head = H(5, 5);
        var lava = new[] { 2, 3, 4 }.Select(fc => Movement.TailFor(head, fc)).ToHashSet();
        var s = LargeHalveth(H(2, 5), terrain: (c, r) => lava.Contains(H(c, r)) ? Terrain.Lava : Terrain.Ground);
        var f = s.Figures[1];
        int? best = FacingPlanner.Best(s, f, head, null, P(0));
        Assert.NotNull(best);
        Assert.False(Movement.Burns(s, f, Movement.TailFor(head, best!.Value)), $"facing {best} puts the tail on lava");
    }

    [Fact]
    public void TurnFor_DoesNotPivotIntoAStrike_ToFaceAThreat()
    {
        // Kesh stands beside the tail only, behind the head, looking at the tail: any pivot that moves the tail away
        // draws his strike, and nothing can be attacked after turning.
        var s = LargeHalveth(H(3, 5));
        var f = s.Figures[1];
        var turn = ActivationPlanner.TurnFor(s, f, P(0));
        if (turn is null) return;
        var newTail = Movement.TailFor(f.Hex, turn.Facing);
        Assert.Empty(Disengage.Strikers(s, f, [f.Hex, f.Tail!.Value], [f.Hex, newTail]));
    }

    [Fact]
    public void OrderPlanner_Offense_CountsAnAttackAfterTurning()
    {
        // Halveth (one hex) walled in by tall columns but for Kesh's hex, right behind it: it can only turn and strike.
        var halveth = H(5, 5);
        var kesh = halveth + Hex.Directions[3];
        var s = TwoPlayer(1, Flat(14, 10, heightAt: (c, r) => H(c, r).DistanceTo(halveth) == 1 && H(c, r) != kesh ? 5 : 0));
        s = s.Only(1, 6).Place(1, halveth).Place(6, kesh).Face(1, 0);
        Assert.False(Combat.CanAttack(s, s.Figures[1], s.Figures[6]));
        Assert.True(OrderPlanner.Offense(s, s.Figures[1], P(0)) > 0);
    }
}

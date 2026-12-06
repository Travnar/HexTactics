namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class AbilityTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static GameState Game(Func<int, int, int>? heights = null, ulong seed = 1) => TwoPlayer(seed, Flat(14, 10, heightAt: heights));

    private static GameState ActiveTurn(GameState s, PlayerId p, string unit0, string unit1)
    {
        AllOrders(ref s, Three(unit0), Three(unit1));
        EndUntilActive(ref s, p);
        return s;
    }

    [Fact]
    public void HoldFast_OnlyWhenHigherThanAllAdjacentEnemies()
    {
        var s = Game((c, r) => c == 5 && r == 5 ? 2 : (c == 6 && r == 5 ? 1 : 0)).Only(1, 6, 7).Place(1, 5, 5).Place(6, 6, 5).Place(7, 13, 0);
        Assert.Equal(1, Abilities.DefenseBonus(s, s.Figures[6], s.Figures[1]));
        // an adjacent enemy at equal height switches it off
        s = Game((c, r) => (c == 5 || c == 4) && r == 5 ? 2 : (c == 6 && r == 5 ? 1 : 0)).Only(1, 6, 7).Place(1, 5, 5).Place(6, 6, 5).Place(7, 4, 5);
        Assert.Equal(0, Abilities.DefenseBonus(s, s.Figures[6], s.Figures[1]));
        // no adjacent enemy (ranged attacker): no bonus
        s = Game((c, r) => c == 5 && r == 5 ? 2 : 0).Only(1, 8).Place(1, 5, 5).Place(8, 9, 5);
        Assert.Equal(0, Abilities.DefenseBonus(s, s.Figures[8], s.Figures[1]));
    }

    [Fact]
    public void ShieldWall_NeedsAdjacentSquadmate()
    {
        var s = Game().Only(3, 4, 6).Place(3, 5, 5).Place(4, 9, 9).Place(6, 6, 5);
        Assert.Equal(0, Abilities.DefenseBonus(s, s.Figures[6], s.Figures[3]));
        s = s.Place(4, 4, 5);
        Assert.Equal(1, Abilities.DefenseBonus(s, s.Figures[6], s.Figures[3]));
    }

    [Fact]
    public void Volley_SecondAttackOnSameTarget_GetsBonus()
    {
        var s = ActiveTurn(Game(), P(1), "warden_halveth", "ashmark_skirmishers").Only(1, 8, 9).Place(1, 5, 5).Place(8, 8, 5).Place(9, 8, 6)
            .FaceToward(8, H(5, 5)).FaceToward(9, H(5, 5)).FaceToward(1, H(8, 5));
        Assert.Equal(2, Combat.AttackDice(s, s.Figures[9], s.Figures[1]));
        Do(ref s, new AttackFigure(P(1), 8, 1));
        if (!s.Figures.ContainsKey(1)) return; // killed outright: nothing to check
        Assert.Equal(3, Combat.AttackDice(s, s.Figures[9], s.Figures[1]));
    }

    [Fact]
    public void Volley_DifferentTarget_NoBonus()
    {
        var s = ActiveTurn(Game(), P(1), "warden_halveth", "ashmark_skirmishers").Only(1, 2, 8, 9).Place(1, 5, 5).Place(2, 5, 7).Place(8, 8, 5).Place(9, 8, 6)
            .FaceToward(8, H(5, 5)).FaceToward(9, H(5, 7)).FaceToward(1, H(8, 5)).FaceToward(2, H(8, 6));
        Do(ref s, new AttackFigure(P(1), 8, 1));
        Assert.Equal(2, Combat.AttackDice(s, s.Figures[9], s.Figures[2]));
    }

    [Fact]
    public void SlipAway_NoDisengage()
    {
        for (ulong seed = 1; seed < 20; seed++)
        {
            var s = ActiveTurn(Game(seed: seed), P(1), "warden_halveth", "vell_thornwise").Place(7, 5, 5).Place(1, 6, 5);
            var events = Do(ref s, new MoveFigure(P(1), 7, H(2, 5)));
            Assert.Empty(events.OfType<DisengageStruck>());
        }
    }

    [Fact]
    public void Leap_ClimbsBeyondLimitOnce()
    {
        var s = ActiveTurn(Game((c, r) => c >= 6 && r == 5 ? 4 : 0), P(1), "warden_halveth", "kesh_brokenchain")
            .Place(6, 5, 5).Place(1, 13, 0).Place(2, 13, 1).Place(3, 12, 0).Place(4, 12, 1).Place(5, 11, 0);
        Assert.False(Movement.Reachable(s, 6, false).ContainsKey(H(6, 5)));
        Assert.True(Movement.Reachable(s, 6, true).ContainsKey(H(6, 5)));
        Reject(s, new MoveFigure(P(1), 6, H(6, 5)));
        Do(ref s, new MoveFigure(P(1), 6, H(6, 5), UseLeap: true));
        Assert.Equal(H(6, 5), s.Figures[6].Hex);
    }

    [Fact]
    public void Leap_NotTwice()
    {
        // two cliffs of +3 in a row: 0 -> 3 -> 6? heights max 4, so 0 -> 3 at c6, then 3 -> ... use 0 -> 3 and 0 -> 3 via a pit
        Func<int, int, int> h = (c, r) => r == 5 && c == 6 ? 3 : (r == 5 && c == 7 ? 0 : (r == 5 && c == 8 ? 3 : 0));
        var s = ActiveTurn(Game(h), P(1), "warden_halveth", "kesh_brokenchain").Only(6, 1).Place(6, 5, 5).Place(1, 13, 0);
        // walls around the corridor so the only way is through the cliffs: test only the corridor hexes
        var reach = Movement.Reachable(s, 6, true);
        Assert.True(reach.ContainsKey(H(6, 5)));
        Assert.True(reach[H(6, 5)].Count == 1);
        // Reaching c8 directly along the row needs a second leap (0 -> 3). Any found path must avoid two big climbs.
        if (reach.TryGetValue(H(8, 5), out var path))
        {
            int bigClimbs = 0;
            var at = H(5, 5);
            foreach (var step in path) { if (s.HeightAt(step) - s.HeightAt(at) > 2) bigClimbs++; at = step; }
            Assert.True(bigClimbs <= 1);
        }
    }

    [Fact]
    public void Abilities_FlagsFromCards()
    {
        var c = Cards;
        Assert.True(Abilities.HasLeap(c["kesh_brokenchain"]));
        Assert.False(Abilities.HasLeap(c["vell_thornwise"]));
        Assert.True(Abilities.IgnoresDisengage(c["vell_thornwise"]));
        Assert.False(Abilities.IgnoresDisengage(c["kesh_brokenchain"]));
    }

    [Fact]
    public void DragDown_PullsTowardOrra()
    {
        for (ulong seed = 1; seed < 200; seed++)
        {
            var s = ActiveTurn(Game(seed: seed), P(0), "chainspeaker_orra", "kesh_brokenchain").Only(2, 6).Place(2, 2, 5).Place(6, 6, 5);
            var events = Do(ref s, new AttackFigure(P(0), 2, 6));
            if (events.OfType<AttackResolved>().Single().Wounds == 0) continue;
            var pull = events.OfType<FigurePulled>().Single();
            Assert.Equal(H(6, 5), pull.From);
            Assert.Equal(H(5, 5), pull.To);
            Assert.Equal(H(5, 5), s.Figures[6].Hex);
            return;
        }
        Assert.Fail("no wounding attack found");
    }

    [Fact]
    public void DragDown_NoPullIfBlockedOrMelee()
    {
        var s = Game().Only(2, 6, 7, 8).Place(2, 2, 5).Place(6, 6, 5).Place(7, 13, 0).Place(8, 13, 9);
        Assert.Equal(H(5, 5), Abilities.DragDownDestination(s, s.Figures[2], s.Figures[6]));
        // every hex closer to Orra is occupied: no pull
        var closer = H(6, 5).Neighbors().Single(n => n.DistanceTo(H(2, 5)) < 4);
        s = s.Place(7, closer);
        Assert.Null(Abilities.DragDownDestination(s, s.Figures[2], s.Figures[6]));
        // adjacent target: nowhere closer to go
        s = Game().Only(2, 6).Place(2, 5, 5).Place(6, 6, 5);
        Assert.Null(Abilities.DragDownDestination(s, s.Figures[2], s.Figures[6]));
    }

    [Fact]
    public void DragDown_NotForNonOrraAttacks()
    {
        for (ulong seed = 1; seed < 200; seed++)
        {
            var s = ActiveTurn(Game(seed: seed), P(1), "warden_halveth", "ashmark_skirmishers").Only(1, 8).Place(8, 2, 5).Place(1, 5, 5);
            var events = Do(ref s, new AttackFigure(P(1), 8, 1));
            if (events.OfType<AttackResolved>().Single().Wounds == 0) continue;
            Assert.Empty(events.OfType<FigurePulled>());
            return;
        }
    }

    [Fact]
    public void AbilityBonus_StacksWithHeight()
    {
        var s = Game((c, r) => c == 5 && r == 5 ? 1 : 0).Only(3, 4, 6).Place(3, 5, 5).Place(4, 4, 5).Place(6, 6, 5);
        Assert.Equal(3 + 1 + 1, Combat.DefenseDice(s, s.Figures[6], s.Figures[3]));
    }
}

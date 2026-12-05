namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>
/// Choosing a facing on landing: a move may name the facing the figure ends with (free of charge); without one it faces
/// its last step. A large figure pivots at the end so its tail sits directly behind its facing.
/// </summary>
public class FacingMoveTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    /// <summary>Halveth (one hex) acting at (5,4); everyone else well away.</summary>
    private static GameState Small()
    {
        var s = GameSetup.Create(Flat(14, 10), Cards, Armies, Slots("ironbound", "unfettered"), 1);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s.Place(1, 5, 4).Place(2, 1, 1).Place(3, 11, 0).Place(4, 12, 0).Place(5, 13, 0)
            .Place(6, 12, 8).Place(7, 13, 9).Place(8, 11, 9).Place(9, 10, 9).Place(10, 9, 9);
        return s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Facing = 2 }) };
    }

    // ---------- one-hex figures ----------

    [Fact]
    public void Move_WithNoFacing_FacesTheLastStep()
    {
        var s = Small();
        Assert.NotEqual(0, s.Figures[1].Facing);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(7, 4)));
        Assert.Equal(0, s.Figures[1].Facing);
        int moved = events.FindLastIndex(e => e is FigureMoved);
        var turned = Assert.IsType<FigureTurned>(events[moved + 1]);
        Assert.Equal(new FigureTurned(1, 0, null), turned);
    }

    [Fact]
    public void Move_WithAFacing_EndsFacingThatWay()
    {
        var s = Small();
        Do(ref s, new MoveFigure(P(0), 1, H(7, 4), Facing: 4));
        Assert.Equal(4, s.Figures[1].Facing);
    }

    [Fact]
    public void Move_WithAnOutOfRangeFacing_IsRejected()
    {
        Reject(Small(), new MoveFigure(P(0), 1, H(7, 4), Facing: 6));
        Reject(Small(), new MoveFigure(P(0), 1, H(7, 4), Facing: -1));
    }

    // ---------- large figures ----------

    [Fact]
    public void LargeFigure_PivotsSoItsTailIsBehindItsFacing()
    {
        var s = LargeFigureTests.Ready();
        var events = Do(ref s, new MoveFigure(P(0), 1, H(8, 4), Facing: 1));
        var f = s.Figures[1];
        Assert.Equal((H(8, 4), 1, (Hex?)Movement.TailFor(H(8, 4), 1)), (f.Hex, f.Facing, f.Tail));
        Assert.Contains(new FigureTurned(1, 1, Movement.TailFor(H(8, 4), 1)), events);
    }

    [Fact]
    public void LargeFigure_RejectsAFacingWhoseTailHasNoRoom()
    {
        var s = LargeFigureTests.Ready().Place(2, Movement.TailFor(H(8, 4), 3));
        Assert.DoesNotContain(3, Movement.LandingFacings(s, s.Figures[1], H(8, 4)));
        Assert.Contains(1, Movement.LandingFacings(s, s.Figures[1], H(8, 4)));
        Reject(s, new MoveFigure(P(0), 1, H(8, 4), Facing: 3));
    }

    [Fact]
    public void LargeFigure_DefaultFacingFallsBack_WhenTheLastStepTailIsBlocked()
    {
        // Orra stands on (7,4), the hex a straight walk east to (8,4) would leave the tail on.
        var s = LargeFigureTests.Ready().Place(2, 7, 4);
        var path = Movement.Reachable(s, 1, false)[H(8, 4)];
        Assert.Equal(H(7, 4), path[^2]);
        int last = Facings.DirectionOf(path[^2], H(8, 4))!.Value;
        Assert.Equal(Facings.Clockwise(last), Movement.DefaultFacing(s, s.Figures[1], path));
        Do(ref s, new MoveFigure(P(0), 1, H(8, 4)));
        var f = s.Figures[1];
        Assert.Equal(Facings.Clockwise(last), f.Facing);
        Assert.Equal(Movement.TailFor(H(8, 4), f.Facing), f.Tail);
        Assert.Equal(H(7, 4), s.Figures[2].Hex);
    }

    // A 180° landing: Old Tether walks east to (8,4) along row 4, its tail on W = (7,4), and turns to face west, its
    // tail swinging round to E = (9,4). Tall columns round (8,4) and E leave no other way in, so the pivot can't be
    // avoided by another route.
    private static readonly Hex Dest = Hex.FromOffsetOddR(8, 4), W = Hex.FromOffsetOddR(7, 4);
    private static readonly Hex E = Movement.TailFor(Dest, 3);

    private static GameState WalledPivot(Func<int, int, Terrain>? terrain = null) =>
        LargeFigureTests.Ready(heights: (c, r) =>
        {
            var h = H(c, r);
            bool besideDest = h.DistanceTo(Dest) == 1 && h != W && h != E;
            bool besideE = h.DistanceTo(E) == 1 && h != Dest;
            return besideDest || besideE ? 5 : 0;
        }, terrain: terrain);

    /// <summary>An enemy hex beside W and beside nothing the figure stands on after the pivot.</summary>
    private static Hex BesideOnlyW(GameState s) =>
        W.Neighbors().Where(h => s.Board.Tiles.ContainsKey(h) && s.FigureAt(h) is null && s.HeightAt(h) == 0
                && h.DistanceTo(Dest) > 1 && h.DistanceTo(E) > 1)
            .OrderBy(h => h.Q).ThenBy(h => h.R).First();

    [Fact]
    public void LargeFigure_PivotDrawsDisengage_FromEnemiesItLeaves()
    {
        var s = WalledPivot();
        Assert.Equal(W, Movement.Reachable(s, 1, false, 3)[Dest][^2]);
        s = s.Place(6, BesideOnlyW(s)).FaceToward(6, W);
        Assert.Contains(6, Movement.Preview(s, 1, Dest, false, 3)!.Strikers);
        Assert.DoesNotContain(6, Movement.Preview(s, 1, Dest, false, 0)!.Strikers);
        var events = Do(ref s, new MoveFigure(P(0), 1, Dest, Facing: 3));
        Assert.Contains(events.OfType<DisengageStruck>(), d => d.StrikerId == 6);
    }

    [Fact]
    public void LargeFigure_TakesTheRouteThatAvoidsThePivotStrike()
    {
        // Kesh at axial (4,4). Two routes of cost 4 reach (8,4); the one whose last step leaves the tail where facing 1
        // wants it needs no pivot, so Kesh never strikes.
        var s = LargeFigureTests.Ready().Place(6, new Hex(4, 4));
        var preview = Movement.Preview(s, 1, H(8, 4), false, 1)!;
        Assert.Equal(Movement.TailFor(H(8, 4), 1), preview.Path[^2]);
        Assert.Empty(preview.Strikers);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(8, 4), Facing: 1));
        Assert.DoesNotContain(events, e => e is DisengageStruck);
        Assert.Equal(Movement.TailFor(H(8, 4), 1), s.Figures[1].Tail);
    }

    [Fact]
    public void LargeFigure_KilledDuringPivot_StopsWithoutTurning()
    {
        int killed = 0;
        for (ulong seed = 1; seed <= 40; seed++)
        {
            var s = WalledPivot(terrain: (c, r) => H(c, r) == E ? Terrain.Lava : Terrain.Ground);
            s = s.Place(6, BesideOnlyW(s)).FaceToward(6, W);
            int life = s.CardOf(s.Figures[1]).Life;
            s = s with { Rng = new Rng(seed), Figures = s.Figures.SetItem(1, s.Figures[1] with { Wounds = life - 1 }) };
            var events = Do(ref s, new MoveFigure(P(0), 1, Dest, Facing: 3));
            if (!events.OfType<DisengageStruck>().Any(d => d.StrikerId == 6 && d.Wounds > 0)) continue;
            Assert.False(s.Figures.ContainsKey(1));
            killed++;
            Assert.DoesNotContain(events, e => e is FigureTurned or TerrainWounded);
        }
        Assert.True(killed > 0, "some seed should land the strike");
    }

    [Fact]
    public void LargeFigure_LavaUnderThePivotedTail_Burns()
    {
        var lavaTail = Movement.TailFor(H(8, 4), 1);
        var s = LargeFigureTests.Ready(terrain: (c, r) => H(c, r) == lavaTail ? Terrain.Lava : Terrain.Ground);
        Assert.True(Movement.Preview(s, 1, H(8, 4), false, 1)!.EndsOnLava);
        Assert.False(Movement.Preview(s, 1, H(8, 4), false)!.EndsOnLava);
        Do(ref s, new MoveFigure(P(0), 1, H(8, 4), Facing: 1));
        Assert.Equal(Constants.LavaWounds, s.Figures[1].Wounds);
    }

    // ---------- figures moved some other way ----------

    [Fact]
    public void Carried_FiguresTakeTheCarriersFacing()
    {
        var s = CarryTests.Ready();
        Do(ref s, new MoveFigure(P(1), 6, H(8, 4), Carried: [new CarriedFigure(8, H(7, 3))], Facing: 2));
        Assert.Equal(2, s.Figures[6].Facing);
        Assert.Equal(2, s.Figures[8].Facing);
    }

    [Fact]
    public void Raise_FacesTheRisenFigureAwayFromTheCaster()
    {
        var s = PowerTests.Ready(PowerTests.Raise).FaceToward(1, H(4, 4));
        s = s with { Figures = s.Figures.Remove(4) };
        Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Raise, H(4, 4)));
        Assert.Equal(Facings.Toward(H(5, 4), H(4, 4)), s.Figures[4].Facing);
        Assert.Equal(3, s.Figures[4].Facing);
    }

    [Fact]
    public void Blink_AndExchange_KeepFacings()
    {
        var s = PowerTests.Ready(PowerTests.Blink);
        s = s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Facing = 1 }) };
        Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Blink, H(8, 4)));
        Assert.Equal(1, s.Figures[1].Facing);

        s = PowerTests.Ready(PowerTests.Exchange);
        s = s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Facing = 5 }).SetItem(4, s.Figures[4] with { Facing = 4 }) };
        Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Exchange, H(6, 6)));
        Assert.Equal((5, 4), (s.Figures[1].Facing, s.Figures[4].Facing));
    }
}

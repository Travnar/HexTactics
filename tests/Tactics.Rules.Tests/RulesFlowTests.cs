namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class RulesFlowTests
{
    private const string Halveth = "warden_halveth", Orra = "chainspeaker_orra", Sentinels = "gaol_sentinels";
    private const string Kesh = "kesh_brokenchain", Vell = "vell_thornwise", Skirm = "ashmark_skirmishers";

    private static GameState Flat2(ulong seed = 1) => TwoPlayer(seed, Flat(14, 10));

    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    [Fact]
    public void AllOrders_RollInitiative_StartsTurns()
    {
        var s = Flat2();
        var e1 = Do(ref s, new AssignOrders(P(0), new[] { U(0, Halveth), U(0, Orra), U(0, Halveth) }));
        Assert.Equal(Phase.AssignOrders, s.Phase);
        Assert.Equal(new GameEvent[] { new OrdersCommitted(P(0)) }, e1);
        var e2 = Do(ref s, new AssignOrders(P(1), new[] { U(1, Kesh), U(1, Kesh), U(1, Vell) }));
        Assert.Equal(Phase.Turns, s.Phase);
        var init = e2.OfType<InitiativeRolled>().Single();
        Assert.Equal(2, init.TurnOrder.Count);
        Assert.Equal(s.TurnOrder, init.TurnOrder);
        var started = e2.OfType<TurnStarted>().Single();
        Assert.Equal(s.ActivePlayer, started.Player);
        Assert.Equal(0, started.OrderIndex);
        Assert.Equal(s.Orders[s.ActivePlayer][0], s.Current!.UnitId);
    }

    [Fact]
    public void Initiative_OrdersByRoll_TiedPlayersAdjacent()
    {
        bool sawTie = false;
        for (ulong seed = 1; seed < 400; seed++)
        {
            var s = GameSetup.Create(Flat(12, 10, zones: 3), Cards, Armies, Slots("ironbound", "unfettered", "ironbound"), seed);
            var ev = AllOrders(ref s, Three(Halveth), Three(Kesh), Three(Halveth));
            var init = ev.OfType<InitiativeRolled>().Single();
            var order = init.TurnOrder.ToList();
            for (int i = 1; i < order.Count; i++)
                Assert.True(init.Rolls[order[i - 1]] >= init.Rolls[order[i]]);
            if (init.Rolls.Values.Distinct().Count() < 3) sawTie = true;
        }
        Assert.True(sawTie, "expected at least one tie in 400 seeds");
    }

    [Fact]
    public void Turns_Alternate_IThenIIThenIII()
    {
        var s = Flat2();
        var events = AllOrders(ref s, new[] { Halveth, Orra, Sentinels }, new[] { Kesh, Vell, Skirm });
        var first = s.TurnOrder[0];
        var second = s.TurnOrder[1];
        for (int i = 0; i < 6; i++) events.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
        var turns = events.OfType<TurnStarted>().Select(t => (t.Player, t.OrderIndex)).ToList();
        Assert.Equal(new[] { (first, 0), (second, 0), (first, 1), (second, 1), (first, 2), (second, 2) }, turns);
        Assert.Contains(new RoundEnded(1), events);
        Assert.Equal(Phase.AssignOrders, s.Phase);
        Assert.Equal(2, s.Round);
        Assert.Empty(s.Orders);
    }

    [Fact]
    public void Turn_ForDestroyedUnit_IsSkipped()
    {
        var s = Flat2();
        AllOrders(ref s, new[] { Halveth, Orra, Halveth }, Three(Kesh));
        // Orra dies before her turn (test shortcut)
        s = s with { Figures = s.Figures.Remove(2) };
        var events = new List<GameEvent>();
        while (s.Phase == Phase.Turns) events.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
        Assert.Contains(new TurnSkipped(P(0), 1, U(0, Orra)), events);
        Assert.Equal(2, events.OfType<TurnStarted>().Count(t => t.Player == P(0)));
    }

    [Fact]
    public void UnitWithTwoMarkers_ActivatesTwice_StateResets()
    {
        var s = Flat2();
        AllOrders(ref s, new[] { Halveth, Halveth, Orra }, Three(Kesh));
        EndUntilActive(ref s, P(0));
        var start = s.Figures[1].Hex;
        var dest1 = Movement.Reachable(s, 1, false).Keys.OrderBy(h => (h.Q, h.R)).First();
        Do(ref s, new MoveFigure(P(0), 1, dest1));
        Do(ref s, new EndActivation(P(0)));
        EndUntilActive(ref s, P(0));
        Assert.Equal(U(0, Halveth), s.Current!.UnitId);
        Assert.Empty(s.Current.Moved);
        var dest2 = Movement.Reachable(s, 1, false).Keys.First(h => h != start);
        Do(ref s, new MoveFigure(P(0), 1, dest2));
        Assert.Equal(dest2, s.Figures[1].Hex);
    }

    private static GameState HalvethTurnNextToKesh(ulong seed = 1, int halvethWounds = 0)
    {
        var s = Flat2(seed);
        AllOrders(ref s, Three(Halveth), Three(Kesh));
        EndUntilActive(ref s, P(0));
        s = s.Place(1, 5, 5).Place(6, 6, 5).FaceToward(1, H(6, 5)).FaceToward(6, H(5, 5));
        s = s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Wounds = halvethWounds }) };
        return s;
    }

    [Fact]
    public void Move_AfterAttack_Rejected()
    {
        var s = HalvethTurnNextToKesh();
        Do(ref s, new AttackFigure(P(0), 1, 6));
        Reject(s, new MoveFigure(P(0), 1, H(4, 5)));
        Reject(s, new AttackFigure(P(0), 1, 6));
    }

    [Fact]
    public void Squad_EachFigureMovesThenAttacksOnce()
    {
        var s = Flat2();
        AllOrders(ref s, Three(Sentinels), Three(Kesh));
        EndUntilActive(ref s, P(0));
        s = s.Place(3, 5, 5).Place(4, 3, 3).Place(5, 2, 2).Place(6, 7, 5);
        Do(ref s, new MoveFigure(P(0), 3, H(6, 5)));
        Reject(s, new MoveFigure(P(0), 3, H(5, 5)));
        Do(ref s, new MoveFigure(P(0), 4, H(3, 4)));
        Do(ref s, new AttackFigure(P(0), 3, 6));
        Reject(s, new AttackFigure(P(0), 3, 6));
        Reject(s, new MoveFigure(P(0), 5, H(2, 3)));
        Reject(s, new MoveFigure(P(0), 1, H(2, 3))); // not part of the active unit
    }

    [Fact]
    public void Disengage_AppliesWoundsWithoutDefense()
    {
        for (ulong seed = 1; seed < 50; seed++)
        {
            var s = HalvethTurnNextToKesh(seed);
            var events = Do(ref s, new MoveFigure(P(0), 1, H(3, 5)));
            var strike = events.OfType<DisengageStruck>().Single();
            Assert.Equal(6, strike.StrikerId);
            Assert.Equal(1, strike.MoverId);
            Assert.Single(strike.Faces);
            Assert.Equal(Dice.Blades(strike.Faces), strike.Wounds);
            Assert.Equal(strike.Wounds, s.Figures[1].Wounds);
        }
    }

    [Fact]
    public void DisengageKill_StopsMovementAndChecksVictory()
    {
        for (ulong seed = 1; seed < 100; seed++)
        {
            var s = HalvethTurnNextToKesh(seed, halvethWounds: 4).Only(1, 6);
            var events = Do(ref s, new MoveFigure(P(0), 1, H(2, 5)));
            if (events.OfType<DisengageStruck>().Single().Wounds == 0) continue;
            Assert.False(s.Figures.ContainsKey(1));
            Assert.Contains(new FigureDestroyed(1), events);
            Assert.DoesNotContain(events.OfType<FigureMoved>(), m => m.Path.Contains(H(4, 5)));
            Assert.Contains(new PlayerEliminated(P(0)), events);
            Assert.Contains(new GameEnded(new TeamId(1), false), events);
            Assert.Equal(Phase.GameOver, s.Phase);
            return;
        }
        Assert.Fail("no seed produced a disengage wound");
    }

    [Fact]
    public void Attack_ResolvesDiceAndWounds()
    {
        var s = HalvethTurnNextToKesh(3);
        var events = Do(ref s, new AttackFigure(P(0), 1, 6));
        var a = events.OfType<AttackResolved>().Single();
        Assert.Equal(3, a.AttackFaces.Count);
        Assert.Equal(2, a.DefenseFaces.Count);
        Assert.Equal(Combat.Wounds(Dice.Blades(a.AttackFaces), Dice.Shields(a.DefenseFaces)), a.Wounds);
        Assert.Equal(a.Wounds, s.Figures[6].Wounds);
        if (a.Wounds > 0) Assert.Contains(new FigureWounded(6, a.Wounds, 6 - a.Wounds), events);
    }

    [Fact]
    public void LastFigureDies_GameEndsWithWinner()
    {
        for (ulong seed = 1; seed < 200; seed++)
        {
            var s = HalvethTurnNextToKesh(seed).Only(1, 6);
            s = s with { Figures = s.Figures.SetItem(6, s.Figures[6] with { Wounds = 5 }) };
            var events = Do(ref s, new AttackFigure(P(0), 1, 6));
            if (events.OfType<AttackResolved>().Single().Wounds == 0) continue;
            Assert.Contains(new FigureDestroyed(6), events);
            Assert.Equal(new GameEnded(new TeamId(0), false), events.Last());
            Assert.Equal(new TeamId(0), s.WinningTeam);
            Reject(s, new EndActivation(P(0)));
            return;
        }
        Assert.Fail("no kill found");
    }

    [Fact]
    public void RoundLimit_MoreLifeWins()
    {
        var s = Flat2() with { Round = Constants.MaxRounds };
        s = s with { Figures = s.Figures.SetItem(6, s.Figures[6] with { Wounds = 3 }) };
        AllOrders(ref s, Three(Halveth), Three(Kesh));
        var events = new List<GameEvent>();
        while (s.Phase == Phase.Turns) events.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
        Assert.Equal(Phase.GameOver, s.Phase);
        Assert.Equal(new GameEnded(new TeamId(0), false), events.Last());
    }

    [Fact]
    public void RoundLimit_EqualLife_IsDraw()
    {
        var s = GameSetup.Create(Flat(14, 10), Cards, Armies, Slots("ironbound", "ironbound"), 1) with { Round = Constants.MaxRounds };
        AllOrders(ref s, Three(Halveth), Three(Halveth));
        var events = new List<GameEvent>();
        while (s.Phase == Phase.Turns) events.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
        Assert.Equal(new GameEnded(null, true), events.Last());
        Assert.True(s.IsDraw);
    }

    [Fact]
    public void WrongPlayerOrPhase_IsRejected_StateUnchanged()
    {
        var s = Flat2();
        Reject(s, new MoveFigure(P(0), 1, H(1, 1)));
        Reject(s, new EndActivation(P(0)));
        Reject(s, new AssignOrders(P(0), new[] { U(0, Halveth), U(0, Halveth) }));        // too few
        Reject(s, new AssignOrders(P(0), new[] { U(1, Kesh), U(0, Halveth), U(0, Halveth) })); // enemy unit
        Reject(s, new AssignOrders(P(5), Three(U(0, Halveth))));                             // no such seat
        Do(ref s, new AssignOrders(P(0), Three(U(0, Halveth))));
        Reject(s, new AssignOrders(P(0), Three(U(0, Halveth))));                             // twice
        Do(ref s, new AssignOrders(P(1), Three(U(1, Kesh))));
        var inactive = s.ActivePlayer == P(0) ? P(1) : P(0);
        Reject(s, new EndActivation(inactive));
        Reject(s, new AssignOrders(P(0), Three(U(0, Halveth))));
        Reject(s, new MoveFigure(s.ActivePlayer, 999, H(1, 1)));
    }

    [Fact]
    public void SameSeedSameCommands_SameEvents()
    {
        string Run()
        {
            var s = HalvethTurnNextToKesh(11);
            var ev = new List<GameEvent>();
            ev.AddRange(Do(ref s, new AttackFigure(P(0), 1, 6)));
            ev.AddRange(Do(ref s, new EndActivation(P(0))));
            while (s.Phase == Phase.Turns) ev.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
            return Json(ev) + s.Rng;
        }
        Assert.Equal(Run(), Run());
    }

    [Fact]
    public void FourPlayers_TurnOrderAndElimination()
    {
        var s = GameSetup.Create(Flat(12, 10, zones: 4), Cards, Armies, Slots("ironbound", "unfettered", "ironbound", "unfettered"), 5);
        var events = AllOrders(ref s, Three(Halveth), Three(Kesh), Three(Halveth), Three(Kesh));
        Assert.Equal(4, s.TurnOrder.Length);
        Assert.Equal(4, s.TurnOrder.Distinct().Count());
        // seat 2 is wiped out (test shortcut) before acting
        s = s with { Figures = s.Figures.RemoveRange(s.LivingFigures(P(2)).Select(f => f.Id).ToList()) };
        while (s.Phase == Phase.Turns) events.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
        Assert.Equal(9, events.OfType<TurnStarted>().Count());
        Assert.Equal(3, events.OfType<TurnSkipped>().Count(t => t.Player == P(2)));
        // next round: seat 2 needs no orders, and is not in the turn order
        AllOrders(ref s, Three(Halveth), Three(Kesh), null!, Three(Kesh));
        Assert.Equal(Phase.Turns, s.Phase);
        Assert.DoesNotContain(P(2), s.TurnOrder);
        Reject(s, new AssignOrders(P(2), Three(U(2, Halveth))));
    }

    [Fact]
    public void ThreePlayers_LastTeamStandingWins()
    {
        for (ulong seed = 1; seed < 200; seed++)
        {
            var s = GameSetup.Create(Flat(12, 10, zones: 3), Cards, Armies, Slots("ironbound", "unfettered", "unfettered"), seed);
            // leave Halveth (seat 0), one Kesh (seat 1, nearly dead); seat 2 already wiped
            int kesh1 = s.Units[U(1, Kesh)].FigureIds[0];
            s = s.Only(1, kesh1).Place(1, 5, 5).Place(kesh1, 6, 5);
            s = s with { Figures = s.Figures.SetItem(kesh1, s.Figures[kesh1] with { Wounds = 5 }) };
            AllOrders(ref s, Three(Halveth), Three(Kesh), null!);
            EndUntilActive(ref s, P(0));
            var events = Do(ref s, new AttackFigure(P(0), 1, kesh1));
            if (events.OfType<AttackResolved>().Single().Wounds == 0) continue;
            Assert.Equal(new GameEnded(new TeamId(0), false), events.Last());
            return;
        }
        Assert.Fail("no kill found");
    }

    [Fact]
    public void Teammates_AreNotEnemies()
    {
        var slots = new[]
        {
            new PlayerSlot(P(0), new TeamId(0), "ironbound", 0), new PlayerSlot(P(1), new TeamId(1), "unfettered", 1),
            new PlayerSlot(P(2), new TeamId(0), "unfettered", 2), new PlayerSlot(P(3), new TeamId(1), "ironbound", 3),
        };
        var s = GameSetup.Create(Flat(12, 10, zones: 4), Cards, Armies, slots, 2);
        AllOrders(ref s, Three(Halveth), Three(Kesh), Three(Kesh), Three(Halveth));
        EndUntilActive(ref s, P(0));
        int ally = s.Units[U(2, Kesh)].FigureIds[0];
        s = s.Place(1, 5, 5).Place(ally, 6, 5);
        Reject(s, new AttackFigure(P(0), 1, ally));
        var events = Do(ref s, new MoveFigure(P(0), 1, H(7, 5))); // through the ally
        Assert.Empty(events.OfType<DisengageStruck>());
        Assert.Equal(H(7, 5), s.Figures[1].Hex);
    }
}

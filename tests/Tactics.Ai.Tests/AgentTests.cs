using System.Collections.Immutable;
using System.Diagnostics;

namespace Tactics.Ai.Tests;
using static TestGames;
using static Driver;

public class AgentTests
{
    private static Dictionary<PlayerId, IAgent> Agents(int n, Func<int, IAgent>? make = null) =>
        Enumerable.Range(0, n).ToDictionary(i => P(i), i => make?.Invoke(i) ?? new GreedyAgent((ulong)(i + 1)));

    [Fact]
    public void Odds_KnownValues()
    {
        Assert.Equal(0.5, Odds.ExpectedWounds(1, 0), 6);
        Assert.Equal(0.375, Odds.ExpectedWounds(2, 2), 6);
        Assert.Equal(0.0, Odds.ExpectedWounds(0, 3), 6);
        Assert.Equal(1.5, Odds.ExpectedWounds(3, 0), 6);
        var dist = Odds.WoundDistribution(2, 2);
        Assert.Equal(1.0, dist.Sum(), 6);
        Assert.Equal(0.0625, dist[2], 6);
        Assert.Equal(0.25, dist[1], 6);
        Assert.Equal(0.6875, dist[0], 6);
    }

    [Fact]
    public void Agent_OnlyIssuesLegalCommands()
    {
        var (final, commands) = MatchRunner.Run(TwoPlayer(3), Agents(2));
        Assert.Equal(Phase.GameOver, final.Phase);
        Assert.True(commands > 10);
    }

    private sealed class CheckingAgent(IAgent inner) : IAgent
    {
        public int Calls;

        public Command Decide(GameState view, PlayerId me)
        {
            Calls++;
            Assert.Equal(new Rng(0), view.Rng);
            foreach (var (p, orders) in view.Orders)
            {
                if (p == me) continue;
                for (int k = view.RevealedCount[p]; k < orders.Length; k++) Assert.Equal(PlayerView.Hidden, orders[k]);
            }
            return inner.Decide(view, me);
        }
    }

    [Fact]
    public void Agent_NeverSeesHiddenOrders()
    {
        var a = new CheckingAgent(new GreedyAgent(1));
        var b = new CheckingAgent(new GreedyAgent(2));
        MatchRunner.Run(TwoPlayer(8), new Dictionary<PlayerId, IAgent> { [P(0)] = a, [P(1)] = b });
        Assert.True(a.Calls > 0 && b.Calls > 0);
    }

    [Fact]
    public void Agent_WithNoOptions_EndsActivation()
    {
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Current = s.Current! with { Moved = ImmutableHashSet.Create(1) } };
        Assert.Equal(new EndActivation(P(0)), new GreedyAgent(1).Decide(PlayerView.For(s, P(0)), P(0)));
    }

    [Fact]
    public void Agent_NeverAttacksWhatItCantSee()
    {
        // Halveth has moved and faces east; Kesh stands right behind it.
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s.Only(1, 6).Place(1, 5, 5).Place(6, 4, 5).Face(1, 0);
        s = s with { Current = s.Current! with { Moved = ImmutableHashSet.Create(1) } };
        var c = new GreedyAgent(1).Decide(PlayerView.For(s, P(0)), P(0));
        Assert.False(c is AttackFigure { TargetId: 6 }, $"{c}");
    }

    [Fact]
    public void Agent_FacesTheThreatWhenItLands()
    {
        // Halveth faces north with Kesh two hexes west; wherever it goes, it ends facing Kesh.
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s.Only(1, 6).Place(1, 5, 5).Place(6, 3, 5).FaceToward(1, Hex.FromOffsetOddR(5, 0));
        var c = Assert.IsType<MoveFigure>(new GreedyAgent(1).Decide(PlayerView.For(s, P(0)), P(0)));
        Do(ref s, c);
        Assert.True(Facings.Sees(s, s.Figures[1], s.Figures[6]), $"{c} left Kesh behind");
    }

    [Fact]
    public void Agent_FinishesASeededGame_WithNoRejectedCommands()
    {
        // MatchRunner throws on any command the rules reject.
        var (final, _) = MatchRunner.Run(TwoPlayer(5, Ridge), Agents(2));
        Assert.Equal(Phase.GameOver, final.Phase);
    }

    /// <summary>
    /// Halveth at (5,5) facing east, walled in by tall columns on every side (but the west, if <paramref name="westOpen"/>);
    /// Kesh at <paramref name="keshAt"/>, west of it.
    /// </summary>
    private static GameState WalledIn(Hex keshAt, bool westOpen = true)
    {
        var halveth = Hex.FromOffsetOddR(5, 5);
        Hex? open = westOpen ? halveth + Hex.Directions[3] : null;
        var board = Flat(14, 10, heightAt: (c, r) =>
        {
            var h = Hex.FromOffsetOddR(c, r);
            return h.DistanceTo(halveth) == 1 && h != open ? 5 : 0;
        });
        var s = TwoPlayer(1, board);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s.Only(1, 6).Place(1, halveth).Place(6, keshAt).Face(1, 0).FaceToward(6, halveth);
    }

    /// <summary>The commands the opponent issues for the active unit, applied in turn, up to its EndActivation.</summary>
    private static List<Command> Activation(ref GameState s)
    {
        var issued = new List<Command>();
        var agent = new GreedyAgent(1);
        for (int i = 0; i < 10; i++)
        {
            var c = agent.Decide(PlayerView.For(s, P(0)), P(0));
            issued.Add(c);
            if (c is EndActivation) break;
            Do(ref s, c);
            if (s.Phase == Phase.GameOver) break;
        }
        return issued;
    }

    [Fact]
    public void Agent_TurnsToAttack_WhenItStandsStill()
    {
        // Kesh stands on the one open hex, right behind Halveth: Halveth can't go anywhere, but it can turn and strike.
        var s = WalledIn(Hex.FromOffsetOddR(4, 5));
        Assert.Empty(Movement.Reachable(s, 1, false));
        var before = s;
        var issued = Activation(ref s);
        var turn = Assert.IsType<TurnFigure>(issued[0]);
        Assert.Equal(1, turn.FigureId);
        Assert.True(Facings.InFront(before.Figures[1].Hex, turn.Facing, before.Figures[6].Hex));
        Assert.Equal(new AttackFigure(P(0), 1, 6), issued[1]);
    }

    [Fact]
    public void Agent_TurnsToFaceAThreat_WhenItWontMove()
    {
        // Kesh three hexes west can reach Halveth next turn; Halveth is walled in, so it turns to face him.
        var s = WalledIn(Hex.FromOffsetOddR(2, 5), westOpen: false);
        Assert.Empty(Movement.Reachable(s, 1, false));
        var issued = Activation(ref s);
        Assert.Contains(issued, c => c is TurnFigure);
        Assert.True(Facings.Sees(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void Agent_DoesNotTurnForNothing()
    {
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s.Only(1, 6).Place(1, 1, 1).Place(6, 12, 8);
        Assert.DoesNotContain(Activation(ref s), c => c is TurnFigure);
    }

    [Fact]
    public void Agent_TakesAvailableKill()
    {
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s.Only(1, 6, 8).Place(1, 5, 5).Place(6, 6, 5).Place(8, 4, 5);
        var agent = new GreedyAgent(1);
        for (int i = 0; i < 5; i++)
        {
            var c = agent.Decide(PlayerView.For(s, P(0)), P(0));
            if (c is AttackFigure a) { Assert.Equal(8, a.TargetId); return; }
            Assert.IsType<MoveFigure>(c);
            Do(ref s, c);
        }
        Assert.Fail("agent never attacked");
    }

    /// <summary>A flat 14x10 ground map loaded from JSON, with lava on the listed hexes.</summary>
    private static Board LavaMap(params Hex[] lava) => TerrainMap('L', lava);

    /// <summary>A flat 14x10 ground map loaded from JSON, with ice on the listed hexes.</summary>
    private static Board IceMap(params Hex[] ice) => TerrainMap('I', ice);

    /// <summary>A flat 14x10 ground map loaded from JSON, with the terrain letter <paramref name="letter"/> on the listed hexes.</summary>
    private static Board TerrainMap(char letter, Hex[] hexes)
    {
        string Grid(Func<int, int, char> at) =>
            "[" + string.Join(",", Enumerable.Range(0, 10).Select(r =>
                "\"" + new string(Enumerable.Range(0, 14).Select(c => at(c, r)).ToArray()) + "\"")) + "]";
        string Zone(int row) => "[" + string.Join(",", Enumerable.Range(0, 14).Select(c => $"[{c},{row}]")) + "]";
        return BoardLoader.FromJson(
            $$"""{ "name": "Terrain", "heights": {{Grid((_, _) => '0')}}, "terrain": {{Grid((c, r) => hexes.Contains(Hex.FromOffsetOddR(c, r)) ? letter : 'G')}}, "startZones": [{{Zone(0)}}, {{Zone(9)}}] }""");
    }

    [Fact]
    public void Agent_AvoidsEndingOnLava_WhenEqualAlternative()
    {
        GameState Setup(Board board)
        {
            var s = TwoPlayer(1, board);
            AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
            EndUntilActive(ref s, P(0));
            return s.Only(1, 6).Place(1, 2, 5).Place(6, 5, 5);
        }
        var kesh = Hex.FromOffsetOddR(5, 5);

        // on plain ground Halveth closes to a hex next to Kesh; several such hexes score the same
        var plain = Setup(LavaMap());
        var first = Assert.IsType<MoveFigure>(new GreedyAgent(1).Decide(PlayerView.For(plain, P(0)), P(0)));
        Assert.Equal(1, first.Destination.DistanceTo(kesh));

        // make exactly that hex lava: the agent picks an otherwise-equal ground hex instead
        var lava = Setup(LavaMap(first.Destination));
        var second = Assert.IsType<MoveFigure>(new GreedyAgent(1).Decide(PlayerView.For(lava, P(0)), P(0)));
        Assert.NotEqual(first.Destination, second.Destination);
        Assert.Equal(Terrain.Ground, lava.Board.Tiles[second.Destination].Terrain);
        Assert.Equal(1, second.Destination.DistanceTo(kesh));
        Assert.Equal(second.UseLeap, first.UseLeap);
    }

    [Fact]
    public void Agent_PrefersGroundOverIce_WhenEqualAlternative()
    {
        GameState Setup(Board board)
        {
            var s = TwoPlayer(1, board);
            AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
            EndUntilActive(ref s, P(0));
            return s.Only(1, 6).Place(1, 2, 5).Place(6, 5, 5);
        }
        var kesh = Hex.FromOffsetOddR(5, 5);

        // on plain ground Halveth closes to a hex next to Kesh; several such hexes score the same
        var plain = Setup(IceMap());
        var first = Assert.IsType<MoveFigure>(new GreedyAgent(1).Decide(PlayerView.For(plain, P(0)), P(0)));
        Assert.Equal(1, first.Destination.DistanceTo(kesh));

        // make exactly that hex ice (a defense die less while standing on it): the agent picks an otherwise-equal ground hex
        var ice = Setup(IceMap(first.Destination));
        var second = Assert.IsType<MoveFigure>(new GreedyAgent(1).Decide(PlayerView.For(ice, P(0)), P(0)));
        Assert.NotEqual(first.Destination, second.Destination);
        Assert.Equal(Terrain.Ground, ice.Board.Tiles[second.Destination].Terrain);
        Assert.Equal(1, second.Destination.DistanceTo(kesh));
        Assert.Equal(second.UseLeap, first.UseLeap);
    }

    [Fact]
    public void Agent_AssignsOwnLivingUnits()
    {
        var s = TwoPlayer(2);
        var c = Assert.IsType<AssignOrders>(new GreedyAgent(1).Decide(PlayerView.For(s, P(1)), P(1)));
        Assert.Equal(3, c.UnitIds.Count);
        Assert.All(c.UnitIds, id => Assert.Equal(P(1), s.Units[id].Owner));
    }

    [Fact]
    public void Agent_RaisesAFallenSquadFigure_WhenNothingIsInReach()
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["warden_halveth"] = cards["warden_halveth"].AddAbility(
            new CardAbility(Abilities.Raise, "Rekindle", "", new AbilitySettings(System.Collections.Immutable.ImmutableDictionary<string, string>.Empty)));
        var s = GameSetup.Create(Flat(14, 10), cards, Armies, Slots("ironbound", "unfettered"), 1);
        s = s with { Figures = s.Figures.Remove(4) }; // a Sentinel has fallen
        Do(ref s, new AssignOrders(P(0), new[] { "0:warden_halveth", "0:warden_halveth", "0:warden_halveth" }));
        Do(ref s, new AssignOrders(P(1), new[] { "1:kesh_brokenchain", "1:kesh_brokenchain", "1:kesh_brokenchain" }));
        while (s.ActivePlayer != P(0)) Do(ref s, new EndActivation(s.ActivePlayer));
        var agent = new GreedyAgent(1);
        var events = new List<GameEvent>();
        for (int i = 0; i < 10 && s.Phase == Phase.Turns && s.ActivePlayer == P(0); i++)
        {
            var c = agent.Decide(PlayerView.For(s, P(0)), P(0));
            events.AddRange(Do(ref s, c));
            if (c is EndActivation) break;
        }
        Assert.Contains(events, e => e is FigureRaised r && r.FigureId == 4);
    }

    [Fact]
    public void Agent_PlaysALargeFigure_ThroughARound()
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["warden_halveth"] = cards["warden_halveth"] with { Size = 2 };
        cards["kesh_brokenchain"] = cards["kesh_brokenchain"] with { Size = 2, Abilities = [] };
        var s = GameSetup.Create(Flat(14, 10), cards, Armies, Slots("ironbound", "unfettered"), 3);
        var start = (s.Figures[1].Hex, s.Figures[1].Tail);
        Do(ref s, new AssignOrders(P(0), new[] { "0:warden_halveth", "0:warden_halveth", "0:warden_halveth" }));
        Do(ref s, new AssignOrders(P(1), new[] { "1:kesh_brokenchain", "1:kesh_brokenchain", "1:kesh_brokenchain" }));
        var agents = new[] { new GreedyAgent(1), new GreedyAgent(2) };
        for (int i = 0; i < 200 && s.Phase == Phase.Turns; i++)
        {
            var p = s.ActivePlayer;
            Do(ref s, agents[p.Index].Decide(PlayerView.For(s, p), p));
            foreach (var f in s.Figures.Values.Where(f => f.IsLarge))
            {
                Assert.Equal(1, f.Hex.DistanceTo(f.Tail!.Value));
                Assert.Equal(f, s.FigureAt(f.Tail.Value));
            }
        }
        Assert.NotEqual(start, (s.Figures[1].Hex, s.Figures[1].Tail));
    }

    [Fact]
    public void Agent_CarriesItsSkirmishersTowardTheEnemy()
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["kesh_brokenchain"] = cards["kesh_brokenchain"].AddAbility(new CardAbility(Abilities.Carry, "Haul", "",
            AbilitySettings.Of(("maxFigures", 2), ("cards", "ashmark_skirmishers"))));
        var s = GameSetup.Create(Flat(14, 10), cards, Armies, Slots("ironbound", "unfettered"), 1);
        Do(ref s, new AssignOrders(P(0), new[] { "0:warden_halveth", "0:warden_halveth", "0:warden_halveth" }));
        Do(ref s, new AssignOrders(P(1), new[] { "1:kesh_brokenchain", "1:kesh_brokenchain", "1:kesh_brokenchain" }));
        while (s.ActivePlayer != P(1)) Do(ref s, new EndActivation(s.ActivePlayer));
        // Kesh at (6,8) with Skirmishers either side of him; the enemy waits up at row 1.
        Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);
        var at = new Dictionary<int, Hex> { [6] = H(6, 8), [7] = H(1, 9), [8] = H(5, 8), [9] = H(7, 8), [10] = H(12, 9) };
        foreach (var (id, hex) in at) s = s with { Figures = s.Figures.SetItem(id, s.Figures[id] with { Hex = hex }) };
        Assert.Equal(new[] { 8, 9 }, Carrying.Eligible(s, s.Figures[6]).Select(f => f.Id));
        var move = Assert.IsType<MoveFigure>(new GreedyAgent(1).Decide(PlayerView.For(s, P(1)), P(1)));
        Assert.Equal(6, move.FigureId);
        Assert.NotNull(move.Carried);
        Assert.NotEmpty(move.Carried!);
        var events = Do(ref s, move);
        Assert.Equal(move.Carried!.Count, events.OfType<FigureCarried>().Count());
    }

    [Fact]
    public void Agent_PlacesAFeint_OnAUnitWithNoRealOrderWhenThereIsOne()
    {
        var s = TwoPlayer(2);
        for (ulong seed = 1; seed <= 10; seed++)
        {
            var c = Assert.IsType<AssignOrders>(new GreedyAgent(seed).Decide(PlayerView.For(s, P(1)), P(1)));
            Assert.NotNull(c.Feint);
            Assert.Equal(P(1), s.Units[c.Feint!].Owner);
            bool idleExists = s.Units.Values.Any(u => u.Owner == P(1) && !c.UnitIds.Contains(u.Id));
            if (idleExists) Assert.DoesNotContain(c.Feint, c.UnitIds);
            Assert.True(GameRules.Apply(s, c).Ok);
        }
    }

    [Fact]
    [Trait("Category", "Slow")]
    public void Smoke_200SeededAiVsAiMatches_AllTerminate()
    {
        var wins = new int[3];
        for (ulong seed = 1; seed <= 200; seed++)
        {
            var (final, _) = MatchRunner.Run(TwoPlayer(seed), Agents(2, i => new GreedyAgent(seed * 10 + (ulong)i)));
            Assert.Equal(Phase.GameOver, final.Phase);
            wins[final.WinningTeam?.Index ?? 2]++;
        }
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "balance.txt"), $"ironbound {wins[0]}, unfettered {wins[1]}, draws {wins[2]}");
    }

    [Fact]
    [Trait("Category", "Slow")]
    public void Smoke_MultiPlayer_AllTerminate()
    {
        var ridge = Ridge;
        for (ulong seed = 1; seed <= 50; seed++)
        {
            var three = GameSetup.Create(ridge, Cards, Armies, Slots("ironbound", "unfettered", "ironbound"), seed);
            Assert.Equal(Phase.GameOver, MatchRunner.Run(three, Agents(3)).Final.Phase);
            var four = GameSetup.Create(ridge, Cards, Armies, Slots("ironbound", "unfettered", "unfettered", "ironbound"), seed);
            Assert.Equal(Phase.GameOver, MatchRunner.Run(four, Agents(4)).Final.Phase);
            var teams = new[]
            {
                new PlayerSlot(P(0), new TeamId(0), "ironbound", 0), new PlayerSlot(P(1), new TeamId(1), "unfettered", 1),
                new PlayerSlot(P(2), new TeamId(0), "unfettered", 2), new PlayerSlot(P(3), new TeamId(1), "ironbound", 3),
            };
            var twoVTwo = GameSetup.Create(ridge, Cards, Armies, teams, seed);
            var end = MatchRunner.Run(twoVTwo, Agents(4)).Final;
            Assert.Equal(Phase.GameOver, end.Phase);
        }
        var big = EightZoneBoard();
        for (ulong seed = 1; seed <= 10; seed++)
        {
            var eight = GameSetup.Create(big, Cards, Armies,
                Slots(Enumerable.Range(0, 8).Select(i => i % 2 == 0 ? "ironbound" : "unfettered").ToArray()), seed);
            Assert.Equal(Phase.GameOver, MatchRunner.Run(eight, Agents(8), maxCommands: 20000).Final.Phase);
        }
    }

    [Fact]
    [Trait("Category", "Slow")]
    public void Smoke_DraftedArmies_AllTerminate()
    {
        var ridge = Ridge;
        var cards = Cards;
        for (ulong seed = 1; seed <= 60; seed++)
        {
            var armies = new Dictionary<string, Army>(Armies);
            for (int i = 0; i < 2; i++)
            {
                int zone = ridge.StartZones[i].Count;
                var ids = ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, zone, seed + (ulong)(i * 1000));
                Assert.NotEmpty(ids);
                armies[$"draft-{i}"] = new Army($"draft-{i}", $"Draft {i}", ids);
            }
            var start = GameSetup.Create(ridge, cards, armies, Slots("draft-0", "draft-1"), seed);
            Assert.Equal(Phase.GameOver, MatchRunner.Run(start, Agents(2, i => new GreedyAgent(seed * 10 + (ulong)i))).Final.Phase);
        }
    }

    [Fact]
    [Trait("Category", "Slow")]
    public void Smoke_Emberfrost_DraftedArmies_AllTerminate()
    {
        var map = Emberfrost;
        var cards = Cards;
        var rounds = new List<int>();
        for (ulong seed = 1; seed <= 30; seed++)
        {
            var armies = new Dictionary<string, Army>(Armies);
            for (int i = 0; i < 2; i++)
            {
                int zone = map.StartZones[i].Count;
                var ids = ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, zone, seed + (ulong)(i * 1000));
                Assert.NotEmpty(ids);
                armies[$"draft-{i}"] = new Army($"draft-{i}", $"Draft {i}", ids);
            }
            var start = GameSetup.Create(map, cards, armies, Slots("draft-0", "draft-1"), seed);
            var final = MatchRunner.Run(start, Agents(2, i => new GreedyAgent(seed * 10 + (ulong)i))).Final;
            Assert.Equal(Phase.GameOver, final.Phase);
            rounds.Add(Math.Min(final.Round, Constants.MaxRounds));
        }
        File.WriteAllText(Path.Combine(AppContext.BaseDirectory, "emberfrost.txt"),
            $"rounds: {string.Join(" ", rounds)}; ended before the round limit: {rounds.Count(r => r < Constants.MaxRounds)} of {rounds.Count}");
    }

    /// <summary>24×24 board with 8 start zones around the edge.</summary>
    private static Board EightZoneBoard()
    {
        var flat = Flat(24, 24, zones: 1, heightAt: (c, r) => (c / 4 + r / 4) % 3);
        var zones = new List<IReadOnlyList<Hex>>();
        var anchors = new[] { (1, 1), (11, 0), (20, 1), (21, 11), (20, 21), (11, 22), (1, 21), (0, 11) };
        foreach (var (c0, r0) in anchors)
            zones.Add(Enumerable.Range(0, 3).SelectMany(dc => Enumerable.Range(0, 2).Select(dr => Hex.FromOffsetOddR(c0 + dc, r0 + dr))).ToList());
        return new Board("Eight", flat.Tiles, zones);
    }

    [Fact]
    public void Decision_Under1Second()
    {
        long worst = 0;
        for (ulong seed = 1; seed <= 20; seed++)
        {
            var timed = new Dictionary<PlayerId, IAgent>();
            for (int i = 0; i < 2; i++) timed[P(i)] = new TimedAgent(new GreedyAgent(seed + (ulong)i), t => worst = Math.Max(worst, t));
            MatchRunner.Run(TwoPlayer(seed), timed);
        }
        Assert.True(worst < 1000, $"slowest decision took {worst} ms");
    }

    private sealed class TimedAgent(IAgent inner, Action<long> report) : IAgent
    {
        public Command Decide(GameState view, PlayerId me)
        {
            var sw = Stopwatch.StartNew();
            var c = inner.Decide(view, me);
            report(sw.ElapsedMilliseconds);
            return c;
        }
    }

    [Fact]
    public void Agent_Mender_HoldsAWeakShotToHealAFriend()
    {
        // Orra (given Mend, already moved) has Kesh in range for a weak shot, and a wounded Halveth beside her.
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("chainspeaker_orra"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"].WithAbility(Abilities.Mend)) };
        s = s.Only(1, 2, 6).Place(2, 4, 5).Place(1, 4, 6).Place(6, 8, 5);
        s = s with { Current = s.Current! with { Moved = ImmutableHashSet.Create(2) } };
        var unhurt = new GreedyAgent(1).Decide(PlayerView.For(s, P(0)), P(0));
        Assert.IsType<AttackFigure>(unhurt);

        s = s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Wounds = 1 }) };
        Assert.Equal(new EndActivation(P(0)), new GreedyAgent(1).Decide(PlayerView.For(s, P(0)), P(0)));
    }

    [Fact]
    public void Agent_BreathesDownALineOfEnemies_NotIntoFriends()
    {
        // Orra breathes a line of 3 (3 dice). East: Kesh, Vell and a skirmisher in a row. West: two of her own sentinels.
        var line = new CardAbility(Abilities.AreaAttack, "Chainfire", "", AbilitySettings.Of(("shape", "line"), ("length", 3), ("dice", 3)));
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("chainspeaker_orra"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"] with { Abilities = [line] }) };
        s = s.Only(2, 3, 4, 6, 7, 8).Place(2, 5, 5).Place(6, 6, 5).Place(7, 7, 5).Place(8, 8, 5).Place(3, 4, 5).Place(4, 3, 5);
        s = s with { Current = s.Current! with { Moved = ImmutableHashSet.Create(2) } };
        var c = Assert.IsType<UseSpecialAttack>(new GreedyAgent(1).Decide(PlayerView.For(s, P(0)), P(0)));
        Assert.Equal(Hex.FromOffsetOddR(6, 5), c.Target);
    }

    [Fact]
    public void Agent_FlyerCrossesAWallToReachAnEnemy()
    {
        // a row of trees down column 4; Kesh waits behind it. A flying Halveth goes straight over.
        var flat = Flat(14, 10);
        var tiles = flat.Tiles.ToDictionary(kv => kv.Key, kv => kv.Value.Hex.ToOffsetOddR().col == 4 ? kv.Value with { Feature = Feature.Tree } : kv.Value);
        var s = TwoPlayer(1, new Board("Tree wall", tiles, flat.StartZones));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Cards = s.Cards.SetItem("warden_halveth", s.Cards["warden_halveth"].WithAbility(Abilities.Flying)) };
        s = s.Only(1, 6).Place(1, 2, 5).Place(6, 6, 5);
        var move = Assert.IsType<MoveFigure>(new GreedyAgent(1).Decide(PlayerView.For(s, P(0)), P(0)));
        Assert.Equal(1, move.Destination.DistanceTo(Hex.FromOffsetOddR(6, 5)));
    }

    [Fact]
    public void Odds_MoreBlocksThanHits()
    {
        Assert.Equal(0.25, Odds.MoreBlocksThanHits(1, 1), 6);
        Assert.Equal(0.5, Odds.MoreBlocksThanHits(0, 1), 6);
        Assert.Equal(0.0, Odds.MoreBlocksThanHits(2, 0), 6);
        Assert.Equal(0.0, Odds.MoreBlocksThanHits(0, 0), 6);
    }
}

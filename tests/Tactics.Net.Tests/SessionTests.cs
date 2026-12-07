using Tactics.Ai;

namespace Tactics.Net.Tests;

public class SessionTests
{
    private const string Version = "test-1";
    private static readonly string Data = DataHash.Of(TestData.Read("cards.json"), TestData.Read("armies.json"));
    private static readonly string[] ArmyA = ["warden_halveth", "chainspeaker_orra", "gaol_sentinels"];
    private static readonly string[] ArmyB = ["kesh_brokenchain", "vell_thornwise", "ashmark_skirmishers"];

    /// <summary>A host, its clients, their links, and what each heard.</summary>
    private sealed class Table
    {
        public readonly InMemoryNetwork Net = new();
        public HostSession Host = null!;
        public ITransport HostT = null!;
        public readonly List<(ITransport T, ClientSession S)> Clients = [];
        public readonly Dictionary<IMatchLink, List<string>> Notices = new();
        public readonly Dictionary<IMatchLink, List<string>> Rejections = new();
        public readonly Dictionary<IMatchLink, List<string>> Endings = new();
        public readonly Dictionary<IMatchLink, bool> Waiting = new();

        public IEnumerable<IMatchLink> Links => Clients.Select(c => (IMatchLink)c.S).Prepend(Host);

        public void Listen(IMatchLink link)
        {
            Notices[link] = [];
            Rejections[link] = [];
            Endings[link] = [];
            Waiting[link] = false;
            link.Notice += n => Notices[link].Add(n);
            link.Rejected += r => { Rejections[link].Add(r); Waiting[link] = false; };
            link.Ended += e => Endings[link].Add(e);
            link.Applied += (_, _) => Waiting[link] = false;
            link.Resynced += _ => Waiting[link] = false;
        }

        public ClientSession Join(string name, string version = Version, string? data = null, IReadOnlyDictionary<string, UnitCard>? cards = null, string password = "")
        {
            var t = Net.Join();
            var s = new ClientSession(t, name, version, data ?? Data, cards ?? TestData.Cards, password);
            Clients.Add((t, s));
            Listen(s);
            Pump();
            return s;
        }

        public void Poll()
        {
            HostT.Poll();
            foreach (var (t, _) in Clients.ToList()) t.Poll();
        }

        public void Pump(int rounds = 20) { for (int i = 0; i < rounds; i++) Poll(); }
    }

    /// <summary>A host on Chainridge with <paramref name="clients"/> joined, armies set and everyone ready.</summary>
    private static Table Ready(int clients = 2, int computers = 1, string? boardJson = null, MatchRules? rules = null, string password = "")
    {
        var tb = new Table();
        tb.HostT = tb.Net.Host();
        var lobby = Lobby.Create("Host", "ridge", "Chainridge", boardJson ?? LobbyTests.RidgeJson);
        tb.Host = new HostSession(tb.HostT, Version, Data, TestData.Cards, lobby, password);
        tb.Listen(tb.Host);
        if (rules is not null) Assert.Null(tb.Host.Edit(l => l.SetRules(rules)));
        for (int i = 2; i < 1 + clients + computers; i++) Assert.Null(tb.Host.Edit(l => l.SetKind(i, SeatKind.Open)));
        for (int i = 0; i < clients; i++) tb.Join($"Guest{i + 1}", password: password);
        for (int i = 1 + clients; i < 1 + clients + computers; i++)
        {
            int seat = i;
            Assert.Null(tb.Host.Edit(l => l.SetKind(seat, SeatKind.Computer)));
            Assert.Null(tb.Host.Edit(l => l.SetArmy(seat, ArmyB, TestData.Cards)));
        }
        Assert.Null(tb.Host.Edit(l => l.SetArmy(0, ArmyA, TestData.Cards)));
        Assert.Null(tb.Host.Edit(l => l.SetReady(0, true, TestData.Cards)));
        foreach (var (_, c) in tb.Clients)
        {
            c.SetArmy(ArmyB);
            tb.Pump();
            c.SetReady(true);
        }
        tb.Pump();
        return tb;
    }

    private static Table Started(int clients = 2, int computers = 1, string? boardJson = null, MatchRules? rules = null, string password = "")
    {
        var tb = Ready(clients, computers, boardJson, rules, password);
        Assert.Null(tb.Host.StartMatch(7));
        tb.Pump();
        return tb;
    }

    /// <summary>Each link's player decides with a GreedyAgent when it's their move; the host decides for computer seats.</summary>
    private static void Play(Table tb, Func<bool> until, int maxSteps = 200000)
    {
        var agents = new Dictionary<int, GreedyAgent>();
        GreedyAgent Agent(int seat) => agents.TryGetValue(seat, out var a) ? a : agents[seat] = new GreedyAgent((ulong)seat + 11);
        for (int step = 0; step < maxSteps && !until(); step++)
        {
            foreach (var link in tb.Links)
            {
                if (tb.Waiting[link] || !Due(link.State, link.LocalSeat)) continue;
                tb.Waiting[link] = true;
                link.Propose(Agent(link.LocalSeat.Index).Decide(PlayerView.For(link.State, link.LocalSeat), link.LocalSeat));
            }
            foreach (int seat in tb.Host.ComputerSeats)
            {
                var p = new PlayerId(seat);
                if (Due(tb.Host.State, p)) tb.Host.ProposeFor(p, Agent(seat).Decide(PlayerView.For(tb.Host.State, p), p));
            }
            tb.Poll();
        }
        Assert.True(until(), "the game didn't get there");
    }

    private static bool Due(GameState s, PlayerId p) => s.Phase switch
    {
        Phase.AssignOrders => !s.IsEliminated(p) && !s.Orders.ContainsKey(p),
        Phase.Turns => s.ActivePlayer == p,
        _ => false,
    };

    private static void AllAgree(Table tb)
    {
        var hashes = tb.Links.Select(l => StateHash.Of(l.State)).Distinct().ToList();
        Assert.Single(hashes);
        Assert.All(tb.Links, l => Assert.DoesNotContain("Out of step with the host", tb.Notices[l]));
    }

    [Fact]
    public void VersionMismatch_IsRefused()
    {
        var tb = Ready(clients: 0, computers: 1);
        var c = tb.Join("Late", version: "other");
        Assert.Equal(["The host has a different version of the game"], tb.Endings[c]);
    }

    [Fact]
    public void DataMismatch_IsRefused()
    {
        var tb = Ready(clients: 0, computers: 1);
        var c = tb.Join("Late", data: "not the same cards");
        Assert.Equal(["The host has a different version of the game"], tb.Endings[c]);
    }

    [Fact]
    public void Lobby_ReachesClients_WithTheirOwnView()
    {
        var tb = Ready();
        var c = tb.Clients[0].S;
        Assert.NotNull(c.Lobby);
        Assert.Equal(1, c.Seat);
        Assert.True(c.Lobby!.Lobby.Seats[1].Ready);
        Assert.Empty(c.Lobby.Lobby.Seats[0].Army); // armies hidden by default
        Assert.Null(tb.Host.Lobby.WhyNotStart());
    }

    [Fact]
    public void TwoRounds_EveryComputerAgrees()
    {
        var tb = Started();
        Play(tb, () => tb.Host.State.Round > 2 || tb.Host.State.Phase == Phase.GameOver);
        tb.Pump();
        AllAgree(tb);
    }

    [Fact]
    public void FullMatch_EveryComputerAgrees()
    {
        var tb = Started();
        Play(tb, () => tb.Links.All(l => l.State.Phase == Phase.GameOver));
        AllAgree(tb);
    }

    [Fact]
    public void MatchStart_UsesTheHostsBoard()
    {
        var ridge = BoardLoader.FromJson(LobbyTests.RidgeJson);
        var made = BoardWriter.ToJson(new Board("Made Here", ridge.Tiles, ridge.StartZones));
        var tb = Started(boardJson: made);
        Assert.All(tb.Links, l => Assert.Equal("Made Here", l.State.Board.Name));
        AllAgree(tb);
    }

    [Fact]
    public void Seats_AreNumberedWithoutClosedGaps()
    {
        var tb = Started(clients: 1, computers: 1);
        Assert.Equal(3, tb.Host.State.PlayerCount);
        Assert.Equal(new PlayerId(1), tb.Clients[0].S.LocalSeat);
        Assert.Equal([2], tb.Host.ComputerSeats);
    }

    [Fact]
    public void ProposalForAnotherSeat_IsRefused()
    {
        var tb = Started();
        var c = tb.Clients[0].S;
        c.Propose(new AssignOrders(new PlayerId(0), ["0:warden_halveth", "0:warden_halveth", "0:warden_halveth"]));
        tb.Pump();
        Assert.Equal(["That isn't your seat."], tb.Rejections[c]);
        Assert.False(tb.Host.State.Orders.ContainsKey(new PlayerId(0)));
    }

    [Fact]
    public void ProposalBeforeStart_IsRefused()
    {
        var tb = Ready();
        var c = tb.Clients[0].S;
        c.Propose(new AssignOrders(new PlayerId(1), ["1:kesh_brokenchain", "1:kesh_brokenchain", "1:kesh_brokenchain"]));
        tb.Pump();
        Assert.Equal(["The match hasn't started."], tb.Rejections[c]);
    }

    [Fact]
    public void IllegalCommand_RejectedOnlyToProposer()
    {
        var tb = Started();
        var (a, b) = (tb.Clients[0].S, tb.Clients[1].S);
        a.Propose(new AssignOrders(new PlayerId(1), ["1:nobody", "1:nobody", "1:nobody"]));
        tb.Pump();
        Assert.Single(tb.Rejections[a]);
        Assert.Empty(tb.Rejections[b]);
        Assert.Empty(tb.Rejections[tb.Host]);
    }

    [Fact]
    public void SimultaneousOrders_AllAgree()
    {
        var tb = Started();
        var (a, b) = (tb.Clients[0].S, tb.Clients[1].S);
        a.Propose(new AssignOrders(new PlayerId(1), ["1:kesh_brokenchain", "1:kesh_brokenchain", "1:vell_thornwise"]));
        b.Propose(new AssignOrders(new PlayerId(2), ["2:vell_thornwise", "2:vell_thornwise", "2:vell_thornwise"]));
        foreach (var (t, _) in tb.Clients) t.Poll();
        tb.Pump();
        Assert.True(tb.Host.State.Orders.ContainsKey(new PlayerId(1)));
        Assert.True(tb.Host.State.Orders.ContainsKey(new PlayerId(2)));
        AllAgree(tb);
    }

    [Fact]
    public void OutOfStep_Resyncs()
    {
        var tb = Started();
        var c = tb.Clients[0].S;
        var s = c.State;
        c.CorruptForTest(s with { Figures = s.Figures.SetItem(1, s.Figures[1] with { Wounds = 1 }) });
        Play(tb, () => tb.Host.State.Phase == Phase.Turns);
        tb.Pump();
        Assert.Contains("Out of step with the host", tb.Notices[c]);
        Assert.Equal(StateHash.Of(tb.Host.State), StateHash.Of(c.State));
    }

    [Fact]
    public void OutOfStep_ForGood_EndsTheMatch()
    {
        // A build whose rules differ (here, every unit rolls more attack dice) but whose data hash matches: catching up
        // can't fix that, so the client stops with a reason instead of asking for the log forever.
        var tb = Ready(clients: 0, computers: 1);
        Assert.Null(tb.Host.Edit(l => l.SetKind(2, SeatKind.Open)));
        var other = TestData.Cards.ToDictionary(kv => kv.Key, kv => kv.Value with { Attack = kv.Value.Attack + 2 });
        var odd = tb.Join("Odd", cards: other);
        odd.SetArmy(ArmyB);
        tb.Pump();
        odd.SetReady(true);
        Assert.Null(tb.Host.Edit(l => l.SetReady(0, true, TestData.Cards)));
        tb.Pump();
        Assert.Null(tb.Host.StartMatch(7));
        tb.Pump();
        // Every seat decides from the host's match, so the odd client's proposals are ones the host accepts.
        var agent = new GreedyAgent(3);
        bool Done() => tb.Endings[odd].Count > 0 || tb.Notices[odd].Count(n => n == "Out of step with the host") >= 3;
        for (int step = 0; step < 5000 && !Done() && tb.Host.State.Phase != Phase.GameOver; step++)
        {
            var hs = tb.Host.State;
            foreach (var p in hs.Players.Select(p => p.Id).Where(p => Due(hs, p)))
            {
                var c = agent.Decide(PlayerView.For(hs, p), p);
                if (p == odd.LocalSeat) odd.Propose(c);
                else if (p == tb.Host.LocalSeat) tb.Host.Propose(c);
                else tb.Host.ProposeFor(p, c);
                break;
            }
            tb.Pump(3);
        }
        Assert.Contains("Out of step with the host", tb.Notices[odd]);
        Assert.Equal(["Out of step with the host"], tb.Endings[odd]);
    }

    [Fact]
    public void MatchItCantBuild_EndsTheMatch()
    {
        // A build missing a card the host's armies use: it can't build the match, so it stops with a reason.
        var tb = Ready(clients: 0, computers: 1);
        Assert.Null(tb.Host.Edit(l => l.SetKind(2, SeatKind.Open)));
        var missing = TestData.Cards.Where(kv => kv.Key != ArmyA[0]).ToDictionary(kv => kv.Key, kv => kv.Value);
        var odd = tb.Join("Odd", cards: missing);
        odd.SetArmy(ArmyB);
        tb.Pump();
        odd.SetReady(true);
        Assert.Null(tb.Host.Edit(l => l.SetReady(0, true, TestData.Cards)));
        tb.Pump();
        Assert.Null(tb.Host.StartMatch(7));
        tb.Pump();
        Assert.Equal(["Out of step with the host"], tb.Endings[odd]);
        Assert.False(odd.InMatch);
    }

    [Fact]
    public void Disconnect_ComputerTakesTheSeat()
    {
        var tb = Started();
        tb.Clients[0].T.Close();
        tb.Pump();
        Assert.Contains(1, tb.Host.ComputerSeats);
        string line = "Guest1 dropped out. The computer plays their seat.";
        Assert.Contains(line, tb.Notices[tb.Host]);
        Assert.Contains(line, tb.Notices[tb.Clients[1].S]);
        Play(tb, () => tb.Host.State.Round > 1);
    }

    [Fact]
    public void Disconnect_ClientsSeeTheSeatAway()
    {
        var tb = Started();
        tb.Clients[0].T.Close();
        tb.Pump();
        Assert.True(tb.Clients[1].S.Lobby!.Lobby.Seats[1].Away);
    }

    [Fact]
    public void SeatsChanged_OnDropOutAndOnHandingBack()
    {
        var tb = Started();
        int changes = 0;
        tb.Host.SeatsChanged += () => changes++;
        tb.Clients[0].T.Close();
        tb.Clients.RemoveAt(0);
        tb.Pump();
        Assert.Equal(1, changes);
        Play(tb, () => tb.Host.State.Phase == Phase.Turns && tb.Host.State.ActivePlayer != new PlayerId(1));
        var back = tb.Join("Guest1");
        tb.Pump();
        Assert.Equal(2, changes);
        Assert.False(back.Lobby!.Lobby.Seats[1].Away);
    }

    [Fact]
    public void Rejoin_DuringOwnActivation_TheClientSeesItsSeatStillAway()
    {
        var tb = Started();
        var seat = new PlayerId(1);
        Play(tb, () => tb.Host.State.Phase == Phase.Turns && tb.Host.State.ActivePlayer == seat);
        tb.Clients[0].T.Close();
        tb.Clients.RemoveAt(0);
        tb.Pump();
        var back = tb.Join("Guest1");
        tb.Pump();
        Assert.True(back.Lobby!.Lobby.Seats[1].Away);
    }

    [Fact]
    public void Leave_IsLikeDroppingOut()
    {
        var tb = Started();
        tb.Clients[0].S.Leave();
        tb.Pump();
        Assert.Contains(1, tb.Host.ComputerSeats);
    }

    [Fact]
    public void Rejoin_TakesTheSeatBack()
    {
        var tb = Started();
        Play(tb, () => tb.Host.State.Phase == Phase.Turns);
        tb.Clients[0].T.Close();
        tb.Clients.RemoveAt(0);
        tb.Pump();
        var back = tb.Join("guest1");
        tb.Pump();
        Assert.Equal(new PlayerId(1), back.LocalSeat);
        Assert.Contains("Guest1 is back.", tb.Notices[tb.Host]);
        Assert.Equal(StateHash.Of(tb.Host.State), StateHash.Of(back.State));
        if (tb.Host.State.ActivePlayer != new PlayerId(1)) Assert.DoesNotContain(1, tb.Host.ComputerSeats);
        Play(tb, () => tb.Host.State.Round > 2 || tb.Host.State.Phase == Phase.GameOver);
        tb.Pump();
        AllAgree(tb);
    }

    [Fact]
    public void Rejoin_DuringOwnActivation_WaitsForItsEnd()
    {
        var tb = Started();
        var seat = new PlayerId(1);
        Play(tb, () => tb.Host.State.Phase == Phase.Turns && tb.Host.State.ActivePlayer == seat);
        tb.Clients[0].T.Close();
        tb.Clients.RemoveAt(0);
        tb.Pump();
        tb.Join("Guest1");
        tb.Pump();
        Assert.Contains(1, tb.Host.ComputerSeats);
        tb.Host.ProposeFor(seat, new EndActivation(seat));
        tb.Pump();
        Assert.DoesNotContain(1, tb.Host.ComputerSeats);
    }

    [Fact]
    public void NewNameMidMatch_IsRefused()
    {
        var tb = Started();
        var c = tb.Join("Stranger");
        Assert.Equal(["The match has already started."], tb.Endings[c]);
    }

    [Fact]
    public void HostClosing_TellsEveryClient()
    {
        var tb = Started();
        tb.Host.Close();
        tb.Pump();
        Assert.All(tb.Clients, c => Assert.Equal(["The host left the match"], tb.Endings[c.S]));
    }

    [Fact]
    public void Rematch_StartsAgainWithTheSameSeats()
    {
        var tb = Started();
        Play(tb, () => tb.Host.State.Round > 1);
        Assert.Null(tb.Host.Rematch(99));
        tb.Pump();
        Assert.All(tb.Links, l => Assert.Equal(1, l.State.Round));
        AllAgree(tb);
    }

    [Fact]
    public void BackToLobby_ClientsReturnToTheLobby()
    {
        var tb = Started();
        int returned = 0;
        foreach (var (_, c) in tb.Clients) c.ReturnedToLobby += () => returned++;
        tb.Host.BackToLobby();
        tb.Pump();
        Assert.Equal(2, returned);
        Assert.False(tb.Host.InMatch);
        Assert.All(tb.Clients, c => Assert.NotNull(c.S.Lobby));
    }

    [Fact]
    public void ClientGame_EndsOnTheHostsRound()
    {
        var tb = Started(rules: new MatchRules(6, 300, DraftStyle.Copies));
        Assert.All(tb.Links, l => Assert.Equal(6, l.State.Rules.Rounds));
        Play(tb, () => tb.Links.All(l => l.State.Phase == Phase.GameOver));
        Assert.All(tb.Links, l => Assert.True(l.State.Round <= 7));
        Assert.Single(tb.Links.Select(l => l.State.Round).Distinct());
        AllAgree(tb);
    }

    [Fact]
    public void Rematch_KeepsRules()
    {
        var tb = Started(rules: new MatchRules(8, 300, DraftStyle.OnePerArmy));
        Assert.Null(tb.Host.Rematch(99));
        tb.Pump();
        Assert.All(tb.Links, l => Assert.Equal(new MatchRules(8, 300, DraftStyle.OnePerArmy), l.State.Rules));
    }

    /// <summary>A host, one client and one computer seat, one per match, the draft started.</summary>
    private static Table TurnDrafting(int clients = 1)
    {
        var tb = new Table();
        tb.HostT = tb.Net.Host();
        tb.Host = new HostSession(tb.HostT, Version, Data, TestData.Cards,
            Lobby.Create("Host", "ridge", "Chainridge", LobbyTests.RidgeJson));
        tb.Listen(tb.Host);
        Assert.Null(tb.Host.Edit(l => l.SetRules(new MatchRules(12, 300, DraftStyle.OnePerMatch))));
        for (int i = 2; i <= clients; i++) { int seat = i; Assert.Null(tb.Host.Edit(l => l.SetKind(seat, SeatKind.Open))); }
        for (int i = 0; i < clients; i++) tb.Join($"Guest{i + 1}");
        Assert.Null(tb.Host.Edit(l => l.SetKind(clients + 1, SeatKind.Computer)));
        Assert.Null(tb.Host.StartTurnDraft(5));
        tb.Pump();
        return tb;
    }

    [Fact]
    public void OnlineTurnDraft_WithComputerSeat_Completes()
    {
        var tb = TurnDrafting();
        var client = tb.Clients[0].S;
        var cards = TestData.Cards;
        for (int step = 0; step < 300 && tb.Host.Lobby.TurnDraft is { Done: false } d; step++)
        {
            int seat = d.Turn!.Value;
            if (seat == 2) Assert.Null(tb.Host.ProposeDraftFor(2, TurnDraftPicker.Choose(d, 2, (ulong)step)));
            else if (seat == 0)
            {
                var o = d.Options(0);
                Assert.Null(tb.Host.Edit(l => o.Count > 0 ? l.TurnDraftPick(0, o[0], cards) : l.TurnDraftPass(0, cards)));
            }
            else
            {
                var mine = client.Lobby!.Lobby.TurnDraft!;
                Assert.Equal(1, mine.Turn);
                var o = mine.Options(1);
                if (o.Count > 0) client.DraftPick(o[^1]);
                else client.DraftPass();
            }
            tb.Pump();
        }
        var lobby = tb.Host.Lobby;
        Assert.True(lobby.TurnDraft!.Done);
        Assert.True(client.Lobby!.Lobby.TurnDraft!.Done);
        var all = lobby.Seats.Where(s => s.Occupied).SelectMany(s => s.Army).ToList();
        Assert.Equal(all.Count, all.Distinct().Count());
        Assert.Null(tb.Host.Edit(l => l.SetReady(0, true, cards)));
        client.SetReady(true);
        tb.Pump();
        Assert.Null(tb.Host.StartMatch(9));
        tb.Pump();
        Assert.True(client.InMatch);
        AllAgree(tb);
    }

    [Fact]
    public void OutOfTurnPick_Refused()
    {
        var tb = TurnDrafting();
        var client = tb.Clients[0].S;
        // make it someone else's turn: let others act until it isn't seat 1's
        var cards = TestData.Cards;
        while (tb.Host.Lobby.TurnDraft!.Turn == 1)
        {
            client.DraftPick(tb.Host.Lobby.TurnDraft.Options(1)[0]);
            tb.Pump();
        }
        var before = tb.Host.Lobby;
        client.DraftPick(before.TurnDraft!.Options(1)[0]);
        tb.Pump();
        Assert.Equal("It isn't your pick.", tb.Rejections[client].Last());
        Assert.Same(before, tb.Host.Lobby);
    }

    [Fact]
    public void ClientDisconnect_DuringDraft_CancelsWithNotice()
    {
        var tb = TurnDrafting(clients: 2);
        Assert.NotNull(tb.Host.Lobby.TurnDraft);
        tb.Clients[0].S.Leave();
        tb.Pump();
        Assert.Null(tb.Host.Lobby.TurnDraft);
        Assert.Null(tb.Clients[1].S.Lobby!.Lobby.TurnDraft);
        Assert.Contains(tb.Notices[tb.Host], n => n.Contains("Guest1 left, so the draft was cancelled."));
        Assert.Contains(tb.Notices[tb.Clients[1].S], n => n.Contains("draft was cancelled"));
        Assert.All(tb.Host.Lobby.Seats, s => Assert.Empty(s.Army));
    }

    // ---------- room password ----------

    /// <summary>A host with a room password and an open seat, before anyone joins.</summary>
    private static Table Locked(string password = "wolfsbane")
    {
        var tb = new Table();
        tb.HostT = tb.Net.Host();
        tb.Host = new HostSession(tb.HostT, Version, Data, TestData.Cards,
            Lobby.Create("Host", "ridge", "Chainridge", LobbyTests.RidgeJson), password);
        tb.Listen(tb.Host);
        return tb;
    }

    [Fact]
    public void Password_Wrong_IsRefused()
    {
        var tb = Locked();
        var c = tb.Join("Stranger", password: "guess");
        Assert.Equal(["Wrong room password."], tb.Endings[c]);
        Assert.DoesNotContain(tb.Host.Lobby.Seats, s => s.Name == "Stranger");
    }

    [Fact]
    public void Password_Missing_IsRefused()
    {
        var tb = Locked();
        var c = tb.Join("Stranger");
        Assert.Equal(["Wrong room password."], tb.Endings[c]);
    }

    [Fact]
    public void Password_Right_Joins()
    {
        var tb = Locked();
        var c = tb.Join("Friend", password: "wolfsbane");
        Assert.Empty(tb.Endings[c]);
        Assert.Contains(tb.Host.Lobby.Seats, s => s.Kind == SeatKind.Human && s.Name == "Friend");
    }

    [Fact]
    public void Password_IsCheckedOnlyAfterTheVersion()
    {
        var tb = Locked();
        var c = tb.Join("Old", version: "other", password: "wolfsbane");
        Assert.Equal(["The host has a different version of the game"], tb.Endings[c]);
    }

    [Fact]
    public void Password_NotSentToPlayers()
    {
        var tb = Locked();
        var c = tb.Join("Friend", password: "wolfsbane");
        Assert.DoesNotContain("wolfsbane", System.Text.Encoding.UTF8.GetString(Wire.Encode(new LobbyChanged(c.Lobby!, 1))));
    }

    [Fact]
    public void Password_RejoinMidMatch_NeedsIt()
    {
        var tb = Started(password: "wolfsbane");
        tb.Clients[0].T.Close();
        tb.Clients.RemoveAt(0);
        tb.Pump();
        var impostor = tb.Join("Guest1", password: "guess");
        Assert.Equal(["Wrong room password."], tb.Endings[impostor]);
        Assert.True(tb.Host.Lobby.Seats[1].Away);
        var back = tb.Join("Guest1", password: "wolfsbane");
        tb.Pump();
        Assert.Equal(new PlayerId(1), back.LocalSeat);
    }

    // ---------- kick ----------

    [Fact]
    public void Kick_OpensTheSeatAndEndsTheirConnection()
    {
        var tb = Ready(clients: 2, computers: 0);
        int seat = tb.Host.Lobby.Seats.First(s => s.Name == "Guest1").Index;
        Assert.Null(tb.Host.Kick(seat));
        tb.Pump();
        Assert.Equal(["The host removed you from the lobby."], tb.Endings[tb.Clients[0].S]);
        Assert.Equal(SeatKind.Open, tb.Host.Lobby.Seats[seat].Kind);
        Assert.DoesNotContain(tb.Clients[1].S.Lobby!.Lobby.Seats, s => s.Name == "Guest1");
        Assert.Empty(tb.Endings[tb.Clients[1].S]);
    }

    [Fact]
    public void Kick_OnlyAnotherPlayersSeat()
    {
        var tb = Ready(clients: 1, computers: 1);
        Assert.NotNull(tb.Host.Kick(0));
        Assert.NotNull(tb.Host.Kick(2));
        Assert.NotNull(tb.Host.Kick(99));
    }

    [Fact]
    public void Kick_DuringMatch_IsRefused()
    {
        var tb = Started();
        Assert.NotNull(tb.Host.Kick(1));
        tb.Pump();
        Assert.Empty(tb.Endings[tb.Clients[0].S]);
    }

    [Fact]
    public void Kick_DuringTurnDraft_CancelsIt()
    {
        var tb = TurnDrafting(clients: 2);
        Assert.Null(tb.Host.Kick(1));
        tb.Pump();
        Assert.Null(tb.Host.Lobby.TurnDraft);
        Assert.Contains(tb.Notices[tb.Clients[1].S], n => n.Contains("draft was cancelled"));
    }
}

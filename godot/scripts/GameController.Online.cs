using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Ai;
using Tactics.Game.Net;
using Tactics.Net;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Online play: hosting and joining (from the Play online screen or dev options), the lobby, and the match, which comes
/// from an <see cref="IMatchLink"/> (the host's session, or a client's). Every command goes through the link, so each
/// computer applies the same commands in the host's order (see <see cref="OnApplied"/>).
/// </summary>
public partial class GameController
{
    private IMatchLink? _link;
    private HostSession? _hostSession;
    private ClientSession? _client;
    private NetDriver? _net;
    private int _hostPort;
    // A proposal of the local seat has gone to the host and hasn't come back as Applied or Rejected yet.
    private bool _awaitingHost;
    private bool _clientArmySent;
    // The draft screen is up for the lobby: Done hands the army back to the lobby instead of starting a match.
    private bool _lobbyDraft;
    private IReadOnlyDictionary<string, UnitCard>? _netCards;

    private IReadOnlyDictionary<string, UnitCard> NetCards => _netCards ??= CardLoader.FromJson(DataPaths.Read("cards.json"));

    /// <summary>
    /// The game version two computers must share to play: the project's version setting (or "dev") and a fingerprint of
    /// the rules and online code as built, so two builds that would play a command differently never share a match.
    /// </summary>
    private string GameVersion
    {
        get
        {
            if (_dev.NetGameVersion is { } forced) return forced;
            string v = ProjectSettings.GetSetting("application/config/version", "").AsString();
            return $"{(string.IsNullOrWhiteSpace(v) ? "dev" : v)}+{BuildFingerprint}";
        }
    }

    /// <summary>The build ids of the rules and online assemblies (deterministic builds: the same source gives the same ids).</summary>
    private static string BuildFingerprint =>
        string.Join(".", new[] { typeof(GameRules).Assembly, typeof(HostSession).Assembly }
            .Select(a => a.ManifestModule.ModuleVersionId.ToString("N")[..8]));

    private static string CardDataHash() => DataHash.Of(DataPaths.Read("cards.json"), DataPaths.Read("armies.json"));

    /// <summary>Hooks up the Play online and lobby screens; called once from _Ready.</summary>
    private void WireOnlineScreens()
    {
        _hud.Online.HostPressed += (name, port) =>
        {
            if (name.Length == 0) { _hud.Online.ShowStatus("Enter a name first.", error: true); return; }
            Settings.PlayerName = name;
            if (HostGame(name, port, _hud.Online.Password) is { } error) _hud.Online.ShowStatus(error, error: true);
        };
        _hud.Online.JoinPressed += (name, address, port) =>
        {
            if (name.Length == 0) { _hud.Online.ShowStatus("Enter a name first.", error: true); return; }
            if (address.Length == 0) { _hud.Online.ShowStatus("Enter the host's address.", error: true); return; }
            Settings.PlayerName = name;
            if (JoinGame(name, address, port, _hud.Online.Password) is { } error) _hud.Online.ShowStatus(error, error: true);
        };
        _hud.Online.BackPressed += () =>
        {
            LeaveOnline();
            _hud.Online.ShowStatus(null);
            _hud.Online.SetBusy(false);
            _flow.Show(Screen.Title);
        };

        var lobby = _hud.Lobby;
        lobby.LeavePressed += () =>
        {
            LeaveOnline();
            _hud.Online.ShowStatus(null);
            _flow.Show(Screen.Online);
        };
        lobby.DraftPressed += OpenLobbyDraft;
        lobby.ReadyToggled += ready =>
        {
            lobby.SetMessage(null);
            if (_hostSession is not null) HostEdit(l => l.SetReady(0, ready, NetCards));
            else _client?.SetReady(ready);
        };
        lobby.StartPressed += HostStart;
        lobby.MapPicked += HostPickMap;
        lobby.SeatKindPicked += (seat, kind) =>
        {
            if (HostEdit(l => l.SetKind(seat, kind)) && kind == SeatKind.Computer && _hostSession!.Lobby.ArmiesShown) DraftComputer(seat);
        };
        lobby.TeamPicked += (seat, team) => HostEdit(l => l.SetTeam(seat, team));
        lobby.ArmiesShownToggled += shown =>
        {
            if (!HostEdit(l => l.SetArmiesShown(shown)) || !shown) return;
            foreach (var s in _hostSession!.Lobby.Seats.Where(s => s.Kind == SeatKind.Computer && s.Army.IsDefaultOrEmpty)) DraftComputer(s.Index);
        };
        lobby.DraftAgainPressed += DraftComputer;
        lobby.RulesPicked += HostPickRules;
        lobby.KickPressed += seat =>
        {
            if (_hostSession is not { } host) return;
            string? name = host.Lobby.Seats[seat].Name;
            if (host.Kick(seat) is { } why) _hud.Lobby.SetMessage(why);
            else GD.Print($"Removed {name} from the lobby.");
        };
        lobby.StartDraftPressed += () =>
        {
            if (_hostSession is not { } host) return;
            _hud.Lobby.SetMessage(host.StartTurnDraft((ulong)Random.Shared.NextInt64()));
        };
    }

    // ---------- hosting and joining ----------

    /// <summary>Hosts a game on the picked map and shows the lobby; or says why it can't. An empty password lets anyone join.</summary>
    private string? HostGame(string name, int port, string password)
    {
        LeaveOnline();
        var (transport, error) = EnetTransport.Host(port);
        if (transport is null) return error;
        var lobby = Tactics.Net.Lobby.Create(name, _map.Id, _map.Name, BoardWriter.ToJson(_map.Board!));
        var host = new HostSession(transport, GameVersion, CardDataHash(), NetCards, lobby, password);
        host.LobbyUpdated += RefreshLobby;
        host.Started += StartOnline;
        host.SeatsChanged += LookAgainWhoActs;
        _hostSession = host;
        _hostPort = port;
        Attach(host, transport, host.Poll);
        GD.Print($"Hosting on port {port} as {name} on {_map.Name}{(password.Length > 0 ? ", with a room password" : "")}.");
        _hud.Online.ShowStatus(null);
        _hud.Lobby.SetMessage(null);
        _flow.Show(Screen.Lobby);
        RefreshLobby();
        return null;
    }

    /// <summary>Starts joining a game; the lobby shows once the host lets this player in.</summary>
    private string? JoinGame(string name, string address, int port, string password)
    {
        LeaveOnline();
        var (transport, error) = EnetTransport.Join(address, port);
        if (transport is null) return error;
        var client = new ClientSession(transport, name, GameVersion, CardDataHash(), NetCards, password);
        client.LobbyUpdated += () =>
        {
            if (_flow.Current == Screen.Online)
            {
                _hud.Online.SetBusy(false);
                _hud.Online.ShowStatus(null);
                _hud.Lobby.SetMessage(null);
                _flow.Show(Screen.Lobby);
            }
            RefreshLobby();
            LookAgainWhoActs(); // during a match: this seat may just have been handed back
        };
        client.Started += StartOnline;
        client.ReturnedToLobby += () =>
        {
            GD.Print("The host went back to the lobby.");
            _localSeat = new PlayerId(0); // the lobby's preview board has only two seats
            NewGame(_humanCards, Screen.Lobby);
            RefreshLobby();
            if (_dev.Autoplay && _dev.NetBackToLobby)
            {
                GD.Print("Back in the lobby.");
                GetTree().Quit(0);
            }
        };
        _client = client;
        Attach(client, transport, client.Poll);
        GD.Print($"Joining {address}:{port} as {name}.");
        _hud.Online.SetBusy(true);
        _hud.Online.ShowStatus($"Connecting to {address}:{port}...");
        return null;
    }

    private void Attach(IMatchLink link, ITransport transport, Action poll)
    {
        _link = link;
        _net = new NetDriver { Name = "Net", Poll = poll, Shutdown = transport.Close };
        AddChild(_net);
        link.Applied += (c, r) =>
        {
            if (!InOnlineMatch) return;
            if (c.Player == _localSeat) _awaitingHost = false;
            OnApplied(c, r);
            if (State.Phase == Phase.GameOver)
            {
                ReportOnlineResult();
                if (_dev.Autoplay && _dev.NetBackToLobby && _hostSession is not null) Callable.From(HostBackToLobby).CallDeferred();
            }
        };
        link.Rejected += reason =>
        {
            _awaitingHost = false;
            if (InOnlineMatch) OnRejected("proposal", reason);
            else
            {
                GD.PrintErr($"The host refused: {reason}");
                _hud.Lobby.SetMessage(reason);
            }
        };
        link.Resynced += state =>
        {
            GD.Print("Caught up with the host.");
            _player.Reset();
            _awaitingHost = false;
            _aiThinking = false;
            State = state;
            SpawnFigures();
            AfterEvents();
        };
        link.Notice += text =>
        {
            GD.Print(text);
            _hud.Log(text);
            if (!InOnlineMatch) _hud.Lobby.SetMessage(text); // such as a draft cancelled because someone left
        };
        link.Ended += reason =>
        {
            GD.Print(reason);
            bool inMatch = InOnlineMatch;
            bool wasOver = inMatch && State.Phase == Phase.GameOver;
            LeaveOnline();
            if (inMatch)
            {
                NewGame(_humanCards, Screen.Title);
                _hud.Title.ShowMessage(reason);
                GD.Print("Back to the title screen.");
            }
            else
            {
                _flow.Show(Screen.Online);
                _hud.Online.SetBusy(false);
                _hud.Online.ShowStatus(reason, error: true);
            }
            if (_dev.Autoplay) GetTree().Quit(wasOver ? 0 : 1);
        };
    }

    /// <summary>Leaves the online game, if any: a client tells the host; a host ends the game for everyone.</summary>
    private void LeaveOnline()
    {
        if (_link is null) return;
        if (_client is not null) _client.Leave();
        else _hostSession?.Close();
        _net?.QueueFree();
        _net = null;
        _link = null;
        _hostSession = null;
        _client = null;
        _awaitingHost = false;
        _clientArmySent = false;
        _localSeat = new PlayerId(0);
    }

    // ---------- the lobby ----------

    private void RefreshLobby()
    {
        if (_hostSession is { } h) _hud.Lobby.Show(h.Lobby.ViewFor(0), 0, true, _maps, NetCards, HostAddressLine());
        else if (_client is { Lobby: { } view }) _hud.Lobby.Show(view, _client.Seat, false, _maps, NetCards, null);
        SyncOnlineTurnDraft();
    }

    /// <summary>Where friends connect: this computer's network addresses and the port.</summary>
    private string HostAddressLine()
    {
        var addresses = IP.GetLocalAddresses()
            .Where(a => a.Contains('.') && !a.StartsWith("127.") && !a.StartsWith("169.254."))
            .Select(a => $"{a}:{_hostPort}").ToList();
        string where = addresses.Count == 0 ? $"port {_hostPort}" : string.Join(" or ", addresses);
        return $"Host address to share: {where}. Over the internet, forward that port, or ask your friends to use Tailscale (How to play).";
    }

    /// <summary>A change the host makes to the lobby; false (with the reason shown) if it isn't allowed.</summary>
    private bool HostEdit(Func<Tactics.Net.Lobby, (Tactics.Net.Lobby, string?)> change)
    {
        if (_hostSession is null) return false;
        string? error = _hostSession.Edit(change);
        _hud.Lobby.SetMessage(error);
        return error is null;
    }

    private void DraftComputer(int seat)
    {
        var l = _hostSession!.Lobby;
        if (l.Rules.DraftStyle == DraftStyle.OnePerMatch) return; // armies come from the turn draft
        if (l.ZoneOf(seat) is not int zone || zone >= l.StartZones) return; // WhyNotStart says the map is too small
        HostEdit(x => x.SetArmy(seat, DraftFor(NetCards, l.Rules, l.ZoneSizes[zone]), NetCards));
    }

    private static IReadOnlyList<string> DraftFor(IReadOnlyDictionary<string, UnitCard> cards, MatchRules rules, int zoneSize) =>
        ArmyDrafter.Choose(cards, rules.ArmyPoints, zoneSize, (ulong)Random.Shared.NextInt64(), rules.DraftStyle);

    /// <summary>The host changes the match settings: computer armies that no longer fit draft again.</summary>
    private void HostPickRules(MatchRules rules)
    {
        if (_hostSession is not { } host || !HostEdit(l => l.SetRules(rules))) return;
        foreach (var s in host.Lobby.Seats.Where(s => s.Kind == SeatKind.Computer && !s.Army.IsDefaultOrEmpty))
            if (ArmyProblem(host.Lobby, s) is not null) DraftComputer(s.Index);
    }

    /// <summary>The host picks another map: the board behind the lobby changes too, and computer armies draft again to fit it.</summary>
    private void HostPickMap(string id)
    {
        if (_hostSession is null) return;
        if (NewGame(_humanCards, Screen.Lobby, id) is { } error)
        {
            _hud.Lobby.SetMessage(error);
            RefreshLobby();
            return;
        }
        if (!HostEdit(l => l.SetMap(_map.Id, _map.Name, BoardWriter.ToJson(_map.Board!)))) return;
        foreach (var s in _hostSession.Lobby.Seats.Where(s => s.Kind == SeatKind.Computer && !s.Army.IsDefaultOrEmpty)) DraftComputer(s.Index);
    }

    /// <summary>
    /// Start match: computer seats without an army that fits their start zone draft one now (with armies hidden, this is
    /// when they draft), every player's army is checked against the map, and the match starts.
    /// </summary>
    private void HostStart()
    {
        if (_hostSession is not { } host) return;
        _hud.Lobby.SetMessage(null);
        foreach (var s in host.Lobby.Seats.Where(s => s.Kind == SeatKind.Computer))
            if (s.Army.IsDefaultOrEmpty || ArmyProblem(host.Lobby, s) is not null) DraftComputer(s.Index);
        foreach (var s in host.Lobby.Seats.Where(s => s.Occupied))
            if (ArmyProblem(host.Lobby, s) is { } problem)
            {
                _hud.Lobby.SetMessage($"{s.Name}'s army doesn't fit {host.Lobby.MapName}: {problem}");
                return;
            }
        if (host.StartMatch((ulong)Random.Shared.NextInt64()) is { } why) _hud.Lobby.SetMessage(why);
    }

    private string? ArmyProblem(Tactics.Net.Lobby l, Seat s) =>
        l.ZoneOf(s.Index) is int zone && zone < l.StartZones
            ? Draft.Validate(NetCards, s.Army, l.Rules.ArmyPoints, l.ZoneSizes[zone], l.Rules.DraftStyle)
            : $"{l.MapName} has only {l.StartZones} start zones.";

    /// <summary>Draft my army: the draft screen for this seat's start zone; Done hands the army to the lobby.</summary>
    private void OpenLobbyDraft()
    {
        var (lobby, seat) = _hostSession is { } h ? (h.Lobby, 0) : _client is { Lobby: { } v } c ? (v.Lobby, c.Seat) : (null, -1);
        if (lobby is null) return;
        _hud.Lobby.SetMessage(null);
        if (lobby.ZoneOf(seat) is not int zone || zone >= lobby.StartZones)
        {
            _hud.Lobby.SetMessage($"{lobby.MapName} has only {lobby.StartZones} start zones.");
            return;
        }
        if (lobby.Rules.DraftStyle == DraftStyle.OnePerMatch)
        {
            if (lobby.TurnDraft is { Done: false }) OpenOnlineTurnDraft(lobby, seat);
            else _hud.Lobby.SetMessage(lobby.TurnDraft is null
                ? "Under one per match, everyone drafts together: the host starts the draft once the seats are settled."
                : "The draft is over: your army is set.");
            return;
        }
        var mine = lobby.Seats[seat].Army;
        _hud.Start.SetRules(lobby.Rules);
        _hud.Start.Draft.Setup(NetCards, ArmyLoader.FromJson(DataPaths.Read("armies.json")), lobby.ZoneSizes[zone],
            mine.IsDefaultOrEmpty ? _humanCards : mine);
        _lobbyDraft = true;
        _flow.DraftBackTo = Screen.Lobby;
        _hud.Start.SetLobbyMode(lobby.MapName);
        _flow.Show(Screen.Draft);
    }

    /// <summary>Done on the lobby's draft screen: the army goes to the host, which checks it.</summary>
    private void LobbyArmyChosen(IReadOnlyList<string> ids)
    {
        _humanCards = ids;
        _flow.Show(Screen.Lobby);
        if (_hostSession is not null) HostEdit(l => l.SetArmy(0, ids, NetCards));
        else _client?.SetArmy(ids);
    }

    /// <summary>Leaving the draft screen ends drafting for the lobby.</summary>
    private void EndLobbyDraft(Screen now)
    {
        if (now == Screen.Draft || !_lobbyDraft) return;
        _lobbyDraft = false;
        _flow.DraftBackTo = Screen.MatchSetup;
        _hud.Start.SetLobbyMode(null);
        _hud.Start.SetRules(_rules);
    }

    // ---------- the match ----------

    /// <summary>Online: a seat's player as the lobby has it (seats in a match are the lobby's seats that aren't closed, in order).</summary>
    private (string Name, bool Computer, bool Away)? OnlineSeat(PlayerId p)
    {
        var lobby = _hostSession?.Lobby ?? _client?.Lobby?.Lobby;
        if (_link is null || lobby is null) return null;
        var seat = lobby.Seats.FirstOrDefault(s => s.Occupied && lobby.ZoneOf(s.Index) == p.Index);
        return seat is null ? null : (seat.Name ?? $"Player {p.Index + 1}", seat.Kind == SeatKind.Computer, seat.Away);
    }

    /// <summary>
    /// The computer took over a seat or handed one back: once playback is idle, decide again who acts (the computer
    /// may have to play a seat whose player dropped out while it was their move).
    /// </summary>
    private void LookAgainWhoActs()
    {
        if (InOnlineMatch && !_player.Busy && !_aiThinking) AfterEvents();
    }

    /// <summary>This player rejoined, and the computer is finishing their seat's turn before handing it back.</summary>
    private bool LocalSeatAway => OnlineSeat(_localSeat) is { Away: true };

    /// <summary>The host's Back to lobby: the match ends for everyone and the lobby is up again, seats and armies as they were.</summary>
    private void HostBackToLobby()
    {
        if (_hostSession is not { } host) return;
        host.BackToLobby();
        _localSeat = new PlayerId(0);
        NewGame(_humanCards, Screen.Lobby);
        RefreshLobby();
    }

    /// <summary>Whether an online match is on the table (not the lobby or a preview behind the menus).</summary>
    private bool InOnlineMatch => _link is not null && !_preview && State is not null && (_hostSession?.InMatch ?? _client!.InMatch);

    private void StartOnline(StartInfo start)
    {
        _localSeat = _link!.LocalSeat;
        GD.Print($"Online match: you play seat {_localSeat.Index + 1} of {start.Seats.Count}.");
        ShowGame(_link.State, start.Armies.ToDictionary(kv => kv.Key, kv => kv.Value), Screen.Match, start.Seed);
    }

    /// <summary>The same line on every computer of the match, to check they agree.</summary>
    private void ReportOnlineResult()
    {
        string result = State.IsDraw ? "draw" : $"team {State.WinningTeam!.Value.Index + 1} wins";
        GD.Print($"Online game over: {result}, hash {StateHash.Of(State):x16}");
    }

    // ---------- dev options ----------

    private void GoOnlineFromDevOptions()
    {
        if (_dev.Host is int port) HostFromDevOptions(port);
        else if (_dev.Join is { } address) JoinFromDevOptions(address);
    }

    /// <summary>--host: a lobby with --net-seats seats (seat 2 or --net-open-seat open, the rest the computer's); with --autoplay it readies and starts by itself.</summary>
    private void HostFromDevOptions(int port)
    {
        _hud.Online.SetPassword(_dev.NetPassword ?? "");
        if (HostGame(_dev.NetName ?? "Host", port, _dev.NetPassword ?? "") is { } error)
        {
            NetFailed(error);
            return;
        }
        var host = _hostSession!;
        if (_dev.NetArmiesShown) HostEdit(l => l.SetArmiesShown(true));
        if (_dev.Rules is { } rules) HostEdit(l => l.SetRules(rules));
        int seats = _dev.NetSeats ?? 2;
        if (seats > host.Lobby.StartZones)
        {
            GD.PrintErr($"--net-seats={seats}: {_map.Name} has only {host.Lobby.StartZones} start zones. Hosting {host.Lobby.StartZones} seats.");
            seats = host.Lobby.StartZones;
        }
        int open = _dev.NetOpenSeat is int o && o < seats ? o : 1;
        for (int i = 1; i < seats; i++)
        {
            int seat = i;
            HostEdit(l => l.SetKind(seat, seat == open ? SeatKind.Open : SeatKind.Computer));
            if (seat != open) DraftComputer(seat);
        }
        if (_dev.NetTeams is { } teams)
            for (int i = 0; i < Math.Min(teams.Length, seats); i++)
            {
                int seat = i, team = teams[i] - 1;
                HostEdit(l => l.SetTeam(seat, team));
            }
        if (_dev.Open == "lobby-draft") OpenLobbyDraft();
        if (!_dev.Autoplay) return;
        bool turnDraft = host.Lobby.Rules.DraftStyle == DraftStyle.OnePerMatch;
        if (!turnDraft)
        {
            HostEdit(l => l.SetArmy(0, DraftFor(NetCards, l.Rules, l.ZoneSizes[0]), NetCards));
            HostEdit(l => l.SetReady(0, true, NetCards));
        }
        bool started = false, drafted = false;
        host.LobbyUpdated += () =>
        {
            if (host.InMatch) return;
            if (turnDraft && host.Lobby.TurnDraft is null && !drafted && host.Lobby.Seats.All(s => s.Kind != SeatKind.Open))
            {
                drafted = true;
                Callable.From(() => GD.Print(host.StartTurnDraft((ulong)Random.Shared.NextInt64()) ?? "Everyone is seated: starting the draft.")).CallDeferred();
                return;
            }
            if (turnDraft && host.Lobby.TurnDraft is { Done: true } && !host.Lobby.Seats[0].Ready)
            {
                Callable.From(() => HostEdit(l => l.SetReady(0, true, NetCards))).CallDeferred();
                return;
            }
            if (host.Lobby.WhyNotStart() is not null) return;
            if (started && _dev.NetBackToLobby) return; // back in the lobby after the match: no second one
            started = true;
            GD.Print("Everyone is ready: starting the match.");
            Callable.From(() => { if (_hostSession == host && !host.InMatch) HostStart(); }).CallDeferred();
        };
    }

    /// <summary>--join=address[:port]: the Play online screen, connecting; with --autoplay it drafts and readies by itself.</summary>
    private void JoinFromDevOptions(string address)
    {
        int port = Protocol.DefaultPort;
        int colon = address.LastIndexOf(':');
        if (colon > 0 && int.TryParse(address[(colon + 1)..], out int p))
        {
            port = p;
            address = address[..colon];
        }
        _flow.Show(Screen.Online);
        _hud.Online.SetAddress(address);
        _hud.Online.SetPlayerName(_dev.NetName ?? "Guest");
        _hud.Online.SetPassword(_dev.NetPassword ?? "");
        if (JoinGame(_dev.NetName ?? "Guest", address, port, _dev.NetPassword ?? "") is { } error)
        {
            _hud.Online.ShowStatus(error, error: true);
            NetFailed(error);
            return;
        }
        var client = _client!;
        client.LobbyUpdated += () =>
        {
            GD.Print($"Lobby: {string.Join(", ", client.Lobby!.Lobby.Seats.Where(s => s.Occupied).Select(s => s.Name + (s.Ready ? " (ready)" : "")))}");
            if (!_dev.Autoplay) return;
            var l = client.Lobby!.Lobby;
            var mine = l.Seats[client.Seat];
            if (l.Rules.DraftStyle == DraftStyle.OnePerMatch)
            {
                if (l.TurnDraft is { Done: true } && !mine.Army.IsDefaultOrEmpty && !mine.Ready) client.SetReady(true);
                return; // picks are made on the draft screen (see SyncOnlineTurnDraft)
            }
            if (mine.Army.IsDefaultOrEmpty && !_clientArmySent && l.ZoneOf(client.Seat) is int zone && zone < l.StartZones)
            {
                _clientArmySent = true;
                client.SetArmy(DraftFor(NetCards, l.Rules, l.ZoneSizes[zone]));
            }
            else if (!mine.Army.IsDefaultOrEmpty && !mine.Ready) client.SetReady(true);
        };
    }

    private void NetFailed(string error)
    {
        GD.PrintErr(error);
        if (_dev.Autoplay) GetTree().Quit(1);
    }
}

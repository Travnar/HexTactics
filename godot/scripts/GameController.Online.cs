using System;
using System.Linq;
using Godot;
using Tactics.Ai;
using Tactics.Game.Net;
using Tactics.Net;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Online play: the match comes from an <see cref="IMatchLink"/> (the host's session, or a client's), and every command
/// goes through it, so each computer applies the same commands in the host's order (see <see cref="OnApplied"/>).
/// For now started only from dev options (--host, --join; see <see cref="DevOptions"/>).
/// </summary>
public partial class GameController
{
    private IMatchLink? _link;
    private HostSession? _hostSession;
    private ClientSession? _client;
    private NetDriver? _net;
    // A proposal of the local seat has gone to the host and hasn't come back as Applied or Rejected yet.
    private bool _awaitingHost;
    private bool _clientArmySent;

    /// <summary>The game version two computers must share to play: the project's version setting, or "dev".</summary>
    private string GameVersion
    {
        get
        {
            if (_dev.NetGameVersion is { } forced) return forced;
            string v = ProjectSettings.GetSetting("application/config/version", "").AsString();
            return string.IsNullOrWhiteSpace(v) ? "dev" : v;
        }
    }

    private static string CardDataHash() => DataHash.Of(DataPaths.Read("cards.json"), DataPaths.Read("armies.json"));

    private void GoOnlineFromDevOptions()
    {
        if (_dev.Host is int port) HostFromDevOptions(port);
        else if (_dev.Join is { } address) JoinFromDevOptions(address);
    }

    private void HostFromDevOptions(int port)
    {
        var (transport, error) = EnetTransport.Host(port);
        if (transport is null)
        {
            NetFailed(error!);
            return;
        }
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        string name = _dev.NetName ?? "Host";
        var lobby = Tactics.Net.Lobby.Create(name, _map.Id, _map.Name, BoardWriter.ToJson(_map.Board!));
        var host = new HostSession(transport, GameVersion, CardDataHash(), cards, lobby);
        int seats = _dev.NetSeats ?? 2;
        if (seats > lobby.StartZones)
        {
            GD.PrintErr($"--net-seats={seats}: {_map.Name} has only {lobby.StartZones} start zones. Hosting {lobby.StartZones} seats.");
            seats = lobby.StartZones;
        }
        for (int i = 2; i < seats; i++)
        {
            int seat = i;
            host.Edit(l => l.SetKind(seat, SeatKind.Computer));
            host.Edit(l => l.SetArmy(seat, DraftFor(cards, l.ZoneSizes[l.ZoneOf(seat)!.Value]), cards));
        }
        if (_dev.Autoplay)
        {
            host.Edit(l => l.SetArmy(0, DraftFor(cards, l.ZoneSizes[0]), cards));
            host.Edit(l => l.SetReady(0, true));
            // Start as soon as everyone is ready.
            host.LobbyUpdated += () =>
            {
                if (host.InMatch || host.Lobby.WhyNotStart() is not null) return;
                GD.Print("Everyone is ready: starting the match.");
                Callable.From(() => { if (!host.InMatch) host.StartMatch((ulong)Random.Shared.NextInt64()); }).CallDeferred();
            };
        }
        host.Started += start => StartOnline(start);
        _hostSession = host;
        Attach(host, transport, host.Poll);
        GD.Print($"Hosting on port {port} as {name}: {seats} seats on {_map.Name}.");
    }

    private void JoinFromDevOptions(string address)
    {
        int port = Protocol.DefaultPort;
        int colon = address.LastIndexOf(':');
        if (colon > 0 && int.TryParse(address[(colon + 1)..], out int p))
        {
            port = p;
            address = address[..colon];
        }
        var (transport, error) = EnetTransport.Join(address, port);
        if (transport is null)
        {
            NetFailed(error!);
            return;
        }
        var cards = CardLoader.FromJson(DataPaths.Read("cards.json"));
        string name = _dev.NetName ?? "Guest";
        var client = new ClientSession(transport, name, GameVersion, CardDataHash(), cards);
        client.LobbyUpdated += () =>
        {
            GD.Print($"Lobby: {string.Join(", ", client.Lobby!.Lobby.Seats.Where(s => s.Occupied).Select(s => s.Name + (s.Ready ? " (ready)" : "")))}");
            if (!_dev.Autoplay) return;
            var l = client.Lobby!.Lobby;
            var mine = l.Seats[client.Seat];
            if (mine.Army.IsDefaultOrEmpty && !_clientArmySent && l.ZoneOf(client.Seat) is int zone && zone < l.StartZones)
            {
                _clientArmySent = true;
                client.SetArmy(DraftFor(cards, l.ZoneSizes[zone]));
            }
            else if (!mine.Army.IsDefaultOrEmpty && !mine.Ready) client.SetReady(true);
        };
        client.Started += StartOnline;
        _client = client;
        Attach(client, transport, client.Poll);
        GD.Print($"Joining {address}:{port} as {name}.");
    }

    private static System.Collections.Generic.IReadOnlyList<string> DraftFor(System.Collections.Generic.IReadOnlyDictionary<string, UnitCard> cards, int zoneSize) =>
        ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, zoneSize, (ulong)Random.Shared.NextInt64());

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
            if (State.Phase == Phase.GameOver) ReportOnlineResult();
        };
        link.Rejected += reason =>
        {
            _awaitingHost = false;
            if (InOnlineMatch) OnRejected("proposal", reason);
            else GD.PrintErr($"The host refused: {reason}");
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
        };
        link.Ended += reason =>
        {
            GD.Print(reason);
            bool wasOver = InOnlineMatch && State.Phase == Phase.GameOver;
            LeaveOnline();
            NewGame(_humanCards, Screen.Title);
            GD.Print("Back to the title screen.");
            _hud.Log(reason);
            if (_dev.Autoplay && !wasOver) GetTree().Quit(1);
            else if (_dev.Autoplay) GetTree().Quit();
        };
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

    /// <summary>Leaves the online game, if any: a client tells the host; a host ends the match for everyone.</summary>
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

    private void NetFailed(string error)
    {
        GD.PrintErr(error);
        if (_dev.Autoplay) GetTree().Quit(1);
    }
}

using Tactics.Rules;

namespace Tactics.Net;

/// <summary>
/// The host of an online game. It holds the real lobby and the real match: every command, from any computer, is checked
/// here, numbered, and sent to everyone as <see cref="Applied"/>. The host also plays the computer seats, and the seats
/// of players who dropped out, through <see cref="ProposeFor"/>. Seat numbers in a match are player indexes, which are
/// the start zones: lobby seats in order, skipping closed ones.
/// </summary>
public sealed class HostSession : IMatchLink
{
    private readonly ITransport _t;
    private readonly string _gameVersion, _dataHash;
    private readonly IReadOnlyDictionary<string, UnitCard> _cards;
    private readonly List<Command> _log = [];
    private readonly HashSet<int> _rejoining = [];
    private StartInfo? _start;
    private GameState? _state;
    private int[] _lobbySeatOf = [];
    private readonly string _password;

    /// <param name="password">The room password every player must join (or rejoin) with; empty lets anyone in. It stays
    /// here, never in the <see cref="Lobby"/> players are sent.</param>
    public HostSession(ITransport t, string gameVersion, string dataHash, IReadOnlyDictionary<string, UnitCard> cards, Lobby lobby, string password = "")
    {
        _t = t;
        _password = password;
        _gameVersion = gameVersion;
        _dataHash = dataHash;
        _cards = cards;
        Lobby = lobby;
        _t.Received += OnReceived;
        _t.PeerDisconnected += OnDisconnected;
    }

    public Lobby Lobby { get; private set; }
    public bool InMatch => _state is not null;
    public PlayerId LocalSeat => new(PlayerOf(0) ?? 0);
    public GameState State => _state ?? throw new InvalidOperationException("No match is running.");
    public IReadOnlyList<Command> Log => _log;

    public event Action? LobbyUpdated;
    public event Action<StartInfo>? Started;
    /// <summary>During a match the computer took over a seat (its player dropped out) or handed one back (they rejoined).</summary>
    public event Action? SeatsChanged;
    public event Action<Command, ApplyResult>? Applied;
    public event Action<string>? Rejected;
    public event Action<string>? Notice;
    public event Action<GameState>? Resynced { add { } remove { } }
    public event Action<string>? Ended { add { } remove { } }

    /// <summary>The match seats the computer plays: computer seats, and the seats of players who dropped out.</summary>
    public IReadOnlyList<int> ComputerSeats => !InMatch ? [] :
        Enumerable.Range(0, _lobbySeatOf.Length).Where(p => Lobby.Seats[_lobbySeatOf[p]] is var s && (s.Kind == SeatKind.Computer || s.Away)).ToList();

    /// <summary>A change the host makes to the lobby; returns why it isn't allowed, or null.</summary>
    public string? Edit(Func<Lobby, (Lobby, string?)> change)
    {
        var (next, error) = change(Lobby);
        if (error is not null) return error;
        Lobby = next;
        SendLobby();
        return null;
    }

    public string? StartMatch(ulong seed)
    {
        if (Lobby.WhyNotStart(_cards) is { } why) return why;
        var seats = Lobby.Seats.Where(s => s.Occupied).ToList();
        _lobbySeatOf = seats.Select(s => s.Index).ToArray();
        var infos = seats.Select((s, p) => new SeatInfo(p, s.Team, p, s.Name ?? "", s.Kind == SeatKind.Computer || s.Away)).ToList();
        var armies = seats.Select((s, p) => new Army($"seat-{p}", s.Name ?? "", s.Army.ToList())).ToDictionary(a => a.Id);
        _start = new StartInfo(seed, Lobby.BoardJson, infos, armies) { Rules = Lobby.Rules };
        _state = Replay(_start, [], _cards);
        _log.Clear();
        _rejoining.Clear();
        for (int p = 0; p < _lobbySeatOf.Length; p++)
            if (Lobby.Seats[_lobbySeatOf[p]].Peer is int peer && peer != Protocol.HostPeer) Send(peer, new MatchStart(_start, p));
        Started?.Invoke(_start);
        return null;
    }

    /// <summary>Under one per match, starts the turn draft for every seat; null once started, or why not.</summary>
    public string? StartTurnDraft(ulong seed) => InMatch ? "The match has started." : Edit(l => l.StartTurnDraft(_cards, seed));

    /// <summary>
    /// A pick (or, with a null card, a pass) for a computer seat whose turn it is in the turn draft; null once made, or
    /// why not. The caller chooses the card (the computer's picker lives with the opponent, not the network).
    /// </summary>
    public string? ProposeDraftFor(int seat, string? cardId)
    {
        if (InMatch || Lobby.TurnDraft is not { Done: false }) return "No draft is running.";
        if (Lobby.Seats[seat].Kind != SeatKind.Computer) return "The computer doesn't play that seat.";
        return Edit(l => cardId is null ? l.TurnDraftPass(seat, _cards) : l.TurnDraftPick(seat, cardId, _cards));
    }

    /// <summary>Plays the same seats again with a new seed.</summary>
    public string? Rematch(ulong seed) => StartMatch(seed);

    /// <summary>Ends the match for everyone and returns to the lobby. Seats of players who dropped out open again.</summary>
    public void BackToLobby()
    {
        _state = null;
        _start = null;
        _log.Clear();
        _rejoining.Clear();
        foreach (var s in Lobby.Seats.Where(s => s.Away))
            Lobby = Lobby.Replace(s with { Kind = SeatKind.Open, Name = null, Peer = null, Army = [], Ready = false, Away = false });
        Broadcast(new BackToLobby());
        SendLobby();
    }

    public void Propose(Command c) => Handle(Protocol.HostPeer, c);

    /// <summary>A command for a seat the computer plays; null once applied, or why it wasn't.</summary>
    public string? ProposeFor(PlayerId seat, Command c)
    {
        if (!InMatch) return "The match hasn't started.";
        if (!ComputerSeats.Contains(seat.Index) || c.Player != seat) return "The computer doesn't play that seat.";
        return Apply(c, null);
    }

    public void Poll() => _t.Poll();

    public void Close() => _t.Close();

    /// <summary>A match rebuilt from its start and the commands applied so far.</summary>
    public static GameState Replay(StartInfo start, IEnumerable<Command> log, IReadOnlyDictionary<string, UnitCard> cards)
    {
        var slots = start.Seats.Select(s => new PlayerSlot(new PlayerId(s.Seat), new TeamId(s.Team), $"seat-{s.Seat}", s.StartZone)).ToList();
        var state = GameSetup.Create(BoardLoader.FromJson(start.BoardJson), cards, start.Armies, slots, start.Seed, start.Rules);
        foreach (var c in log)
        {
            var r = GameRules.Apply(state, c);
            if (!r.Ok) throw new InvalidOperationException($"The match log doesn't replay: {r.Error}");
            state = r.State;
        }
        return state;
    }

    private int? PlayerOf(int lobbySeat)
    {
        int p = Array.IndexOf(_lobbySeatOf, lobbySeat);
        return p < 0 ? null : p;
    }

    private void OnReceived(int peer, byte[] data)
    {
        Message m;
        try { m = Wire.Decode(data, _cards); }
        catch (FormatException) { return; }
        switch (m)
        {
            case Hello h: OnHello(peer, h); break;
            case Propose p: Handle(peer, p.Command); break;
            case ResyncRequest when InMatch && Lobby.SeatOf(peer) is int seat && PlayerOf(seat) is int player:
                Send(peer, new CatchUp(_start!, _log.ToList(), player));
                break;
            case Leave: OnDisconnected(peer); break;
            case TakeSeat ts when !InMatch: LobbyChange(peer, Lobby.TakeSeat(peer, ts.Seat)); break;
            case SetArmy a when !InMatch && Lobby.SeatOf(peer) is int seat: LobbyChange(peer, Lobby.SetArmy(seat, a.CardIds, _cards)); break;
            case SetReady r when !InMatch && Lobby.SeatOf(peer) is int seat: LobbyChange(peer, Lobby.SetReady(seat, r.Ready, _cards)); break;
            case DraftPick p when !InMatch && Lobby.SeatOf(peer) is int seat: LobbyChange(peer, Lobby.TurnDraftPick(seat, p.CardId, _cards)); break;
            case DraftPass when !InMatch && Lobby.SeatOf(peer) is int seat: LobbyChange(peer, Lobby.TurnDraftPass(seat, _cards)); break;
        }
    }

    private void LobbyChange(int peer, (Lobby, string?) result)
    {
        var (next, error) = result;
        if (error is not null) { Send(peer, new Rejected(error)); return; }
        Lobby = next;
        SendLobby();
    }

    private void OnHello(int peer, Hello h)
    {
        if (Lobby.SeatOf(peer) is not null) return;
        if (h.ProtocolVersion != Protocol.Version || h.GameVersion != _gameVersion || h.DataHash != _dataHash)
        {
            Refuse(peer, "The host has a different version of the game");
            return;
        }
        if (h.Password != _password)
        {
            Refuse(peer, WrongPassword);
            return;
        }
        if (InMatch)
        {
            var seat = Lobby.Seats.FirstOrDefault(s => s.Away && string.Equals(s.Name, h.Name.Trim(), StringComparison.OrdinalIgnoreCase));
            if (seat is null || PlayerOf(seat.Index) is not int player) { Refuse(peer, "The match has already started."); return; }
            Lobby = Lobby.Replace(seat with { Peer = peer });
            _rejoining.Add(player);
            Send(peer, new CatchUp(_start!, _log.ToList(), player));
            Tell($"{seat.Name} is back.");
            SendLobby(); // the seat is still Away until it's handed back: the client mustn't act for it yet
            ReleaseRejoined(null);
            return;
        }
        var (next, error) = Lobby.Join(h.Name, peer);
        if (error is not null) { Refuse(peer, error); return; }
        Lobby = next;
        SendLobby();
    }

    public const string WrongPassword = "Wrong room password.";
    public const string Kicked = "The host removed you from the lobby.";

    /// <summary>
    /// The host removes another player from the lobby: they are told why and disconnected, and their seat opens again
    /// (cancelling a turn draft, as leaving does). Null, or why not: only in the lobby, and only another player's seat.
    /// </summary>
    public string? Kick(int seat)
    {
        if (InMatch) return "Players can only be removed in the lobby.";
        if (seat <= 0 || seat >= Lobby.Seats.Length || Lobby.Seats[seat] is not { Kind: SeatKind.Human, Peer: int peer })
            return "There's no other player in that seat.";
        Refuse(peer, Kicked);
        OnDisconnected(peer);
        return null;
    }

    private void Refuse(int peer, string reason)
    {
        Send(peer, new Refused(reason));
        _t.Disconnect(peer);
    }

    private void OnDisconnected(int peer)
    {
        if (Lobby.SeatOf(peer) is not int seat) return;
        if (!InMatch)
        {
            bool drafting = Lobby.TurnDraft is not null;
            string? name = Lobby.Seats[seat].Name;
            (Lobby, _) = Lobby.Leave(peer);
            if (drafting) Tell($"{name} left, so the draft was cancelled.");
            SendLobby();
            return;
        }
        var s = Lobby.Seats[seat];
        Lobby = Lobby.Replace(s with { Peer = null, Away = true });
        if (PlayerOf(seat) is int player) _rejoining.Remove(player);
        Tell($"{s.Name} dropped out. The computer plays their seat.");
        SendLobby();
        SeatsChanged?.Invoke();
    }

    /// <summary>A proposal from a peer (or the host's own player).</summary>
    private void Handle(int peer, Command c)
    {
        if (!InMatch) { Reject(peer, "The match hasn't started."); return; }
        if (Lobby.SeatOf(peer) is not int seat || PlayerOf(seat) is not int player || Lobby.Seats[seat].Away || c.Player.Index != player)
        {
            Reject(peer, "That isn't your seat.");
            return;
        }
        Apply(c, peer);
    }

    private string? Apply(Command c, int? proposer)
    {
        var r = GameRules.Apply(_state!, c);
        if (!r.Ok)
        {
            string error = r.Error ?? "That can't be done.";
            if (proposer is int p) Reject(p, error);
            return error;
        }
        _state = r.State;
        int seq = _log.Count;
        _log.Add(c);
        Broadcast(new Applied(seq, c, StateHash.Of(_state)));
        Applied?.Invoke(c, r);
        ReleaseRejoined(c);
        return null;
    }

    /// <summary>
    /// Hands seats back to players who rejoined, unless the computer is in the middle of that seat's activation: then
    /// it finishes the activation first.
    /// </summary>
    private void ReleaseRejoined(Command? last)
    {
        foreach (int player in _rejoining.ToList())
        {
            bool midActivation = _state!.Phase == Phase.Turns && _state.ActivePlayer.Index == player;
            if (midActivation && !(last is EndActivation e && e.Player.Index == player)) continue;
            _rejoining.Remove(player);
            var s = Lobby.Seats[_lobbySeatOf[player]];
            Lobby = Lobby.Replace(s with { Away = false });
            SendLobby();
            SeatsChanged?.Invoke();
        }
    }

    private void Reject(int peer, string reason)
    {
        if (peer == Protocol.HostPeer) Rejected?.Invoke(reason);
        else Send(peer, new Rejected(reason));
    }

    private void Tell(string text)
    {
        Broadcast(new Notice(text));
        Notice?.Invoke(text);
    }

    private void Broadcast(Message m)
    {
        var data = Wire.Encode(m);
        foreach (var s in Lobby.Seats)
            if (s.Peer is int peer && peer != Protocol.HostPeer) _t.Send(peer, data);
    }

    private void SendLobby()
    {
        foreach (var s in Lobby.Seats)
            if (s.Peer is int peer && peer != Protocol.HostPeer) Send(peer, new LobbyChanged(Lobby.ViewFor(s.Index), s.Index));
        LobbyUpdated?.Invoke();
    }

    private void Send(int peer, Message m) => _t.Send(peer, Wire.Encode(m));
}

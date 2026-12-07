using Tactics.Rules;

namespace Tactics.Net;

/// <summary>
/// A player's computer in someone else's online game. It says hello to the host, follows the lobby, and in a match
/// applies the host's commands in the host's order, checking after each that it holds the same match as the host. If
/// not, it asks for the log and rebuilds the match from it.
/// </summary>
public sealed class ClientSession : IMatchLink
{
    private readonly ITransport _t;
    private readonly string _name, _gameVersion, _dataHash;
    private readonly IReadOnlyDictionary<string, UnitCard> _cards;
    private GameState? _state;
    private int _nextSeq;
    // _caughtUp: the match was just rebuilt from the host's log and no command has agreed since. Falling out of step
    // again then means this computer plays the rules differently, which another catch-up can't fix.
    private bool _resyncing, _caughtUp, _ended;
    private const string OutOfStep = "Out of step with the host";

    /// <param name="password">The room password to join with; empty for a room that has none.</param>
    public ClientSession(ITransport t, string name, string gameVersion, string dataHash, IReadOnlyDictionary<string, UnitCard> cards, string password = "")
    {
        _t = t;
        _name = name;
        _gameVersion = gameVersion;
        _dataHash = dataHash;
        _cards = cards;
        _t.PeerConnected += p => { if (p == Protocol.HostPeer) Send(new Hello(Protocol.Version, _gameVersion, _dataHash, _name, password)); };
        _t.Received += (_, data) => OnReceived(data);
        _t.Closed += () => End("The host left the match");
    }

    public LobbyView? Lobby { get; private set; }

    /// <summary>The lobby seat this player sits in.</summary>
    public int Seat { get; private set; } = -1;

    public PlayerId LocalSeat { get; private set; }
    public GameState State => _state ?? throw new InvalidOperationException("No match is running.");
    public bool InMatch => _state is not null;

    public event Action? LobbyUpdated;
    public event Action<StartInfo>? Started;
    public event Action? ReturnedToLobby;
    public event Action<Command, ApplyResult>? Applied;
    public event Action<string>? Rejected;
    public event Action<GameState>? Resynced;
    public event Action<string>? Notice;
    public event Action<string>? Ended;

    public void Propose(Command c) => Send(new Propose(c));
    public void TakeSeat(int seat) => Send(new TakeSeat(seat));
    public void SetArmy(IReadOnlyList<string> cardIds) => Send(new SetArmy(cardIds));
    public void SetReady(bool ready) => Send(new SetReady(ready));
    public void DraftPick(string cardId) => Send(new DraftPick(cardId));
    public void DraftPass() => Send(new DraftPass());

    /// <summary>Leaves the game on purpose; in a match the computer plays this seat from now on.</summary>
    public void Leave()
    {
        Send(new Leave());
        _ended = true;
        _t.Close();
    }

    public void Poll() => _t.Poll();

    /// <summary>Test hook: replaces this computer's match, to see it fall out of step.</summary>
    internal void CorruptForTest(GameState s) => _state = s;

    private void OnReceived(byte[] data)
    {
        Message m;
        try { m = Wire.Decode(data, _cards); }
        catch (FormatException) { return; }
        switch (m)
        {
            case Refused r: End(r.Reason); break;
            case LobbyChanged l:
                Lobby = l.Lobby;
                Seat = l.YourSeat;
                LobbyUpdated?.Invoke();
                break;
            case MatchStart s:
                if (Rebuild(s.Start, []) is not { } fresh) break;
                _state = fresh;
                LocalSeat = new PlayerId(s.YourSeat);
                _nextSeq = 0;
                _resyncing = false;
                Started?.Invoke(s.Start);
                break;
            case Applied a: OnApplied(a); break;
            case CatchUp c:
                bool wasInMatch = _state is not null;
                if (Rebuild(c.Start, c.Log) is not { } caught) break;
                _state = caught;
                _caughtUp = wasInMatch;
                LocalSeat = new PlayerId(c.YourSeat);
                _nextSeq = c.Log.Count;
                _resyncing = false;
                if (wasInMatch) Resynced?.Invoke(_state);
                else Started?.Invoke(c.Start);
                break;
            case Rejected r: Rejected?.Invoke(r.Reason); break;
            case Notice n: Notice?.Invoke(n.Text); break;
            case BackToLobby:
                _state = null;
                ReturnedToLobby?.Invoke();
                break;
        }
    }

    private void OnApplied(Applied a)
    {
        if (_state is null || _resyncing || a.Seq < _nextSeq) return;
        var r = a.Seq == _nextSeq ? GameRules.Apply(_state, a.Command) : null;
        if (r is { Ok: true } && StateHash.Of(r.State) == a.Hash)
        {
            _state = r.State;
            _nextSeq++;
            _caughtUp = false;
            Applied?.Invoke(a.Command, r);
            return;
        }
        _resyncing = true;
        Notice?.Invoke(OutOfStep);
        if (_caughtUp) End(OutOfStep);
        else Send(new ResyncRequest());
    }

    /// <summary>The match built from the host's start and log, or null (and the session ended) if this computer can't.</summary>
    private GameState? Rebuild(StartInfo start, IReadOnlyList<Command> log)
    {
        try { return HostSession.Replay(start, log, _cards); }
        catch (Exception e) when (e is InvalidOperationException or ArgumentException or KeyNotFoundException or FormatException)
        {
            End(OutOfStep);
            return null;
        }
    }

    private void End(string reason)
    {
        if (_ended) return;
        _ended = true;
        Ended?.Invoke(reason);
    }

    private void Send(Message m) => _t.Send(Protocol.HostPeer, Wire.Encode(m));
}

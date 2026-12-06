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
    private bool _resyncing, _ended;

    public ClientSession(ITransport t, string name, string gameVersion, string dataHash, IReadOnlyDictionary<string, UnitCard> cards)
    {
        _t = t;
        _name = name;
        _gameVersion = gameVersion;
        _dataHash = dataHash;
        _cards = cards;
        _t.PeerConnected += p => { if (p == Protocol.HostPeer) Send(new Hello(Protocol.Version, _gameVersion, _dataHash, _name)); };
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
        try { m = Wire.Decode(data); }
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
                _state = HostSession.Replay(s.Start, [], _cards);
                LocalSeat = new PlayerId(s.YourSeat);
                _nextSeq = 0;
                _resyncing = false;
                Started?.Invoke(s.Start);
                break;
            case Applied a: OnApplied(a); break;
            case CatchUp c:
                bool wasInMatch = _state is not null;
                _state = HostSession.Replay(c.Start, c.Log, _cards);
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
            Applied?.Invoke(a.Command, r);
            return;
        }
        _resyncing = true;
        Notice?.Invoke("Out of step with the host");
        Send(new ResyncRequest());
    }

    private void End(string reason)
    {
        if (_ended) return;
        _ended = true;
        Ended?.Invoke(reason);
    }

    private void Send(Message m) => _t.Send(Protocol.HostPeer, Wire.Encode(m));
}

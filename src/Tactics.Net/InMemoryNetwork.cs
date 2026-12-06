namespace Tactics.Net;

/// <summary>
/// A network inside one process, for tests: one host and any number of clients. Everything sent is delivered in send
/// order, and only when the receiving end polls.
/// </summary>
public sealed class InMemoryNetwork
{
    private End? _host;
    private readonly Dictionary<int, End> _clients = new();
    private int _nextPeer = Protocol.HostPeer + 1;

    public ITransport Host() => _host = new End(this, Protocol.HostPeer);

    public ITransport Join()
    {
        if (_host is null || _host.IsClosed) throw new InvalidOperationException("No host to join.");
        var c = new End(this, _nextPeer++);
        _clients[c.LocalPeer] = c;
        _host.Enqueue(h => h.RaiseConnected(c.LocalPeer));
        c.Enqueue(e => e.RaiseConnected(Protocol.HostPeer));
        return c;
    }

    private sealed class End(InMemoryNetwork net, int peer) : ITransport
    {
        private readonly Queue<Action<End>> _inbox = new();
        public bool IsClosed { get; private set; }
        public int LocalPeer => peer;
        private bool IsHost => peer == Protocol.HostPeer;

        public event Action<int>? PeerConnected;
        public event Action<int>? PeerDisconnected;
        public event Action<int, byte[]>? Received;
        public event Action? Closed;

        public void Enqueue(Action<End> a) { if (!IsClosed) _inbox.Enqueue(a); }
        public void RaiseConnected(int p) => PeerConnected?.Invoke(p);

        public void Send(int to, byte[] data)
        {
            if (IsClosed) return;
            var copy = (byte[])data.Clone();
            if (IsHost)
            {
                if (net._clients.TryGetValue(to, out var c)) c.Enqueue(e => e.Received?.Invoke(Protocol.HostPeer, copy));
            }
            else net._host?.Enqueue(h => h.Received?.Invoke(peer, copy));
        }

        public void Disconnect(int p)
        {
            if (!IsHost || !net._clients.Remove(p, out var c)) return;
            c.Enqueue(e => { e.Closed?.Invoke(); e.IsClosed = true; });
            Enqueue(h => h.PeerDisconnected?.Invoke(p));
        }

        public void Poll()
        {
            for (int n = _inbox.Count; n > 0 && _inbox.Count > 0; n--) _inbox.Dequeue()(this);
        }

        public void Close()
        {
            if (IsClosed) return;
            if (IsHost)
            {
                foreach (var c in net._clients.Values) c.Enqueue(e => { e.Closed?.Invoke(); e.IsClosed = true; });
                net._clients.Clear();
            }
            else if (net._clients.Remove(peer)) net._host?.Enqueue(h => h.PeerDisconnected?.Invoke(peer));
            IsClosed = true;
            _inbox.Clear();
        }
    }
}

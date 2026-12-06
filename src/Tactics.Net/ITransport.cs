namespace Tactics.Net;

/// <summary>
/// How messages travel between the computers of an online game: ENet in the game, <see cref="InMemoryNetwork"/> in tests.
/// Peers are numbered; the host is <see cref="Protocol.HostPeer"/>. Nothing is raised except inside <see cref="Poll"/>.
/// </summary>
public interface ITransport
{
    /// <summary>This end's peer number: <see cref="Protocol.HostPeer"/> on the host.</summary>
    int LocalPeer { get; }

    event Action<int> PeerConnected;
    event Action<int> PeerDisconnected;
    event Action<int, byte[]> Received;

    /// <summary>On a client: the connection to the host is gone (the host left or turned this client away).</summary>
    event Action Closed;

    void Send(int peer, byte[] data);

    /// <summary>Host only: drop one client, after what was already sent to it.</summary>
    void Disconnect(int peer);

    /// <summary>Raise the events for everything that arrived since the last poll, in order.</summary>
    void Poll();

    void Close();
}

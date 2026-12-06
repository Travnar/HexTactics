using System;
using Godot;
using Tactics.Net;

namespace Tactics.Game.Net;

/// <summary>
/// <see cref="ITransport"/> over Godot's ENet peer: everything goes on one reliable, ordered channel. The host is peer
/// 1; ENet numbers each client itself. Events are raised only from <see cref="Poll"/>, on the main thread.
/// </summary>
public sealed class EnetTransport : ITransport
{
    // How long a silent connection lasts before it counts as gone: short, so a host that crashed is noticed quickly.
    private const int TimeoutLimit = 32, TimeoutMinMs = 3000, TimeoutMaxMs = 8000;

    private readonly ENetMultiplayerPeer _peer;
    private readonly bool _isHost;
    private bool _closed;

    private EnetTransport(ENetMultiplayerPeer peer, bool isHost)
    {
        _peer = peer;
        _isHost = isHost;
        _peer.TransferMode = MultiplayerPeer.TransferModeEnum.Reliable;
        _peer.TransferChannel = 0;
        _peer.PeerConnected += id =>
        {
            ShortenTimeout((int)id);
            PeerConnected?.Invoke((int)id);
        };
        _peer.PeerDisconnected += id =>
        {
            if (_isHost) PeerDisconnected?.Invoke((int)id);
            else Lost();
        };
    }

    public int LocalPeer => _isHost ? Protocol.HostPeer : (int)_peer.GetUniqueId();

    public event Action<int>? PeerConnected;
    public event Action<int>? PeerDisconnected;
    public event Action<int, byte[]>? Received;
    public event Action? Closed;

    /// <summary>Listens for players on <paramref name="port"/>; or why it can't.</summary>
    public static (EnetTransport? Transport, string? Error) Host(int port, int maxClients = 7)
    {
        var peer = new ENetMultiplayerPeer();
        var e = peer.CreateServer(port, maxClients);
        return e == Error.Ok ? (new EnetTransport(peer, true), null) : (null, $"Couldn't host on port {port}: it may be in use.");
    }

    /// <summary>Starts connecting to a host; <see cref="PeerConnected"/> (with the host, 1) says when it's done.</summary>
    public static (EnetTransport? Transport, string? Error) Join(string address, int port)
    {
        var peer = new ENetMultiplayerPeer();
        var e = peer.CreateClient(address, port);
        return e == Error.Ok ? (new EnetTransport(peer, false), null) : (null, $"Couldn't reach {address}:{port}.");
    }

    public void Send(int peer, byte[] data)
    {
        if (_closed) return;
        _peer.SetTargetPeer(peer);
        _peer.PutPacket(data);
    }

    public void Disconnect(int peer)
    {
        // Later, not now: ENet's plain disconnect drops what is still queued, such as the Refused saying why.
        if (_isHost && !_closed && _peer.GetPeer(peer) is { } p) p.PeerDisconnectLater();
    }

    public void Poll()
    {
        if (_closed) return;
        _peer.Poll();
        while (!_closed && _peer.GetAvailablePacketCount() > 0)
        {
            int from = _peer.GetPacketPeer();
            Received?.Invoke(from, _peer.GetPacket());
        }
        // A client that never got through (wrong address, no host) ends up disconnected without a signal.
        if (!_isHost && !_closed && _peer.GetConnectionStatus() == MultiplayerPeer.ConnectionStatus.Disconnected) Lost();
    }

    public void Close()
    {
        if (_closed) return;
        _closed = true;
        _peer.Close();
    }

    private void Lost()
    {
        if (_closed) return;
        _closed = true;
        _peer.Close();
        Closed?.Invoke();
    }

    private void ShortenTimeout(int id)
    {
        if (_peer.GetPeer(id) is { } p) p.SetTimeout(TimeoutLimit, TimeoutMinMs, TimeoutMaxMs);
    }
}

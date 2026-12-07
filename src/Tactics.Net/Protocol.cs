namespace Tactics.Net;

/// <summary>Fixed numbers both ends of a connection agree on.</summary>
public static class Protocol
{
    /// <summary>Raised whenever the messages change in a way an older game can't read.</summary>
    public const int Version = 3;

    /// <summary>The host's peer id, as Godot's networking numbers it.</summary>
    public const int HostPeer = 1;

    public const int DefaultPort = 24680;
}

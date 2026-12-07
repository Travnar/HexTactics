using Tactics.Rules;

namespace Tactics.Net;

/// <summary>
/// What the computers in an online game send each other (see <see cref="Wire"/>). Clients talk only to the host; the
/// host talks to everyone. The host keeps the order: every command goes to it as a <see cref="Propose"/> and comes back
/// to everyone, numbered, as an <see cref="Applied"/>.
/// </summary>
public abstract record Message;

/// <summary>
/// A client's first message. The host refuses a different protocol, game version or card data, and then a
/// <see cref="Password"/> that isn't its room password (empty when the room has none).
/// </summary>
public sealed record Hello(int ProtocolVersion, string GameVersion, string DataHash, string Name, string Password = "") : Message;

/// <summary>The host turned a client away, and why; the connection closes after it.</summary>
public sealed record Refused(string Reason) : Message;

/// <summary>Everything every computer needs to build the same match: the seed, the board itself, the seats and the armies.</summary>
public sealed record StartInfo(ulong Seed, string BoardJson, IReadOnlyList<SeatInfo> Seats, IReadOnlyDictionary<string, Army> Armies)
{
    /// <summary>The match's rules, as the host's lobby set them.</summary>
    public MatchRules Rules { get; init; } = MatchRules.Default;
}

/// <summary>One seat of a match: its team, its start zone, who sits in it, and whether the computer plays it from the start.</summary>
public sealed record SeatInfo(int Seat, int Team, int StartZone, string Name, bool Computer);

/// <summary>The match begins: build it from <see cref="Start"/>; this computer plays <see cref="YourSeat"/>.</summary>
public sealed record MatchStart(StartInfo Start, int YourSeat) : Message;

/// <summary>A client asks the host to apply a command for its seat.</summary>
public sealed record Propose(Command Command) : Message;

/// <summary>Command number <see cref="Seq"/> (from 0) of the match; <see cref="Hash"/> is <see cref="StateHash"/> after it.</summary>
public sealed record Applied(int Seq, Command Command, ulong Hash) : Message;

/// <summary>The host refused the proposer's last command, and why. Only the proposer hears of it.</summary>
public sealed record Rejected(string Reason) : Message;

/// <summary>The match so far, to rebuild it by replaying: for a player who rejoins, or a computer that fell out of step.</summary>
public sealed record CatchUp(StartInfo Start, IReadOnlyList<Command> Log, int YourSeat) : Message;

/// <summary>A client found its match differs from the host's and asks for a <see cref="CatchUp"/>.</summary>
public sealed record ResyncRequest : Message;

/// <summary>A line for every player's log, such as someone dropping out.</summary>
public sealed record Notice(string Text) : Message;

/// <summary>The host has gone back to the lobby after a match.</summary>
public sealed record BackToLobby : Message;

/// <summary>A client is leaving on purpose.</summary>
public sealed record Leave : Message;

/// <summary>The lobby changed: here it is as this player may see it, and the seat they sit in.</summary>
public sealed record LobbyChanged(LobbyView Lobby, int YourSeat) : Message;

/// <summary>A client moves to another open seat.</summary>
public sealed record TakeSeat(int Seat) : Message;

/// <summary>A client's army for its seat, as card ids.</summary>
public sealed record SetArmy(IReadOnlyList<string> CardIds) : Message;

/// <summary>A client is (or is no longer) ready to start.</summary>
public sealed record SetReady(bool Ready) : Message;

/// <summary>A client picks a card on its turn in the turn draft.</summary>
public sealed record DraftPick(string CardId) : Message;

/// <summary>A client is done drafting in the turn draft.</summary>
public sealed record DraftPass : Message;

using Tactics.Rules;

namespace Tactics.Net;

/// <summary>
/// The match as one computer of an online game holds it. Commands go out through <see cref="Propose"/> and come back,
/// in the host's order, as <see cref="Applied"/>; nothing changes <see cref="State"/> any other way.
/// </summary>
public interface IMatchLink
{
    /// <summary>The seat this computer's player plays.</summary>
    PlayerId LocalSeat { get; }

    GameState State { get; }

    void Propose(Command c);

    /// <summary>A command every computer applied, and what it did here.</summary>
    event Action<Command, ApplyResult> Applied;

    /// <summary>The host refused this computer's last proposal, and why.</summary>
    event Action<string> Rejected;

    /// <summary>The match was rebuilt from the host's log; show it afresh.</summary>
    event Action<GameState> Resynced;

    /// <summary>A line for the log, such as someone dropping out.</summary>
    event Action<string> Notice;

    /// <summary>The match is over for this computer, and why, such as "The host left the match".</summary>
    event Action<string> Ended;
}

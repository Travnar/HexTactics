using System.Collections.Immutable;
using Tactics.Rules;

namespace Tactics.Net;

/// <summary>What sits in a lobby seat.</summary>
public enum SeatKind { Open, Human, Computer, Closed }

/// <summary>
/// One seat of the lobby. <see cref="Peer"/> is the connection of the human sitting there. <see cref="Away"/>: during a
/// match, the human dropped out or left, and the computer plays the seat until they rejoin.
/// </summary>
public sealed record Seat(int Index, SeatKind Kind, string? Name, int? Peer, int Team, ImmutableArray<string> Army, bool Ready, bool Away)
{
    public bool Occupied => Kind is SeatKind.Human or SeatKind.Computer;
}

/// <summary>
/// The lobby before (and between) online matches: the map, the seats, who sits where, teams, armies and who is ready.
/// The host holds the real one and changes it only through these methods, each of which returns the new lobby, or the
/// old one and why the change isn't allowed. Start zones go to seats in seat order, skipping closed seats.
/// </summary>
public sealed record Lobby(string MapId, string MapName, string BoardJson, ImmutableArray<int> ZoneSizes, bool ArmiesShown, ImmutableArray<Seat> Seats)
{
    public int StartZones => ZoneSizes.Length;

    /// <summary>The match's rules, which the host sets: they travel to everyone in the lobby and in <see cref="StartInfo"/>.</summary>
    public MatchRules Rules { get; init; } = MatchRules.Default;

    /// <summary>
    /// Under one per match, the turn draft: null until the host starts it, then running, then done (every seat's army is
    /// set from its picks). Changing the rules, the map or the seats cancels it, and every army with it.
    /// </summary>
    public DraftSession? TurnDraft { get; init; }

    private const string DraftFirst = "Draft the armies first.";

    public static Lobby Create(string hostName, string mapId, string mapName, string boardJson)
    {
        var seats = Enumerable.Range(0, Constants.MaxPlayers).Select(i => new Seat(i,
            i == 0 ? SeatKind.Human : i == 1 ? SeatKind.Open : SeatKind.Closed,
            i == 0 ? hostName.Trim() : null, i == 0 ? Protocol.HostPeer : null, i, ImmutableArray<string>.Empty, false, false));
        return new Lobby(mapId, mapName, boardJson, Zones(boardJson), false, seats.ToImmutableArray());
    }

    /// <summary>The seat <paramref name="peer"/> sits in, or null.</summary>
    public int? SeatOf(int peer) => Seats.FirstOrDefault(s => s.Peer == peer)?.Index;

    /// <summary>The start zone of a seat: its place among the seats that aren't closed; null for a closed seat.</summary>
    public int? ZoneOf(int seat) =>
        Seats[seat].Kind == SeatKind.Closed ? null : Seats.Take(seat).Count(s => s.Kind != SeatKind.Closed);

    public (Lobby, string?) Join(string name, int peer)
    {
        name = name.Trim();
        if (name.Length == 0) return (this, "Enter a name first.");
        if (Seats.Any(s => s.Kind == SeatKind.Human && string.Equals(s.Name, name, StringComparison.OrdinalIgnoreCase)))
            return (this, $"Someone in the lobby is already called {name}.");
        if (Seats.FirstOrDefault(s => s.Kind == SeatKind.Open) is not { } open) return (this, "The lobby is full.");
        return (Replace(open with { Kind = SeatKind.Human, Name = name, Peer = peer, Army = [], Ready = false, Away = false }).Cancelled(), null);
    }

    /// <summary>A player leaves the lobby: their seat opens again (and a turn draft is cancelled).</summary>
    public (Lobby, string?) Leave(int peer) =>
        SeatOf(peer) is int i ? (Replace(Emptied(Seats[i])).Cancelled(), null) : (this, null);

    /// <summary>A player moves to another open seat, keeping their army but not their Ready.</summary>
    public (Lobby, string?) TakeSeat(int peer, int seat)
    {
        if (SeatOf(peer) is not int from) return (this, "You aren't in the lobby.");
        if (seat < 0 || seat >= Seats.Length || Seats[seat].Kind != SeatKind.Open) return (this, "That seat is taken.");
        var me = Seats[from];
        var moved = Replace(Emptied(me)).Replace(Seats[seat] with { Kind = SeatKind.Human, Name = me.Name, Peer = peer, Army = me.Army, Ready = false });
        return (moved.ClearReady().Cancelled(), null);
    }

    public (Lobby, string?) SetMap(string mapId, string mapName, string boardJson) =>
        ((this with { MapId = mapId, MapName = mapName, BoardJson = boardJson, ZoneSizes = Zones(boardJson) }).ClearReady().Cancelled(), null);

    public (Lobby, string?) SetArmiesShown(bool shown) => ((this with { ArmiesShown = shown }).ClearReady(), null);

    /// <summary>The host opens, closes or gives a seat to the computer. Seats shift start zones, so every Ready clears.</summary>
    public (Lobby, string?) SetKind(int seat, SeatKind kind)
    {
        if (seat == 0) return (this, "That's the host's seat.");
        if (kind == SeatKind.Human) return (this, "A player takes a seat by joining.");
        var s = Seats[seat];
        if (s.Kind == SeatKind.Human) return (this, $"{s.Name} sits there.");
        var changed = kind == SeatKind.Computer
            ? s with { Kind = kind, Name = "Computer", Peer = null, Army = s.Kind == SeatKind.Computer ? s.Army : [], Ready = false }
            : Emptied(s) with { Kind = kind };
        return (Replace(changed).ClearReady().Cancelled(), null);
    }

    public (Lobby, string?) SetTeam(int seat, int team) =>
        team < 0 || team >= Constants.MaxPlayers ? (this, "Teams are 1 to 8.") : (Replace(Seats[seat] with { Team = team }), null);

    /// <summary>
    /// The host changes the match's rules. Every Ready clears; armies stay, though one that no longer fits can't be
    /// readied until it's fixed. Switching to one per match clears every army, since those are drafted in turns.
    /// </summary>
    public (Lobby, string?) SetRules(MatchRules rules)
    {
        if (rules.Validate() is { } bad) return (this, bad);
        var next = this with { Rules = rules };
        if (rules.DraftStyle == DraftStyle.OnePerMatch && Rules.DraftStyle != DraftStyle.OnePerMatch)
            next = next with { Seats = Seats.Select(s => s with { Army = [] }).ToImmutableArray() };
        return (next.ClearReady().Cancelled(), null);
    }

    /// <summary>
    /// The host starts the turn draft (one per match, every seat settled): seats in seat order, each with its start
    /// zone's size. Every army clears.
    /// </summary>
    public (Lobby, string?) StartTurnDraft(IReadOnlyDictionary<string, UnitCard> cards, ulong seed)
    {
        if (Rules.DraftStyle != DraftStyle.OnePerMatch) return (this, "The draft style isn't one per match.");
        if (TurnDraft is { Done: false }) return (this, "The draft is already running.");
        if (Seats.Any(s => s.Kind == SeatKind.Open)) return (this, "Fill or close the open seats.");
        var seats = new List<DraftSeat>();
        foreach (var s in Seats.Where(s => s.Occupied))
        {
            if (ZoneOf(s.Index) is not int zone || zone >= StartZones) return (this, $"{MapName} has only {StartZones} start zones.");
            seats.Add(new DraftSeat(s.Index, ZoneSizes[zone]));
        }
        if (DraftSession.WhyCannotStart(cards, Rules, seats) is { } why) return (this, why);
        var cleared = this with { Seats = Seats.Select(s => s with { Army = [], Ready = false }).ToImmutableArray() };
        return (cleared with { TurnDraft = DraftSession.Start(cards, Rules, seats, seed) }, null);
    }

    /// <summary>A seat picks a card on its turn. When the draft ends, every seat's army is set from its picks.</summary>
    public (Lobby, string?) TurnDraftPick(int seat, string cardId, IReadOnlyDictionary<string, UnitCard> cards) =>
        TurnDraft is not { Done: false } d ? (this, "No draft is running.") : AfterDraft(d.Pick(seat, cardId), cards);

    /// <summary>A seat is done drafting.</summary>
    public (Lobby, string?) TurnDraftPass(int seat, IReadOnlyDictionary<string, UnitCard> cards) =>
        TurnDraft is not { Done: false } d ? (this, "No draft is running.") : AfterDraft(d.Pass(seat), cards);

    /// <summary>Ends the turn draft, running or done: every army clears and the draft goes back to not started.</summary>
    public Lobby CancelTurnDraft() =>
        this with { TurnDraft = null, Seats = Seats.Select(s => s with { Army = [], Ready = false }).ToImmutableArray() };

    private (Lobby, string?) AfterDraft((DraftSession Session, string? Error) r, IReadOnlyDictionary<string, UnitCard> cards)
    {
        if (r.Error is not null) return (this, r.Error);
        var next = this with { TurnDraft = r.Session };
        if (!r.Session.Done) return (next, null);
        var order = cards.Keys.ToList(); // card-list order, the order figures deploy in
        return (next with
        {
            Seats = Seats.Select(s => s.Occupied
                ? s with { Army = r.Session.PicksOf(s.Index).OrderBy(order.IndexOf).ToImmutableArray(), Ready = false } : s).ToImmutableArray(),
        }, null);
    }

    private Lobby Cancelled() => TurnDraft is null ? this : CancelTurnDraft();

    /// <summary>A seat's army, checked as the draft screen checks it against the seat's start zone. Clears its Ready.</summary>
    public (Lobby, string?) SetArmy(int seat, IReadOnlyList<string> ids, IReadOnlyDictionary<string, UnitCard> cards)
    {
        if (Rules.DraftStyle == DraftStyle.OnePerMatch) return (this, "Under one per match, armies are drafted in turns.");
        if (ArmyProblem(seat, ids, cards) is { } reason) return (this, reason);
        return (Replace(Seats[seat] with { Army = ids.ToImmutableArray(), Ready = false }), null);
    }

    /// <summary>Readying needs an army that fits the current rules (they may have changed since it was drafted).</summary>
    public (Lobby, string?) SetReady(int seat, bool ready, IReadOnlyDictionary<string, UnitCard> cards)
    {
        if (!ready) return (Replace(Seats[seat] with { Ready = false }), null);
        if (Rules.DraftStyle == DraftStyle.OnePerMatch && TurnDraft is not { Done: true }) return (this, DraftFirst);
        if (Seats[seat].Army.IsDefaultOrEmpty) return (this, "Draft an army first.");
        if (ArmyProblem(seat, Seats[seat].Army, cards) is { } reason) return (this, reason);
        return (Replace(Seats[seat] with { Ready = true }), null);
    }

    /// <summary>
    /// Why the match can't start yet, or null if it can. Given the cards, it also checks every army against the current
    /// rules, for computer seats, which never ready.
    /// </summary>
    public string? WhyNotStart(IReadOnlyDictionary<string, UnitCard>? cards = null)
    {
        if (Seats.Any(s => s.Kind == SeatKind.Open)) return "Fill or close the open seats.";
        var occupied = Seats.Where(s => s.Occupied).ToList();
        if (occupied.Count > StartZones) return $"{MapName} has only {StartZones} start zones.";
        if (occupied.Select(s => s.Team).Distinct().Count() < 2) return "At least two teams are needed.";
        if (Rules.DraftStyle == DraftStyle.OnePerMatch && TurnDraft is not { Done: true }) return DraftFirst;
        if (occupied.FirstOrDefault(s => s.Kind == SeatKind.Human && !s.Ready) is { } waiting) return $"{waiting.Name} isn't ready.";
        if (cards is not null)
            foreach (var s in occupied)
            {
                string? why = s.Army.IsDefaultOrEmpty ? "Draft an army first." : ArmyProblem(s.Index, s.Army, cards);
                if (why is not null) return $"{s.Name}: {why}";
            }
        return null;
    }

    private string? ArmyProblem(int seat, IReadOnlyList<string> ids, IReadOnlyDictionary<string, UnitCard> cards)
    {
        if (ZoneOf(seat) is not int zone) return "That seat is closed.";
        if (zone >= StartZones) return $"{MapName} has only {StartZones} start zones.";
        return Draft.Validate(cards, ids, Rules.ArmyPoints, ZoneSizes[zone], Rules.DraftStyle);
    }

    /// <summary>The lobby as <paramref name="seat"/> may see it: other seats' armies are blank unless armies are shown.</summary>
    public LobbyView ViewFor(int seat) =>
        new(ArmiesShown || Rules.DraftStyle == DraftStyle.OnePerMatch ? this : this with { Seats = Seats.Select(s => s.Index == seat ? s : s with { Army = [] }).ToImmutableArray() });

    internal Lobby Replace(Seat s) => this with { Seats = Seats.SetItem(s.Index, s) };

    private Lobby ClearReady() => this with { Seats = Seats.Select(s => s with { Ready = false }).ToImmutableArray() };

    private static Seat Emptied(Seat s) => s with { Kind = SeatKind.Open, Name = null, Peer = null, Army = [], Ready = false, Away = false };

    private static ImmutableArray<int> Zones(string boardJson) =>
        BoardLoader.FromJson(boardJson).StartZones.Select(z => z.Count).ToImmutableArray();
}

/// <summary>A lobby as one player sees it (see <see cref="Lobby.ViewFor"/>): never mistaken for the host's own.</summary>
public sealed record LobbyView(Lobby Lobby);

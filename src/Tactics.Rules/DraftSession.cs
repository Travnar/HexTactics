using System.Collections.Immutable;

namespace Tactics.Rules;

/// <summary>A seat in a turn draft and how many start-zone hexes it has.</summary>
public sealed record DraftSeat(int Seat, int ZoneSize);

/// <summary>One turn of a turn draft: a seat took <see cref="CardId"/>, or passed (null), by choice or automatically.</summary>
public sealed record DraftAction(int Seat, string? CardId);

/// <summary>
/// The turn draft for "one per match": seats take turns picking one card each, and a card picked is gone for everyone.
/// The pick order is a seeded shuffle of the seats, run back and forth (1, 2 … N, N … 2, 1, 1, 2 …), skipping seats
/// that have passed. A seat with nothing it can still take passes automatically. The draft ends when every seat has
/// passed. Pure and deterministic: the same seed and the same actions always give the same draft.
/// </summary>
public sealed record DraftSession
{
    private readonly IReadOnlyDictionary<string, UnitCard> _cards;
    private readonly ImmutableDictionary<int, ImmutableArray<string>> _picks;
    private readonly ImmutableDictionary<string, int> _taken;
    private readonly ImmutableHashSet<int> _passed;
    /// <summary>Position in the back-and-forth sequence of the seat whose turn it is.</summary>
    private readonly int _position;

    public MatchRules Rules { get; }
    public ulong Seed { get; }
    public ImmutableArray<DraftSeat> Seats { get; }
    public ImmutableArray<DraftAction> Log { get; }
    /// <summary>Seat numbers in the order of the first pass.</summary>
    public ImmutableArray<int> Order { get; }

    private DraftSession(IReadOnlyDictionary<string, UnitCard> cards, MatchRules rules, ulong seed, ImmutableArray<DraftSeat> seats,
        ImmutableArray<int> order, ImmutableArray<DraftAction> log, ImmutableDictionary<int, ImmutableArray<string>> picks,
        ImmutableDictionary<string, int> taken, ImmutableHashSet<int> passed, int position)
    {
        _cards = cards;
        Rules = rules;
        Seed = seed;
        Seats = seats;
        Order = order;
        Log = log;
        _picks = picks;
        _taken = taken;
        _passed = passed;
        _position = position;
    }

    /// <summary>The card pool the draft picks from.</summary>
    public IReadOnlyDictionary<string, UnitCard> Cards => _cards;

    public bool Done => _passed.Count == Seats.Length;

    /// <summary>The seat whose pick it is, or null when the draft is over.</summary>
    public int? Turn => Done ? null : SeatAt(_position);

    public ImmutableArray<string> PicksOf(int seat) => _picks.TryGetValue(seat, out var p) ? p : [];

    /// <summary>Every card picked so far, and the seat that took it.</summary>
    public IReadOnlyDictionary<string, int> Taken => _taken;

    public bool HasPassed(int seat) => _passed.Contains(seat);

    public int PointsLeft(int seat) => Rules.ArmyPoints - Draft.Cost(_cards, PicksOf(seat));

    public int ZoneLeft(int seat) => ZoneOf(seat) - Draft.Figures(_cards, PicksOf(seat));

    /// <summary>The cards still in no army that fit the seat's points and start zone, in card-id order.</summary>
    public IReadOnlyList<string> Options(int seat)
    {
        int points = PointsLeft(seat), zone = ZoneLeft(seat);
        return _cards.Values.Where(c => !_taken.ContainsKey(c.Id) && c.Points <= points && c.Hexes <= zone)
            .Select(c => c.Id).OrderBy(id => id, StringComparer.Ordinal).ToList();
    }

    /// <summary>Why a turn draft can't start with these seats, or null if it can.</summary>
    public static string? WhyCannotStart(IReadOnlyDictionary<string, UnitCard> cards, MatchRules rules, IReadOnlyList<DraftSeat> seats)
    {
        if (rules.Validate() is { } bad) return bad;
        if (seats.Count < 2) return "A turn draft needs at least two players.";
        if (seats.Select(s => s.Seat).Distinct().Count() != seats.Count) return "Each seat can draft only once.";
        foreach (var seat in seats)
            if (!cards.Values.Any(c => c.Points <= rules.ArmyPoints && c.Hexes <= seat.ZoneSize))
                return $"No card fits {rules.ArmyPoints} points and a start zone of {seat.ZoneSize}.";
        return null;
    }

    public static DraftSession Start(IReadOnlyDictionary<string, UnitCard> cards, MatchRules rules, IReadOnlyList<DraftSeat> seats, ulong seed)
    {
        if (WhyCannotStart(cards, rules, seats) is { } why) throw new ArgumentException(why);
        var order = seats.Select(s => s.Seat).ToList();
        var rng = new Rng(seed);
        for (int i = order.Count - 1; i > 0; i--)
        {
            (int j, rng) = rng.NextInt(i + 1);
            (order[i], order[j]) = (order[j], order[i]);
        }
        var s = new DraftSession(cards, rules, seed, seats.ToImmutableArray(), order.ToImmutableArray(), [],
            ImmutableDictionary<int, ImmutableArray<string>>.Empty, ImmutableDictionary<string, int>.Empty, [], 0);
        return s.AutoPass();
    }

    /// <summary>A draft rebuilt from its start and its log (automatic passes included); throws if the log doesn't replay.</summary>
    public static DraftSession Replay(IReadOnlyDictionary<string, UnitCard> cards, MatchRules rules, IReadOnlyList<DraftSeat> seats,
        ulong seed, IEnumerable<DraftAction> log)
    {
        var s = Start(cards, rules, seats, seed);
        foreach (var a in log)
        {
            var (next, error) = a.CardId is null ? s.Pass(a.Seat) : s.Pick(a.Seat, a.CardId);
            if (error is not null && !(a.CardId is null && s.HasPassed(a.Seat)))
                throw new ArgumentException($"The draft log doesn't replay: {error}");
            if (error is null) s = next;
        }
        return s;
    }

    public (DraftSession, string?) Pick(int seat, string cardId)
    {
        if (Done) return (this, "The draft is over.");
        if (Turn != seat) return (this, "It isn't your pick.");
        if (!_cards.TryGetValue(cardId, out var card)) return (this, "Unknown card.");
        if (_taken.ContainsKey(cardId)) return (this, $"{card.Name} is already taken.");
        if (card.Points > PointsLeft(seat) || card.Hexes > ZoneLeft(seat)) return (this, $"{card.Name} doesn't fit your points or start zone.");
        var next = With(Log.Add(new DraftAction(seat, cardId)), _picks.SetItem(seat, PicksOf(seat).Add(cardId)),
            _taken.Add(cardId, seat), _passed, _position);
        return (next.Advance().AutoPass(), null);
    }

    public (DraftSession, string?) Pass(int seat)
    {
        if (Done) return (this, "The draft is over.");
        if (Turn != seat) return (this, "It isn't your pick.");
        if (PicksOf(seat).IsEmpty) return (this, "Pick at least one unit before you pass.");
        return (PassNow(seat).Advance().AutoPass(), null);
    }

    private int ZoneOf(int seat) => Seats.First(s => s.Seat == seat).ZoneSize;

    private int SeatAt(int position)
    {
        int n = Order.Length, round = position / n, i = position % n;
        return Order[round % 2 == 0 ? i : n - 1 - i];
    }

    private DraftSession PassNow(int seat) => With(Log.Add(new DraftAction(seat, null)), _picks, _taken, _passed.Add(seat), _position);

    /// <summary>Moves the turn to the next seat in the sequence that hasn't passed.</summary>
    private DraftSession Advance()
    {
        if (Done) return this;
        int p = _position + 1;
        while (_passed.Contains(SeatAt(p))) p++;
        return With(Log, _picks, _taken, _passed, p);
    }

    /// <summary>While the seat whose turn it is has nothing it can take, it passes.</summary>
    private DraftSession AutoPass()
    {
        var s = this;
        while (!s.Done && s.Options(s.Turn!.Value).Count == 0) s = s.PassNow(s.Turn.Value).Advance();
        return s;
    }

    private DraftSession With(ImmutableArray<DraftAction> log, ImmutableDictionary<int, ImmutableArray<string>> picks,
        ImmutableDictionary<string, int> taken, ImmutableHashSet<int> passed, int position) =>
        new(_cards, Rules, Seed, Seats, Order, log, picks, taken, passed, position);
}

using System.Collections.Immutable;

namespace Tactics.Rules;

public static class GameSetup
{
    /// <summary>
    /// The unit id for the <paramref name="copy"/>-th unit (from 1) of a card in a seat's army: "0:gaol_sentinels", then
    /// "0:gaol_sentinels#2" for a second copy of a common card, and so on.
    /// </summary>
    public static string UnitId(PlayerId seat, string cardId, int copy = 1) =>
        copy <= 1 ? $"{seat.Index}:{cardId}" : $"{seat.Index}:{cardId}#{copy}";

    /// <summary>Which copy of its card a unit is: 2 for "0:gaol_sentinels#2", else 1.</summary>
    public static int CopyOf(string unitId) =>
        unitId.LastIndexOf('#') is int i and >= 0 && int.TryParse(unitId[(i + 1)..], out int n) ? n : 1;

    /// <summary>The hex at the rounded mean of every tile's axial coordinates: what figures face at the start.</summary>
    public static Hex BoardCenter(Board board) =>
        new((int)Math.Round(board.Tiles.Keys.Average(h => h.Q)), (int)Math.Round(board.Tiles.Keys.Average(h => h.R)));

    /// <summary><paramref name="first"/>, then alternately clockwise and counter-clockwise by 1, 2 and 3 steps.</summary>
    private static IEnumerable<int> FacingsOutward(int first)
    {
        yield return first;
        for (int k = 1; k <= 3; k++)
        {
            yield return (first + 6 - k) % 6;
            if (k < 3) yield return (first + k) % 6;
        }
    }

    /// <summary>
    /// Creates a new game. Figures are auto-deployed into each player's start zone in army card order,
    /// filling the zone's hexes in list order. Figure ids start at 1.
    /// </summary>
    public static GameState Create(
        Board board,
        IReadOnlyDictionary<string, UnitCard> cards,
        IReadOnlyDictionary<string, Army> armies,
        IReadOnlyList<PlayerSlot> players,
        ulong seed,
        MatchRules? rules = null)
    {
        rules ??= MatchRules.Default;
        if (rules.Validate() is { } bad) throw new ArgumentException(bad);
        if (players.Count < Constants.MinPlayers || players.Count > Constants.MaxPlayers)
            throw new ArgumentException($"A game needs {Constants.MinPlayers} to {Constants.MaxPlayers} players.");
        for (int i = 0; i < players.Count; i++)
            if (players[i].Id.Index != i) throw new ArgumentException("Player ids must be 0..N-1 in order.");
        if (players.Select(p => p.Team).Distinct().Count() < 2)
            throw new ArgumentException("A game needs at least two teams.");
        if (players.Select(p => p.StartZone).Distinct().Count() != players.Count)
            throw new ArgumentException("Each player needs their own start zone.");

        var units = ImmutableDictionary.CreateBuilder<string, Unit>();
        var figures = ImmutableDictionary.CreateBuilder<int, Figure>();
        int nextId = 1;
        var center = BoardCenter(board);
        foreach (var slot in players)
        {
            if (slot.StartZone < 0 || slot.StartZone >= board.StartZones.Count)
                throw new ArgumentException($"Board has no start zone {slot.StartZone}.");
            if (!armies.TryGetValue(slot.ArmyId, out var army))
                throw new ArgumentException($"Unknown army '{slot.ArmyId}'.");
            var free = board.StartZones[slot.StartZone].ToList();
            var copies = new Dictionary<string, int>();
            foreach (var cardId in army.CardIds)
            {
                var card = cards.TryGetValue(cardId, out var c) ? c : throw new ArgumentException($"Unknown card '{cardId}'.");
                int copy = copies[cardId] = copies.GetValueOrDefault(cardId) + 1;
                var unitId = UnitId(slot.Id, cardId, copy);
                var ids = ImmutableArray.CreateBuilder<int>();
                for (int i = 0; i < card.FigureCount; i++)
                {
                    if (free.Count == 0) throw new ArgumentException($"Start zone {slot.StartZone} is too small for army '{army.Id}'.");
                    var head = free[0];
                    Hex? tail = null;
                    int facing = Facings.Toward(head, center);
                    if (card.Size == 2)
                    {
                        // A long base takes the first free zone hex where some facing, tried from "toward the center"
                        // outward, puts the tail on a free zone hex of the same height directly behind it.
                        int Height(Hex h) => board.Tiles[h].Height;
                        (Hex Head, int Facing)? pick = null;
                        foreach (var h in free)
                        {
                            foreach (int f in FacingsOutward(Facings.Toward(h, center)))
                            {
                                var t = h - Hex.Directions[f];
                                if (free.Contains(t) && Height(t) == Height(h)) { pick = (h, f); break; }
                            }
                            if (pick is not null) break;
                        }
                        if (pick is not { } p) throw new ArgumentException($"Start zone {slot.StartZone} has no level room for the long base of '{cardId}'.");
                        (head, facing) = p;
                        tail = head - Hex.Directions[facing];
                        free.Remove(tail.Value);
                    }
                    free.Remove(head);
                    figures.Add(nextId, new Figure(nextId, unitId, head, 0) { Tail = tail, Facing = facing });
                    ids.Add(nextId++);
                }
                units.Add(unitId, new Unit(unitId, cardId, slot.Id, ids.ToImmutable()));
            }
        }

        return new GameState(
            board,
            cards.ToImmutableDictionary(),
            units.ToImmutable(),
            figures.ToImmutable(),
            Round: 1,
            Phase: Phase.AssignOrders,
            Orders: ImmutableDictionary<PlayerId, ImmutableArray<string>>.Empty,
            RevealedCount: players.ToImmutableDictionary(p => p.Id, _ => 0),
            Players: players.ToImmutableArray(),
            TurnOrder: players.Select(p => p.Id).ToImmutableArray(),
            TurnIndex: 0,
            Current: null,
            Rng: new Rng(seed),
            WinningTeam: null,
            IsDraw: false) { Coffers = Rules.Coffers.Deal(board, seed), Rules = rules };
    }
}

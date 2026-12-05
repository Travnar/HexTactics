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

    /// <summary>
    /// Creates a new game. Figures are auto-deployed into each player's start zone in army card order,
    /// filling the zone's hexes in list order. Figure ids start at 1.
    /// </summary>
    public static GameState Create(
        Board board,
        IReadOnlyDictionary<string, UnitCard> cards,
        IReadOnlyDictionary<string, Army> armies,
        IReadOnlyList<PlayerSlot> players,
        ulong seed)
    {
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
                    if (card.Size == 2)
                    {
                        // A long base takes the first free zone hex that has another free zone hex beside it at the same
                        // height: the head on the first, the tail on the second.
                        int Height(Hex h) => board.Tiles[h].Height;
                        int hi = free.FindIndex(h => free.Any(t => t.DistanceTo(h) == 1 && Height(t) == Height(h)));
                        if (hi < 0) throw new ArgumentException($"Start zone {slot.StartZone} has no level room for the long base of '{cardId}'.");
                        head = free[hi];
                        tail = free.First(t => t.DistanceTo(head) == 1 && Height(t) == Height(head));
                        free.Remove(tail.Value);
                    }
                    free.Remove(head);
                    figures.Add(nextId, new Figure(nextId, unitId, head, 0) { Tail = tail });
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
            IsDraw: false) { Coffers = Rules.Coffers.Deal(board, seed) };
    }
}

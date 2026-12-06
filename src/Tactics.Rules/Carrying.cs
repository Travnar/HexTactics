namespace Tactics.Rules;

/// <summary>
/// Carry (<see cref="Abilities.Carry"/>): a carrier that moves may take up to "maxFigures" of its owner's figures from the
/// listed "cards" with it, each one beside it before the move, and set each down beside its destination. Carried figures
/// take no disengage strikes and keep their own move and attack.
/// </summary>
public static class Carrying
{
    /// <summary>The card ids a carry ability may take, from its comma-separated "cards" setting.</summary>
    public static IReadOnlyList<string> Cards(CardAbility carry) =>
        carry.Settings.Text("cards", "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    public static int MaxFigures(CardAbility carry) => carry.Settings.Int("maxFigures", 0);

    /// <summary>The figures <paramref name="carrier"/> could take on a move from where it stands now, lowest id first.</summary>
    public static IReadOnlyList<Figure> Eligible(GameState s, Figure carrier)
    {
        if (s.CardOf(carrier).Get(Abilities.Carry) is not { } carry) return [];
        var cards = Cards(carry);
        var owner = s.OwnerOf(carrier);
        return s.Figures.Values
            .Where(o => o.Id != carrier.Id && !o.IsLarge && s.OwnerOf(o) == owner && cards.Contains(s.Units[o.UnitId].CardId)
                        && o.Hex.DistanceTo(carrier.Hex) == 1)
            .OrderBy(o => o.Id).ToList();
    }

    /// <summary>
    /// Where <paramref name="carried"/> could be set down when <paramref name="carrier"/> moves to <paramref name="destination"/>
    /// carrying the figures in <paramref name="lifted"/>: a hex beside the destination with a tile, no terrain piece, no water or
    /// lava, a height within the carried figure's Climb of the destination, no figure except ones being moved, and not in
    /// <paramref name="taken"/>. Sorted by (Q, R).
    /// </summary>
    public static IReadOnlyList<Hex> SetDownHexes(GameState s, Figure carrier, Hex destination, Figure carried,
        IReadOnlyCollection<int> lifted, IReadOnlyCollection<Hex> taken)
    {
        int climb = s.CardOf(carried).Climb;
        int height = s.HeightAt(destination);
        return destination.Neighbors()
            .Where(h => s.Board.TryGetTile(h, out var t) && t.Feature == Feature.None && t.Terrain is not (Terrain.Water or Terrain.Lava)
                        && Math.Abs(t.Height - height) <= climb && !taken.Contains(h)
                        && (s.FigureAt(h) is not { } o || o.Id == carrier.Id || lifted.Contains(o.Id)))
            .OrderBy(h => h.Q).ThenBy(h => h.R).ToList();
    }

    /// <summary>Why a move's carried list is not allowed, or null when it is (an empty or missing list always is).</summary>
    public static string? Problem(GameState s, Figure carrier, Hex destination, IReadOnlyList<CarriedFigure>? carriedList)
    {
        if (carriedList is not { Count: > 0 }) return null;
        if (s.CardOf(carrier).Get(Abilities.Carry) is not { } carry) return "That figure can't carry others.";
        if (carriedList.Count > MaxFigures(carry)) return $"It can carry at most {MaxFigures(carry)}.";
        if (carriedList.Select(c => c.FigureId).Distinct().Count() != carriedList.Count) return "A figure can only be carried once.";
        if (carriedList.Select(c => c.SetDown).Distinct().Count() != carriedList.Count) return "Two carried figures can't share a hex.";
        var eligible = Eligible(s, carrier).Select(f => f.Id).ToHashSet();
        if (carriedList.Any(c => !eligible.Contains(c.FigureId))) return "That figure can't be carried.";
        var lifted = carriedList.Select(c => c.FigureId).ToHashSet();
        foreach (var c in carriedList)
            if (!SetDownHexes(s, carrier, destination, s.Figures[c.FigureId], lifted, []).Contains(c.SetDown))
                return "A carried figure can't be set down there.";
        return null;
    }

    /// <summary>
    /// Sets each carried figure down (after the carrier has finished its path), emitting <see cref="FigureCarried"/>, then
    /// opens any coffer and claims any shrine it lands on.
    /// </summary>
    internal static GameState SetDown(GameState s, int carrierId, IReadOnlyList<CarriedFigure>? carriedList, List<GameEvent> events)
    {
        if (carriedList is not { Count: > 0 }) return s;
        foreach (var c in carriedList)
        {
            var f = s.Figures[c.FigureId];
            s = s with { Figures = s.Figures.SetItem(f.Id, f with { Hex = c.SetDown, Facing = s.Figures[carrierId].Facing }) };
            events.Add(new FigureCarried(carrierId, f.Id, f.Hex, c.SetDown));
        }
        foreach (var c in carriedList)
        {
            if (s.Phase == Phase.GameOver || !s.Figures.ContainsKey(c.FigureId)) continue;
            s = Coffers.OpenIfOnCoffer(s, c.FigureId, events);
            s = Shrines.ClaimIfOnShrine(s, c.FigureId, events);
        }
        return s;
    }
}

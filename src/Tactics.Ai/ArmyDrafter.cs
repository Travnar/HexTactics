using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>
/// Picks an army for a computer player under a point budget. It sees only the card list, the budget and its
/// own start-zone size, never another player's draft.
/// </summary>
public static class ArmyDrafter
{
    /// <summary>Armies costing at least this percentage of the best cost found are candidates.</summary>
    public const int SpendPercent = 85;

    /// <summary>Random armies built per draft. Enough to find near-full armies with any card list size.</summary>
    public const int Tries = 400;

    /// <summary>
    /// Builds <see cref="Tries"/> random armies with the seeded RNG. Each one adds a random card that still fits (budget,
    /// start zone, and a unique card only once; a common card may come again, unless <paramref name="style"/> allows
    /// nothing to repeat) until none does. Keeps the distinct armies
    /// costing at least <see cref="SpendPercent"/>% of the best one, and picks one of those. Returns card ids in card-id
    /// order (repeats side by side), or an empty list when no card fits.
    /// </summary>
    public static IReadOnlyList<string> Choose(IReadOnlyDictionary<string, UnitCard> cards, int budget, int zoneSize, ulong seed,
        DraftStyle style = DraftStyle.Copies)
    {
        var ids = cards.Keys.OrderBy(id => id, StringComparer.Ordinal).ToList();
        var rng = new Rng(seed);
        var armies = new List<(List<string> Ids, int Cost)>();
        var seen = new HashSet<string>();
        for (int t = 0; t < Tries; t++)
        {
            var pick = new List<string>();
            int cost = 0, figures = 0;
            while (true)
            {
                var options = ids.Where(id =>
                {
                    var c = cards[id];
                    return cost + c.Points <= budget && figures + c.Hexes <= zoneSize && !((c.Unique || style != DraftStyle.Copies) && pick.Contains(id));
                }).ToList();
                if (options.Count == 0) break;
                (int i, rng) = rng.NextInt(options.Count);
                var card = cards[options[i]];
                pick.Add(card.Id);
                cost += card.Points;
                figures += card.Hexes;
            }
            if (pick.Count == 0) continue;
            pick.Sort(StringComparer.Ordinal);
            if (seen.Add(string.Join(",", pick))) armies.Add((pick, cost));
        }
        if (armies.Count == 0) return [];

        int best = armies.Max(a => a.Cost);
        var candidates = armies.Where(a => a.Cost * 100L >= best * (long)SpendPercent).ToList();
        var (index, _) = rng.NextInt(candidates.Count);
        return candidates[index].Ids;
    }
}

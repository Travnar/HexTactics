using Tactics.Rules;

namespace Tactics.Ai;

/// <summary>
/// Picks an army for a computer player under a point budget. It sees only the card list, the budget and its
/// own start-zone size, never another player's draft.
/// </summary>
public static class ArmyDrafter
{
    /// <summary>Largest card list the exhaustive search accepts (2^16 subsets).</summary>
    public const int MaxCards = 16;

    /// <summary>Armies costing at least this percentage of the best achievable cost are candidates.</summary>
    public const int SpendPercent = 85;

    /// <summary>
    /// Lists every valid army (non-empty subset of the cards), keeps those costing at least
    /// <see cref="SpendPercent"/>% of the best valid cost, and picks one uniformly with the seeded RNG.
    /// Returns card ids in card-id order, or an empty list when no card fits.
    /// </summary>
    public static IReadOnlyList<string> Choose(IReadOnlyDictionary<string, UnitCard> cards, int budget, int zoneSize, ulong seed)
    {
        if (cards.Count > MaxCards)
            throw new NotSupportedException(
                $"ArmyDrafter enumerates every subset and supports at most {MaxCards} cards; got {cards.Count}.");

        var ids = cards.Keys.OrderBy(id => id, StringComparer.Ordinal).ToList();
        var valid = new List<(List<string> Ids, int Cost)>();
        for (int mask = 1; mask < 1 << ids.Count; mask++)
        {
            var pick = new List<string>();
            for (int i = 0; i < ids.Count; i++)
                if ((mask & (1 << i)) != 0) pick.Add(ids[i]);
            if (Draft.Validate(cards, pick, budget, zoneSize) is null)
                valid.Add((pick, Draft.Cost(cards, pick)));
        }
        if (valid.Count == 0) return [];

        int best = valid.Max(v => v.Cost);
        var candidates = valid.Where(v => v.Cost * 100L >= best * (long)SpendPercent).ToList();
        var (index, _) = new Rng(seed).NextInt(candidates.Count);
        return candidates[index].Ids;
    }
}

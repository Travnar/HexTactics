namespace Tactics.Rules;

/// <summary>Pure queries for drafting an army of unit cards under a point budget.</summary>
public static class Draft
{
    /// <summary>Total points of the given cards. Every id must be a known card.</summary>
    public static int Cost(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyList<string> cardIds) =>
        cardIds.Sum(id => cards[id].Points);

    /// <summary>Start-zone hexes the given cards need: one per figure, two for a large one. Every id must be a known card.</summary>
    public static int Figures(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyList<string> cardIds) =>
        cardIds.Sum(id => cards[id].Hexes);

    /// <summary>Null when the army is legal; otherwise the first reason it is not.</summary>
    public static string? Validate(IReadOnlyDictionary<string, UnitCard> cards, IReadOnlyList<string> cardIds, int budget, int zoneSize,
        DraftStyle style = DraftStyle.Copies)
    {
        if (cardIds.Count == 0)
            return "Pick at least one unit.";
        foreach (var id in cardIds)
            if (!cards.ContainsKey(id))
                return $"Unknown card '{id}'.";
        var seen = new HashSet<string>();
        foreach (var id in cardIds)
            if (!seen.Add(id))
            {
                if (style != DraftStyle.Copies) return $"{cards[id].Name} can be taken only once in this draft.";
                if (cards[id].Unique) return $"{cards[id].Name} is unique: an army can have only one.";
            }
        int cost = Cost(cards, cardIds);
        if (cost > budget)
            return $"Army costs {cost}, budget is {budget}.";
        int figures = Figures(cards, cardIds);
        if (figures > zoneSize)
            return $"Army has {figures} figures; the start zone holds {zoneSize}.";
        return null;
    }
}

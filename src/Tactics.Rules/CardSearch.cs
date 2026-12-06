namespace Tactics.Rules;

/// <summary>How the draft's card list is ordered. Ties always go by name, then id.</summary>
public enum CardSort { Cost, Name, Faction, Life }

/// <summary>
/// What the draft screen asks for: text to find, and filters. Within a group (factions, kinds) any listed value will do;
/// across groups every set filter must hold. An empty group means any.
/// </summary>
public sealed record CardQuery
{
    public string Text { get; init; } = "";
    public IReadOnlySet<string> Factions { get; init; } = new HashSet<string>();
    public IReadOnlySet<UnitKind> Kinds { get; init; } = new HashSet<UnitKind>();
    /// <summary>Only cards with Range above 1.</summary>
    public bool Ranged { get; init; }
    /// <summary>Only cards with a special attack (see <see cref="SpecialAttacks"/>).</summary>
    public bool Special { get; init; }
    /// <summary>Only cards that fly.</summary>
    public bool Flying { get; init; }
    /// <summary>Only cards costing at most this many points.</summary>
    public int? MaxCost { get; init; }
    public CardSort Sort { get; init; } = CardSort.Cost;
}

/// <summary>Searching, filtering and sorting unit cards for the draft screen.</summary>
public static class CardSearch
{
    public static IReadOnlyList<UnitCard> Find(IReadOnlyDictionary<string, UnitCard> cards, CardQuery q)
    {
        var found = cards.Values.Where(c =>
            Matches(c, q.Text)
            && (q.Factions.Count == 0 || q.Factions.Contains(c.Faction))
            && (q.Kinds.Count == 0 || q.Kinds.Contains(c.Kind))
            && (!q.Ranged || c.Range > 1)
            && (!q.Special || SpecialAttacks.Of(c).Any())
            && (!q.Flying || c.Has(Abilities.Flying))
            && (q.MaxCost is not int max || c.Points <= max));
        var sorted = q.Sort switch
        {
            CardSort.Name => found.OrderBy(c => 0),
            CardSort.Faction => found.OrderBy(c => c.Faction, StringComparer.OrdinalIgnoreCase).ThenBy(c => c.Points),
            CardSort.Life => found.OrderByDescending(c => c.Life * c.FigureCount),
            _ => found.OrderBy(c => c.Points),
        };
        return sorted.ThenBy(c => c.Name, StringComparer.OrdinalIgnoreCase).ThenBy(c => c.Id, StringComparer.Ordinal).ToList();
    }

    /// <summary>
    /// Whether the trimmed <paramref name="text"/> (case ignored) is part of the card's name, faction, kin, calling, or an
    /// ability's name or text. Empty text matches every card.
    /// </summary>
    public static bool Matches(UnitCard card, string text)
    {
        string t = text.Trim();
        if (t.Length == 0) return true;
        bool Has(string s) => s.Contains(t, StringComparison.OrdinalIgnoreCase);
        return Has(card.Name) || Has(card.Faction) || Has(card.Kin) || Has(card.Calling)
            || card.Abilities.Any(a => Has(a.Name) || Has(a.Text));
    }
}

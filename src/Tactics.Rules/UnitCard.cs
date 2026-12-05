using System.Collections.Immutable;
using System.Globalization;

namespace Tactics.Rules;

public enum UnitKind { Hero, Squad }

/// <summary>
/// A unit card. Squad figures each have <see cref="Life"/> life (1 for squads). A card has any number of
/// <see cref="Abilities"/>; rules ask <see cref="Has"/> and <see cref="Get"/>, never one ability id. A
/// <see cref="Unique"/> card can be in an army once; a common one any number of times. <see cref="Kin"/> (what the
/// unit is) and <see cref="Calling"/> (what it does) are the types other abilities can name.
/// </summary>
public sealed record UnitCard(
    string Id, string Name, string Faction, UnitKind Kind, int FigureCount,
    int Life, int Move, int Range, int Attack, int Defense, int Climb,
    ImmutableArray<CardAbility> Abilities, string VisualId, int Points,
    bool Unique = false, string Kin = "", string Calling = "")
{
    /// <summary>Hexes each figure stands on: 1, or 2 for a large figure on a long base.</summary>
    public int Size { get; init; } = 1;

    /// <summary>Start-zone hexes the unit's figures need.</summary>
    public int Hexes => FigureCount * Size;

    public bool Has(string abilityId) => Abilities.Any(a => a.Id == abilityId);

    /// <summary>The card's first ability with this id, or null.</summary>
    public CardAbility? Get(string abilityId) => Abilities.FirstOrDefault(a => a.Id == abilityId);

    /// <summary>A copy of the card whose only ability is <paramref name="abilityId"/> (named after it unless a name is given).</summary>
    public UnitCard WithAbility(string abilityId, string? name = null, AbilitySettings? settings = null) =>
        this with { Abilities = ImmutableArray.Create(new CardAbility(abilityId, name ?? abilityId, "", settings ?? AbilitySettings.Empty)) };

    /// <summary>A copy of the card with <paramref name="ability"/> added after its others.</summary>
    public UnitCard AddAbility(CardAbility ability) => this with { Abilities = Abilities.Add(ability) };
}

/// <summary>One ability on a card: the rule (<see cref="Id"/>), the card's own name and text for it, and its settings.</summary>
public sealed record CardAbility(string Id, string Name, string Text, AbilitySettings Settings)
{
    public static CardAbility Of(string id, string? name = null, AbilitySettings? settings = null) =>
        new(id, name ?? id, "", settings ?? AbilitySettings.Empty);
}

/// <summary>An ability's settings from card data: numbers and words by name. Checked at load by <see cref="AbilityRegistry"/>.</summary>
public sealed class AbilitySettings
{
    public static readonly AbilitySettings Empty = new(ImmutableDictionary<string, string>.Empty);

    public ImmutableDictionary<string, string> Values { get; }

    public AbilitySettings(ImmutableDictionary<string, string> values) => Values = values;

    public static AbilitySettings Of(params (string Key, object Value)[] pairs) =>
        new(pairs.ToImmutableDictionary(p => p.Key, p => Convert.ToString(p.Value, CultureInfo.InvariantCulture)!));

    public bool Has(string key) => Values.ContainsKey(key);

    public int Int(string key, int fallback) =>
        Values.TryGetValue(key, out var v) && int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out int n) ? n : fallback;

    public string Text(string key, string fallback) => Values.TryGetValue(key, out var v) ? v : fallback;
}

public sealed record Army(string Id, string Name, IReadOnlyList<string> CardIds);

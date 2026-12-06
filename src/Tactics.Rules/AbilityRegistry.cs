using System.Globalization;

namespace Tactics.Rules;

/// <summary>
/// Every ability id the rules know, with the settings each one takes. Card loading checks each card ability against it,
/// so a typo in card data fails at load with a message naming the card and the ability.
/// </summary>
public static class AbilityRegistry
{
    public enum Kind { Number, Word }

    /// <summary>A setting an ability takes: its kind, whether a card must give it, and (for words) the allowed values.</summary>
    public sealed record Setting(string Name, Kind Kind, bool Required = false, int Min = 0, int Max = 99, string[]? Words = null);

    private static readonly Dictionary<string, Setting[]> Known = new()
    {
        [Abilities.HoldFast] = [],
        [Abilities.DragDown] = [],
        [Abilities.ShieldWall] = [],
        [Abilities.Leap] = [],
        [Abilities.SlipAway] = [],
        [Abilities.Volley] = [],
        [Abilities.Flying] = [],
        [Abilities.GaolBell] = [new("kin", Kind.Word), new("calling", Kind.Word)],
        [Abilities.Spite] = [],
        [Abilities.Emberwalk] = [],
        [Abilities.TwinShot] = [],
        [Abilities.Mend] = [],
        [Abilities.Undermine] = [],
        [Abilities.Watchful] = [],
        [Abilities.AreaAttack] =
        [
            new("shape", Kind.Word, Required: true, Words: ["line", "burst"]),
            new("dice", Kind.Number, Required: true, Min: 1, Max: 10),
            new("length", Kind.Number, Min: 1, Max: 8),
            new("range", Kind.Number, Min: 1, Max: 12),
            new("radius", Kind.Number, Min: 0, Max: 3),
        ],
        [Abilities.OmenStrike] =
        [
            new("range", Kind.Number, Required: true, Min: 1, Max: 12),
            new("needed", Kind.Number, Required: true, Min: 2, Max: Constants.OmenDieSides),
            new("wounds", Kind.Number, Required: true, Min: 1, Max: 10),
        ],
        [Abilities.OmenWard] = [new("needed", Kind.Number, Required: true, Min: 2, Max: Constants.OmenDieSides)],
        [Abilities.Exchange] = [new("range", Kind.Number, Required: true, Min: 1, Max: 12)],
        [Abilities.Blink] = [new("range", Kind.Number, Required: true, Min: 1, Max: 12)],
        [Abilities.Raise] = [],
        [Abilities.Carry] =
        [
            new("maxFigures", Kind.Number, Required: true, Min: 1, Max: 4),
            new("cards", Kind.Word, Required: true),
        ],
    };

    /// <summary>Checks that need more than one setting at a time: a message for the first problem, or null.</summary>
    private static readonly Dictionary<string, Func<AbilitySettings, string?>> Together = new()
    {
        [Abilities.AreaAttack] = s => s.Text("shape", "") switch
        {
            "line" when !s.Has("length") => "a line needs 'length'",
            "burst" when !s.Has("range") || !s.Has("radius") => "a burst needs 'range' and 'radius'",
            _ => null,
        },
    };

    public static IEnumerable<string> Ids => Known.Keys;

    public static IReadOnlyList<Setting> SettingsOf(string abilityId) => Known[abilityId];

    /// <summary>Throws a <see cref="FormatException"/> naming the card and ability if the ability or its settings are wrong.</summary>
    public static void Check(string cardId, CardAbility ability)
    {
        if (!Known.TryGetValue(ability.Id, out var settings))
            throw new FormatException($"Card '{cardId}' has an unknown ability '{ability.Id}'. Known: {string.Join(", ", Known.Keys.Order())}.");
        foreach (var key in ability.Settings.Values.Keys)
            if (settings.All(s => s.Name != key))
                throw new FormatException($"Card '{cardId}', ability '{ability.Id}': unknown setting '{key}'." +
                    (settings.Length == 0 ? " It takes none." : $" It takes: {string.Join(", ", settings.Select(s => s.Name))}."));
        foreach (var s in settings)
        {
            if (!ability.Settings.Values.TryGetValue(s.Name, out var value))
            {
                if (s.Required) throw new FormatException($"Card '{cardId}', ability '{ability.Id}': setting '{s.Name}' is required.");
                continue;
            }
            if (s.Kind == Kind.Number)
            {
                if (!int.TryParse(value, NumberStyles.Integer, CultureInfo.InvariantCulture, out int n) || n < s.Min || n > s.Max)
                    throw new FormatException($"Card '{cardId}', ability '{ability.Id}': setting '{s.Name}' must be a whole number from {s.Min} to {s.Max}, not '{value}'.");
            }
            else if (s.Words is { } words && !words.Contains(value))
                throw new FormatException($"Card '{cardId}', ability '{ability.Id}': setting '{s.Name}' must be one of {string.Join(", ", words)}, not '{value}'.");
        }
        if (Together.TryGetValue(ability.Id, out var together) && together(ability.Settings) is { } problem)
            throw new FormatException($"Card '{cardId}', ability '{ability.Id}': {problem}.");
    }
}

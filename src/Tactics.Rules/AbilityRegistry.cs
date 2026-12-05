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
        [Abilities.GaolBell] = [],
        [Abilities.Spite] = [],
        [Abilities.Emberwalk] = [],
        [Abilities.TwinShot] = [],
        [Abilities.Mend] = [],
        [Abilities.Undermine] = [],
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
    }
}

using System.Collections.Immutable;
using System.Globalization;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Tactics.Rules;

public static class CardLoader
{
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNameCaseInsensitive = true,
        Converters = { new JsonStringEnumConverter() },
    };

    private sealed record CardDto(
        string Id, string Name, string Faction, UnitKind Kind, int FigureCount,
        int Life, int Move, int Range, int Attack, int Defense, int Climb,
        List<AbilityDto>? Abilities, string? VisualId, int Points, bool? Unique, string? Kin, string? Calling, int? Size);

    private sealed record AbilityDto(string Id, string? Name, string? Text, Dictionary<string, JsonElement>? Settings);

    public static IReadOnlyDictionary<string, UnitCard> FromJson(string json)
    {
        var list = JsonSerializer.Deserialize<List<CardDto>>(json, Options) ?? throw new FormatException("No cards.");
        var result = new Dictionary<string, UnitCard>();
        foreach (var d in list)
        {
            if (d.FigureCount < 1 || d.Life < 1 || d.Move < 0 || d.Range < 1)
                throw new FormatException($"Card '{d.Id}' has invalid stats.");
            if (d.Points < 1)
                throw new FormatException($"Card '{d.Id}' must cost at least 1 point.");
            var abilities = (d.Abilities ?? new List<AbilityDto>()).Select(a => ToAbility(d.Id, a)).ToImmutableArray();
            foreach (var a in abilities) AbilityRegistry.Check(d.Id, a);
            int size = d.Size ?? 1;
            if (size is not (1 or 2)) throw new FormatException($"Card '{d.Id}' has size {size}; a figure stands on 1 or 2 hexes.");
            if (size == 2 && abilities.FirstOrDefault(a => a.Id is Abilities.Flying or Abilities.Leap or Abilities.Carry
                    or Abilities.Blink or Abilities.Exchange) is { } unfit)
                throw new FormatException($"Card '{d.Id}': a large figure can't have '{unfit.Id}'.");
            result.Add(d.Id, new UnitCard(d.Id, d.Name, d.Faction, d.Kind, d.FigureCount, d.Life, d.Move, d.Range,
                d.Attack, d.Defense, d.Climb, abilities, d.VisualId ?? d.Id, d.Points,
                d.Unique ?? d.Kind == UnitKind.Hero, d.Kin ?? "", d.Calling ?? "") { Size = size });
        }
        foreach (var card in result.Values)
            if (card.Get(Abilities.Carry) is { } carry && Carrying.Cards(carry).FirstOrDefault(id => !result.ContainsKey(id)) is { } missing)
                throw new FormatException($"Card '{card.Id}', ability 'carry': no card '{missing}' to carry.");
        return result;
    }

    private static CardAbility ToAbility(string cardId, AbilityDto a)
    {
        if (string.IsNullOrWhiteSpace(a.Id)) throw new FormatException($"Card '{cardId}' has an ability with no id.");
        var settings = ImmutableDictionary.CreateBuilder<string, string>();
        foreach (var (key, value) in a.Settings ?? new Dictionary<string, JsonElement>())
            settings[key] = value.ValueKind switch
            {
                JsonValueKind.Number => value.GetRawText(),
                JsonValueKind.String => value.GetString()!,
                JsonValueKind.True or JsonValueKind.False => value.GetRawText(),
                JsonValueKind.Array when value.EnumerateArray().All(e => e.ValueKind == JsonValueKind.String) =>
                    string.Join(",", value.EnumerateArray().Select(e => e.GetString())),
                _ => throw new FormatException($"Card '{cardId}', ability '{a.Id}': setting '{key}' must be a number, word, true/false or a list of words."),
            };
        return new CardAbility(a.Id, a.Name ?? a.Id, a.Text ?? "", new AbilitySettings(settings.ToImmutable()));
    }
}

public static class ArmyLoader
{
    private static readonly JsonSerializerOptions Options = new() { PropertyNameCaseInsensitive = true };

    private sealed record ArmyDto(string Id, string Name, List<string> CardIds);

    public static IReadOnlyDictionary<string, Army> FromJson(string json)
    {
        var list = JsonSerializer.Deserialize<List<ArmyDto>>(json, Options) ?? throw new FormatException("No armies.");
        return list.ToDictionary(a => a.Id, a => new Army(a.Id, a.Name, a.CardIds));
    }
}

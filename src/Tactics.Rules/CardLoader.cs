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
        string AbilityId, string? AbilityName, string AbilityText, string? VisualId, int Points);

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
            result.Add(d.Id, new UnitCard(d.Id, d.Name, d.Faction, d.Kind, d.FigureCount, d.Life, d.Move, d.Range,
                d.Attack, d.Defense, d.Climb, d.AbilityId, d.AbilityName ?? d.AbilityId, d.AbilityText, d.VisualId ?? d.Id, d.Points));
        }
        return result;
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

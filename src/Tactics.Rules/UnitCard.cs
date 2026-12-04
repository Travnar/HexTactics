namespace Tactics.Rules;

public enum UnitKind { Hero, Squad }

/// <summary>A unit card. Squad figures each have <see cref="Life"/> life (1 for squads).</summary>
public sealed record UnitCard(
    string Id, string Name, string Faction, UnitKind Kind, int FigureCount,
    int Life, int Move, int Range, int Attack, int Defense, int Climb,
    string AbilityId, string AbilityName, string AbilityText, string VisualId, int Points);

public sealed record Army(string Id, string Name, IReadOnlyList<string> CardIds);

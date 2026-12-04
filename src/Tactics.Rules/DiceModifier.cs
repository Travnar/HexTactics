namespace Tactics.Rules;

public enum ModifierKind { Base, HigherGround, Ability, Terrain }

/// <summary>
/// One source of attack or defense dice (negative for a penalty, such as <see cref="ModifierKind.Terrain"/> for ice). <see cref="AbilityName"/> is the card's ability name when
/// <see cref="Kind"/> is <see cref="ModifierKind.Ability"/>, otherwise null.
/// </summary>
public sealed record DiceModifier(ModifierKind Kind, int Dice, string? AbilityName = null);

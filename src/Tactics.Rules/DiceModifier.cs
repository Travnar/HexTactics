namespace Tactics.Rules;

public enum ModifierKind { Base, HigherGround, Ability }

/// <summary>
/// One source of attack or defense dice. <see cref="AbilityName"/> is the card's ability name when
/// <see cref="Kind"/> is <see cref="ModifierKind.Ability"/>, otherwise null.
/// </summary>
public sealed record DiceModifier(ModifierKind Kind, int Dice, string? AbilityName = null);

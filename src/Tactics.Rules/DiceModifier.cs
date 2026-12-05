namespace Tactics.Rules;

public enum ModifierKind { Base, HigherGround, Ability, Terrain, Shrine, Behind }

/// <summary>
/// One source of attack or defense dice (negative for a penalty, such as <see cref="ModifierKind.Terrain"/> for ice). <see cref="AbilityName"/> is the card's ability name when
/// <see cref="Kind"/> is <see cref="ModifierKind.Ability"/>, otherwise null. <see cref="Shrine"/> is the kind of shrine
/// when <see cref="Kind"/> is <see cref="ModifierKind.Shrine"/>.
/// </summary>
public sealed record DiceModifier(ModifierKind Kind, int Dice, string? AbilityName = null, Shrine Shrine = Shrine.None);

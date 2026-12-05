namespace Tactics.Rules;

/// <summary>A player decision. Apply with <see cref="GameRules.Apply"/>.</summary>
public abstract record Command(PlayerId Player);

/// <summary>Secretly places Order markers I, II, III (index 0 = Order I). The same unit may appear more than once.</summary>
/// <summary>
/// Order markers I, II and III, in that order, on the player's units. <paramref name="Feint"/>, if given, is the unit under a
/// fourth marker that is never revealed and does nothing: it only keeps opponents guessing.
/// </summary>
public sealed record AssignOrders(PlayerId Player, IReadOnlyList<string> UnitIds, string? Feint = null) : Command(Player);

public sealed record MoveFigure(PlayerId Player, int FigureId, Hex Destination, bool UseLeap = false) : Command(Player);

public sealed record AttackFigure(PlayerId Player, int AttackerId, int TargetId) : Command(Player);

/// <summary>
/// Uses a special attack ability (<see cref="Abilities.AreaAttack"/> or <see cref="Abilities.OmenStrike"/>) at a hex, in place of
/// all the figure's attacks this activation. List the legal ones with <see cref="LegalCommands.ForTurn"/>.
/// </summary>
public sealed record UseSpecialAttack(PlayerId Player, int FigureId, string AbilityId, Hex Target) : Command(Player);

public sealed record EndActivation(PlayerId Player) : Command(Player);

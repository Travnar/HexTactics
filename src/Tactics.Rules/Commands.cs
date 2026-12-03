namespace Tactics.Rules;

/// <summary>A player decision. Apply with <see cref="GameRules.Apply"/>.</summary>
public abstract record Command(PlayerId Player);

/// <summary>Secretly places Order markers I, II, III (index 0 = Order I). The same unit may appear more than once.</summary>
public sealed record AssignOrders(PlayerId Player, IReadOnlyList<string> UnitIds) : Command(Player);

public sealed record MoveFigure(PlayerId Player, int FigureId, Hex Destination, bool UseLeap = false) : Command(Player);

public sealed record AttackFigure(PlayerId Player, int AttackerId, int TargetId) : Command(Player);

public sealed record EndActivation(PlayerId Player) : Command(Player);

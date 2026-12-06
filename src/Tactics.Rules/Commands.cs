namespace Tactics.Rules;

/// <summary>A player decision. Apply with <see cref="GameRules.Apply"/>.</summary>
public abstract record Command(PlayerId Player);

/// <summary>Secretly places Order markers I, II, III (index 0 = Order I). The same unit may appear more than once.</summary>
/// <summary>
/// Order markers I, II and III, in that order, on the player's units. <paramref name="Feint"/>, if given, is the unit under a
/// fourth marker that is never revealed and does nothing: it only keeps opponents guessing.
/// </summary>
public sealed record AssignOrders(PlayerId Player, IReadOnlyList<string> UnitIds, string? Feint = null) : Command(Player);

/// <summary>
/// A figure's move. A carrier may take figures with it (<see cref="Carrying"/>), each set down beside the destination.
/// <see cref="Facing"/> is the way it faces when it lands (free of charge); null means the way of its last step (see
/// <see cref="Movement.DefaultFacing"/>).
/// </summary>
public sealed record MoveFigure(PlayerId Player, int FigureId, Hex Destination, bool UseLeap = false,
    IReadOnlyList<CarriedFigure>? Carried = null, int? Facing = null) : Command(Player);

/// <summary>A figure carried along on a <see cref="MoveFigure"/>, and the hex beside the destination it is set down on.</summary>
public sealed record CarriedFigure(int FigureId, Hex SetDown);

public sealed record AttackFigure(PlayerId Player, int AttackerId, int TargetId) : Command(Player);

/// <summary>
/// Uses a special attack ability (<see cref="Abilities.AreaAttack"/> or <see cref="Abilities.OmenStrike"/>) at a hex, in place of
/// all the figure's attacks this activation. List the legal ones with <see cref="LegalCommands.ForTurn"/>.
/// </summary>
public sealed record UseSpecialAttack(PlayerId Player, int FigureId, string AbilityId, Hex Target) : Command(Player);

/// <summary>
/// Turns a figure of the acting unit in place to <see cref="Facing"/>, in place of its move; it may still attack afterwards.
/// A large figure pivots round its head.
/// </summary>
public sealed record TurnFigure(PlayerId Player, int FigureId, int Facing) : Command(Player);

public sealed record EndActivation(PlayerId Player) : Command(Player);

using System.Collections.Immutable;

namespace Tactics.Rules;

public sealed record Figure(int Id, string UnitId, Hex Hex, int Wounds);

/// <summary>A unit instance: one card owned by one player, with 1 or more figures. Id is "{seat}:{cardId}".</summary>
public sealed record Unit(string Id, string CardId, PlayerId Owner, ImmutableArray<int> FigureIds);

public sealed record PlayerSlot(PlayerId Id, TeamId Team, string ArmyId, int StartZone);

public enum Phase { AssignOrders, Turns, GameOver }

/// <summary>Per-activation bookkeeping for the unit currently taking its turn.</summary>
/// <summary>
/// The unit acting now. <see cref="Attacked"/> holds every figure that has attacked at least once; <see cref="Shots"/> lists
/// every attack in order, as (attacker, target), for figures that may attack more than once.
/// </summary>
public sealed record Activation(
    string UnitId,
    ImmutableHashSet<int> Moved,
    ImmutableHashSet<int> Attacked,
    ImmutableHashSet<int> AttackedTargets,
    ImmutableList<(int AttackerId, int TargetId)> Shots,
    ImmutableHashSet<int> Specials)
{
    public static Activation Start(string unitId) =>
        new(unitId, ImmutableHashSet<int>.Empty, ImmutableHashSet<int>.Empty, ImmutableHashSet<int>.Empty, ImmutableList<(int, int)>.Empty,
            ImmutableHashSet<int>.Empty);
}

/// <summary>The whole game, immutable. Destroyed figures are removed from <see cref="Figures"/>.</summary>
public sealed record GameState(
    Board Board,
    ImmutableDictionary<string, UnitCard> Cards,
    ImmutableDictionary<string, Unit> Units,
    ImmutableDictionary<int, Figure> Figures,
    int Round,
    Phase Phase,
    ImmutableDictionary<PlayerId, ImmutableArray<string>> Orders,
    ImmutableDictionary<PlayerId, int> RevealedCount,
    ImmutableArray<PlayerSlot> Players,
    ImmutableArray<PlayerId> TurnOrder,
    int TurnIndex,
    Activation? Current,
    Rng Rng,
    TeamId? WinningTeam,
    bool IsDraw)
{
    /// <summary>Each player's Feint marker this round (see <see cref="AssignOrders.Feint"/>), if they placed one.</summary>
    public ImmutableDictionary<PlayerId, string> Feints { get; init; } = ImmutableDictionary<PlayerId, string>.Empty;

    /// <summary>The sealed coffers not yet opened, by hex, and what each holds (see <see cref="Rules.Coffers"/>).</summary>
    public ImmutableDictionary<Hex, CofferFace> Coffers { get; init; } = ImmutableDictionary<Hex, CofferFace>.Empty;

    public int PlayerCount => Players.Length;

    /// <summary>Turns this round: every player in <see cref="TurnOrder"/> takes one turn per Order marker.</summary>
    public int TurnsPerRound => TurnOrder.Length * Constants.OrdersPerRound;

    public PlayerId ActivePlayer => TurnOrder[TurnIndex % TurnOrder.Length];

    public int ActiveOrderIndex => TurnIndex / TurnOrder.Length;

    public PlayerSlot Slot(PlayerId p) => Players[p.Index];

    public TeamId TeamOf(PlayerId p) => Slot(p).Team;

    public bool AreEnemies(PlayerId a, PlayerId b) => TeamOf(a) != TeamOf(b);

    public int HeightAt(Hex h) => Board.TryGetTile(h, out var t) ? t.Height : 0;

    public Figure? FigureAt(Hex h) => Figures.Values.FirstOrDefault(f => f.Hex == h);

    public UnitCard CardOf(Figure f) => Cards[Units[f.UnitId].CardId];

    public PlayerId OwnerOf(Figure f) => Units[f.UnitId].Owner;

    public IEnumerable<Figure> LivingFigures(PlayerId p) => Figures.Values.Where(f => Units[f.UnitId].Owner == p);

    public IEnumerable<Figure> LivingFigures(Unit u) => u.FigureIds.Where(Figures.ContainsKey).Select(id => Figures[id]);

    public bool IsEliminated(PlayerId p) => !LivingFigures(p).Any();

    public int RemainingLife(PlayerId p) => LivingFigures(p).Sum(f => CardOf(f).Life - f.Wounds);

    public int RemainingLife(TeamId t) => Players.Where(s => s.Team == t).Sum(s => RemainingLife(s.Id));

    public IEnumerable<TeamId> TeamsStanding => Players.Where(s => !IsEliminated(s.Id)).Select(s => s.Team).Distinct();
}

namespace Tactics.Rules;

/// <summary>Something that happened, in order. The view animates from these.</summary>
public abstract record GameEvent;

public sealed record OrdersCommitted(PlayerId Player) : GameEvent;

/// <summary>First d20 roll per player, and the resulting turn order (tied players re-rolled among themselves).</summary>
public sealed record InitiativeRolled(IReadOnlyDictionary<PlayerId, int> Rolls, IReadOnlyList<PlayerId> TurnOrder) : GameEvent;

public sealed record TurnStarted(PlayerId Player, int OrderIndex, string UnitId) : GameEvent;

public sealed record TurnSkipped(PlayerId Player, int OrderIndex, string UnitId) : GameEvent;

public sealed record FigureMoved(int FigureId, IReadOnlyList<Hex> Path) : GameEvent;

/// <summary>A figure now faces <see cref="Facing"/> (after every completed move, and on a turn in place); <see cref="Tail"/> is a large figure's tail after it.</summary>
public sealed record FigureTurned(int FigureId, int Facing, Hex? Tail) : GameEvent;

/// <summary>A defender with Spite blocked more than it was hit in melee and wounded its attacker back.</summary>
public sealed record SpiteStruck(int DefenderId, int AttackerId, int Wounds) : GameEvent;
public sealed record DisengageStruck(int StrikerId, int MoverId, IReadOnlyList<DieFace> Faces, int Wounds) : GameEvent;

public sealed record AttackResolved(int AttackerId, int TargetId, IReadOnlyList<DieFace> AttackFaces, IReadOnlyList<DieFace> DefenseFaces, int Wounds) : GameEvent;

/// <summary>A healer with Mend removed <paramref name="Healed"/> wounds from a friend beside it as its turn ended.</summary>
public sealed record FigureMended(int HealerId, int FigureId, int Healed, int RemainingLife) : GameEvent;
/// <summary>One figure hit by a special attack: its own defense roll, and the wounds the shared attack roll beat it by.</summary>
public sealed record SpecialHit(int TargetId, IReadOnlyList<DieFace> DefenseFaces, int Wounds);
/// <summary>
/// An area attack: one attack roll (<paramref name="AttackFaces"/>) against every figure in <paramref name="Area"/>. Each hit
/// is followed by its (possibly warded) <see cref="FigureWounded"/>.
/// </summary>
public sealed record SpecialAttackResolved(int AttackerId, string AbilityId, string AbilityName, Hex Target, IReadOnlyList<Hex> Area,
    IReadOnlyList<DieFace> AttackFaces, IReadOnlyList<SpecialHit> Hits) : GameEvent;
/// <summary>A figure rolled the omen die for one of its abilities: <see cref="Success"/> when <see cref="Roll"/> reached <see cref="Needed"/>.</summary>
public sealed record OmenRolled(int FigureId, string AbilityId, string AbilityName, int Roll, int Needed, bool Success) : GameEvent;
public sealed record FigureWounded(int FigureId, int Wounds, int RemainingLife) : GameEvent;

public sealed record FigureDestroyed(int FigureId) : GameEvent;

/// <summary>
/// The figure dropped <paramref name="Levels"/> levels in one step onto <paramref name="At"/> and landed hard: it rolled
/// fall dice with no defense, and each hit is a wound (which follows as <see cref="FigureWounded"/>).
/// </summary>
public sealed record FigureFell(int FigureId, Hex At, int Levels, IReadOnlyList<DieFace> Faces, int Wounds) : GameEvent;

/// <summary>The figure arrived on a shrine, so its team holds it (see <see cref="Shrines"/>).</summary>
public sealed record ShrineClaimed(int FigureId, Hex At, Shrine Shrine) : GameEvent;

public sealed record FigurePulled(int FigureId, Hex From, Hex To) : GameEvent;

/// <summary>The figure arrived on a sealed coffer and broke it open, showing <see cref="Face"/> (see <see cref="Coffers"/>).</summary>
public sealed record CofferOpened(int FigureId, Hex At, CofferFace Face) : GameEvent;

/// <summary>An Exchange: <see cref="FigureId"/> and <see cref="OtherId"/> traded hexes.</summary>
public sealed record FiguresSwapped(int FigureId, int OtherId, Hex From, Hex To) : GameEvent;

/// <summary>A Blink: the figure left <see cref="From"/> and stood on <see cref="To"/> at once, passing nothing between.</summary>
public sealed record FigureBlinked(int FigureId, Hex From, Hex To) : GameEvent;

/// <summary>A Raise: <see cref="RaiserId"/> brought the fallen <see cref="FigureId"/> of <see cref="UnitId"/> back onto <see cref="At"/>.</summary>
public sealed record FigureRaised(int RaiserId, int FigureId, string UnitId, Hex At) : GameEvent;

/// <summary>A carried figure set down beside its carrier's destination, at the end of the carrier's move.</summary>
public sealed record FigureCarried(int CarrierId, int FigureId, Hex From, Hex To) : GameEvent;

/// <summary>The figure healed <see cref="Healed"/> wounds from a coffer's salve.</summary>
public sealed record FigureHealed(int FigureId, int Healed, int RemainingLife) : GameEvent;

/// <summary>The figure was hurt by the ground it stands on (lava). The wound itself follows as <see cref="FigureWounded"/>.</summary>
public sealed record TerrainWounded(int FigureId, Terrain Terrain) : GameEvent;

public sealed record PlayerEliminated(PlayerId Player) : GameEvent;

public sealed record RoundEnded(int Round) : GameEvent;

public sealed record GameEnded(TeamId? WinningTeam, bool IsDraw) : GameEvent;

public sealed record ApplyResult(GameState State, IReadOnlyList<GameEvent> Events, bool Ok, string? Error);

using System.Collections.Immutable;

namespace Tactics.Rules;

/// <summary>The single entry point for changing a game: commands in, new state and events out.</summary>
public static class GameRules
{
    public static ApplyResult Apply(GameState s, Command c)
    {
        if (c.Player.Index < 0 || c.Player.Index >= s.PlayerCount) return Fail(s, "No such player.");
        if (s.Phase == Phase.GameOver) return Fail(s, "The game is over.");
        var events = new List<GameEvent>();
        var (next, error) = c switch
        {
            AssignOrders a => DoAssignOrders(s, a, events),
            MoveFigure m => DoMove(s, m, events),
            TurnFigure t => DoTurn(s, t, events),
            AttackFigure at => DoAttack(s, at, events),
            UseSpecialAttack sp => SpecialAttacks.Do(s, sp, events),
            EndActivation e => DoEnd(s, e, events),
            _ => (s, "Unknown command."),
        };
        return error is null ? new ApplyResult(next, events, true, null) : Fail(s, error);
    }

    private static ApplyResult Fail(GameState s, string error) => new(s, Array.Empty<GameEvent>(), false, error);

    // ---------- orders and initiative ----------

    private static (GameState, string?) DoAssignOrders(GameState s, AssignOrders a, List<GameEvent> events)
    {
        if (s.Phase != Phase.AssignOrders) return (s, "Orders can only be assigned at the start of a round.");
        if (s.IsEliminated(a.Player)) return (s, "An eliminated player has no orders to give.");
        if (s.Orders.ContainsKey(a.Player)) return (s, "Orders already assigned this round.");
        if (a.UnitIds is null || a.UnitIds.Count != Constants.OrdersPerRound)
            return (s, $"Assign exactly {Constants.OrdersPerRound} Order markers.");
        foreach (var id in a.UnitIds)
        {
            if (!s.Units.TryGetValue(id, out var u) || u.Owner != a.Player) return (s, $"'{id}' is not one of your units.");
            if (!s.LivingFigures(u).Any()) return (s, $"'{id}' has no figures left.");
        }
        if (a.Feint is { } feint)
        {
            if (!s.Units.TryGetValue(feint, out var fu) || fu.Owner != a.Player) return (s, $"The Feint must go on one of your units, not '{feint}'.");
            if (!s.LivingFigures(fu).Any()) return (s, $"'{feint}' has no figures left to hold the Feint.");
        }
        s = s with
        {
            Orders = s.Orders.SetItem(a.Player, a.UnitIds.ToImmutableArray()),
            Feints = a.Feint is { } f ? s.Feints.SetItem(a.Player, f) : s.Feints.Remove(a.Player),
        };
        events.Add(new OrdersCommitted(a.Player));

        var living = s.Players.Where(p => !s.IsEliminated(p.Id)).Select(p => p.Id).ToList();
        if (living.All(s.Orders.ContainsKey))
        {
            s = RollInitiative(s, living, events);
            s = StartNextTurn(s, events);
        }
        return (s, null);
    }

    private static GameState RollInitiative(GameState s, List<PlayerId> living, List<GameEvent> events)
    {
        var rng = s.Rng;
        var rolls = living.ToDictionary(p => p, _ => new List<int>());
        foreach (var p in living)
        {
            (int v, rng) = Dice.RollD20(rng);
            rolls[p].Add(v);
        }
        // Tied players re-roll among themselves until every player's roll sequence is unique.
        while (true)
        {
            var tied = living.GroupBy(p => string.Join(",", rolls[p])).Where(g => g.Count() > 1).SelectMany(g => g).ToList();
            if (tied.Count == 0) break;
            foreach (var p in tied)
            {
                (int v, rng) = Dice.RollD20(rng);
                rolls[p].Add(v);
            }
        }
        var order = living.OrderByDescending(p => rolls[p], RollComparer.Instance).ToImmutableArray();
        events.Add(new InitiativeRolled(living.ToDictionary(p => p, p => rolls[p][0]), order));
        return s with
        {
            Rng = rng,
            Phase = Phase.Turns,
            TurnOrder = order,
            TurnIndex = 0,
            Current = null,
            RevealedCount = s.Players.ToImmutableDictionary(p => p.Id, _ => 0),
        };
    }

    private sealed class RollComparer : IComparer<List<int>>
    {
        public static readonly RollComparer Instance = new();

        public int Compare(List<int>? x, List<int>? y)
        {
            for (int i = 0; i < Math.Min(x!.Count, y!.Count); i++)
                if (x[i] != y[i]) return x[i].CompareTo(y[i]);
            return x.Count.CompareTo(y.Count);
        }
    }

    // ---------- turn flow ----------

    /// <summary>Starts the turn at TurnIndex, skipping turns that can't be taken, ending the round if needed.</summary>
    private static GameState StartNextTurn(GameState s, List<GameEvent> events)
    {
        while (true)
        {
            if (s.TurnIndex >= s.TurnsPerRound) return EndRound(s, events);
            var p = s.ActivePlayer;
            int k = s.ActiveOrderIndex;
            s = s with { RevealedCount = s.RevealedCount.SetItem(p, k + 1) };
            var unitId = s.Orders.TryGetValue(p, out var o) ? o[k] : "";
            if (s.IsEliminated(p) || !s.Units.TryGetValue(unitId, out var unit) || !s.LivingFigures(unit).Any())
            {
                events.Add(new TurnSkipped(p, k, unitId));
                s = s with { TurnIndex = s.TurnIndex + 1 };
                continue;
            }
            events.Add(new TurnStarted(p, k, unitId));
            return s with { Current = Activation.Start(unitId) };
        }
    }

    private static GameState EndRound(GameState s, List<GameEvent> events)
    {
        events.Add(new RoundEnded(s.Round));
        s = s with
        {
            Round = s.Round + 1,
            Phase = Phase.AssignOrders,
            Orders = ImmutableDictionary<PlayerId, ImmutableArray<string>>.Empty,
            Feints = ImmutableDictionary<PlayerId, string>.Empty,
            Current = null,
            TurnIndex = 0,
            RevealedCount = s.Players.ToImmutableDictionary(p => p.Id, _ => 0),
        };
        if (s.Round > Constants.MaxRounds)
        {
            var standing = s.TeamsStanding.Select(t => (Team: t, Life: s.RemainingLife(t))).OrderByDescending(x => x.Life).ToList();
            bool draw = standing.Count == 0 || (standing.Count > 1 && standing[0].Life == standing[1].Life);
            return EndGame(s, draw ? null : standing[0].Team, events);
        }
        return s;
    }

    private static GameState EndGame(GameState s, TeamId? winner, List<GameEvent> events)
    {
        events.Add(new GameEnded(winner, winner is null));
        return s with { Phase = Phase.GameOver, Current = null, WinningTeam = winner, IsDraw = winner is null };
    }

    private static (GameState, string?) DoEnd(GameState s, EndActivation e, List<GameEvent> events)
    {
        if (CheckActive(s, e.Player) is { } err) return (s, err);
        foreach (var (healer, patient) in Abilities.Mends(s))
        {
            var p = s.Figures[patient.Id];
            int healed = Math.Min(Constants.MendHeal, p.Wounds);
            s = s with { Figures = s.Figures.SetItem(p.Id, p with { Wounds = p.Wounds - healed }) };
            events.Add(new FigureMended(healer.Id, p.Id, healed, s.CardOf(p).Life - (p.Wounds - healed)));
        }
        s = s with { Current = null, TurnIndex = s.TurnIndex + 1 };
        return (StartNextTurn(s, events), null);
    }

    internal static string? CheckActive(GameState s, PlayerId p)
    {
        if (s.Phase != Phase.Turns || s.Current is null) return "It is not time to act.";
        if (s.ActivePlayer != p) return "It is not your turn.";
        return null;
    }

    internal static string? CheckOwnFigure(GameState s, PlayerId p, int figureId, out Figure fig)
    {
        fig = null!;
        if (CheckActive(s, p) is { } err) return err;
        if (!s.Figures.TryGetValue(figureId, out var f)) return "No such figure.";
        if (f.UnitId != s.Current!.UnitId) return "That figure is not part of the unit taking this turn.";
        fig = f;
        return null;
    }

    // ---------- movement ----------

    private static (GameState, string?) DoMove(GameState s, MoveFigure m, List<GameEvent> events)
    {
        if (CheckOwnFigure(s, m.Player, m.FigureId, out var fig) is { } err) return (s, err);
        var act = s.Current!;
        if (act.Attacked.Count > 0) return (s, "Figures can't move after the unit has attacked.");
        if (act.Moved.Contains(fig.Id)) return (s, "That figure has already moved.");
        if (m.UseLeap && !Abilities.HasLeap(s.CardOf(fig))) return (s, "That figure can't leap.");
        var reach = Movement.Reachable(s, fig.Id, m.UseLeap, m.Facing);
        if (!reach.TryGetValue(m.Destination, out var path)) return (s, "That hex can't be reached.");
        if (Carrying.Problem(s, fig, m.Destination, m.Carried) is { } carryErr) return (s, carryErr);
        if (m.Facing is { } chosen && !Movement.LandingFacings(s, fig, m.Destination).Contains(chosen))
            return (s, "It can't face that way there.");
        int facing = m.Facing ?? Movement.DefaultFacing(s, fig, path);

        s = s with { Current = act with { Moved = act.Moved.Add(fig.Id) } };
        bool ignores = Abilities.IgnoresDisengage(s.CardOf(fig));
        bool flies = Abilities.Flies(s.CardOf(fig));
        var segment = new List<Hex>();
        var at = fig.Hex;
        Hex? tail = fig.Tail;
        foreach (var step in path)
        {
            if (!ignores && (!flies || at == fig.Hex))
            {
                var strikers = flies
                    ? Disengage.TakeOffStrikers(s, s.Figures[fig.Id], m.Destination, tail is null ? null : Movement.TailFor(m.Destination, facing))
                    : Disengage.Strikers(s, s.Figures[fig.Id], Movement.Footprint(at, tail), Movement.Footprint(step, tail is null ? null : at));
                if (strikers.Count > 0 && segment.Count > 0)
                {
                    events.Add(new FigureMoved(fig.Id, segment.ToList()));
                    segment.Clear();
                }
                if (!Strike(strikers)) return (s, null);
            }
            // A large figure's tail follows onto the hex its head left.
            if (tail is not null) tail = at;
            s = s with { Figures = s.Figures.SetItem(fig.Id, s.Figures[fig.Id] with { Hex = step, Tail = tail }) };
            segment.Add(step);
            int fallDice = flies ? 0 : Movement.FallDice(s.HeightAt(at), s.HeightAt(step));
            if (fallDice > 0)
            {
                events.Add(new FigureMoved(fig.Id, segment.ToList()));
                segment.Clear();
                var (faces, rng) = Dice.Roll(s.Rng, fallDice);
                s = s with { Rng = rng };
                int wounds = Dice.Blades(faces);
                events.Add(new FigureFell(fig.Id, step, s.HeightAt(at) - s.HeightAt(step), faces, wounds));
                s = ApplyWounds(s, fig.Id, wounds, events);
                if (!s.Figures.ContainsKey(fig.Id) || s.Phase == Phase.GameOver) return (s, null);
            }
            at = step;
        }
        if (segment.Count > 0) events.Add(new FigureMoved(fig.Id, segment));
        // On landing it turns to its facing; a large figure pivots on its head so its tail sits behind it, which can draw
        // disengage strikes from enemies only its old tail stood beside (a walker's; a flier's were counted at take-off).
        Hex? endTail = tail is null ? null : Movement.TailFor(m.Destination, facing);
        // A flier's strikes were all counted at take-off, from where it lands.
        if (tail is { } walked && endTail != walked && !ignores && !flies
            && !Strike(Disengage.Strikers(s, s.Figures[fig.Id], Movement.Footprint(at, walked), Movement.Footprint(at, endTail))))
            return (s, null);
        s = s with { Figures = s.Figures.SetItem(fig.Id, s.Figures[fig.Id] with { Facing = facing, Tail = endTail }) };
        events.Add(new FigureTurned(fig.Id, facing, endTail));
        // Carried figures come down once the carrier's path is done; if a strike or fall stopped it above, they never left.
        s = Carrying.SetDown(s, fig.Id, m.Carried, events);
        s = BurnIfOnLava(s, fig.Id, events);
        s = Coffers.OpenIfOnCoffer(s, fig.Id, events);
        return (Shrines.ClaimIfOnShrine(s, fig.Id, events), null);

        bool Strike(IReadOnlyList<int> strikers)
        {
            (s, bool alive) = StrikeMover(s, fig.Id, strikers, events);
            return alive;
        }
    }

    /// <summary>Rolls each striker's disengage strike in turn; false once the mover is destroyed or the game is over.</summary>
    private static (GameState, bool) StrikeMover(GameState s, int moverId, IReadOnlyList<int> strikers, List<GameEvent> events)
    {
        foreach (var strikerId in strikers)
        {
            if (!s.Figures.ContainsKey(strikerId)) continue;
            var (faces, rng) = Dice.Roll(s.Rng, Constants.DisengageDice);
            s = s with { Rng = rng };
            int wounds = Dice.Blades(faces);
            events.Add(new DisengageStruck(strikerId, moverId, faces, wounds));
            s = ApplyWounds(s, moverId, wounds, events);
            if (!s.Figures.ContainsKey(moverId) || s.Phase == Phase.GameOver) return (s, false);
        }
        return (s, true);
    }

    /// <summary>
    /// Turns a figure in place, in place of its move. A large figure pivots round its head: enemies only its old tail stood
    /// beside get a disengage strike, and the hex its tail swings onto burns, opens a coffer or holds a shrine as on landing.
    /// </summary>
    private static (GameState, string?) DoTurn(GameState s, TurnFigure t, List<GameEvent> events)
    {
        if (CheckOwnFigure(s, t.Player, t.FigureId, out var fig) is { } err) return (s, err);
        var act = s.Current!;
        if (act.Attacked.Count > 0) return (s, "Figures can't turn after the unit has attacked.");
        if (act.Moved.Contains(fig.Id)) return (s, "That figure has already moved.");
        if (t.Facing == fig.Facing) return (s, "It already faces that way.");
        if (!Movement.LandingFacings(s, fig, fig.Hex).Contains(t.Facing)) return (s, "It can't face that way there.");

        s = s with { Current = act with { Moved = act.Moved.Add(fig.Id) } };
        Hex? endTail = fig.Tail is null ? null : Movement.TailFor(fig.Hex, t.Facing);
        if (fig.Tail is { } old && endTail is { } swung && !Abilities.IgnoresDisengage(s.CardOf(fig)))
        {
            (s, bool alive) = StrikeMover(s, fig.Id, Disengage.Strikers(s, fig, [fig.Hex, old], [fig.Hex, swung]), events);
            if (!alive) return (s, null);
        }
        s = s with { Figures = s.Figures.SetItem(fig.Id, s.Figures[fig.Id] with { Facing = t.Facing, Tail = endTail }) };
        events.Add(new FigureTurned(fig.Id, t.Facing, endTail));
        if (endTail is not { } tail) return (s, null);
        if (Movement.Burns(s, s.Figures[fig.Id], tail))
        {
            events.Add(new TerrainWounded(fig.Id, Terrain.Lava));
            s = ApplyWounds(s, fig.Id, Constants.LavaWounds, events);
            if (!s.Figures.ContainsKey(fig.Id) || s.Phase == Phase.GameOver) return (s, null);
        }
        s = Coffers.OpenIfOnCoffer(s, fig.Id, events);
        if (s.Figures.ContainsKey(fig.Id) && s.Phase != Phase.GameOver && s.Board.TryGetTile(tail, out var tile) && tile.Shrine != Shrine.None)
            events.Add(new ShrineClaimed(fig.Id, tail, tile.Shrine));
        return (s, null);
    }

    /// <summary>
    /// Wounds a living figure that stands on lava (after a move ends there, or after a pull). Emits
    /// <see cref="TerrainWounded"/> and then the usual wound, destroyed, elimination and game-end events.
    /// </summary>
    internal static GameState BurnIfOnLava(GameState s, int figureId, List<GameEvent> events)
    {
        if (s.Phase == Phase.GameOver || !s.Figures.TryGetValue(figureId, out var f) || !f.Footprint.Any(h => Movement.Burns(s, f, h))) return s;
        events.Add(new TerrainWounded(figureId, Terrain.Lava));
        return ApplyWounds(s, figureId, Constants.LavaWounds, events);
    }

    // ---------- attacks ----------

    private static (GameState, string?) DoAttack(GameState s, AttackFigure a, List<GameEvent> events)
    {
        if (CheckOwnFigure(s, a.Player, a.AttackerId, out var attacker) is { } err) return (s, err);
        var act = s.Current!;
        if (!Abilities.HasAttackLeft(act, attacker, s.CardOf(attacker))) return (s, "That figure has already attacked.");
        if (!s.Figures.TryGetValue(a.TargetId, out var target)) return (s, "No such target.");
        if (!Abilities.MayAttack(s, attacker, target)) return (s, "That figure has already attacked that target.");
        if (!Combat.CanAttack(s, attacker, target)) return (s, "That target can't be attacked from here.");

        int atkDice = Combat.AttackDice(s, attacker, target);
        int defDice = Combat.DefenseDice(s, attacker, target);
        var (atk, rng1) = Dice.Roll(s.Rng, atkDice);
        var (def, rng2) = Dice.Roll(rng1, defDice);
        int wounds = Combat.Wounds(Dice.Blades(atk), Dice.Shields(def));
        s = s with
        {
            Rng = rng2,
            Current = act with
            {
                Attacked = act.Attacked.Add(attacker.Id),
                AttackedTargets = act.AttackedTargets.Add(target.Id),
                Shots = act.Shots.Add((attacker.Id, target.Id)),
            },
        };
        events.Add(new AttackResolved(attacker.Id, target.Id, atk, def, wounds));
        (s, wounds) = SpecialAttacks.Ward(s, target, wounds, events);
        s = ApplyWounds(s, target.Id, wounds, events);
        if (s.Phase != Phase.GameOver && wounds > 0 && s.Figures.ContainsKey(target.Id))
            s = Abilities.AfterWoundingAttack(s, attacker, s.Figures[target.Id], events);
        if (s.Phase != Phase.GameOver && s.Figures.ContainsKey(target.Id) && Abilities.Provokes(s, attacker, target, atk, def))
        {
            events.Add(new SpiteStruck(target.Id, attacker.Id, Constants.SpiteWounds));
            s = ApplyWounds(s, attacker.Id, Constants.SpiteWounds, events);
        }
        return (s, null);
    }

    /// <summary>Applies wounds, destroying the figure at 0 life and checking for elimination and victory.</summary>
    internal static GameState ApplyWounds(GameState s, int figureId, int wounds, List<GameEvent> events)
    {
        if (wounds <= 0 || !s.Figures.TryGetValue(figureId, out var f)) return s;
        var card = s.CardOf(f);
        int total = Math.Min(card.Life, f.Wounds + wounds);
        int dealt = total - f.Wounds;
        events.Add(new FigureWounded(figureId, dealt, card.Life - total));
        if (total < card.Life)
            return s with { Figures = s.Figures.SetItem(figureId, f with { Wounds = total }) };

        var owner = s.OwnerOf(f);
        s = s with { Figures = s.Figures.Remove(figureId) };
        events.Add(new FigureDestroyed(figureId));
        if (s.IsEliminated(owner))
        {
            events.Add(new PlayerEliminated(owner));
            var teams = s.TeamsStanding.ToList();
            if (teams.Count <= 1) return EndGame(s, teams.Count == 1 ? teams[0] : null, events);
        }
        return s;
    }
}

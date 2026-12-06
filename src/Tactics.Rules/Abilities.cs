namespace Tactics.Rules;

/// <summary>
/// Unit abilities. A card lists any number of them (<see cref="UnitCard.Abilities"/>); every rule here asks
/// <see cref="UnitCard.Has"/>. All are passive or automatic except Leap, a flag on MoveFigure.
/// </summary>
public static class Abilities
{
    public const string HoldFast = "hold_fast";
    public const string DragDown = "drag_down";
    public const string ShieldWall = "shield_wall";
    public const string Leap = "leap";
    public const string SlipAway = "slip_away";
    public const string Volley = "volley";
    public const string Flying = "flying";
    public const string GaolBell = "gaol_bell";
    public const string Spite = "spite";
    public const string Emberwalk = "emberwalk";
    public const string TwinShot = "twin_shot";
    public const string Mend = "mend";
    public const string Undermine = "undermine";
    /// <summary>Sees all round: attacks and strikes in any direction, and is never attacked from behind.</summary>
    public const string Watchful = "watchful";
    /// <summary>A special attack: one roll against every figure in a line or burst (<see cref="SpecialAttacks"/>).</summary>
    public const string AreaAttack = "area_attack";
    /// <summary>A special attack: the omen die against one enemy; on the needed roll it takes wounds with no defense.</summary>
    public const string OmenStrike = "omen_strike";
    /// <summary>A reaction: when an attack would wound this figure, the omen die may turn the wounds aside.</summary>
    public const string OmenWard = "omen_ward";
    /// <summary>A power (used like a special attack): trade places with a friendly figure within "range" that it can see.</summary>
    public const string Exchange = "exchange";
    /// <summary>A power: step to any empty hex within "range", with no path and no disengage strikes.</summary>
    public const string Blink = "blink";
    /// <summary>A power: bring back a fallen figure of a friendly common squad onto an empty hex beside it, at full life.</summary>
    public const string Raise = "raise";
    /// <summary>Moving, take up to "maxFigures" adjacent friendly figures of the listed "cards" along (<see cref="Carrying"/>).</summary>
    public const string Carry = "carry";

    /// <summary>Undermine: higher ground gives a defender no extra die against this figure's attacks.</summary>
    public static bool IgnoresHeightDefense(UnitCard attacker) => attacker.Has(Undermine);

    /// <summary>The attacker's own ability dice against this target, one entry per ability that gives any, named as on its card.</summary>
    public static IReadOnlyList<(string Name, int Dice)> AttackBonuses(GameState s, Figure attacker, Figure target)
    {
        var result = new List<(string, int)>();
        foreach (var a in s.CardOf(attacker).Abilities)
            if (a.Id == Volley && s.Current is { } act && act.UnitId == attacker.UnitId
                && act.AttackedTargets.Contains(target.Id) && !act.Attacked.Contains(attacker.Id))
                result.Add((a.Name, 1));
        return result;
    }

    /// <summary>The defender's own ability dice against this attacker, one entry per ability that gives any, named as on its card.</summary>
    public static IReadOnlyList<(string Name, int Dice)> DefenseBonuses(GameState s, Figure attacker, Figure defender)
    {
        var result = new List<(string, int)>();
        foreach (var a in s.CardOf(defender).Abilities)
        {
            int dice = a.Id switch
            {
                HoldFast => HoldsFast(s, defender) ? 1 : 0,
                ShieldWall => s.Figures.Values.Any(f => f.Id != defender.Id && f.UnitId == defender.UnitId && f.DistanceTo(defender) == 1) ? 1 : 0,
                _ => 0,
            };
            if (dice > 0) result.Add((a.Name, dice));
        }
        return result;
    }

    public static int AttackBonus(GameState s, Figure attacker, Figure target) => AttackBonuses(s, attacker, target).Sum(b => b.Dice);

    public static int DefenseBonus(GameState s, Figure attacker, Figure defender) => DefenseBonuses(s, attacker, defender).Sum(b => b.Dice);

    /// <summary>Hold Fast: the defender stands higher than every enemy beside it (and has at least one).</summary>
    private static bool HoldsFast(GameState s, Figure defender)
    {
        var owner = s.OwnerOf(defender);
        int h = s.HeightOf(defender);
        var adjacentEnemies = s.Figures.Values
            .Where(e => e.DistanceTo(defender) == 1 && s.AreEnemies(s.OwnerOf(e), owner))
            .ToList();
        return adjacentEnemies.Count > 0 && adjacentEnemies.All(e => s.HeightOf(e) < h);
    }

    /// <summary>
    /// Mend: when its unit's turn ends, each figure with Mend that made no attack this turn heals
    /// <see cref="Constants.MendHeal"/> wound from one friendly (same team) figure beside it, never itself: the most
    /// wounded, ties to the lowest figure number. Returns the (healer, patient) pairs in healer order.
    /// </summary>
    public static IReadOnlyList<(Figure Healer, Figure Patient)> Mends(GameState s)
    {
        var result = new List<(Figure, Figure)>();
        if (s.Current is not { } act || !s.Units.TryGetValue(act.UnitId, out _)) return result;
        var healed = new HashSet<int>();
        foreach (var healer in s.LivingFigures(s.Units[act.UnitId]).OrderBy(f => f.Id))
        {
            if (!s.CardOf(healer).Has(Mend) || act.Attacked.Contains(healer.Id)) continue;
            var owner = s.OwnerOf(healer);
            var patient = s.Figures.Values
                .Where(f => f.Id != healer.Id && f.Wounds > 0 && !healed.Contains(f.Id) && f.DistanceTo(healer) == 1
                            && !s.AreEnemies(s.OwnerOf(f), owner))
                .OrderByDescending(f => f.Wounds).ThenBy(f => f.Id)
                .FirstOrDefault();
            if (patient is null) continue;
            healed.Add(patient.Id);
            result.Add((healer, patient));
        }
        return result;
    }

    /// <summary>
    /// The Gaol Bell: the living bellwarden nearest the defender (other than the defender itself) whose team is the
    /// defender's, who stands within <see cref="Constants.AuraRange"/>, and whose bell covers the defender's kin and calling
    /// (a bell with a "kin" or "calling" setting rings only for those), or null. One is enough; bells don't stack.
    /// </summary>
    /// <summary>Whether an ability's optional "kin" and "calling" settings let it reach a figure of this card.</summary>
    public static bool Affects(AbilitySettings settings, UnitCard card) =>
        (!settings.Has("kin") || settings.Text("kin", "") == card.Kin) && (!settings.Has("calling") || settings.Text("calling", "") == card.Calling);

    public static Figure? BellFor(GameState s, Figure defender)
    {
        var owner = s.OwnerOf(defender);
        return s.Figures.Values
            .Where(f => f.Id != defender.Id && s.CardOf(f).Get(GaolBell) is { } bell && !s.AreEnemies(s.OwnerOf(f), owner)
                        && Affects(bell.Settings, s.CardOf(defender)))
            .Where(f => f.DistanceTo(defender) <= Constants.AuraRange)
            .OrderBy(f => f.DistanceTo(defender)).ThenBy(f => f.Id)
            .FirstOrDefault();
    }

    /// <summary>
    /// Spite: after a melee attack (attacker beside the defender) on a defender with Spite, if the defense rolled more blocks
    /// than the attack rolled hits, the attacker takes <see cref="Constants.SpiteWounds"/>.
    /// </summary>
    public static bool Provokes(GameState s, Figure attacker, Figure defender, IReadOnlyList<DieFace> attack, IReadOnlyList<DieFace> defense) =>
        s.CardOf(defender).Has(Spite) && attacker.DistanceTo(defender) == 1 && Dice.Shields(defense) > Dice.Blades(attack);

    public static bool IgnoresDisengage(UnitCard c) => c.Has(SlipAway);

    /// <summary>Whether figures of the card see every hex, not only the half in front of them (<see cref="Watchful"/>).</summary>
    public static bool SeesAllRound(UnitCard c) => c.Has(Watchful);

    public static bool HasLeap(UnitCard c) => c.Has(Leap);

    /// <summary>How many attacks the figure may make in one activation: two with Twin Quarrels (at different targets), else one.</summary>
    public static int AttacksPerActivation(UnitCard c) => c.Has(TwinShot) ? 2 : 1;

    /// <summary>Whether the figure has an attack left this activation.</summary>
    public static bool HasAttackLeft(Activation act, Figure attacker, UnitCard card) =>
        !act.Specials.Contains(attacker.Id) && act.Shots.Count(x => x.AttackerId == attacker.Id) < AttacksPerActivation(card);

    /// <summary>Whether the figure may attack this target now: it has an attack left and hasn't attacked this target yet.</summary>
    public static bool MayAttack(GameState s, Figure attacker, Figure target) =>
        s.Current is { } act && HasAttackLeft(act, attacker, s.CardOf(attacker))
        && !act.Shots.Contains((attacker.Id, target.Id));

    /// <summary>Emberwalk: lava never burns the figure, whether it ends a move there or is pulled there.</summary>
    public static bool WalksOnEmbers(UnitCard c) => c.Has(Emberwalk);

    /// <summary>
    /// Flying: the figure moves over height, water, figures and terrain pieces; every step costs 1 and it never falls.
    /// It still can't end on a figure or a terrain piece, and only enemies beside where it takes off strike it.
    /// </summary>
    public static bool Flies(UnitCard c) => c.Has(Flying);

    /// <summary>
    /// Where Drag Down pulls the target: the open neighbor of the target's hex that is closest to the attacker
    /// (and strictly closer than the target is now); a hex holding a feature is never open. Ties break by lower (Q, R). Null if none or not applicable.
    /// </summary>
    public static Hex? DragDownDestination(GameState s, Figure attacker, Figure target)
    {
        var card = s.CardOf(attacker);
        // A large figure is too heavy to drag.
        if (!card.Has(DragDown) || card.Range <= 1 || target.IsLarge) return null;
        int now = attacker.DistanceTo(target.Hex);
        var best = target.Hex.Neighbors()
            .Where(n => s.Board.TryGetTile(n, out var t) && t.Feature == Feature.None && s.FigureAt(n) is null && attacker.DistanceTo(n) < now)
            .OrderBy(n => attacker.DistanceTo(n)).ThenBy(n => n.Q).ThenBy(n => n.R)
            .Cast<Hex?>()
            .FirstOrDefault();
        return best;
    }

    /// <summary>Runs after an attack that wounded a target that survived. A pull onto lava burns the target.</summary>
    internal static GameState AfterWoundingAttack(GameState s, Figure attacker, Figure target, List<GameEvent> events)
    {
        if (DragDownDestination(s, attacker, target) is not { } to) return s;
        events.Add(new FigurePulled(target.Id, target.Hex, to));
        s = s with { Figures = s.Figures.SetItem(target.Id, target with { Hex = to }) };
        s = GameRules.BurnIfOnLava(s, target.Id, events);
        s = Coffers.OpenIfOnCoffer(s, target.Id, events);
        return Shrines.ClaimIfOnShrine(s, target.Id, events);
    }
}

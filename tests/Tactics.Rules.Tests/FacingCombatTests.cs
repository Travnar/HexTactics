namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>
/// The front arc in a fight: a figure attacks, aims and strikes a leaving enemy only in front of it, and an attack its
/// target doesn't see rolls one more die. Area attacks and omen strikes get no such die, and nobody turns to fight.
/// </summary>
public class FacingCombatTests
{
    // 1 Halveth (melee), 2 Orra (range 5), 3-5 Sentinels | 6 Kesh (melee), 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    /// <summary>Halveth acting at (5,4) facing east; everyone else far away.</summary>
    private static GameState Active()
    {
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s.Place(1, 5, 4).Place(2, 1, 1).Place(3, 11, 0).Place(4, 12, 0).Place(5, 13, 0)
            .Place(6, 12, 8).Place(7, 13, 9).Place(8, 11, 9).Place(9, 10, 9).Place(10, 9, 9).Face(1, 0);
    }

    /// <summary>Orra acting at (4,5) facing east, given only <paramref name="special"/>.</summary>
    private static GameState OrraWith(CardAbility special)
    {
        var s = TwoPlayer(1, Flat(14, 10));
        AllOrders(ref s, Three("chainspeaker_orra"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"] with { Abilities = [special] }) };
        return s.Place(2, 4, 5).Face(2, 0);
    }

    private static readonly CardAbility Burst =
        new(Abilities.AreaAttack, "Firepot", "", AbilitySettings.Of(("shape", "burst"), ("range", 5), ("radius", 1), ("dice", 2)));

    private static readonly CardAbility Omen =
        new(Abilities.OmenStrike, "Hex of Rust", "", AbilitySettings.Of(("range", 5), ("needed", 11), ("wounds", 2)));

    [Fact]
    public void CantAttack_AnEnemyBehindIt()
    {
        var s = Active().Place(6, 6, 4);
        Assert.True(Combat.CanAttack(s, s.Figures[1], s.Figures[6]));
        s = s.Face(1, 3);
        Assert.False(Combat.CanAttack(s, s.Figures[1], s.Figures[6]));
        Reject(s, new AttackFigure(P(0), 1, 6));
    }

    [Fact]
    public void CanAttack_OnTheDividingLine()
    {
        var s = TwoPlayer(1, Flat(14, 10)).Only(2, 6).Place(2, 5, 4).Face(2, 0);
        var orra = s.Figures[2].Hex;
        s = s.Place(6, orra + new Hex(1, -2));
        Assert.True(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
        s = s.Place(6, orra + new Hex(-1, -1));
        Assert.False(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
    }

    [Fact]
    public void RangedToo_OnlyInFront()
    {
        var s = TwoPlayer(1, Flat(14, 10)).Only(2, 6).Place(2, 5, 4).Face(2, 0).Place(6, 8, 4);
        Assert.True(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
        s = s.Place(6, 2, 4);
        Assert.False(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
    }

    [Fact]
    public void FromBehind_AddsOneAttackDie()
    {
        var s = Active().Place(6, 6, 4).Face(6, 0); // Kesh looks east, away from Halveth
        var mods = Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]);
        var behind = Assert.Single(mods, m => m.Kind == ModifierKind.Behind);
        Assert.Equal(Constants.BehindBonusDice, behind.Dice);
        Assert.Equal(1, Constants.BehindBonusDice);
        Assert.Equal(1, mods.ToList().IndexOf(behind)); // right after the base dice on level ground
        int fromBehind = Combat.AttackDice(s, s.Figures[1], s.Figures[6]);

        s = s.Face(6, 3); // Kesh turns to face Halveth
        Assert.DoesNotContain(Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]), m => m.Kind == ModifierKind.Behind);
        Assert.Equal(fromBehind - 1, Combat.AttackDice(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void FromBehind_DoesNotApplyToAreaAttacksOrOmenStrikes()
    {
        var s = OrraWith(Burst).Place(6, 6, 5).Face(6, 0); // Kesh looks east, away from Orra
        var events = Do(ref s, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, H(6, 5)));
        Assert.Equal(2, events.OfType<SpecialAttackResolved>().Single().AttackFaces.Count);

        s = OrraWith(Omen).Place(6, 6, 5).Face(6, 0);
        events = Do(ref s, new UseSpecialAttack(P(0), 2, Abilities.OmenStrike, H(6, 5)));
        Assert.Equal(11, events.OfType<OmenRolled>().Single().Needed);
    }

    [Fact]
    public void TheDefender_DoesNotTurn()
    {
        var s = Active().Place(6, 6, 4).Face(6, 0);
        Do(ref s, new AttackFigure(P(0), 1, 6));
        Assert.Equal(0, s.Figures[1].Facing);
        if (s.Figures.TryGetValue(6, out var kesh)) Assert.Equal(0, kesh.Facing);
    }

    [Fact]
    public void SpecialAttacks_AimOnlyInFront()
    {
        var s = OrraWith(Burst);
        var targets = SpecialAttacks.Targets(s, s.Figures[2], Burst);
        Assert.Contains(H(6, 5), targets);
        Assert.DoesNotContain(H(2, 5), targets);
        Assert.All(targets, h => Assert.True(Facings.SeesHex(s, s.Figures[2], h)));

        // Halveth at (5,4) with the Sentinels below it at (5,6),(6,6),(7,6).
        s = PowerTests.Ready(PowerTests.Exchange).Face(1, 1);
        Assert.Empty(SpecialAttacks.Targets(s, s.Figures[1], PowerTests.Exchange));
        s = s.Face(1, 4);
        Assert.Contains(H(5, 6), SpecialAttacks.Targets(s, s.Figures[1], PowerTests.Exchange));
    }

    [Fact]
    public void Disengage_OnlyFromEnemiesFacingTheMover()
    {
        // Kesh south-west of Halveth faces it; Vell east of it faces away. Halveth walks off north, beside neither.
        var s = Active();
        var at = s.Figures[1].Hex;
        s = s.Place(6, at + Hex.Directions[4]).Face(6, 1).Place(7, at + Hex.Directions[0]).Face(7, 0);
        var dest = H(5, 2);
        Assert.True(s.Figures[6].DistanceTo(dest) > 1 && s.Figures[7].DistanceTo(dest) > 1);
        Assert.Equal(new[] { 6 }, Movement.Preview(s, 1, dest, false)!.Strikers);
        var events = Do(ref s, new MoveFigure(P(0), 1, dest));
        Assert.Equal(new[] { 6 }, events.OfType<DisengageStruck>().Select(d => d.StrikerId).Distinct());
    }
}

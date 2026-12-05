namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>
/// Turning in place: a figure of the acting unit that hasn't moved may turn instead of moving, before the unit attacks;
/// it may still attack afterwards. And Watchful, which sees all round.
/// </summary>
public class TurnTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    /// <summary>Halveth acting at (5,4) facing east; everyone else far away. Kesh gets <paramref name="keshAbility"/> if given.</summary>
    private static GameState Active(string? keshAbility = null)
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        if (keshAbility is not null) cards["kesh_brokenchain"] = cards["kesh_brokenchain"].WithAbility(keshAbility);
        var s = GameSetup.Create(Flat(14, 10), cards, Armies, Slots("ironbound", "unfettered"), 1);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s.Place(1, 5, 4).Place(2, 1, 1).Place(3, 11, 0).Place(4, 12, 0).Place(5, 13, 0)
            .Place(6, 12, 8).Place(7, 13, 9).Place(8, 11, 9).Place(9, 10, 9).Place(10, 9, 9).Face(1, 0);
    }

    [Fact]
    public void Turn_SetsTheFacing_AndUsesUpTheMove()
    {
        var s = Active();
        var events = Do(ref s, new TurnFigure(P(0), 1, 3));
        Assert.Equal(3, s.Figures[1].Facing);
        Assert.Equal(new GameEvent[] { new FigureTurned(1, 3, null) }, events);
        Reject(s, new MoveFigure(P(0), 1, H(7, 4)));
        Reject(s, new TurnFigure(P(0), 1, 4));
    }

    [Fact]
    public void Turn_ThenAttack_IsAllowed()
    {
        var s = Active().Place(6, 4, 4); // Kesh right behind Halveth
        Reject(s, new AttackFigure(P(0), 1, 6));
        Do(ref s, new TurnFigure(P(0), 1, 3));
        Do(ref s, new AttackFigure(P(0), 1, 6));
    }

    [Fact]
    public void Turn_AfterTheUnitAttacked_IsRejected()
    {
        var s = Active().Place(6, 6, 4);
        Do(ref s, new AttackFigure(P(0), 1, 6));
        Reject(s, new TurnFigure(P(0), 1, 3));
    }

    [Fact]
    public void Turn_ToTheSameFacing_IsRejected()
    {
        Reject(Active(), new TurnFigure(P(0), 1, 0));
        Reject(Active(), new TurnFigure(P(0), 1, 6));
        Reject(Active(), new TurnFigure(P(0), 1, -1));
    }

    [Fact]
    public void Turn_OfAFigureThatMoved_IsRejected()
    {
        var s = Active();
        Do(ref s, new MoveFigure(P(0), 1, H(7, 4)));
        Reject(s, new TurnFigure(P(0), 1, 3));
    }

    [Fact]
    public void Turn_OfAFigureOutsideTheActingUnit_IsRejected()
    {
        var s = Active();
        Reject(s, new TurnFigure(P(0), 2, 3));
        Reject(s, new TurnFigure(P(1), 6, 3));
    }

    [Fact]
    public void Legal_ListsEachTurn_UntilTheFigureMoves()
    {
        var s = Active();
        var turns = LegalCommands.ForTurn(s).OfType<TurnFigure>().ToList();
        Assert.Equal(new[] { 1, 2, 3, 4, 5 }, turns.Select(t => t.Facing));
        Assert.All(turns, t => Assert.True(GameRules.Apply(s, t).Ok));
        Do(ref s, new TurnFigure(P(0), 1, 2));
        Assert.Empty(LegalCommands.ForTurn(s).OfType<TurnFigure>());
    }

    [Fact]
    public void LargeTurn_PivotsRoundItsHead_AndNeedsALevelFreeTail()
    {
        var s = LargeFigureTests.Ready();
        var events = Do(ref s, new TurnFigure(P(0), 1, 1));
        Assert.Equal((H(5, 4), 1, (Hex?)Movement.TailFor(H(5, 4), 1)), (s.Figures[1].Hex, s.Figures[1].Facing, s.Figures[1].Tail));
        Assert.Contains(new FigureTurned(1, 1, Movement.TailFor(H(5, 4), 1)), events);

        s = LargeFigureTests.Ready().Place(2, Movement.TailFor(H(5, 4), 2));
        Reject(s, new TurnFigure(P(0), 1, 2));

        var risen = Movement.TailFor(H(5, 4), 3);
        s = LargeFigureTests.Ready(heights: (c, r) => H(c, r) == risen ? 1 : 0);
        Reject(s, new TurnFigure(P(0), 1, 3));
    }

    [Fact]
    public void LargeTurn_DrawsDisengage_FromEnemiesOnlyTheOldTailStoodBeside()
    {
        // Head (5,4), tail (4,4); Kesh at (3,4) beside the tail only, looking at it. Turning to 1 swings the tail to (4,5).
        var s = LargeFigureTests.Ready().Place(6, 3, 4).FaceToward(6, H(4, 4));
        Assert.Equal(H(4, 5), Movement.TailFor(H(5, 4), 1));
        var events = Do(ref s, new TurnFigure(P(0), 1, 1));
        Assert.Contains(events.OfType<DisengageStruck>(), d => d.StrikerId == 6);
    }

    // ---------- Watchful ----------

    [Fact]
    public void Watchful_IsNeverAttackedFromBehind_AndStrikesAllRound()
    {
        // Kesh, watchful, stands east of Halveth looking further east, its back to Halveth.
        var s = Active(Abilities.Watchful).Place(6, 6, 4).Face(6, 0);
        Assert.False(Facings.IsBehind(s, s.Figures[1], s.Figures[6]));
        Assert.DoesNotContain(Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]), m => m.Kind == ModifierKind.Behind);
        Assert.Equal(new[] { 6 }, Movement.Preview(s, 1, H(2, 4), false)!.Strikers);

        // Without Watchful the same Kesh is struck from behind and never strikes.
        var plain = Active().Place(6, 6, 4).Face(6, 0);
        Assert.True(Facings.IsBehind(plain, plain.Figures[1], plain.Figures[6]));
        Assert.Empty(Movement.Preview(plain, 1, H(2, 4), false)!.Strikers);
    }

    [Fact]
    public void Watchful_AttacksBehindItself()
    {
        var s = Active(Abilities.Watchful).Place(6, 6, 4).Face(6, 0);
        Assert.True(Combat.CanAttack(s, s.Figures[6], s.Figures[1]));
        Assert.False(Combat.CanAttack(Active().Place(6, 6, 4).Face(6, 0), s.Figures[6], s.Figures[1]));
    }

    [Fact]
    public void Watchful_NeedsNoSettings()
    {
        AbilityRegistry.Check("x", new CardAbility(Abilities.Watchful, "Eyes", "", AbilitySettings.Of()));
    }
}

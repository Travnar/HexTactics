namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class PreviewTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static GameState Game(Func<int, int, int>? heights = null, ulong seed = 1) => TwoPlayer(seed, Flat(14, 10, heightAt: heights));

    private static GameState ActiveTurn(GameState s, PlayerId p, string unit0, string unit1)
    {
        AllOrders(ref s, Three(unit0), Three(unit1));
        EndUntilActive(ref s, p);
        return s;
    }

    [Fact]
    public void AttackModifiers_FlatGround_BaseOnly()
    {
        var s = Game().Only(1, 6).Place(1, 4, 5).Place(6, 5, 5).FaceToward(1, H(5, 5)).FaceToward(6, H(4, 5));
        Assert.Equal(new[] { new DiceModifier(ModifierKind.Base, 3) }, Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]));
        Assert.Equal(new[] { new DiceModifier(ModifierKind.Base, 2) }, Combat.DefenseModifiers(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void AttackModifiers_HigherGround_Listed()
    {
        var s = Game((c, r) => c == 4 && r == 5 ? 1 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5).FaceToward(1, H(5, 5)).FaceToward(6, H(4, 5));
        Assert.Equal(
            new[] { new DiceModifier(ModifierKind.Base, 3), new DiceModifier(ModifierKind.HigherGround, 1) },
            Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void DefenseModifiers_HoldFast_NamedAfterCard()
    {
        var s = Game((c, r) => c == 5 && r == 5 ? 2 : (c == 6 && r == 5 ? 1 : 0)).Only(1, 6, 7).Place(1, 5, 5).Place(6, 6, 5).Place(7, 13, 0);
        Assert.Equal(
            new[]
            {
                new DiceModifier(ModifierKind.Base, 4),
                new DiceModifier(ModifierKind.HigherGround, 1),
                new DiceModifier(ModifierKind.Ability, 1, "Hold Fast"),
            },
            Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]));
    }

    [Fact]
    public void AttackModifiers_Volley_AfterSquadmateAttacked()
    {
        var s = ActiveTurn(Game(), P(1), "warden_halveth", "ashmark_skirmishers").Only(1, 8, 9).Place(1, 5, 5).Place(8, 8, 5).Place(9, 8, 6)
            .FaceToward(8, H(5, 5)).FaceToward(9, H(5, 5)).FaceToward(1, H(8, 5));
        Do(ref s, new AttackFigure(P(1), 8, 1));
        if (!s.Figures.ContainsKey(1)) return; // killed outright: nothing to check
        Assert.Equal(new DiceModifier(ModifierKind.Ability, 1, "Volley"), Combat.AttackModifiers(s, s.Figures[9], s.Figures[1])[^1]);
    }

    [Fact]
    public void Dice_AreSumsOfModifiers()
    {
        for (ulong seed = 1; seed <= 5; seed++)
        {
            var s = TwoPlayer(seed);
            foreach (var a in s.Figures.Values)
            foreach (var d in s.Figures.Values)
            {
                if (!s.AreEnemies(s.OwnerOf(a), s.OwnerOf(d))) continue;
                Assert.Equal(Combat.AttackDice(s, a, d), Combat.AttackModifiers(s, a, d).Sum(m => m.Dice));
                Assert.Equal(Combat.DefenseDice(s, a, d), Combat.DefenseModifiers(s, a, d).Sum(m => m.Dice));
            }
        }
    }

    // ---------- move preview ----------

    private static GameState LeapBoard() =>
        ActiveTurn(Game((c, r) => c >= 6 && r == 5 ? 4 : 0), P(1), "warden_halveth", "kesh_brokenchain")
            .Place(6, 5, 5).Place(1, 13, 0).Place(2, 13, 1).Place(3, 12, 0).Place(4, 12, 1).Place(5, 11, 0);

    [Fact]
    public void Preview_Unreachable_IsNull()
    {
        var s = Game().Only(1).Place(1, 4, 5);
        Assert.Null(Movement.Preview(s, 1, H(10, 5), false));
    }

    [Fact]
    public void Preview_MatchesReachablePath()
    {
        var s = LeapBoard();
        foreach (var useLeap in new[] { true, false })
        foreach (var (hex, path) in Movement.Reachable(s, 6, useLeap))
        {
            var preview = Movement.Preview(s, 6, hex, useLeap);
            Assert.NotNull(preview);
            Assert.Equal(path, preview.Path);
            Assert.Equal(hex, preview.Destination);
            Assert.Equal(useLeap, preview.UseLeap);
            Assert.Equal(6, preview.FigureId);
        }
    }

    [Fact]
    public void Preview_CostCountsClimb()
    {
        var s = Game((c, r) => r == 5 && (c == 5 || c == 6) ? 1 : 0).Only(1).Place(1, 4, 5);
        var preview = Movement.Preview(s, 1, H(6, 5), false);
        Assert.NotNull(preview);
        Assert.Equal(new[] { H(5, 5), H(6, 5) }, preview.Path);
        Assert.Equal(3, preview.Cost);
    }

    [Fact]
    public void Preview_LeapOnly_CostIgnoresOneClimb()
    {
        var s = LeapBoard();
        Assert.Null(Movement.Preview(s, 6, H(6, 5), false));
        var preview = Movement.Preview(s, 6, H(6, 5), true);
        Assert.NotNull(preview);
        Assert.Equal(new[] { H(6, 5) }, preview.Path);
        Assert.Equal(1, preview.Cost);
    }

    [Fact]
    public void Preview_Strikers_InRollOrder()
    {
        var s = Game().Only(1, 3, 6).Place(6, 5, 5).Place(1, 4, 5).Place(3, 5, 4);
        var preview = Movement.Preview(s, 6, H(8, 5), false);
        Assert.NotNull(preview);
        Assert.Equal(new[] { 1, 3 }, preview.Strikers);
    }

    [Fact]
    public void Preview_SlipAway_NoStrikers()
    {
        var s = Game().Only(1, 3, 7).Place(7, 5, 5).Place(1, 4, 5).Place(3, 5, 4);
        var preview = Movement.Preview(s, 7, H(8, 5), false);
        Assert.NotNull(preview);
        Assert.Empty(preview.Strikers);
    }

    [Fact]
    public void Preview_StrikerCount_MatchesAppliedMove()
    {
        for (ulong seed = 1; seed <= 10; seed++)
        {
            var s = ActiveTurn(Game(seed: seed), P(1), "warden_halveth", "kesh_brokenchain").Only(1, 6).Place(6, 5, 5).Place(1, 4, 5);
            var preview = Movement.Preview(s, 6, H(8, 5), false);
            Assert.NotNull(preview);
            var events = Do(ref s, new MoveFigure(P(1), 6, H(8, 5)));
            Assert.Equal(preview.Strikers.Count, events.OfType<DisengageStruck>().Count());
            Assert.Equal(1, preview.Strikers.Count);
        }
    }
}

namespace Tactics.Rules.Tests;
using static TestGames;

public class CombatTests
{
    // 1 Halveth (melee, atk3 def4 climb1), 2 Orra (range5 atk2 def2), 6 Kesh (melee atk4 def2 climb2), 8 Skirmisher (range4 atk2 def1)
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static GameState Game(Func<int, int, int>? heights = null) => TwoPlayer(board: Flat(14, 10, heightAt: heights));

    [Fact]
    public void Melee_RequiresAdjacency()
    {
        var s = Game().Only(1, 6).Place(1, 4, 5).Place(6, 6, 5);
        Assert.False(Combat.CanAttack(s, s.Figures[1], s.Figures[6]));
        s = s.Place(6, 5, 5);
        Assert.True(Combat.CanAttack(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void CannotAttackTeammate()
    {
        var s = Game().Only(1, 2, 6).Place(1, 4, 5).Place(2, 5, 5).Place(6, 13, 0);
        Assert.False(Combat.CanAttack(s, s.Figures[1], s.Figures[2]));
    }

    [Fact]
    public void Melee_HeightGapTooLarge_Blocked()
    {
        // Halveth climb 1: may hit a gap of 2, not 3
        var s = Game((c, r) => c == 5 && r == 5 ? 3 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
        Assert.False(Combat.CanAttack(s, s.Figures[1], s.Figures[6]));
        s = Game((c, r) => c == 5 && r == 5 ? 2 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
        Assert.True(Combat.CanAttack(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void Ranged_OutOfRange_Blocked()
    {
        var s = Game().Only(2, 6).Place(2, 1, 5).Place(6, 7, 5);
        Assert.False(Combat.CanAttack(s, s.Figures[2], s.Figures[6])); // distance 6 > range 5
        s = s.Place(6, 6, 5);
        Assert.True(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
    }

    [Fact]
    public void Ranged_BlockedByTallColumn()
    {
        var s = Game((c, r) => c == 4 && r == 5 ? 2 : 0).Only(2, 6).Place(2, 2, 5).Place(6, 6, 5);
        Assert.False(LineOfSight.Has(s, H(2, 5), H(6, 5)));
        Assert.False(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
    }

    [Fact]
    public void Ranged_NotBlockedByLowerColumn()
    {
        // attacker stands at height 2, wall of height 2 in between: not taller than both, so visible
        var s = Game((c, r) => (c == 2 && r == 5) || (c == 4 && r == 5) ? 2 : 0).Only(2, 6).Place(2, 2, 5).Place(6, 6, 5);
        Assert.True(LineOfSight.Has(s, H(2, 5), H(6, 5)));
        Assert.True(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
    }

    [Fact]
    public void Ranged_BlockedByFigureInBetween()
    {
        var s = Game().Only(2, 6, 7).Place(2, 2, 5).Place(6, 6, 5).Place(7, 4, 5);
        Assert.False(Combat.CanAttack(s, s.Figures[2], s.Figures[6]));
    }

    [Fact]
    public void HigherAttacker_GetsPlusOneAttack()
    {
        var s = Game((c, r) => c == 4 && r == 5 ? 1 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5).FaceToward(1, H(5, 5)).FaceToward(6, H(4, 5));
        Assert.Equal(3 + 1, Combat.AttackDice(s, s.Figures[1], s.Figures[6]));
        Assert.Equal(2, Combat.DefenseDice(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void HigherDefender_GetsPlusOneDefense()
    {
        var s = Game((c, r) => c == 5 && r == 5 ? 1 : 0).Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
        Assert.Equal(4 + 1, Combat.AttackDice(s, s.Figures[6], s.Figures[1])); // Kesh is higher
        Assert.Equal(4, Combat.DefenseDice(s, s.Figures[6], s.Figures[1])); // Halveth is lower: no bonus
        Assert.Equal(2 + 1, Combat.DefenseDice(s, s.Figures[1], s.Figures[6]));
    }

    [Fact]
    public void Wounds_NeverNegative()
    {
        Assert.Equal(0, Combat.Wounds(1, 3));
        Assert.Equal(2, Combat.Wounds(3, 1));
    }
}

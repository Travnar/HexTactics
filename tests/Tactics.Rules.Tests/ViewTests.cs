namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class ViewTests
{
    private static GameState ThreeInTurns()
    {
        var s = GameSetup.Create(Flat(12, 10, zones: 3), Cards, Armies, Slots("ironbound", "unfettered", "ironbound"), 4);
        AllOrders(ref s, new[] { "warden_halveth", "chainspeaker_orra", "gaol_sentinels" },
            new[] { "kesh_brokenchain", "vell_thornwise", "ashmark_skirmishers" },
            new[] { "gaol_sentinels", "warden_halveth", "chainspeaker_orra" });
        return s;
    }

    [Fact]
    public void View_HidesEveryOtherPlayersUnrevealedOrders()
    {
        var s = ThreeInTurns();
        var viewer = P(1);
        var v = PlayerView.For(s, viewer);
        foreach (var p in new[] { P(0), P(2) })
        {
            int revealed = s.RevealedCount[p];
            for (int k = 0; k < 3; k++)
                Assert.Equal(k < revealed ? s.Orders[p][k] : "", v.Orders[p][k]);
        }
        Assert.Contains(v.Orders[P(0)].Concat(v.Orders[P(2)]), o => o == "");
    }

    [Fact]
    public void View_KeepsOwnOrders()
    {
        var s = ThreeInTurns();
        var v = PlayerView.For(s, P(1));
        Assert.Equal(s.Orders[P(1)], v.Orders[P(1)]);
    }

    [Fact]
    public void View_HidesSubmittedOrdersDuringAssignment()
    {
        var s = TwoPlayer();
        Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth"))));
        var v = PlayerView.For(s, P(1));
        Assert.All(v.Orders[P(0)], o => Assert.Equal("", o));
    }

    [Fact]
    public void View_ScrubsRng()
    {
        var s = ThreeInTurns();
        Assert.Equal(new Rng(0), PlayerView.For(s, P(0)).Rng);
    }

    [Fact]
    public void Legal_AllApplyOk()
    {
        var s = ThreeInTurns();
        // make the active unit's figures able to both move and attack
        var active = s.ActivePlayer;
        var legal = LegalCommands.ForTurn(s);
        Assert.NotEmpty(legal.OfType<MoveFigure>());
        foreach (var c in legal) Assert.True(GameRules.Apply(s, c).Ok, $"{c}: {GameRules.Apply(s, c).Error}");
        Assert.All(legal, c => Assert.Equal(active, c.Player));
    }

    [Fact]
    public void Legal_IncludesAttacksAndLeap()
    {
        var s = TwoPlayer(1, Flat(14, 10, heightAt: (c, r) => c == 6 && r == 5 ? 4 : 0));
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(1));
        s = s.Place(6, 5, 5).Place(1, 4, 5).FaceToward(6, Hex.FromOffsetOddR(4, 5));
        var legal = LegalCommands.ForTurn(s);
        Assert.Contains(new AttackFigure(P(1), 6, 1), legal);
        Assert.Contains(legal.OfType<MoveFigure>(), m => m.UseLeap && m.Destination == Hex.FromOffsetOddR(6, 5));
        Assert.DoesNotContain(legal.OfType<MoveFigure>(), m => !m.UseLeap && m.Destination == Hex.FromOffsetOddR(6, 5));
        foreach (var c in legal) Assert.True(GameRules.Apply(s, c).Ok, $"{c}");
    }

    [Fact]
    public void Legal_AlwaysIncludesEndActivation()
    {
        var s = ThreeInTurns();
        Assert.Contains(new EndActivation(s.ActivePlayer), LegalCommands.ForTurn(s));
    }

    [Fact]
    public void Legal_EmptyOutsideTurns()
    {
        Assert.Empty(LegalCommands.ForTurn(TwoPlayer()));
    }
}

public class AllyViewTests
{
    /// <summary>Seats 0 and 1 on team 0, seat 2 on team 1; every seat has placed its orders and a Feint; turns have begun.</summary>
    private static GameState TwoVsOne()
    {
        var slots = new[]
        {
            new PlayerSlot(P(0), new TeamId(0), "ironbound", 0),
            new PlayerSlot(P(1), new TeamId(0), "unfettered", 1),
            new PlayerSlot(P(2), new TeamId(1), "ironbound", 2),
        };
        var s = GameSetup.Create(Flat(12, 10, zones: 3), Cards, Armies, slots, 4);
        Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth")), U(0, "chainspeaker_orra")));
        Do(ref s, new AssignOrders(P(1), Three(U(1, "kesh_brokenchain")), U(1, "vell_thornwise")));
        Do(ref s, new AssignOrders(P(2), Three(U(2, "gaol_sentinels")), U(2, "warden_halveth")));
        return s;
    }

    [Fact]
    public void Ally_SeesTeammatesOrdersAndFeint()
    {
        var s = TwoVsOne();
        var v = PlayerView.For(s, P(0));
        Assert.Equal(s.Orders[P(1)], v.Orders[P(1)]);
        Assert.Equal(s.Feints[P(1)], v.Feints[P(1)]);
        Assert.Equal(s.Feints[P(0)], v.Feints[P(0)]);
    }

    [Fact]
    public void Enemy_StillSeesHiddenOrders()
    {
        var s = TwoVsOne();
        var v = PlayerView.For(s, P(0));
        int revealed = s.RevealedCount.GetValueOrDefault(P(2));
        for (int k = revealed; k < 3; k++) Assert.Equal(PlayerView.Hidden, v.Orders[P(2)][k]);
        Assert.False(v.Feints.ContainsKey(P(2)));
        var enemyView = PlayerView.For(s, P(2));
        Assert.False(enemyView.Feints.ContainsKey(P(0)));
        Assert.False(enemyView.Feints.ContainsKey(P(1)));
    }

    [Fact]
    public void TwoPlayerView_Unchanged()
    {
        var s = TwoPlayer();
        Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth"))));
        Assert.All(PlayerView.For(s, P(1)).Orders[P(0)], o => Assert.Equal(PlayerView.Hidden, o));
    }
}

public class ViewRoundTwoTests
{
    [Fact]
    public void View_HidesNewOrdersInRoundTwo()
    {
        var s = TestGames.TwoPlayer();
        Driver.AllOrders(ref s, Driver.Three("warden_halveth"), Driver.Three("kesh_brokenchain"));
        while (s.Phase == Phase.Turns) Driver.Do(ref s, new EndActivation(s.ActivePlayer));
        Assert.Equal(2, s.Round);
        Driver.Do(ref s, new AssignOrders(TestGames.P(0), Driver.Three(Driver.U(0, "chainspeaker_orra"))));
        var v = PlayerView.For(s, TestGames.P(1));
        Assert.All(v.Orders[TestGames.P(0)], o => Assert.Equal("", o));
    }
}

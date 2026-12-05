namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>The Feint: a fourth marker a player may place with their orders. It is never revealed and does nothing.</summary>
public class FeintTests
{
    [Fact]
    public void Feint_IsKeptWithTheOrders()
    {
        var s = TwoPlayer();
        Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth")), U(0, "gaol_sentinels")));
        Assert.Equal(U(0, "gaol_sentinels"), s.Feints[P(0)]);
    }

    [Fact]
    public void Feint_IsOptional()
    {
        var s = TwoPlayer();
        Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth"))));
        Assert.False(s.Feints.ContainsKey(P(0)));
    }

    [Fact]
    public void Feint_MustSitOnYourOwnStandingUnit()
    {
        var s = TwoPlayer();
        Reject(s, new AssignOrders(P(0), Three(U(0, "warden_halveth")), U(1, "kesh_brokenchain")));
        Reject(s, new AssignOrders(P(0), Three(U(0, "warden_halveth")), "0:nobody"));
        var gone = s.Only(s.Units[U(0, "warden_halveth")].FigureIds.Concat(s.Units[U(1, "kesh_brokenchain")].FigureIds).ToArray());
        Reject(gone, new AssignOrders(P(0), Three(U(0, "warden_halveth")), U(0, "gaol_sentinels")));
    }

    [Fact]
    public void Feint_NeverStartsATurn_AndIsGoneNextRound()
    {
        var s = TwoPlayer();
        var events = new List<GameEvent>();
        events.AddRange(Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth")), U(0, "gaol_sentinels"))));
        events.AddRange(Do(ref s, new AssignOrders(P(1), Three(U(1, "kesh_brokenchain")), U(1, "vell_thornwise"))));
        while (s.Phase == Phase.Turns) events.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
        var started = events.OfType<TurnStarted>().Select(t => t.UnitId).ToList();
        Assert.Equal(6, started.Count);
        Assert.DoesNotContain(U(0, "gaol_sentinels"), started);
        Assert.DoesNotContain(U(1, "vell_thornwise"), started);
        Assert.Equal(Phase.AssignOrders, s.Phase);
        Assert.Empty(s.Feints);
    }

    [Fact]
    public void View_HidesOtherPlayersFeints_ButKeepsYourOwn()
    {
        var s = TwoPlayer();
        Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth")), U(0, "gaol_sentinels")));
        Do(ref s, new AssignOrders(P(1), Three(U(1, "kesh_brokenchain")), U(1, "vell_thornwise")));
        var v = PlayerView.For(s, P(0));
        Assert.Equal(U(0, "gaol_sentinels"), v.Feints[P(0)]);
        Assert.False(v.Feints.ContainsKey(P(1)));
    }

    [Fact]
    public void FaceDown_ListsEveryUnrevealedMarker_FeintIncluded_InNoTellingOrder()
    {
        var s = TwoPlayer();
        Do(ref s, new AssignOrders(P(0), new[] { U(0, "warden_halveth"), U(0, "gaol_sentinels"), U(0, "warden_halveth") }, U(0, "chainspeaker_orra")));
        Do(ref s, new AssignOrders(P(1), Three(U(1, "kesh_brokenchain")), U(1, "vell_thornwise")));
        var down = PlayerView.FaceDown(s, P(0));
        int revealed = s.RevealedCount[P(0)];
        var expected = s.Orders[P(0)].Skip(revealed).Append(U(0, "chainspeaker_orra")).OrderBy(id => id, StringComparer.Ordinal).ToList();
        Assert.Equal(expected, down);
    }

    [Fact]
    public void FaceDown_IsEmptyWhileOrdersAreBeingChosen()
    {
        var s = TwoPlayer();
        Do(ref s, new AssignOrders(P(0), Three(U(0, "warden_halveth")), U(0, "gaol_sentinels")));
        Assert.Empty(PlayerView.FaceDown(s, P(0)));
    }
}

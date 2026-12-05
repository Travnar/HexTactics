namespace Tactics.Rules.Tests;
using static TestGames;

public class SetupTests
{
    [Fact]
    public void Cards_MatchSpecTable()
    {
        var c = Cards;
        Assert.Equal(23, c.Count);
        Assert.Equal(2, c["old_tether"].Size);
        Assert.Equal(4, c["ossery_linkbinder"].Get(Abilities.Exchange)!.Settings.Int("range", 0));
        Assert.Equal(4, c["tamsin_slipchain"].Get(Abilities.Blink)!.Settings.Int("range", 0));
        Assert.True(c["vessa_ashwhisper"].Has(Abilities.Raise));
        Assert.Equal(new[] { "ashmark_skirmishers" }, Carrying.Cards(c["brakka_haulbreaker"].Get(Abilities.Carry)!));
        var kesh = c["kesh_brokenchain"];
        Assert.Equal((6, 5, 1, 4, 2, 2), (kesh.Life, kesh.Move, kesh.Range, kesh.Attack, kesh.Defense, kesh.Climb));
        Assert.True(kesh.Has("leap"));
        var sk = c["ashmark_skirmishers"];
        Assert.Equal(UnitKind.Squad, sk.Kind);
        Assert.Equal(3, sk.FigureCount);
        Assert.Equal(4, sk.Range);
        Assert.Equal(1, sk.Life);
        Assert.Equal("ashmark_skirmishers", sk.VisualId);
    }

    [Fact]
    public void Setup_FacesEveryFigureTowardTheBoardCenter()
    {
        var s = TwoPlayer();
        var center = GameSetup.BoardCenter(s.Board);
        Assert.All(s.Figures.Values, f => Assert.Equal(Facings.Toward(f.Hex, center), f.Facing));
        Assert.Contains(s.Figures.Values, f => f.Facing != 0);
    }

    [Fact]
    public void Armies_Load()
    {
        var a = Armies;
        Assert.Equal(new[] { "warden_halveth", "chainspeaker_orra", "gaol_sentinels" }, a["ironbound"].CardIds);
    }

    [Fact]
    public void Setup_PlacesAllFiguresInOwnStartZone()
    {
        var s = TwoPlayer();
        Assert.Equal(10, s.Figures.Count);
        Assert.Equal(10, s.Figures.Values.Select(f => f.Hex).Distinct().Count());
        var board = s.Board;
        foreach (var f in s.Figures.Values)
        {
            var owner = s.OwnerOf(f);
            Assert.Contains(f.Hex, board.StartZones[owner.Index]);
        }
        Assert.Equal(1, s.Round);
        Assert.Equal(Phase.AssignOrders, s.Phase);
        Assert.Equal(1, s.Figures.Keys.Min());
    }

    [Fact]
    public void Setup_UnitIdsIncludeSeat()
    {
        var s = TwoPlayer();
        Assert.True(s.Units.ContainsKey("0:warden_halveth"));
        Assert.True(s.Units.ContainsKey("1:ashmark_skirmishers"));
        Assert.Equal(3, s.Units["1:ashmark_skirmishers"].FigureIds.Length);
    }

    [Fact]
    public void Setup_IsDeterministic()
    {
        var a = TwoPlayer(77);
        var b = TwoPlayer(77);
        Assert.Equal(a.Rng, b.Rng);
        Assert.Equal(a.Figures.OrderBy(k => k.Key).Select(k => k.Value), b.Figures.OrderBy(k => k.Key).Select(k => k.Value));
    }

    [Fact]
    public void ActivePlayer_CyclesTurnOrderPerOrderIndex()
    {
        var s = GameSetup.Create(Flat(10, 6, zones: 3), Cards, Armies, Slots("ironbound", "unfettered", "ironbound"), 3);
        s = s with { TurnOrder = System.Collections.Immutable.ImmutableArray.Create(P(2), P(0), P(1)) };
        var seq = Enumerable.Range(0, 9).Select(i => (s with { TurnIndex = i }).ActivePlayer).ToArray();
        Assert.Equal(new[] { P(2), P(0), P(1), P(2), P(0), P(1), P(2), P(0), P(1) }, seq);
        var orders = Enumerable.Range(0, 9).Select(i => (s with { TurnIndex = i }).ActiveOrderIndex).ToArray();
        Assert.Equal(new[] { 0, 0, 0, 1, 1, 1, 2, 2, 2 }, orders);
    }

    [Fact]
    public void Setup_RejectsSingleTeamOrBadPlayerCount()
    {
        var board8 = Flat(10, 8, zones: 8);
        Assert.Throws<ArgumentException>(() => GameSetup.Create(board8, Cards, Armies, Slots("ironbound"), 1));
        var oneTeam = new[] { new PlayerSlot(P(0), new TeamId(0), "ironbound", 0), new PlayerSlot(P(1), new TeamId(0), "unfettered", 1) };
        Assert.Throws<ArgumentException>(() => GameSetup.Create(board8, Cards, Armies, oneTeam, 1));
        var nine = Enumerable.Range(0, Constants.MaxPlayers + 1).Select(i => new PlayerSlot(P(i), new TeamId(i), "ironbound", i % 8)).ToList();
        Assert.Throws<ArgumentException>(() => GameSetup.Create(board8, Cards, Armies, nine, 1));
        var eight = Slots(Enumerable.Repeat("unfettered", 8).ToArray());
        var s = GameSetup.Create(board8, Cards, Armies, eight, 1);
        Assert.Equal(8 * 5, s.Figures.Count);
    }

    [Fact]
    public void Setup_RejectsSharedStartZone()
    {
        var slots = new[] { new PlayerSlot(P(0), new TeamId(0), "ironbound", 0), new PlayerSlot(P(1), new TeamId(1), "unfettered", 0) };
        Assert.Throws<ArgumentException>(() => GameSetup.Create(Ridge, Cards, Armies, slots, 1));
    }

    [Fact]
    public void Helpers_TeamsAndLife()
    {
        var s = TwoPlayer();
        Assert.True(s.AreEnemies(P(0), P(1)));
        Assert.False(s.AreEnemies(P(0), P(0)));
        Assert.Equal(5 + 4 + 3, s.RemainingLife(new TeamId(0)));
        Assert.False(s.IsEliminated(P(0)));
        var halveth = s.Fig("0:warden_halveth");
        Assert.Equal("Warden Halveth", s.CardOf(halveth).Name);
        Assert.Equal(halveth, s.FigureAt(halveth.Hex));
    }
}

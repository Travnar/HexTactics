namespace Tactics.Rules.Tests;

public class DraftSessionTests
{
    private static string CardJson(string id, string kind, int figures, int points) =>
        $$"""
        { "id": "{{id}}", "name": "{{id}}", "faction": "Test", "kind": "{{kind}}", "figureCount": {{figures}},
          "life": 1, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
          "abilityId": "none", "abilityText": "", "points": {{points}} }
        """;

    /// <summary>Twelve 1-figure heroes at 20 points (c01..c12), two squads of 3 at 40, and a 250-point hero.</summary>
    private static readonly IReadOnlyDictionary<string, UnitCard> Cards = CardLoader.FromJson("[" + string.Join(",",
        Enumerable.Range(1, 12).Select(i => CardJson($"c{i:00}", "Hero", 1, 20))
            .Append(CardJson("squad_a", "Squad", 3, 40))
            .Append(CardJson("squad_b", "Squad", 3, 40))
            .Append(CardJson("big", "Hero", 1, 250))) + "]");

    private static readonly MatchRules Rules = new(12, 300, DraftStyle.OnePerMatch);

    private static DraftSeat[] Seats(params int[] zones) => zones.Select((z, i) => new DraftSeat(i, z)).ToArray();

    private static DraftSession Ok((DraftSession Session, string? Error) r)
    {
        Assert.Null(r.Error);
        return r.Session;
    }

    [Fact]
    public void Start_OrderIsSeededShuffle()
    {
        var seats = Seats(12, 12, 12, 12);
        Assert.Equal(DraftSession.Start(Cards, Rules, seats, 5).Order.ToArray(), DraftSession.Start(Cards, Rules, seats, 5).Order.ToArray());
        var orders = Enumerable.Range(1, 20).Select(s => string.Join(",", DraftSession.Start(Cards, Rules, seats, (ulong)s).Order)).Distinct();
        Assert.True(orders.Count() > 1);
        Assert.Equal([0, 1, 2, 3], DraftSession.Start(Cards, Rules, seats, 5).Order.Order());
    }

    [Fact]
    public void Turns_GoBackAndForth()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 12, 12), 3);
        var o = s.Order;
        var turns = new List<int>();
        for (int i = 0; i < 6; i++)
        {
            int seat = s.Turn!.Value;
            turns.Add(seat);
            s = Ok(s.Pick(seat, s.Options(seat).First(id => id.StartsWith('c'))));
        }
        Assert.Equal([o[0], o[1], o[2], o[2], o[1], o[0]], turns);
    }

    [Fact]
    public void Pick_TakesCardFromEveryone()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 12), 1);
        int a = s.Turn!.Value, b = s.Order[1];
        s = Ok(s.Pick(a, "c05"));
        Assert.Equal(a, s.Taken["c05"]);
        Assert.Equal(["c05"], s.PicksOf(a).ToArray());
        Assert.DoesNotContain("c05", s.Options(b));
        Assert.DoesNotContain("c05", s.Options(a));
        Assert.Equal("c05 is already taken.", s.Pick(b, "c05").Item2);
    }

    [Fact]
    public void OutOfTurn_Refused()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 12), 1);
        Assert.Equal("It isn't your pick.", s.Pick(s.Order[1], "c01").Item2);
        Assert.Equal("It isn't your pick.", s.Pass(s.Order[1]).Item2);
    }

    [Fact]
    public void PickThatDoesNotFit_Refused()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 2), 1);
        const int small = 1;
        while (s.Turn != small) s = Ok(s.Pick(s.Turn!.Value, s.Options(s.Turn.Value).First(id => id.StartsWith('c'))));
        Assert.Equal("squad_a doesn't fit your points or start zone.", s.Pick(small, "squad_a").Item2);
        Assert.Equal("Unknown card.", s.Pick(small, "nope").Item2);
    }

    [Fact]
    public void PassWithNothing_Refused()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 12), 1);
        Assert.Equal("Pick at least one unit before you pass.", s.Pass(s.Turn!.Value).Item2);
    }

    [Fact]
    public void Pass_EndsThatSeatsTurns()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 12, 12), 2);
        int first = s.Turn!.Value;
        s = Ok(s.Pick(first, "c01"));
        while (s.Turn != first) s = Ok(s.Pick(s.Turn!.Value, s.Options(s.Turn.Value).First(id => id.StartsWith('c'))));
        s = Ok(s.Pass(first));
        Assert.True(s.HasPassed(first));
        for (int i = 0; i < 6 && !s.Done; i++)
        {
            Assert.NotEqual(first, s.Turn);
            int seat = s.Turn!.Value;
            var options = s.Options(seat);
            s = options.Count > 0 ? Ok(s.Pick(seat, options[0])) : Ok(s.Pass(seat));
        }
    }

    [Fact]
    public void FullSeat_AutoPasses_OthersContinue()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(1, 12), 4);
        int small = 0, other = 1;
        while (s.Turn != small) s = Ok(s.Pick(other, s.Options(other).First(id => id.StartsWith('c'))));
        s = Ok(s.Pick(small, "c12"));
        Assert.True(s.HasPassed(small));
        Assert.Contains(new DraftAction(small, null), s.Log);
        Assert.Equal(other, s.Turn);
        s = Ok(s.Pick(other, s.Options(other)[0]));
        Assert.Equal(other, s.Turn);
    }

    [Fact]
    public void Options_UseEachSeatsOwnZone()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(4, 12), 6);
        // give the small seat 1 figure and the big seat 1 figure, then compare who can still take a squad of 3
        s = Ok(s.Pick(s.Turn!.Value, "c01"));
        s = Ok(s.Pick(s.Turn!.Value, "c02"));
        Assert.Equal(3, s.ZoneLeft(0));
        Assert.Equal(11, s.ZoneLeft(1));
        s = s.Turn == 0 ? Ok(s.Pick(0, "c03")) : s;
        Assert.Equal(s.ZoneLeft(0) >= 3, s.Options(0).Contains("squad_a"));
        Assert.Contains("squad_a", s.Options(1));
        Assert.NotEqual(s.Options(0), s.Options(1));
    }

    [Fact]
    public void Done_WhenEveryonePassed()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 12), 1);
        s = Ok(s.Pick(s.Turn!.Value, "c01"));
        s = Ok(s.Pick(s.Turn!.Value, "c02"));
        s = Ok(s.Pass(s.Turn!.Value));
        s = Ok(s.Pass(s.Turn!.Value));
        Assert.True(s.Done);
        Assert.Null(s.Turn);
        Assert.Equal("The draft is over.", s.Pick(0, "c03").Item2);
    }

    [Fact]
    public void PointsLeft_CountsPicks()
    {
        var s = DraftSession.Start(Cards, Rules, Seats(12, 12), 1);
        int seat = s.Turn!.Value;
        s = Ok(s.Pick(seat, "big"));
        Assert.Equal(50, s.PointsLeft(seat));
        Assert.DoesNotContain(s.Options(seat), id => Cards[id].Points > 50);
    }

    [Fact]
    public void Replay_MatchesLive()
    {
        var seats = Seats(6, 12, 9);
        var s = DraftSession.Start(Cards, Rules, seats, 9);
        for (int i = 0; !s.Done && i < 100; i++)
        {
            int seat = s.Turn!.Value;
            var options = s.Options(seat);
            s = options.Count > 0 && i < 12 ? Ok(s.Pick(seat, options[^1])) : Ok(s.Pass(seat));
        }
        Assert.True(s.Done);
        var replay = DraftSession.Replay(Cards, Rules, seats, 9, s.Log);
        foreach (var seat in seats) Assert.Equal(s.PicksOf(seat.Seat).ToArray(), replay.PicksOf(seat.Seat).ToArray());
        Assert.True(replay.Done);
        Assert.Throws<ArgumentException>(() => DraftSession.Replay(Cards, Rules, seats, 9, [new DraftAction(99, "c01")]));
    }

    [Fact]
    public void WhyCannotStart_TinyBudget()
    {
        var pricey = Cards.Where(kv => kv.Key == "big").ToDictionary(kv => kv.Key, kv => kv.Value);
        var rules = new MatchRules(12, 150, DraftStyle.OnePerMatch);
        Assert.NotNull(DraftSession.WhyCannotStart(pricey, rules, Seats(12, 12)));
        Assert.Throws<ArgumentException>(() => DraftSession.Start(pricey, rules, Seats(12, 12), 1));
        Assert.NotNull(DraftSession.WhyCannotStart(Cards, Rules, Seats(12)));
        Assert.Null(DraftSession.WhyCannotStart(Cards, Rules, Seats(12, 12)));
    }
}

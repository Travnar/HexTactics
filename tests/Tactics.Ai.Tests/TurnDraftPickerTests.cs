namespace Tactics.Ai.Tests;
using static TestGames;

public class TurnDraftPickerTests
{
    private static DraftSession Run(DraftSession s, ulong seed, out int actions)
    {
        actions = 0;
        while (!s.Done && actions < 200)
        {
            int seat = s.Turn!.Value;
            var card = TurnDraftPicker.Choose(s, seat, seed + (ulong)actions);
            var (next, error) = card is null ? s.Pass(seat) : s.Pick(seat, card);
            Assert.Null(error);
            s = next;
            actions++;
        }
        return s;
    }

    [Theory]
    [InlineData(2, 150)]
    [InlineData(3, 300)]
    [InlineData(4, 600)]
    [InlineData(2, 600)]
    public void ComputerOnlyDraft_Finishes(int players, int points)
    {
        var rules = new MatchRules(12, points, DraftStyle.OnePerMatch);
        var seats = Enumerable.Range(0, players).Select(i => new DraftSeat(i, 12)).ToArray();
        for (ulong seed = 1; seed <= 5; seed++)
        {
            var s = Run(DraftSession.Start(Cards, rules, seats, seed), seed, out int actions);
            Assert.True(s.Done, $"not done after {actions} actions");
            var all = new List<string>();
            foreach (var seat in seats)
            {
                var picks = s.PicksOf(seat.Seat);
                Assert.Null(Draft.Validate(Cards, picks, points, 12, DraftStyle.OnePerMatch));
                all.AddRange(picks);
            }
            Assert.Equal(all.Count, all.Distinct().Count());
        }
    }

    [Fact]
    public void Choose_IsDeterministic()
    {
        var s = DraftSession.Start(Cards, new MatchRules(12, 300, DraftStyle.OnePerMatch), [new DraftSeat(0, 12), new DraftSeat(1, 12)], 3);
        int seat = s.Turn!.Value;
        Assert.Equal(TurnDraftPicker.Choose(s, seat, 42), TurnDraftPicker.Choose(s, seat, 42));
        Assert.Contains(TurnDraftPicker.Choose(s, seat, 42), s.Options(seat));
    }

    [Fact]
    public void Computer_SpendsMostOfItsPoints()
    {
        var rules = new MatchRules(12, 300, DraftStyle.OnePerMatch);
        var s = Run(DraftSession.Start(Cards, rules, [new DraftSeat(0, 12), new DraftSeat(1, 12)], 8), 8, out _);
        Assert.All(new[] { 0, 1 }, seat => Assert.True(Draft.Cost(Cards, s.PicksOf(seat)) >= 200));
    }
}

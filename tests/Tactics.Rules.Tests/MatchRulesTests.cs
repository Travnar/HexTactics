namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class MatchRulesTests
{
    private const string Halveth = "warden_halveth", Kesh = "kesh_brokenchain";

    [Fact]
    public void Default_MatchesTodaysConstants() =>
        Assert.Equal(new MatchRules(12, 300, DraftStyle.Copies), MatchRules.Default);

    [Theory]
    [InlineData(5, 300)]
    [InlineData(21, 300)]
    [InlineData(12, 100)]
    [InlineData(12, 650)]
    [InlineData(12, 325)]
    public void Validate_RefusesOutOfRange(int rounds, int points) =>
        Assert.NotNull(new MatchRules(rounds, points, DraftStyle.Copies).Validate());

    [Theory]
    [InlineData(6, 150)]
    [InlineData(20, 600)]
    public void Validate_AcceptsTheEnds(int rounds, int points) =>
        Assert.Null(new MatchRules(rounds, points, DraftStyle.OnePerMatch).Validate());

    [Fact]
    public void NoRulesGiven_UsesDefault() => Assert.Equal(MatchRules.Default, TwoPlayer().Rules);

    [Fact]
    public void RoundLimit_EndsGameAfterSetRounds()
    {
        var shortGame = GameSetup.Create(Flat(14, 10), Cards, Armies, Slots("ironbound", "unfettered"), 1, new MatchRules(6, 300, DraftStyle.Copies));
        Assert.Equal(Phase.GameOver, PlayRounds(shortGame, 6).Phase);
        var normal = GameSetup.Create(Flat(14, 10), Cards, Armies, Slots("ironbound", "unfettered"), 1);
        Assert.NotEqual(Phase.GameOver, PlayRounds(normal, 6).Phase);
    }

    [Fact]
    public void BadRules_Throw() =>
        Assert.Throws<ArgumentException>(() =>
            GameSetup.Create(Flat(14, 10), Cards, Armies, Slots("ironbound", "unfettered"), 1, new MatchRules(3, 300, DraftStyle.Copies)));

    // Places orders and ends every turn, round after round, until the given round is over or the game ends.
    private static GameState PlayRounds(GameState s, int rounds)
    {
        while (s.Phase != Phase.GameOver && s.Round <= rounds)
        {
            AllOrders(ref s, Three(Halveth), Three(Kesh));
            while (s.Phase == Phase.Turns) Do(ref s, new EndActivation(s.ActivePlayer));
        }
        return s;
    }
}

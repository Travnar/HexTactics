namespace Tactics.Ai.Tests;
using static TestGames;

public class DrafterTests
{
    private const int Zone = 12;

    /// <summary>Best valid cost by brute force over every subset, independent of the drafter.</summary>
    private static int BestCost(IReadOnlyDictionary<string, UnitCard> cards, int budget, int zone)
    {
        var ids = cards.Keys.OrderBy(k => k, StringComparer.Ordinal).ToList();
        int best = 0;
        for (int mask = 1; mask < 1 << ids.Count; mask++)
        {
            var pick = ids.Where((_, i) => (mask & (1 << i)) != 0).ToList();
            if (Draft.Validate(cards, pick, budget, zone) is null) best = Math.Max(best, Draft.Cost(cards, pick));
        }
        return best;
    }

    [Fact]
    public void Drafter_ResultIsValid()
    {
        var cards = Cards;
        for (ulong seed = 1; seed <= 50; seed++)
        {
            var army = ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, Zone, seed);
            Assert.Null(Draft.Validate(cards, army, Constants.ArmyPointBudget, Zone));
            Assert.Equal(army.OrderBy(id => id, StringComparer.Ordinal), army);
        }
    }

    [Fact]
    public void Drafter_SameSeed_SameArmy()
    {
        var cards = Cards;
        for (ulong seed = 1; seed <= 10; seed++)
            Assert.Equal(ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, Zone, seed),
                ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, Zone, seed));
    }

    [Fact]
    public void Drafter_Varies_AcrossSeeds()
    {
        var cards = Cards;
        var distinct = Enumerable.Range(1, 50)
            .Select(s => string.Join(",", ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, Zone, (ulong)s)))
            .Distinct().Count();
        Assert.True(distinct >= 2, $"only {distinct} distinct armies");
    }

    [Fact]
    public void Drafter_BudgetTooSmall_ReturnsEmpty()
    {
        var cards = Cards;
        int cheapest = cards.Values.Min(c => c.Points);
        Assert.Empty(ArmyDrafter.Choose(cards, cheapest - 1, Zone, 1));
        Assert.Empty(ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, 0, 1));
    }

    [Fact]
    public void Drafter_SpendsMostOfBudget()
    {
        var cards = Cards;
        int best = BestCost(cards, Constants.ArmyPointBudget, Zone);
        for (ulong seed = 1; seed <= 50; seed++)
        {
            int cost = Draft.Cost(cards, ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, Zone, seed));
            Assert.True(cost * 100 >= best * 85, $"seed {seed}: cost {cost}, best {best}");
        }
    }

    [Fact]
    public void Drafter_HandlesManyCards()
    {
        var baseCard = Cards.Values.First(c => c.Unique);
        var many = Enumerable.Range(0, 40).ToDictionary(i => $"c{i:00}", i => baseCard with { Id = $"c{i:00}", Points = 40 + i });
        var army = ArmyDrafter.Choose(many, Constants.ArmyPointBudget, Zone, 1);
        Assert.Null(Draft.Validate(many, army, Constants.ArmyPointBudget, Zone));
        Assert.True(Draft.Cost(many, army) >= Constants.ArmyPointBudget * 85 / 100);
    }

    [Fact]
    public void Drafter_TakesCommonCardsAgain_ButUniqueOnce()
    {
        var cards = Cards;
        bool repeated = false;
        for (ulong seed = 1; seed <= 80; seed++)
        {
            var army = ArmyDrafter.Choose(cards, Constants.ArmyPointBudget, Zone, seed);
            foreach (var g in army.GroupBy(id => id).Where(g => g.Count() > 1))
            {
                Assert.False(cards[g.Key].Unique);
                repeated = true;
            }
        }
        Assert.True(repeated, "never took a common card twice");
    }

    [Fact]
    public void OnePerArmy_NeverRepeats()
    {
        var cards = Cards;
        for (ulong seed = 1; seed <= 50; seed++)
        {
            var army = ArmyDrafter.Choose(cards, 600, Zone, seed, DraftStyle.OnePerArmy);
            Assert.Equal(army.Count, army.Distinct().Count());
            Assert.Null(Draft.Validate(cards, army, 600, Zone, DraftStyle.OnePerArmy));
        }
    }

    [Theory]
    [InlineData(150)]
    [InlineData(300)]
    [InlineData(600)]
    public void Choose_RespectsAnyBudget(int budget)
    {
        var army = ArmyDrafter.Choose(Cards, budget, Zone, 7);
        Assert.NotEmpty(army);
        Assert.True(Draft.Cost(Cards, army) <= budget);
    }
}

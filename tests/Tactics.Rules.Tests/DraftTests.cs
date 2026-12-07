namespace Tactics.Rules.Tests;

public class DraftTests
{
    private static string CardJson(string id, string kind, int figures, int points) =>
        $$"""
        { "id": "{{id}}", "name": "{{id}}", "faction": "Test", "kind": "{{kind}}", "figureCount": {{figures}},
          "life": 1, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
          "abilityId": "none", "abilityText": "", "points": {{points}} }
        """;

    // hero_a 100 (1 fig), hero_b 50 (1 fig), squad_a 120 (3 figs), squad_b 30 (3 figs)
    private static readonly IReadOnlyDictionary<string, UnitCard> Cards = CardLoader.FromJson(
        "[" + string.Join(",",
            CardJson("hero_a", "Hero", 1, 100),
            CardJson("hero_b", "Hero", 1, 50),
            CardJson("squad_a", "Squad", 3, 120),
            CardJson("squad_b", "Squad", 3, 30)) + "]");

    [Fact]
    public void Cost_SumsPoints()
    {
        Assert.Equal(270, Draft.Cost(Cards, ["hero_a", "hero_b", "squad_a"]));
        Assert.Equal(0, Draft.Cost(Cards, []));
        Assert.Equal(7, Draft.Figures(Cards, ["hero_a", "squad_a", "squad_b"]));
    }

    [Fact]
    public void Validate_Empty_Rejected() =>
        Assert.Equal("Pick at least one unit.", Draft.Validate(Cards, [], 300, 12));

    [Fact]
    public void Validate_UnknownCard_Rejected()
    {
        var reason = Draft.Validate(Cards, ["hero_a", "nope"], 300, 12);
        Assert.NotNull(reason);
        Assert.Contains("nope", reason);
    }

    [Fact]
    public void Validate_Duplicate_Rejected()
    {
        var reason = Draft.Validate(Cards, ["hero_a", "hero_a"], 300, 12);
        Assert.NotNull(reason);
        Assert.Contains("hero_a", reason);
    }

    [Fact]
    public void Validate_ExactBudget_OkOnePointOver_Rejected()
    {
        string[] army = ["hero_a", "hero_b", "squad_a"]; // 270
        Assert.Null(Draft.Validate(Cards, army, 270, 12));
        Assert.Equal("Army costs 270, budget is 269.", Draft.Validate(Cards, army, 269, 12));
    }

    [Fact]
    public void Validate_TooManyFigures_Rejected()
    {
        Assert.Equal("Army has 6 figures; the start zone holds 4.",
            Draft.Validate(Cards, ["squad_a", "squad_b"], 1000, 4));
        Assert.Null(Draft.Validate(Cards, ["hero_a", "squad_a"], 1000, 4));
    }

    [Fact]
    public void Loader_RejectsZeroPoints() =>
        Assert.Throws<FormatException>(() => CardLoader.FromJson("[" + CardJson("bad", "Hero", 1, 0) + "]"));

    [Theory]
    [InlineData("ironbound")]
    [InlineData("unfettered")]
    public void RealCards_PresetsAreValid(string armyId) =>
        Assert.Null(Draft.Validate(TestGames.Cards, TestGames.Armies[armyId].CardIds, Constants.ArmyPointBudget, 12));

    [Fact]
    public void OnePerArmy_RefusesRepeatedSquad() =>
        Assert.Contains("only once", Draft.Validate(Cards, ["squad_b", "squad_b"], 300, 12, DraftStyle.OnePerArmy));

    [Fact]
    public void OnePerArmy_AllowsDistinctCards() =>
        Assert.Null(Draft.Validate(Cards, ["hero_a", "squad_b"], 300, 12, DraftStyle.OnePerArmy));

    [Fact]
    public void Copies_StillAllowsRepeatedSquad() =>
        Assert.Null(Draft.Validate(Cards, ["squad_b", "squad_b"], 300, 12, DraftStyle.Copies));

    [Fact]
    public void OnePerMatch_RefusesRepeat() =>
        Assert.Contains("only once", Draft.Validate(Cards, ["squad_b", "squad_b"], 300, 12, DraftStyle.OnePerMatch));
}

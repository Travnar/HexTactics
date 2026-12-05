namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class UniqueAndTypesTests
{
    private const int Budget = 1000, Zone = 30;

    [Fact]
    public void HeroesAreUnique_SquadsCommon_ByDefault()
    {
        foreach (var card in Cards.Values)
            Assert.Equal(card.Kind == UnitKind.Hero, card.Unique);
    }

    [Fact]
    public void EveryRealCard_HasAKinAndACalling()
    {
        foreach (var card in Cards.Values)
            Assert.False(string.IsNullOrEmpty(card.Kin) || string.IsNullOrEmpty(card.Calling), card.Id);
        Assert.Equal(("Human", "Warden"), (Cards["warden_halveth"].Kin, Cards["warden_halveth"].Calling));
    }

    [Fact]
    public void ACommonCard_CanBeDraftedAgain_AUniqueOneCannot()
    {
        var cards = Cards;
        Assert.Null(Draft.Validate(cards, new[] { "gaol_sentinels", "gaol_sentinels", "gaol_sentinels" }, Budget, Zone));
        var error = Draft.Validate(cards, new[] { "warden_halveth", "warden_halveth" }, Budget, Zone);
        Assert.Contains("unique", error);
    }

    [Fact]
    public void TheUniqueSetting_OverridesTheDefault()
    {
        const string json = """
            [{ "id": "lone_squad", "name": "Lone Squad", "faction": "Ironbound", "kind": "Squad", "figureCount": 2, "unique": true,
               "kin": "Human", "calling": "Warden", "life": 1, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1, "points": 40 }]
            """;
        var card = CardLoader.FromJson(json)["lone_squad"];
        Assert.True(card.Unique);
        Assert.NotNull(Draft.Validate(new Dictionary<string, UnitCard> { ["lone_squad"] = card }, new[] { "lone_squad", "lone_squad" }, Budget, Zone));
    }

    [Fact]
    public void RepeatedCards_BecomeSeparateUnits_WithTheirOwnIds()
    {
        var armies = new Dictionary<string, Army>
        {
            ["a"] = new("a", "A", new[] { "gaol_sentinels", "gaol_sentinels", "warden_halveth" }),
            ["b"] = new("b", "B", new[] { "kesh_brokenchain" }),
        };
        var s = GameSetup.Create(Flat(14, 10), Cards, armies, Slots("a", "b"), 1);
        Assert.True(s.Units.ContainsKey("0:gaol_sentinels"));
        Assert.True(s.Units.ContainsKey("0:gaol_sentinels#2"));
        Assert.Equal("0:gaol_sentinels#2", GameSetup.UnitId(P(0), "gaol_sentinels", 2));
        Assert.Equal(7, s.LivingFigures(P(0)).Count());
        Assert.Empty(s.Units["0:gaol_sentinels"].FigureIds.Intersect(s.Units["0:gaol_sentinels#2"].FigureIds));

        // each copy takes its own order markers
        Do(ref s, new AssignOrders(P(0), new[] { "0:gaol_sentinels", "0:gaol_sentinels#2", "0:warden_halveth" }));
    }

    [Fact]
    public void ATypedBell_RingsOnlyForItsKin()
    {
        // Orra gets Ilke's Ember Hymn (Ashborn only). Her teammates: Halveth (Human) and a Sentinel (Human); Kesh is the foe.
        var s = TwoPlayer(1, Flat(14, 10));
        var hymn = Cards["ilke_ashmother"].Get(Abilities.GaolBell)!;
        s = s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"] with { Abilities = [hymn] }) };
        s = s.Place(2, 3, 5).Place(1, 4, 5).Place(6, 5, 5);
        Assert.Null(Abilities.BellFor(s, s.Figures[1]));

        // Make Halveth Ashborn: now the hymn reaches him.
        s = s with { Cards = s.Cards.SetItem("warden_halveth", s.Cards["warden_halveth"] with { Kin = "Ashborn" }) };
        Assert.Equal(2, Abilities.BellFor(s, s.Figures[1])!.Id);
        Assert.Contains(Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]), m => m.AbilityName == "Ember Hymn");
    }
}

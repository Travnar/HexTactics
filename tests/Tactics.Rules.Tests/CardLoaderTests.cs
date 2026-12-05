namespace Tactics.Rules.Tests;
using static TestGames;

public class CardLoaderTests
{
    private static string Card(string abilities) => $$"""
        [{ "id": "test_card", "name": "Test", "faction": "Ironbound", "kind": "Hero", "figureCount": 1,
           "life": 4, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
           "abilities": {{abilities}}, "points": 50 }]
        """;

    [Fact]
    public void ACard_CanHaveSeveralAbilities_InOrder()
    {
        var card = CardLoader.FromJson(Card("""
            [{ "id": "flying", "name": "Wings", "text": "Flies." },
             { "id": "mend", "name": "Mend", "text": "Heals." }]
            """))["test_card"];
        Assert.Equal(new[] { "flying", "mend" }, card.Abilities.Select(a => a.Id));
        Assert.Equal("Wings", card.Get(Abilities.Flying)!.Name);
        Assert.True(card.Has(Abilities.Mend) && Abilities.Flies(card));
        Assert.False(card.Has(Abilities.Spite));
    }

    [Fact]
    public void ACard_CanHaveNoAbilities()
    {
        Assert.Empty(CardLoader.FromJson(Card("[]"))["test_card"].Abilities);
        Assert.Empty(CardLoader.FromJson(Card("null"))["test_card"].Abilities);
    }

    [Fact]
    public void AnAbilityWithNoName_IsNamedAfterItsId()
    {
        Assert.Equal("leap", CardLoader.FromJson(Card("""[{ "id": "leap" }]"""))["test_card"].Abilities[0].Name);
    }

    [Fact]
    public void UnknownAbility_FailsNamingTheCardAndAbility()
    {
        var e = Assert.Throws<FormatException>(() => CardLoader.FromJson(Card("""[{ "id": "teleport" }]""")));
        Assert.Contains("test_card", e.Message);
        Assert.Contains("teleport", e.Message);
    }

    [Fact]
    public void ASettingTheAbilityDoesNotTake_Fails()
    {
        var e = Assert.Throws<FormatException>(() => CardLoader.FromJson(Card("""[{ "id": "mend", "settings": { "range": 2 } }]""")));
        Assert.Contains("range", e.Message);
        Assert.Contains("mend", e.Message);
    }

    [Fact]
    public void Settings_ReadAsNumbersAndWords()
    {
        var settings = AbilitySettings.Of(("dice", 3), ("shape", "line"));
        Assert.Equal(3, settings.Int("dice", 0));
        Assert.Equal(7, settings.Int("length", 7));
        Assert.Equal("line", settings.Text("shape", ""));
    }

    [Fact]
    public void EveryRealCardAbility_IsKnown()
    {
        foreach (var card in Cards.Values)
            foreach (var a in card.Abilities)
                Assert.Contains(a.Id, AbilityRegistry.Ids);
    }

    [Fact]
    public void SibylVash_IsWatchful()
    {
        var vash = TestGames.Cards["sibyl_vash"];
        Assert.True(vash.Has(Abilities.Watchful));
        Assert.Equal("Eyes in the Rust", vash.Get(Abilities.Watchful)!.Name);
        Assert.True(Abilities.SeesAllRound(vash));
        Assert.False(Abilities.SeesAllRound(TestGames.Cards["kesh_brokenchain"]));
    }
}

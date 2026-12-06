namespace Tactics.Rules.Tests;

public class CardSearchTests
{
    private static readonly IReadOnlyDictionary<string, UnitCard> Cards = TestGames.Cards;

    private static List<string> Ids(CardQuery q) => CardSearch.Find(Cards, q).Select(c => c.Id).ToList();

    [Fact]
    public void EmptyQuery_ReturnsEveryCard_ByCost()
    {
        var found = CardSearch.Find(Cards, new CardQuery());
        Assert.Equal(Cards.Count, found.Count);
        for (int i = 1; i < found.Count; i++) Assert.True(found[i - 1].Points <= found[i].Points);
        Assert.Equal(Cards.Values.Min(c => c.Points), found[0].Points);
    }

    [Fact]
    public void Text_MatchesNameIgnoringCaseAndSpaces() =>
        Assert.Equal(["kesh_brokenchain"], Ids(new CardQuery { Text = "  KESH " }));

    [Fact]
    public void Text_MatchesAbilityText() =>
        Assert.Contains("vell_thornwise", Ids(new CardQuery { Text = "disengage" }));

    [Fact]
    public void Text_MatchesKinAndCalling()
    {
        var ashborn = CardSearch.Find(Cards, new CardQuery { Text = "ashborn" });
        Assert.All(ashborn, c => Assert.Equal("Ashborn", c.Kin));
        Assert.Contains(ashborn, c => c.Id == "kesh_brokenchain");
        Assert.Contains("chainspeaker_orra", Ids(new CardQuery { Text = "mystic" }));
    }

    [Fact]
    public void Factions_AreAlternatives()
    {
        Assert.Equal(Cards.Count, Ids(new CardQuery { Factions = new HashSet<string> { "Ironbound", "Unfettered" } }).Count);
        Assert.All(CardSearch.Find(Cards, new CardQuery { Factions = new HashSet<string> { "Ironbound" } }), c => Assert.Equal("Ironbound", c.Faction));
    }

    [Fact]
    public void Groups_AllMustHold()
    {
        var found = CardSearch.Find(Cards, new CardQuery { Factions = new HashSet<string> { "Unfettered" }, Kinds = new HashSet<UnitKind> { UnitKind.Squad } });
        Assert.All(found, c => { Assert.Equal("Unfettered", c.Faction); Assert.Equal(UnitKind.Squad, c.Kind); });
        Assert.Contains(found, c => c.Id == "ashmark_skirmishers");
    }

    [Fact]
    public void Ranged_IsRangeAboveOne()
    {
        var found = CardSearch.Find(Cards, new CardQuery { Ranged = true });
        Assert.All(found, c => Assert.True(c.Range > 1));
        Assert.Contains(found, c => c.Id == "chainspeaker_orra");
    }

    [Fact]
    public void Special_HasSpecialAttack()
    {
        var ids = Ids(new CardQuery { Special = true });
        Assert.Contains("ruinmaw", ids);
        Assert.Contains("master_grell", ids);
        Assert.DoesNotContain("warden_halveth", ids);
    }

    [Fact]
    public void Flying_IncludesWingsAndFlying()
    {
        var ids = Ids(new CardQuery { Flying = true });
        Assert.Contains("ruinmaw", ids);
        Assert.Contains("gallows_kite", ids);
    }

    [Fact]
    public void MaxCost_IsInclusive()
    {
        var ids = Ids(new CardQuery { MaxCost = 70 });
        Assert.Contains("chainspeaker_orra", ids);
        Assert.DoesNotContain("warden_halveth", ids);
    }

    [Fact]
    public void NothingMatches_ReturnsEmpty() => Assert.Empty(Ids(new CardQuery { Text = "zzzz" }));

    [Fact]
    public void Sorts_BreakTiesByName()
    {
        var byName = CardSearch.Find(Cards, new CardQuery { Sort = CardSort.Name }).Select(c => c.Name).ToList();
        Assert.Equal(byName.OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList(), byName);

        var seventy = CardSearch.Find(Cards, new CardQuery()).Where(c => c.Points == 70).Select(c => c.Name).ToList();
        Assert.True(seventy.Count > 1);
        Assert.Equal(seventy.OrderBy(n => n, StringComparer.OrdinalIgnoreCase).ToList(), seventy);

        var byLife = Ids(new CardQuery { Sort = CardSort.Life });
        Assert.True(byLife.IndexOf("ruinmaw") < byLife.IndexOf("chainspeaker_orra"));
    }
}

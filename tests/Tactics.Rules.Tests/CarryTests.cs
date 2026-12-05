using System.Collections.Immutable;
namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>
/// Carry: a carrier that moves takes up to "maxFigures" adjacent friendly figures of the listed cards with it and sets each
/// down beside its destination. Carried figures take no disengage strikes and keep their own move.
/// </summary>
public class CarryTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static CardAbility Haul(int max = 2, string cards = "ashmark_skirmishers") =>
        new(Abilities.Carry, "Haul", "", new AbilitySettings(new Dictionary<string, string>
        {
            ["maxFigures"] = max.ToString(), ["cards"] = cards,
        }.ToImmutableDictionary()));

    /// <summary>
    /// Kesh carries and is acting at (5,4), Skirmishers 8 at (4,4) and 9 at (6,4) beside him, 10 at (5,7) not beside him,
    /// Vell at (5,3) beside him. The Ironbound stand far off.
    /// </summary>
    internal static GameState Ready(Func<int, int, int>? heights = null, ulong seed = 1, CardAbility? haul = null)
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["kesh_brokenchain"] = cards["kesh_brokenchain"].AddAbility(haul ?? Haul());
        var s = GameSetup.Create(Flat(14, 10, heightAt: heights), cards, Armies, Slots("ironbound", "unfettered"), seed);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(1));
        return s.Place(1, 1, 8).Place(2, 2, 8).Place(3, 11, 1).Place(4, 12, 1).Place(5, 13, 1)
            .Place(6, 5, 4).Place(7, 5, 3).Place(8, 4, 4).Place(9, 6, 4).Place(10, 5, 7);
    }

    private static MoveFigure Move(Hex to, params (int Id, Hex At)[] carried) =>
        new(P(1), 6, to, Carried: carried.Select(c => new CarriedFigure(c.Id, c.At)).ToList());

    [Fact]
    public void Registry_AndLoader_KnowCarry()
    {
        AbilityRegistry.Check("x", Haul());
        Assert.Throws<FormatException>(() => AbilityRegistry.Check("x", new CardAbility(Abilities.Carry, "Haul", "", AbilitySettings.Empty)));
        var json = """
            [{ "id": "a", "name": "A", "faction": "F", "kind": "Hero", "figureCount": 1, "life": 1, "move": 1, "range": 1,
               "attack": 1, "defense": 1, "climb": 1, "points": 1,
               "abilities": [{ "id": "carry", "settings": { "maxFigures": 2, "cards": ["%"] } }] }]
            """;
        var cards = CardLoader.FromJson(json.Replace("%", "a"));
        Assert.Equal(new[] { "a" }, Carrying.Cards(cards["a"].Get(Abilities.Carry)!));
        var missing = Assert.Throws<FormatException>(() => CardLoader.FromJson(json.Replace("%", "nobody")));
        Assert.Contains("nobody", missing.Message);
    }

    [Fact]
    public void Eligible_IsOwnListedFiguresBesideTheCarrier()
    {
        var s = Ready();
        Assert.Equal(new[] { 8, 9 }, Carrying.Eligible(s, s.Figures[6]).Select(f => f.Id));
    }

    [Fact]
    public void Carry_SetsEachFigureDownBesideTheDestination_AndKeepsTheirOwnMove()
    {
        var s = Ready();
        var events = Do(ref s, Move(H(8, 4), (8, H(7, 3)), (9, H(9, 4))));
        Assert.Equal(H(8, 4), s.Figures[6].Hex);
        Assert.Equal(H(7, 3), s.Figures[8].Hex);
        Assert.Equal(H(9, 4), s.Figures[9].Hex);
        Assert.Equal(new[] { (8, H(4, 4), H(7, 3)), (9, H(6, 4), H(9, 4)) },
            events.OfType<FigureCarried>().Select(c => (c.FigureId, c.From, c.To)));
        Assert.All(events.OfType<FigureCarried>(), c => Assert.Equal(6, c.CarrierId));
        Assert.DoesNotContain(8, s.Current!.Moved);
        Assert.DoesNotContain(9, s.Current!.Moved);
    }

    [Fact]
    public void Carry_OfNobody_IsAPlainMove()
    {
        var s = Ready();
        var events = Do(ref s, Move(H(8, 4)));
        Assert.Empty(events.OfType<FigureCarried>());
        Assert.Equal(H(4, 4), s.Figures[8].Hex);
    }

    [Fact]
    public void CarriedFigures_TakeNoDisengageStrikes()
    {
        var s = Ready().Place(1, 3, 4); // Halveth beside Skirmisher 8, not beside Kesh
        var events = Do(ref s, Move(H(8, 4), (8, H(7, 3))));
        Assert.Empty(events.OfType<DisengageStruck>());
        Assert.Equal(H(7, 3), s.Figures[8].Hex);
    }

    [Fact]
    public void BadCarries_AreRejected()
    {
        var s = Ready();
        Reject(s, Move(H(8, 4), (7, H(7, 3))));                                 // Vell is not a listed card
        Reject(s, Move(H(8, 4), (10, H(7, 3))));                                // not beside the carrier
        Reject(s, Move(H(8, 4), (8, H(7, 3)), (9, H(7, 3))));                   // two on one hex
        Reject(s, Move(H(8, 4), (8, H(7, 3)), (8, H(9, 4))));                   // the same figure twice
        Reject(s, Move(H(8, 4), (8, H(10, 4))));                                // not beside the destination
        Reject(s, Move(H(8, 4), (8, H(8, 4))));                                 // the destination itself
        Reject(s.Place(2, 7, 3), Move(H(8, 4), (8, H(7, 3))));                  // someone stands there
        Reject(s, new MoveFigure(P(1), 8, H(4, 5)));                            // a skirmisher isn't active (sanity)
    }

    [Fact]
    public void AtMostMaxFigures()
    {
        var s = Ready(haul: Haul(max: 1));
        Reject(s, Move(H(8, 4), (8, H(7, 3)), (9, H(9, 4))));
        Do(ref s, Move(H(8, 4), (8, H(7, 3))));
    }

    [Fact]
    public void SetDown_MustBeWithinTheCarriedFiguresClimb()
    {
        // (7,3) stands 3 levels up; a Skirmisher climbs 1.
        var s = Ready(heights: (c, r) => (c, r) == (7, 3) ? 3 : 0);
        Reject(s, Move(H(8, 4), (8, H(7, 3))));
        Assert.DoesNotContain(H(7, 3), Carrying.SetDownHexes(s, s.Figures[6], H(8, 4), s.Figures[8], [8], []));
    }

    [Fact]
    public void SetDown_NeverOnWaterOrLava()
    {
        var s = Ready();
        s = s with { Board = s.Board.With(s.Board.Tiles[H(7, 3)] with { Terrain = Terrain.Water })
                                    .With(s.Board.Tiles[H(9, 4)] with { Terrain = Terrain.Lava }) };
        Reject(s, Move(H(8, 4), (8, H(7, 3))));
        Reject(s, Move(H(8, 4), (8, H(9, 4))));
    }

    [Fact]
    public void SetDown_OntoACarriedFiguresOwnHex_IsFine()
    {
        // Kesh steps to (5,5); Skirmisher 9 at (6,4) is beside it there, so it may be set down where it already stands.
        var s = Ready();
        Do(ref s, Move(H(5, 5), (9, H(6, 4)), (8, H(5, 4))));
        Assert.Equal(H(6, 4), s.Figures[9].Hex);
        Assert.Equal(H(5, 4), s.Figures[8].Hex); // Kesh's old hex
    }

    [Fact]
    public void SetDown_OntoAShrine_ClaimsIt()
    {
        var s = Ready();
        s = s with { Board = s.Board.With(s.Board.Tiles[H(7, 3)] with { Shrine = Shrine.Iron }) };
        var events = Do(ref s, Move(H(8, 4), (8, H(7, 3))));
        Assert.Contains(events.OfType<ShrineClaimed>(), c => c.FigureId == 8);
    }

    [Fact]
    public void ACarrierStruckDown_LeavesItsLoadWhereItStood()
    {
        // Halveth stands beside Kesh, who has one life left; on some seeds the disengage strike destroys him.
        int checkedDeaths = 0;
        for (ulong seed = 1; seed <= 40; seed++)
        {
            var s = Ready(seed: seed).Place(1, 4, 5);
            s = s with { Figures = s.Figures.SetItem(6, s.Figures[6] with { Wounds = Cards["kesh_brokenchain"].Life - 1 }) };
            var events = Do(ref s, Move(H(8, 4), (8, H(7, 3))));
            if (s.Figures.ContainsKey(6)) continue;
            checkedDeaths++;
            Assert.Equal(H(4, 4), s.Figures[8].Hex);
            Assert.Empty(events.OfType<FigureCarried>());
        }
        Assert.True(checkedDeaths > 0);
    }

    [Fact]
    public void ACarrierWithoutTheAbility_CarriesNobody()
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        var s = GameSetup.Create(Flat(14, 10), cards, Armies, Slots("ironbound", "unfettered"), 1);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(1));
        s = s.Place(6, 5, 4).Place(7, 5, 3).Place(8, 4, 4).Place(9, 6, 4).Place(1, 1, 8).Place(2, 2, 8);
        Reject(s, Move(H(8, 4), (8, H(7, 3))));
    }
}

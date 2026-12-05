using System.Collections.Immutable;
namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>
/// Board-changing powers, used like a special attack (in place of every attack this activation): Exchange swaps places
/// with a friend, Blink steps to an empty hex, Raise brings back a fallen figure of a friendly common squad.
/// </summary>
public class PowerTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static CardAbility Power(string id, string name, params (string, string)[] settings) =>
        new(id, name, "", new AbilitySettings(settings.ToDictionary(x => x.Item1, x => x.Item2).ToImmutableDictionary()));

    /// <summary>Halveth has the power and is acting at (5,4); Sentinels at (5,6),(6,6),(7,6); Kesh far off at (12,8).</summary>
    internal static GameState Ready(CardAbility power)
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["warden_halveth"] = cards["warden_halveth"].AddAbility(power);
        var s = GameSetup.Create(Flat(14, 10), cards, Armies, Slots("ironbound", "unfettered"), 1);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s.Place(1, 5, 4).Place(2, 1, 1).Place(3, 5, 6).Place(4, 6, 6).Place(5, 7, 6)
            .Place(6, 12, 8).Place(7, 13, 9).Place(8, 11, 9).Place(9, 10, 9).Place(10, 9, 9);
    }

    internal static CardAbility Exchange => Power(Abilities.Exchange, "Chain Exchange", ("range", "4"));
    internal static CardAbility Blink => Power(Abilities.Blink, "Slip the Chain", ("range", "3"));
    internal static CardAbility Raise => Power(Abilities.Raise, "Rekindle");

    [Fact]
    public void Registry_KnowsThePowers()
    {
        AbilityRegistry.Check("x", Exchange);
        AbilityRegistry.Check("x", Blink);
        AbilityRegistry.Check("x", Raise);
        Assert.Throws<FormatException>(() => AbilityRegistry.Check("x", Power(Abilities.Exchange, "No range")));
        Assert.True(SpecialAttacks.IsSpecial(Exchange) && SpecialAttacks.IsSpecial(Blink) && SpecialAttacks.IsSpecial(Raise));
    }

    // ---------- Exchange ----------

    [Fact]
    public void Exchange_TargetsFriendsInRange_NotEnemiesOrItself()
    {
        var s = Ready(Exchange);
        var targets = SpecialAttacks.Targets(s, s.Figures[1], Exchange);
        Assert.Equal(new[] { H(5, 6), H(6, 6), H(7, 6) }.OrderBy(h => h.Q).ThenBy(h => h.R), targets);
        Assert.DoesNotContain(H(1, 1), targets); // Orra is too far
    }

    [Fact]
    public void Exchange_SwapsThePair_AndUsesUpTheAttack()
    {
        var s = Ready(Exchange);
        var events = Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Exchange, H(6, 6)));
        Assert.Equal(H(6, 6), s.Figures[1].Hex);
        Assert.Equal(H(5, 4), s.Figures[4].Hex);
        var swap = Assert.Single(events.OfType<FiguresSwapped>());
        Assert.Equal((1, 4), (swap.FigureId, swap.OtherId));
        Assert.Contains(1, s.Current!.Attacked);
        Assert.DoesNotContain(LegalCommands.ForTurn(s), c => c is AttackFigure a && a.AttackerId == 1);
    }

    [Fact]
    public void Exchange_OntoAShrine_ClaimsIt()
    {
        var s = Ready(Exchange);
        s = s with { Board = s.Board.With(s.Board.Tiles[H(5, 6)] with { Shrine = Shrine.Ember }) };
        var events = Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Exchange, H(5, 6)));
        Assert.Contains(events.OfType<ShrineClaimed>(), c => c.FigureId == 1);
    }

    // ---------- Blink ----------

    [Fact]
    public void Blink_TargetsEmptyHexesInRange_WithoutAFigureOrPiece()
    {
        var s = Ready(Blink);
        s = s with { Board = s.Board.With(s.Board.Tiles[H(3, 4)] with { Feature = Feature.Tree }) };
        var targets = SpecialAttacks.Targets(s, s.Figures[1], Blink);
        Assert.Contains(H(8, 4), targets);
        Assert.DoesNotContain(H(9, 4), targets); // 4 away
        Assert.DoesNotContain(H(5, 6), targets); // a Sentinel stands there
        Assert.DoesNotContain(H(3, 4), targets); // a tree
        Assert.DoesNotContain(H(5, 4), targets); // where it stands
    }

    [Fact]
    public void Blink_StepsThere_WithNoDisengageStrike()
    {
        var s = Ready(Blink).Place(6, 6, 4); // Kesh beside Halveth
        var events = Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Blink, H(5, 1)));
        Assert.Equal(H(5, 1), s.Figures[1].Hex);
        Assert.Empty(events.OfType<DisengageStruck>());
        Assert.Single(events.OfType<FigureBlinked>());
    }

    [Fact]
    public void Blink_OntoLava_Burns()
    {
        var s = Ready(Blink);
        s = s with { Board = s.Board.With(s.Board.Tiles[H(7, 4)] with { Terrain = Terrain.Lava }) };
        Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Blink, H(7, 4)));
        Assert.Equal(Constants.LavaWounds, s.Figures[1].Wounds);
    }

    [Fact]
    public void Blink_OntoACoffer_OpensIt()
    {
        var s = Ready(Blink);
        s = s with
        {
            Board = s.Board.With(s.Board.Tiles[H(7, 4)] with { Coffer = true }),
            Coffers = s.Coffers.SetItem(H(7, 4), CofferFace.Wind),
        };
        var events = Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Blink, H(7, 4)));
        Assert.Single(events.OfType<CofferOpened>());
        Assert.Equal(Shrine.Wind, s.Board.Tiles[H(7, 4)].Shrine);
    }

    // ---------- Raise ----------

    [Fact]
    public void Raise_HasNoTarget_WhileNoFriendlySquadHasFallen()
    {
        var s = Ready(Raise);
        Assert.Empty(SpecialAttacks.Targets(s, s.Figures[1], Raise));
        Assert.Null(SpecialAttacks.RaiseFrom(s, s.Figures[1]));
    }

    [Fact]
    public void Raise_BringsBackAFallenSquadFigure_AtFullLife_BesideTheRaiser()
    {
        var s = Ready(Raise);
        s = s with { Figures = s.Figures.Remove(4) }; // a Sentinel has fallen
        var targets = SpecialAttacks.Targets(s, s.Figures[1], Raise);
        Assert.All(targets, h => Assert.Equal(1, h.DistanceTo(H(5, 4))));
        Assert.Equal(U(0, "gaol_sentinels"), SpecialAttacks.RaiseFrom(s, s.Figures[1]));
        var events = Do(ref s, new UseSpecialAttack(P(0), 1, Abilities.Raise, H(6, 4)));
        var raised = Assert.Single(events.OfType<FigureRaised>());
        Assert.Equal((4, U(0, "gaol_sentinels"), H(6, 4)), (raised.FigureId, raised.UnitId, raised.At));
        Assert.Equal(new Figure(4, U(0, "gaol_sentinels"), H(6, 4), 0), s.Figures[4]);
    }

    [Fact]
    public void Raise_NeverRaisesAHero_OrAnEnemy()
    {
        var s = Ready(Raise);
        s = s with { Figures = s.Figures.Remove(2).Remove(8) }; // Orra (a hero) and an enemy Skirmisher fall
        Assert.Null(SpecialAttacks.RaiseFrom(s, s.Figures[1]));
    }

    [Fact]
    public void Raise_TakesFromTheSquadWithTheMostFallen()
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["warden_halveth"] = cards["warden_halveth"].AddAbility(Raise);
        var armies = new Dictionary<string, Army>(Armies)
        {
            ["two"] = new("two", "Two squads", new[] { "warden_halveth", "gaol_sentinels", "linkward_guard" }),
        };
        var s = GameSetup.Create(Flat(14, 10), cards, armies, Slots("two", "unfettered"), 1);
        var guards = s.Units[U(0, "linkward_guard")].FigureIds;
        var sentinels = s.Units[U(0, "gaol_sentinels")].FigureIds;
        s = s with { Figures = s.Figures.Remove(guards[0]).Remove(guards[2]).Remove(sentinels[1]) };
        Assert.Equal(U(0, "linkward_guard"), SpecialAttacks.RaiseFrom(s, s.Figures[1]));
    }

    [Fact]
    public void Powers_AreRejectedAtAnUnlitTarget()
    {
        var s = Ready(Blink);
        Reject(s, new UseSpecialAttack(P(0), 1, Abilities.Blink, H(12, 8)));
        Reject(s, new UseSpecialAttack(P(0), 1, Abilities.Blink, H(5, 6)));
    }
}

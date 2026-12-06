namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class SpecialAttackTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers. Orra (2) is active and is given the special.
    private static GameState Ready(CardAbility special, ulong seed = 1, Board? board = null)
    {
        var s = TwoPlayer(seed, board ?? Flat(14, 10));
        AllOrders(ref s, Three("chainspeaker_orra"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        return s with { Cards = s.Cards.SetItem("chainspeaker_orra", s.Cards["chainspeaker_orra"] with { Abilities = [special] }) };
    }

    private static readonly CardAbility Line3 =
        new(Abilities.AreaAttack, "Chainfire", "", AbilitySettings.Of(("shape", "line"), ("length", 3), ("dice", 3)));

    private static readonly CardAbility Burst =
        new(Abilities.AreaAttack, "Firepot", "", AbilitySettings.Of(("shape", "burst"), ("range", 5), ("radius", 1), ("dice", 2)));

    private static readonly CardAbility Omen =
        new(Abilities.OmenStrike, "Hex of Rust", "", AbilitySettings.Of(("range", 5), ("needed", 11), ("wounds", 2)));

    private static Hex H(int col, int row) => Hex.FromOffsetOddR(col, row);

    /// <summary>The direction from Orra at (4,5) toward (5,5): east along row 5.</summary>
    private static Hex East => H(5, 5);

    // ---------- lines ----------

    [Fact]
    public void Line_HitsEveryFigureAlongIt_FriendsToo_ButNotTheAttacker()
    {
        var s = Ready(Line3).Place(2, 4, 5).Place(6, 5, 5).Place(3, 6, 5).Place(7, 7, 5).Place(8, 8, 5);
        var events = Do(ref s, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, East));
        var resolved = events.OfType<SpecialAttackResolved>().Single();
        Assert.Equal(new[] { H(5, 5), H(6, 5), H(7, 5) }, resolved.Area);
        Assert.Equal(new[] { 3, 6, 7 }, resolved.Hits.Select(h => h.TargetId).OrderBy(i => i)); // 8 is a fourth hex away
        Assert.Equal(3, resolved.AttackFaces.Count);
    }

    [Fact]
    public void Line_StopsBeforeATallHex_AndBeforeATerrainPiece()
    {
        var tall = Flat(14, 10, heightAt: (c, r) => c == 6 && r == 5 ? 2 : 0);
        var s = Ready(Line3, board: tall).Place(2, 4, 5);
        Assert.Equal(new[] { H(5, 5) }, SpecialAttacks.Area(s, s.Figures[2], Line3, East));

        var flat = Flat(14, 10);
        var tiles = flat.Tiles.ToDictionary(kv => kv.Key, kv => kv.Key == H(7, 5) ? kv.Value with { Feature = Feature.Tree } : kv.Value);
        var s2 = Ready(Line3, board: new Board("Tree", tiles, flat.StartZones)).Place(2, 4, 5);
        Assert.Equal(new[] { H(5, 5), H(6, 5) }, SpecialAttacks.Area(s2, s2.Figures[2], Line3, East));
    }

    [Fact]
    public void Line_TargetsAreTheOpenNeighbors()
    {
        // on the west edge facing west: only the front directions that stay on the board
        var s = Ready(Line3).Place(2, 0, 5).Face(2, 3);
        var targets = SpecialAttacks.Targets(s, s.Figures[2], Line3);
        Assert.All(targets, t => Assert.Equal(1, t.DistanceTo(H(0, 5))));
        Assert.Equal(2, targets.Count);
    }

    [Fact]
    public void EachTarget_RollsItsOwnDefense_AndTakesItsOwnWounds()
    {
        for (ulong seed = 1; seed <= 20; seed++)
        {
            var s = Ready(Line3, seed).Place(2, 4, 5).Place(6, 5, 5).Place(7, 6, 5);
            var events = Do(ref s, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, East));
            var resolved = events.OfType<SpecialAttackResolved>().Single();
            foreach (var hit in resolved.Hits)
            {
                Assert.Equal(s.CardOf(TwoPlayer().Figures[hit.TargetId]).Defense, hit.DefenseFaces.Count);
                Assert.Equal(Combat.Wounds(Dice.Blades(resolved.AttackFaces), Dice.Shields(hit.DefenseFaces)), hit.Wounds);
            }
        }
    }

    [Fact]
    public void ASpecialAttack_UsesTheFiguresAttack_AndTheReverse()
    {
        var s = Ready(Line3).Place(2, 4, 5).Place(6, 5, 5);
        Do(ref s, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, East));
        if (s.Phase == Phase.GameOver) return;
        Reject(s, new AttackFigure(P(0), 2, 6));
        Reject(s, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, East));
        Reject(s, new MoveFigure(P(0), 2, H(4, 4)));

        var s2 = Ready(Line3).Place(2, 4, 5).Place(6, 5, 5);
        Do(ref s2, new AttackFigure(P(0), 2, 6));
        if (s2.Phase == Phase.GameOver) return;
        Reject(s2, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, East));
    }

    [Fact]
    public void NotATarget_OrNotItsAbility_IsRejected()
    {
        var s = Ready(Line3).Place(2, 4, 5);
        Reject(s, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, H(9, 5)));
        Reject(s, new UseSpecialAttack(P(0), 2, Abilities.OmenStrike, East));
        Reject(s, new UseSpecialAttack(P(1), 2, Abilities.AreaAttack, East));
    }

    [Fact]
    public void LegalCommands_ListEachSpecialTarget()
    {
        var s = Ready(Line3).Place(2, 4, 5).Face(2, 0);
        var specials = LegalCommands.ForTurn(s).OfType<UseSpecialAttack>().ToList();
        Assert.Equal(3, specials.Count); // the three neighbors in front
        Assert.All(specials, c => Assert.True(GameRules.Apply(s, c).Ok));
    }

    // ---------- bursts ----------

    [Fact]
    public void Burst_HitsTheTargetHexAndItsNeighbors()
    {
        var s = Ready(Burst).Place(2, 2, 5).Place(6, 6, 5).Place(7, 7, 5).Place(8, 8, 5).Place(3, 6, 4);
        var events = Do(ref s, new UseSpecialAttack(P(0), 2, Abilities.AreaAttack, H(6, 5)));
        var resolved = events.OfType<SpecialAttackResolved>().Single();
        Assert.Equal(7, resolved.Area.Count);
        Assert.Equal(new[] { 3, 6, 7 }, resolved.Hits.Select(h => h.TargetId).OrderBy(i => i));
        Assert.Equal(2, resolved.AttackFaces.Count);
    }

    [Fact]
    public void Burst_NeedsRangeAndSight()
    {
        var s = Ready(Burst).Place(2, 1, 5).Place(6, 3, 5); // Kesh stands between Orra and (5,5)
        var targets = SpecialAttacks.Targets(s, s.Figures[2], Burst);
        Assert.Contains(H(3, 5), targets);
        Assert.DoesNotContain(H(5, 5), targets);  // behind Kesh
        Assert.DoesNotContain(H(7, 5), targets);  // 6 hexes away
    }

    // ---------- the omen die ----------

    [Fact]
    public void OmenStrike_WoundsOnTheNeededRoll_WithNoDefense()
    {
        int hit = 0, missed = 0;
        for (ulong seed = 1; seed <= 40; seed++)
        {
            var s = Ready(Omen, seed).Place(2, 2, 5).Place(7, 6, 5);
            int life = s.CardOf(s.Figures[7]).Life;
            var events = Do(ref s, new UseSpecialAttack(P(0), 2, Abilities.OmenStrike, H(6, 5)));
            var omen = events.OfType<OmenRolled>().Single();
            Assert.Equal((2, 11), (omen.FigureId, omen.Needed));
            Assert.Equal(omen.Roll >= 11, omen.Success);
            if (omen.Success) { Assert.Equal(life - 2, life - s.Figures[7].Wounds); hit++; }
            else { Assert.Equal(0, s.Figures[7].Wounds); missed++; }
        }
        Assert.True(hit > 0 && missed > 0, $"hit {hit}, missed {missed}");
    }

    [Fact]
    public void OmenStrike_TargetsOnlyEnemiesInRangeAndSight()
    {
        var s = Ready(Omen).Place(2, 2, 5).Place(7, 6, 5).Place(1, 3, 6).Place(8, 9, 5);
        var targets = SpecialAttacks.Targets(s, s.Figures[2], Omen);
        Assert.Contains(H(6, 5), targets);
        Assert.DoesNotContain(H(3, 6), targets); // a friend
        Assert.DoesNotContain(H(9, 5), targets); // too far
    }

    [Fact]
    public void OmenWard_CanTurnAsideAnAttacksWounds()
    {
        int warded = 0, struck = 0;
        var ward = new CardAbility(Abilities.OmenWard, "Turn the Blow", "", AbilitySettings.Of(("needed", 11)));
        for (ulong seed = 1; seed <= 60; seed++)
        {
            var s = TwoPlayer(seed, Flat(14, 10));
            AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
            EndUntilActive(ref s, P(0));
            s = s with { Cards = s.Cards.SetItem("kesh_brokenchain", s.Cards["kesh_brokenchain"] with { Abilities = [ward] }) };
            s = s.Only(1, 6).Place(1, 4, 5).Place(6, 5, 5);
            var events = Do(ref s, new AttackFigure(P(0), 1, 6));
            var attack = events.OfType<AttackResolved>().Single();
            var omen = events.OfType<OmenRolled>().SingleOrDefault();
            if (attack.Wounds == 0) { Assert.Null(omen); continue; }
            Assert.NotNull(omen);
            if (omen!.Success) { Assert.Empty(events.OfType<FigureWounded>()); warded++; }
            else { Assert.Single(events.OfType<FigureWounded>()); struck++; }
        }
        Assert.True(warded > 0 && struck > 0, $"warded {warded}, struck {struck}");
    }

    // ---------- card data ----------

    [Fact]
    public void RealCards_UseTheSpecialAttacks()
    {
        var cards = Cards;
        Assert.True(cards["ruinmaw"].Has(Abilities.Flying) && cards["ruinmaw"].Has(Abilities.AreaAttack));
        Assert.Equal("burst", cards["master_grell"].Get(Abilities.AreaAttack)!.Settings.Text("shape", ""));
        Assert.Equal(13, cards["sibyl_vash"].Get(Abilities.OmenStrike)!.Settings.Int("needed", 0));
        Assert.Equal(15, cards["linkward_guard"].Get(Abilities.OmenWard)!.Settings.Int("needed", 0));
    }

    [Fact]
    public void AreaAttack_NeedsItsShapeAndDice()
    {
        string Card(string settings) => $$"""
            [{ "id": "c", "name": "C", "faction": "Ironbound", "kind": "Hero", "figureCount": 1,
               "life": 4, "move": 4, "range": 1, "attack": 2, "defense": 2, "climb": 1,
               "abilities": [{ "id": "area_attack", "settings": {{settings}} }], "points": 50 }]
            """;
        Assert.Throws<FormatException>(() => CardLoader.FromJson(Card("""{ "shape": "line", "length": 3 }""")));
        Assert.Throws<FormatException>(() => CardLoader.FromJson(Card("""{ "shape": "cone", "dice": 3 }""")));
        Assert.Throws<FormatException>(() => CardLoader.FromJson(Card("""{ "shape": "line", "dice": 3 }""")));
        Assert.Throws<FormatException>(() => CardLoader.FromJson(Card("""{ "shape": "burst", "dice": 2, "radius": 1 }""")));
        CardLoader.FromJson(Card("""{ "shape": "line", "length": 3, "dice": 3 }"""));
        CardLoader.FromJson(Card("""{ "shape": "burst", "range": 4, "radius": 1, "dice": 2 }"""));
    }
}

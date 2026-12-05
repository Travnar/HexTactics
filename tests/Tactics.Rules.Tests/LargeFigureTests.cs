namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>
/// Large figures: a card of size 2 puts each figure on two hexes, a head and a tail beside it. It moves like a snake (the
/// tail follows onto the hex the head left), and everything that measures to it measures from the nearer of its hexes.
/// </summary>
public class LargeFigureTests
{
    // 1 Halveth (large here), 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private static GameState Game(Func<int, int, int>? heights = null, Func<int, int, Terrain>? terrain = null)
    {
        var cards = Cards.ToDictionary(kv => kv.Key, kv => kv.Value);
        cards["warden_halveth"] = cards["warden_halveth"] with { Size = 2 };
        return GameSetup.Create(Flat(14, 10, heightAt: heights, terrainAt: terrain), cards, Armies, Slots("ironbound", "unfettered"), 1);
    }

    /// <summary>Halveth acting, head at (5,4) and tail at (4,4); everyone else well away.</summary>
    internal static GameState Ready(Func<int, int, int>? heights = null, Func<int, int, Terrain>? terrain = null)
    {
        var s = Game(heights, terrain);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s.Place(2, 1, 1).Place(3, 11, 0).Place(4, 12, 0).Place(5, 13, 0)
            .Place(6, 12, 8).Place(7, 13, 9).Place(8, 11, 9).Place(9, 10, 9).Place(10, 9, 9);
        return s.WithTail(1, H(5, 4), H(4, 4));
    }

    // ---------- data and setup ----------

    [Fact]
    public void Loader_ReadsSize_AndRefusesWhatALargeFigureCantDo()
    {
        string Card(string extra) => $$"""
            [{ "id": "a", "name": "A", "faction": "F", "kind": "Hero", "figureCount": 1, "life": 1, "move": 1, "range": 1,
               "attack": 1, "defense": 1, "climb": 1, "points": 1 {{extra}} }]
            """;
        Assert.Equal(1, CardLoader.FromJson(Card(""))["a"].Size);
        Assert.Equal(2, CardLoader.FromJson(Card(", \"size\": 2"))["a"].Size);
        Assert.Throws<FormatException>(() => CardLoader.FromJson(Card(", \"size\": 3")));
        Assert.Throws<FormatException>(() => CardLoader.FromJson(Card(", \"size\": 2, \"abilities\": [{ \"id\": \"flying\" }]")));
    }

    [Fact]
    public void Setup_PutsTheTailOnAFreeZoneHexBesideTheHead()
    {
        var s = Game();
        var halveth = s.Figures[1];
        Assert.NotNull(halveth.Tail);
        Assert.Equal(1, halveth.Hex.DistanceTo(halveth.Tail!.Value));
        Assert.Contains(halveth.Tail.Value, s.Board.StartZones[0]);
        Assert.Equal(halveth, s.FigureAt(halveth.Tail.Value));
        Assert.Equal(1, s.Figures.Values.Count(f => f.StandsOn(halveth.Tail.Value)));
        Assert.Equal(2 + 1 + 3, Draft.Figures(s.Cards, ["warden_halveth", "chainspeaker_orra", "gaol_sentinels"]));
    }

    [Fact]
    public void Setup_PutsItOnTwoHexesOfTheSameHeight()
    {
        // The start row climbs one level a hex, except (5,0) and (6,0), which are both at 5.
        var s = Game(heights: (c, r) => r != 0 ? 0 : c == 6 ? 5 : c);
        var halveth = s.Figures[1];
        Assert.Equal(s.HeightAt(halveth.Hex), s.HeightAt(halveth.Tail!.Value));
    }

    [Fact]
    public void Setup_PutsTheTailDirectlyBehindTheFacing()
    {
        var halveth = Game().Figures[1];
        Assert.Equal(halveth.Hex - Hex.Directions[halveth.Facing], halveth.Tail);
    }

    // ---------- moving ----------

    [Fact]
    public void ItOnlyStops_WithBothHexesAtTheSameHeight()
    {
        // Column 7 is one level up; Halveth climbs 1, so it can get onto it, but never stop half on it.
        var s = Ready(heights: (c, _) => c == 7 ? 1 : 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.NotEmpty(reach);
        Assert.Contains(H(6, 4), reach.Keys);
        Assert.All(reach, kv => Assert.Equal(s.HeightAt(kv.Key), s.HeightAt(Movement.TailAfter(s, s.Figures[1], kv.Value)!.Value)));
    }

    [Fact]
    public void ItCanStillCrossUnevenGround()
    {
        // A one-hex-wide rise at column 6: crossing it leaves the figure straddling, but it ends level beyond.
        var s = Ready(heights: (c, _) => c == 6 ? 1 : 0);
        var reach = Movement.Reachable(s, 1, false);
        Assert.Contains(H(8, 4), reach.Keys);
        Assert.Equal(H(7, 4), Movement.TailAfter(s, s.Figures[1], reach[H(8, 4)]));
        // It may stop on the rise only with its tail up there too.
        if (reach.TryGetValue(H(6, 4), out var onRise)) Assert.Equal(1, s.HeightAt(Movement.TailAfter(s, s.Figures[1], onRise)!.Value));
    }

    [Fact]
    public void Moving_TheTailFollowsOntoTheHexTheHeadLeft()
    {
        var s = Ready();
        Do(ref s, new MoveFigure(P(0), 1, H(8, 4)));
        Assert.Equal(H(8, 4), s.Figures[1].Hex);
        Assert.Equal(H(7, 4), s.Figures[1].Tail);
        Assert.Equal(H(7, 4), Movement.TailAfter(Ready(), Ready().Figures[1], Movement.Reachable(Ready(), 1, false)[H(8, 4)]));
    }

    [Fact]
    public void Moving_OneStep_PutsTheTailWhereTheHeadWas()
    {
        var s = Ready();
        Do(ref s, new MoveFigure(P(0), 1, H(6, 4)));
        Assert.Equal((H(6, 4), (Hex?)H(5, 4)), (s.Figures[1].Hex, s.Figures[1].Tail));
    }

    [Fact]
    public void TheHeadNeverStepsBackOntoItsTail()
    {
        var s = Ready();
        var reach = Movement.Reachable(s, 1, false);
        Assert.All(reach.Values, path => Assert.NotEqual(H(4, 4), path[0]));
        Assert.True(reach.ContainsKey(H(3, 4)), "it can still turn round and end behind where its tail was");
    }

    [Fact]
    public void ItCantEndWithEitherHexOnAnotherFigure()
    {
        // Orra stands at (7,4): the head can pass her, but no landing may leave the tail on her.
        var s = Ready().Place(2, 7, 4);
        var reach = Movement.Reachable(s, 1, false);
        Assert.All(reach.Keys, h => Assert.All(Movement.LandingFacings(s, s.Figures[1], h), f => Assert.NotEqual(H(7, 4), Movement.TailFor(h, f))));
        Assert.DoesNotContain(H(7, 4), reach.Keys);
        Assert.All(reach, kv => Assert.NotEqual(H(7, 4), Movement.TailAfter(s, s.Figures[1], kv.Value)));
    }

    [Fact]
    public void TheHeadPaysTheClimb()
    {
        // A wall two levels high at column 6; Halveth climbs 1.
        var s = Ready(heights: (c, _) => c == 6 ? 2 : 0);
        Assert.DoesNotContain(H(6, 4), Movement.Reachable(s, 1, false).Keys);
    }

    [Fact]
    public void LeavingAnEnemyBesideTheTail_DrawsADisengageStrike()
    {
        // Kesh at (3,4) is beside the tail only.
        var s = Ready().Place(6, 3, 4);
        var preview = Movement.Preview(s, 1, H(7, 4), false)!;
        Assert.Contains(6, preview.Strikers);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(7, 4)));
        Assert.Contains(events.OfType<DisengageStruck>(), d => d.StrikerId == 6);
    }

    [Fact]
    public void LavaUnderTheTail_Burns()
    {
        // (7,4) is lava: a move to (8,4) ends with the tail on it.
        var s = Ready(terrain: (c, r) => (c, r) == (7, 4) ? Terrain.Lava : Terrain.Ground);
        var reach = Movement.Reachable(s, 1, false);
        Assert.Equal(H(7, 4), Movement.TailAfter(s, s.Figures[1], reach[H(8, 4)]));
        Assert.True(Movement.Preview(s, 1, H(8, 4), false)!.EndsOnLava);
        Do(ref s, new MoveFigure(P(0), 1, H(8, 4)));
        Assert.Equal(Constants.LavaWounds, s.Figures[1].Wounds);
    }

    [Fact]
    public void AShrineUnderTheTail_IsHeld_AndACofferUnderItOpens()
    {
        var s = Ready();
        s = s with
        {
            Board = s.Board.With(s.Board.Tiles[H(7, 4)] with { Shrine = Shrine.Iron }).With(s.Board.Tiles[H(8, 4)] with { Coffer = true }),
            Coffers = s.Coffers.SetItem(H(8, 4), CofferFace.Salve),
        };
        var events = Do(ref s, new MoveFigure(P(0), 1, H(8, 4)));
        Assert.Single(events.OfType<CofferOpened>());
        Assert.Contains(events.OfType<ShrineClaimed>(), c => c.At == H(7, 4));
        Assert.Equal(1, Shrines.Held(s, P(0), Shrine.Iron));
    }

    // ---------- being attacked, and attacking ----------

    [Fact]
    public void AnEnemyBesideTheTail_CanStrikeIt()
    {
        var s = Ready().Place(6, 3, 4).FaceToward(6, H(4, 4));
        Assert.Equal(1, s.Figures[6].DistanceTo(s.Figures[1]));
        Assert.True(Combat.CanAttack(s, s.Figures[6], s.Figures[1]));
        Assert.False(Combat.CanAttack(s, s.Figures[1], s.Figures[6]), "but not back: its tail is its back");
    }

    [Fact]
    public void ItsOwnTail_NeverHidesItsHead()
    {
        // A Skirmisher (range 4) at (1,4), in line behind the tail at (4,4): the shot to the head runs over the tail.
        var s = Ready().Place(8, 1, 4);
        Assert.True(Combat.CanAttack(s, s.Figures[8], s.Figures[1]));
    }

    [Fact]
    public void ItBlocksSightForOthers_WithEitherHex()
    {
        // Orra at (6,4) behind Halveth; a Skirmisher at (2,4) can't see her past Halveth's tail and head.
        var s = Ready().Place(2, 7, 4).Place(8, 3, 4);
        Assert.False(LineOfSight.Between(s, s.Figures[8], s.Figures[2]));
    }

    [Fact]
    public void ItsHeightIsTheHigherOfItsHexes()
    {
        var s = Ready(heights: (c, r) => (c, r) == (4, 4) ? 1 : 0).Place(6, 6, 4);
        Assert.Equal(1, s.HeightOf(s.Figures[1]));
        Assert.Contains(Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]), m => m.Kind == ModifierKind.HigherGround);
    }

    [Fact]
    public void AnAreaAttackCatchesItOnce_EvenWithBothHexesInside()
    {
        var s = Ready();
        var burst = CardAbility.Of(Abilities.AreaAttack, "Burst", AbilitySettings.Of(("shape", "burst"), ("dice", 2), ("range", 6), ("radius", 1)));
        var victims = SpecialAttacks.Victims(s, s.Figures[2], burst, H(5, 4));
        Assert.Single(victims, v => v.Id == 1);
    }

    // ---------- what can't move it ----------

    [Fact]
    public void DragDown_NeverPullsIt()
    {
        var s = Ready().Place(2, 9, 4); // Orra has Drag Down
        Assert.Null(Abilities.DragDownDestination(s, s.Figures[2], s.Figures[1]));
    }

    [Fact]
    public void Exchange_NeverSwapsWithIt()
    {
        var s = Ready().Place(2, 7, 4);
        var exchange = CardAbility.Of(Abilities.Exchange, "Swap", AbilitySettings.Of(("range", 4)));
        Assert.DoesNotContain(H(5, 4), SpecialAttacks.Targets(s, s.Figures[2], exchange));
        Assert.DoesNotContain(H(4, 4), SpecialAttacks.Targets(s, s.Figures[2], exchange));
    }

    [Fact]
    public void Blink_NeverLandsOnItsTail()
    {
        var s = Ready().Place(2, 7, 4);
        var blink = CardAbility.Of(Abilities.Blink, "Blink", AbilitySettings.Of(("range", 4)));
        Assert.DoesNotContain(H(4, 4), SpecialAttacks.Targets(s, s.Figures[2], blink));
    }
}

internal static class LargeFigureTestExtensions
{
    public static GameState WithTail(this GameState s, int figureId, Hex head, Hex tail) =>
        s with { Figures = s.Figures.SetItem(figureId, s.Figures[figureId] with { Hex = head, Tail = tail, Facing = Facings.DirectionOf(tail, head)!.Value }) };
}

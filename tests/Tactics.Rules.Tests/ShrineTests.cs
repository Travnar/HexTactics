namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

public class ShrineTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private const int W = 14, Rows = 10;

    /// <summary>A flat 14x10 map through <see cref="BoardLoader.FromJson"/>, with shrine letters and terrain letters per hex.</summary>
    private static Board Map(Func<int, int, char> shrines, Func<int, int, char>? terrain = null, Func<int, int, char>? features = null)
    {
        string Grid(Func<int, int, char> at) =>
            "[" + string.Join(",", Enumerable.Range(0, Rows).Select(r =>
                "\"" + new string(Enumerable.Range(0, W).Select(c => at(c, r)).ToArray()) + "\"")) + "]";
        string Zone(int row) => "[" + string.Join(",", Enumerable.Range(0, W).Select(c => $"[{c},{row}]")) + "]";
        var json = $$"""
            {
              "name": "Shrine test",
              "heights": {{Grid((_, _) => '0')}},
              "terrain": {{Grid((c, r) => terrain?.Invoke(c, r) ?? 'G')}},
              "features": {{Grid((c, r) => features?.Invoke(c, r) ?? '.')}},
              "shrines": {{Grid(shrines)}},
              "startZones": [{{Zone(0)}}, {{Zone(Rows - 1)}}]
            }
            """;
        return BoardLoader.FromJson(json);
    }

    private static Func<int, int, char> One(char letter, int col, int row) => (c, r) => (c, r) == (col, row) ? letter : '.';

    private static GameState ActiveTurn(Board board, PlayerId p, string unit0, string unit1, ulong seed = 1)
    {
        var s = TwoPlayer(seed, board);
        AllOrders(ref s, Three(unit0), Three(unit1));
        EndUntilActive(ref s, p);
        return s;
    }

    // ---------- map data ----------

    [Fact]
    public void Loader_ReadsShrines()
    {
        var board = Map((c, r) => (c, r) switch { (3, 4) => 'E', (5, 5) => 'I', (7, 6) => 'W', _ => '.' });
        Assert.Equal(Shrine.Ember, board.Tiles[H(3, 4)].Shrine);
        Assert.Equal(Shrine.Iron, board.Tiles[H(5, 5)].Shrine);
        Assert.Equal(Shrine.Wind, board.Tiles[H(7, 6)].Shrine);
        Assert.Equal(3, board.Tiles.Values.Count(t => t.Shrine != Shrine.None));
    }

    [Fact]
    public void Loader_BadShrineLetter_Throws()
    {
        var e = Assert.Throws<FormatException>(() => Map(One('X', 2, 2)));
        Assert.Contains("shrine", e.Message, StringComparison.OrdinalIgnoreCase);
    }

    [Fact]
    public void Writer_RoundTripsShrines()
    {
        var board = Map((c, r) => (c, r) switch { (3, 4) => 'E', (7, 6) => 'W', _ => '.' });
        var again = BoardLoader.FromJson(BoardWriter.ToJson(board));
        Assert.Equal(board.Tiles.Values.OrderBy(t => t.Hex.Q).ThenBy(t => t.Hex.R), again.Tiles.Values.OrderBy(t => t.Hex.Q).ThenBy(t => t.Hex.R));
    }

    [Fact]
    public void Writer_NoShrines_NoShrineKey()
    {
        var board = Map((_, _) => '.');
        Assert.DoesNotContain("shrines", BoardWriter.ToJson(board));
    }

    [Theory]
    [InlineData('W', '.')]
    [InlineData('L', '.')]
    [InlineData('G', 'T')]
    public void Validator_ShrineMustStandOnOpenGround(char terrain, char feature)
    {
        var board = Map(One('E', 5, 5), terrain: (c, r) => (c, r) == (5, 5) ? terrain : 'G', features: (c, r) => (c, r) == (5, 5) ? feature : '.');
        Assert.Contains(MapValidator.Problems(board), p => p.Contains("shrine", StringComparison.OrdinalIgnoreCase));
    }

    [Fact]
    public void Validator_ShrineOnGround_NoProblem() =>
        Assert.Empty(MapValidator.Problems(Map(One('E', 5, 5))));

    // ---------- holding ----------

    [Fact]
    public void Holder_IsTheTeamStandingOnIt()
    {
        var s = TwoPlayer(1, Map(One('E', 5, 5))).Only(1, 6).Place(1, 5, 5).Place(6, 9, 9);
        Assert.Equal(new TeamId(0), Shrines.Holder(s, H(5, 5)));
        Assert.Equal(1, Shrines.Held(s, P(0), Shrine.Ember));
        Assert.Equal(0, Shrines.Held(s, P(1), Shrine.Ember));
        Assert.Equal(0, Shrines.Held(s, P(0), Shrine.Iron));
        var empty = s.Place(1, 4, 4);
        Assert.Null(Shrines.Holder(empty, H(5, 5)));
        Assert.Equal(0, Shrines.Held(empty, P(0), Shrine.Ember));
    }

    [Fact]
    public void Held_CountsEveryShrineOfTheKind()
    {
        var s = TwoPlayer(1, Map((c, r) => (c, r) is (5, 5) or (7, 5) ? 'E' : '.')).Only(3, 4, 6).Place(3, 5, 5).Place(4, 7, 5).Place(6, 9, 9);
        Assert.Equal(2, Shrines.Held(s, P(0), Shrine.Ember));
    }

    [Fact]
    public void Held_TeammateHoldsForTheWholeTeam()
    {
        // three players, seats 0 and 2 on one team; seat 2's figure holds the shrine
        var board = Flat(W, Rows, zones: 3);
        var tiles = board.Tiles.ToDictionary(kv => kv.Key, kv => kv.Value);
        tiles[H(5, 5)] = tiles[H(5, 5)] with { Shrine = Shrine.Iron };
        board = new Board("Team test", tiles, board.StartZones);
        var slots = new[]
        {
            new PlayerSlot(P(0), new TeamId(0), "ironbound", 0),
            new PlayerSlot(P(1), new TeamId(1), "unfettered", 1),
            new PlayerSlot(P(2), new TeamId(0), "ironbound", 2),
        };
        var s = GameSetup.Create(board, Cards, Armies, slots, 1);
        var seat2 = s.LivingFigures(P(2)).First();
        s = s.Place(seat2.Id, H(5, 5));
        Assert.Equal(1, Shrines.Held(s, P(0), Shrine.Iron));
        Assert.Equal(1, Shrines.Held(s, P(2), Shrine.Iron));
        Assert.Equal(0, Shrines.Held(s, P(1), Shrine.Iron));
    }

    // ---------- effects ----------

    [Fact]
    public void Ember_AddsAnAttackDieForTheHoldingTeam()
    {
        // Sentinel 3 holds the Ember shrine; Halveth attacks Kesh far from it and still gets the die
        var s = TwoPlayer(1, Map(One('E', 2, 2))).Only(1, 3, 6).Place(3, 2, 2).Place(1, 8, 5).Place(6, 9, 5)
            .FaceToward(1, Hex.FromOffsetOddR(9, 5)).FaceToward(6, Hex.FromOffsetOddR(8, 5));
        var mods = Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]);
        var shrine = Assert.Single(mods, m => m.Kind == ModifierKind.Shrine);
        Assert.Equal(Constants.ShrineBonus, shrine.Dice);
        Assert.Equal(Shrine.Ember, shrine.Shrine);
        Assert.Equal(s.CardOf(s.Figures[1]).Attack + Constants.ShrineBonus, Combat.AttackDice(s, s.Figures[1], s.Figures[6]));
        // Kesh's attack back gets nothing from a shrine his side doesn't hold
        Assert.DoesNotContain(Combat.AttackModifiers(s, s.Figures[6], s.Figures[1]), m => m.Kind == ModifierKind.Shrine);
        // and Ember doesn't touch defense
        Assert.DoesNotContain(Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]), m => m.Kind == ModifierKind.Shrine);
    }

    [Fact]
    public void Iron_AddsADefenseDieForTheHoldingTeam()
    {
        var s = TwoPlayer(1, Map(One('I', 2, 2))).Only(1, 3, 6).Place(3, 2, 2).Place(1, 8, 5).Place(6, 9, 5);
        var shrine = Assert.Single(Combat.DefenseModifiers(s, s.Figures[6], s.Figures[1]), m => m.Kind == ModifierKind.Shrine);
        Assert.Equal(Shrine.Iron, shrine.Shrine);
        Assert.DoesNotContain(Combat.AttackModifiers(s, s.Figures[1], s.Figures[6]), m => m.Kind == ModifierKind.Shrine);
    }

    [Fact]
    public void Wind_AddsMovePointsForTheHoldingTeam()
    {
        var plain = TwoPlayer(1, Map((_, _) => '.')).Only(1, 3, 6).Place(3, 2, 2).Place(1, 6, 5).Place(6, 13, 9);
        var wind = TwoPlayer(1, Map(One('W', 2, 2))).Only(1, 3, 6).Place(3, 2, 2).Place(1, 6, 5).Place(6, 13, 9);
        int move = plain.CardOf(plain.Figures[1]).Move;
        Assert.Equal(move, Movement.MovePoints(plain, plain.Figures[1]));
        Assert.Equal(move + Constants.ShrineBonus, Movement.MovePoints(wind, wind.Figures[1]));
        int Farthest(GameState g) => Movement.Reachable(g, 1, false).Keys.Max(h => h.DistanceTo(g.Figures[1].Hex));
        Assert.Equal(move, Farthest(plain));
        Assert.Equal(move + Constants.ShrineBonus, Farthest(wind));
    }

    [Fact]
    public void EndingAMoveOnAShrine_ClaimsIt()
    {
        var s = ActiveTurn(Map(One('E', 4, 5)), P(0), "warden_halveth", "kesh_brokenchain").Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(4, 5), false));
        Assert.Equal(new ShrineClaimed(1, H(4, 5), Shrine.Ember), events[^1]);
        Assert.Equal(1, Shrines.Held(s, P(0), Shrine.Ember));
    }

    [Fact]
    public void PassingOverAShrine_DoesNotClaimIt()
    {
        var s = ActiveTurn(Map((c, r) => c == 3 ? 'E' : '.'), P(0), "warden_halveth", "kesh_brokenchain").Only(1, 6).Place(1, 2, 5).Place(6, 13, 0);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(4, 5), false));
        Assert.Empty(events.OfType<ShrineClaimed>());
        Assert.Equal(0, Shrines.Held(s, P(0), Shrine.Ember));
    }
}

namespace Tactics.Rules.Tests;
using static TestGames;
using static Driver;

/// <summary>Sealed coffers: hidden hexes dealt a face at setup, broken open by the first figure to arrive.</summary>
public class CofferTests
{
    // 1 Halveth, 2 Orra, 3-5 Sentinels | 6 Kesh, 7 Vell, 8-10 Skirmishers
    private static Hex H(int c, int r) => Hex.FromOffsetOddR(c, r);

    private const int W = 14, Rows = 10;

    private static Board Map(Func<int, int, char> shrines, Func<int, int, char>? terrain = null)
    {
        string Grid(Func<int, int, char> at) =>
            "[" + string.Join(",", Enumerable.Range(0, Rows).Select(r =>
                "\"" + new string(Enumerable.Range(0, W).Select(c => at(c, r)).ToArray()) + "\"")) + "]";
        string Zone(int row) => "[" + string.Join(",", Enumerable.Range(0, W).Select(c => $"[{c},{row}]")) + "]";
        var json = $$"""
            {
              "name": "Coffer test",
              "heights": {{Grid((_, _) => '0')}},
              "terrain": {{Grid((c, r) => terrain?.Invoke(c, r) ?? 'G')}},
              "shrines": {{Grid(shrines)}},
              "startZones": [{{Zone(0)}}, {{Zone(Rows - 1)}}]
            }
            """;
        return BoardLoader.FromJson(json);
    }

    private static Board OneCoffer => Map((c, r) => (c, r) == (5, 4) ? 'C' : '.');

    /// <summary>Halveth acting, standing beside the coffer at (5,4), whose face is set to <paramref name="face"/>.</summary>
    private static GameState Ready(CofferFace face, int wounds = 0)
    {
        var s = TwoPlayer(1, OneCoffer);
        AllOrders(ref s, Three("warden_halveth"), Three("kesh_brokenchain"));
        EndUntilActive(ref s, P(0));
        s = s.Place(1, 4, 4).Place(6, 10, 8);
        s = s with
        {
            Coffers = s.Coffers.SetItem(H(5, 4), face),
            Figures = s.Figures.SetItem(1, s.Figures[1] with { Wounds = wounds }),
        };
        return s;
    }

    // ---------- map data ----------

    [Fact]
    public void Loader_ReadsCoffers_AndWriterKeepsThem()
    {
        var board = OneCoffer;
        Assert.True(board.Tiles[H(5, 4)].Coffer);
        Assert.Equal(1, board.Tiles.Values.Count(t => t.Coffer));
        var again = BoardLoader.FromJson(BoardWriter.ToJson(board));
        Assert.True(again.Tiles[H(5, 4)].Coffer);
    }

    [Fact]
    public void Validator_WantsCoffersOnOpenGround_OutsideStartZones()
    {
        Assert.Empty(MapValidator.Problems(OneCoffer));
        var onWater = Map((c, r) => (c, r) == (5, 4) ? 'C' : '.', (c, r) => (c, r) == (5, 4) ? 'W' : 'G');
        Assert.Contains(MapValidator.Problems(onWater), p => p.Contains("coffer", StringComparison.OrdinalIgnoreCase));
        var inZone = Map((c, r) => (c, r) == (5, 0) ? 'C' : '.');
        Assert.Contains(MapValidator.Problems(inZone), p => p.Contains("coffer", StringComparison.OrdinalIgnoreCase));
    }

    // ---------- dealing ----------

    [Fact]
    public void Setup_DealsEveryCofferAFace_FromTheSeed()
    {
        var board = Map((c, r) => r is 3 or 5 or 6 ? 'C' : '.');
        var a = TwoPlayer(7, board);
        var b = TwoPlayer(7, board);
        Assert.Equal(board.Tiles.Values.Count(t => t.Coffer), a.Coffers.Count);
        Assert.DoesNotContain(CofferFace.Unknown, a.Coffers.Values);
        Assert.Equal(a.Coffers.OrderBy(kv => kv.Key.Q).ThenBy(kv => kv.Key.R), b.Coffers.OrderBy(kv => kv.Key.Q).ThenBy(kv => kv.Key.R));
        // Every face turns up across a board this size.
        Assert.Equal(Enum.GetValues<CofferFace>().Length - 1, a.Coffers.Values.Distinct().Count());
    }

    [Fact]
    public void Setup_DealingLeavesTheGameDiceAlone()
    {
        var plain = TwoPlayer(3, Map((_, _) => '.'));
        var withCoffers = TwoPlayer(3, Map((c, r) => r == 4 ? 'C' : '.'));
        Assert.Equal(plain.Rng, withCoffers.Rng);
    }

    [Fact]
    public void View_HidesEveryFace()
    {
        var s = TwoPlayer(1, OneCoffer);
        var v = PlayerView.For(s, P(0));
        Assert.Equal(CofferFace.Unknown, v.Coffers[H(5, 4)]);
    }

    // ---------- opening ----------

    [Fact]
    public void Arriving_OpensIt_AndAShrineFaceBecomesAShrineYouHold()
    {
        var s = Ready(CofferFace.Iron);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(5, 4)));
        var opened = Assert.Single(events.OfType<CofferOpened>());
        Assert.Equal((1, H(5, 4), CofferFace.Iron), (opened.FigureId, opened.At, opened.Face));
        Assert.False(s.Coffers.ContainsKey(H(5, 4)));
        Assert.False(s.Board.Tiles[H(5, 4)].Coffer);
        Assert.Equal(Shrine.Iron, s.Board.Tiles[H(5, 4)].Shrine);
        Assert.Single(events.OfType<ShrineClaimed>());
        Assert.Equal(1, Shrines.Held(s, P(0), Shrine.Iron));
    }

    [Fact]
    public void Salve_HealsUpToItsWounds_Once()
    {
        var s = Ready(CofferFace.Salve, wounds: 3);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(5, 4)));
        var healed = Assert.Single(events.OfType<FigureHealed>());
        Assert.Equal(Constants.CofferSalve, healed.Healed);
        Assert.Equal(3 - Constants.CofferSalve, s.Figures[1].Wounds);
        Assert.Equal(Shrine.None, s.Board.Tiles[H(5, 4)].Shrine);
    }

    [Fact]
    public void Salve_OnAnUnhurtFigure_IsSpentForNothing()
    {
        var s = Ready(CofferFace.Salve);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(5, 4)));
        Assert.Single(events.OfType<CofferOpened>());
        Assert.Empty(events.OfType<FigureHealed>());
        Assert.False(s.Coffers.ContainsKey(H(5, 4)));
    }

    [Fact]
    public void Snare_WoundsWithNoDefense()
    {
        var s = Ready(CofferFace.Snare);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(5, 4)));
        Assert.Single(events.OfType<CofferOpened>());
        Assert.Equal(Constants.CofferSnare, s.Figures[1].Wounds);
    }

    [Fact]
    public void Snare_CanDestroyAndEndTheGame()
    {
        var s = Ready(CofferFace.Snare, wounds: Cards["warden_halveth"].Life - 1);
        s = s.Only(1, 6);
        // Kesh is the only enemy left; make Halveth the last of seat 0 too, so a fatal snare ends it.
        Do(ref s, new MoveFigure(P(0), 1, H(5, 4)));
        Assert.False(s.Figures.ContainsKey(1));
        Assert.Equal(Phase.GameOver, s.Phase);
    }

    [Fact]
    public void PassingOver_DoesNotOpenIt()
    {
        var s = Ready(CofferFace.Ember);
        var events = Do(ref s, new MoveFigure(P(0), 1, H(6, 4)));
        Assert.Empty(events.OfType<CofferOpened>());
        Assert.True(s.Coffers.ContainsKey(H(5, 4)));
    }

    [Fact]
    public void AnOpenedCoffer_IsGoneForTheNextFigure()
    {
        var s = Ready(CofferFace.Salve);
        Do(ref s, new MoveFigure(P(0), 1, H(5, 4)));
        Assert.Empty(s.Coffers);
        Assert.Empty(PlayerView.For(s, P(1)).Coffers);
    }
}

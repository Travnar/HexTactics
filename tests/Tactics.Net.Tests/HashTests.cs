namespace Tactics.Net.Tests;

public class HashTests
{
    internal static GameState TwoPlayer(ulong seed = 1)
    {
        var board = BoardLoader.FromJson(TestData.Read("maps", "ridge.json"));
        var slots = new[]
        {
            new PlayerSlot(new PlayerId(0), new TeamId(0), "ironbound", 0),
            new PlayerSlot(new PlayerId(1), new TeamId(1), "unfettered", 1),
        };
        return GameSetup.Create(board, TestData.Cards, TestData.Armies, slots, seed);
    }

    [Fact]
    public void StateHash_SameGame_SameHash() => Assert.Equal(StateHash.Of(TwoPlayer(1)), StateHash.Of(TwoPlayer(1)));

    [Fact]
    public void StateHash_ChangesWithAWound()
    {
        var s = TwoPlayer(1);
        var f = s.Figures[1];
        var wounded = s with { Figures = s.Figures.SetItem(1, f with { Wounds = f.Wounds + 1 }) };
        Assert.NotEqual(StateHash.Of(s), StateHash.Of(wounded));
    }

    [Fact]
    public void StateHash_ChangesWithTheDice()
    {
        var s = TwoPlayer(1);
        Assert.NotEqual(StateHash.Of(s), StateHash.Of(s with { Rng = new Rng(s.Rng.State + 1) }));
    }

    [Fact]
    public void StateHash_ChangesWithOrders()
    {
        var s = TwoPlayer(1);
        var after = GameRules.Apply(s, new AssignOrders(new PlayerId(0), ["0:warden_halveth", "0:warden_halveth", "0:warden_halveth"])).State;
        Assert.NotEqual(StateHash.Of(s), StateHash.Of(after));
    }

    [Fact]
    public void DataHash_IgnoresLineEndings() =>
        Assert.Equal(DataHash.Of("[1,\n2]", "{\n}"), DataHash.Of("[1,\r\n2]", "{\r\n}"));

    [Fact]
    public void DataHash_SeesAChange()
    {
        Assert.NotEqual(DataHash.Of("[1]", "{}"), DataHash.Of("[2]", "{}"));
        Assert.NotEqual(DataHash.Of("[1]", "{}"), DataHash.Of("[1]", "{ }"));
        // Moving text between the two files is a change too.
        Assert.NotEqual(DataHash.Of("ab", "c"), DataHash.Of("a", "bc"));
    }
}

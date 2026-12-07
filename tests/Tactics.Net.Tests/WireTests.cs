using System.Text;

namespace Tactics.Net.Tests;

public class WireTests
{
    private static PlayerId P(int i) => new(i);

    private static readonly Command[] Samples =
    [
        new AssignOrders(P(0), ["0:warden_halveth", "0:warden_halveth", "0:gaol_sentinels"], "0:chainspeaker_orra"),
        new AssignOrders(P(1), ["1:kesh_brokenchain", "1:kesh_brokenchain", "1:kesh_brokenchain"]),
        new MoveFigure(P(1), 3, new Hex(2, -1), true,
            [new CarriedFigure(4, new Hex(3, -1)), new CarriedFigure(5, new Hex(1, 0))], 2),
        new MoveFigure(P(0), 1, new Hex(-2, 5)),
        new AttackFigure(P(0), 1, 7),
        new UseSpecialAttack(P(0), 2, "area_attack", new Hex(4, 4)),
        new TurnFigure(P(0), 1, 3),
        new EndActivation(P(1)),
    ];

    /// <summary>Records holding lists aren't equal by value, so commands are compared field by field.</summary>
    internal static void AssertSame(Command expected, Command actual)
    {
        Assert.Equal(expected.GetType(), actual.GetType());
        switch (expected, actual)
        {
            case (AssignOrders e, AssignOrders a):
                Assert.Equal(e.Player, a.Player);
                Assert.Equal(e.UnitIds, a.UnitIds);
                Assert.Equal(e.Feint, a.Feint);
                break;
            case (MoveFigure e, MoveFigure a):
                Assert.Equal(e with { Carried = null }, a with { Carried = null });
                Assert.Equal(e.Carried ?? [], a.Carried ?? []);
                break;
            default:
                Assert.Equal(expected, actual);
                break;
        }
    }

    private static T RoundTrip<T>(T m) where T : Message => Assert.IsType<T>(Wire.Decode(Wire.Encode(m)));

    [Fact]
    public void Hello_CarriesThePassword() =>
        Assert.Equal("wolfsbane", RoundTrip(new Hello(Protocol.Version, "1.0", "abc", "Mara", "wolfsbane")).Password);

    [Fact]
    public void Hello_FromAnOlderGame_ReadsWithNoPassword()
    {
        // An older game sends no password; it must still decode, so the host can tell it the versions differ.
        var old = System.Text.Encoding.UTF8.GetBytes("{\"type\":\"Hello\",\"protocol\":2,\"gameVersion\":\"0.9\",\"dataHash\":\"x\",\"name\":\"Mara\"}");
        Assert.Equal("", Assert.IsType<Hello>(Wire.Decode(old)).Password);
    }

    [Fact]
    public void EveryCommandType_HasACodec()
    {
        var types = typeof(Command).Assembly.GetTypes().Where(t => t.IsSubclassOf(typeof(Command)) && !t.IsAbstract).ToList();
        Assert.NotEmpty(types);
        Assert.All(types, t => Assert.True(CommandCodec.Supports(t), $"{t.Name} has no codec"));
        Assert.All(types, t => Assert.Contains(Samples, c => c.GetType() == t));
    }

    [Fact]
    public void Commands_RoundTrip()
    {
        foreach (var c in Samples) AssertSame(c, RoundTrip(new Propose(c)).Command);
    }

    [Fact]
    public void Messages_RoundTrip()
    {
        var start = new StartInfo(42UL, """{ "name": "Tiny" }""",
            [new SeatInfo(0, 0, 0, "Travis", false), new SeatInfo(1, 1, 1, "Computer", true)],
            new Dictionary<string, Army>
            {
                ["seat-0"] = new("seat-0", "Travis", ["warden_halveth", "gaol_sentinels"]),
                ["seat-1"] = new("seat-1", "Computer", ["kesh_brokenchain"]),
            });
        var ms = RoundTrip(new MatchStart(start, 1));
        Assert.Equal(1, ms.YourSeat);
        Assert.Equal(42UL, ms.Start.Seed);
        Assert.Equal(start.BoardJson, ms.Start.BoardJson);
        Assert.Equal(start.Seats, ms.Start.Seats);
        Assert.Equal(start.Armies.Keys.Order(), ms.Start.Armies.Keys.Order());
        Assert.Equal(start.Armies["seat-0"].CardIds, ms.Start.Armies["seat-0"].CardIds);
        Assert.Equal("Travis", ms.Start.Armies["seat-0"].Name);

        var cu = RoundTrip(new CatchUp(start with { Seed = ulong.MaxValue }, Samples.Take(3).ToList(), 0));
        Assert.Equal(ulong.MaxValue, cu.Start.Seed);
        Assert.Equal(3, cu.Log.Count);
        for (int i = 0; i < 3; i++) AssertSame(Samples[i], cu.Log[i]);

        Assert.Equal(new Hello(Protocol.Version, "1.0", "abc", "Mara"), RoundTrip(new Hello(Protocol.Version, "1.0", "abc", "Mara")));
        var applied = RoundTrip(new Applied(7, Samples[4], 0xFEDCBA9876543210UL));
        Assert.Equal((7, 0xFEDCBA9876543210UL), (applied.Seq, applied.Hash));
        Assert.Equal(new Refused("No"), RoundTrip(new Refused("No")));
        Assert.Equal(new Rejected("No"), RoundTrip(new Rejected("No")));
        Assert.Equal(new Notice("Hi"), RoundTrip(new Notice("Hi")));
        Assert.IsType<ResyncRequest>(Wire.Decode(Wire.Encode(new ResyncRequest())));
        Assert.IsType<BackToLobby>(Wire.Decode(Wire.Encode(new BackToLobby())));
        Assert.IsType<Leave>(Wire.Decode(Wire.Encode(new Leave())));
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"type":"Nope"}""")]
    [InlineData("not json")]
    [InlineData("""{"type":"Propose","command":{"type":"Dance"}}""")]
    public void Decode_RejectsGarbage(string text)
    {
        Assert.Throws<FormatException>(() => Wire.Decode(Encoding.UTF8.GetBytes(text)));
    }

    [Fact]
    public void MatchStart_RoundTripsRules()
    {
        var start = new StartInfo(5UL, """{ "name": "Tiny" }""", [new SeatInfo(0, 0, 0, "Travis", false)],
            new Dictionary<string, Army> { ["seat-0"] = new("seat-0", "Travis", ["warden_halveth"]) })
        { Rules = new MatchRules(7, 550, DraftStyle.OnePerMatch) };
        Assert.Equal(start.Rules, RoundTrip(new MatchStart(start, 0)).Start.Rules);
        Assert.Equal(start.Rules, RoundTrip(new CatchUp(start, [], 0)).Start.Rules);
    }
}

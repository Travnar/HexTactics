namespace Tactics.Net.Tests;

public class LobbyTests
{
    internal static string RidgeJson => TestData.Read("maps", "ridge.json");

    /// <summary>A board of two start zones of 12 hexes, for the start-zone limit.</summary>
    internal static string TwoZoneJson
    {
        get
        {
            var b = BoardLoader.FromJson(RidgeJson);
            return BoardWriter.ToJson(new Board("Tiny", b.Tiles, b.StartZones.Take(2).ToList()));
        }
    }

    private static readonly string[] Small = ["warden_halveth", "chainspeaker_orra"];

    internal static Lobby New() => Lobby.Create("Travis", "ridge", "Chainridge", RidgeJson);

    private static Lobby Ok((Lobby Lobby, string? Error) r)
    {
        Assert.Null(r.Error);
        return r.Lobby;
    }

    private static void Fails((Lobby Lobby, string? Error) r, string error) => Assert.Equal(error, r.Error);

    [Fact]
    public void Create_HostInSeatOne_OneOpenSeat_RestClosed()
    {
        var l = New();
        Assert.Equal(8, l.Seats.Length);
        Assert.Equal((SeatKind.Human, "Travis", (int?)Protocol.HostPeer, 0), (l.Seats[0].Kind, l.Seats[0].Name, l.Seats[0].Peer, l.Seats[0].Team));
        Assert.Equal((SeatKind.Open, 1), (l.Seats[1].Kind, l.Seats[1].Team));
        Assert.All(l.Seats.Skip(2), s => Assert.Equal(SeatKind.Closed, s.Kind));
        Assert.False(l.ArmiesShown);
        Assert.Equal(4, l.StartZones);
    }

    [Fact]
    public void Join_FillsTheFirstOpenSeat()
    {
        var l = Ok(Ok(New().SetKind(2, SeatKind.Open)).Join("Mara", 5));
        Assert.Equal((SeatKind.Human, "Mara", (int?)5), (l.Seats[1].Kind, l.Seats[1].Name, l.Seats[1].Peer));
        l = Ok(l.Join("Sam", 6));
        Assert.Equal("Sam", l.Seats[2].Name);
        Assert.Equal(2, l.SeatOf(6));
    }

    [Fact]
    public void Join_Refusals()
    {
        var l = Ok(New().Join("Mara", 5));
        Fails(l.Join("Sam", 6), "The lobby is full.");
        Fails(Ok(l.SetKind(2, SeatKind.Open)).Join("mara", 6), "Someone in the lobby is already called mara.");
        Fails(Ok(l.SetKind(2, SeatKind.Open)).Join("  ", 6), "Enter a name first.");
    }

    [Fact]
    public void Leave_OpensTheSeat()
    {
        var l = Ok(Ok(New().Join("Mara", 5)).Leave(5));
        Assert.Equal(SeatKind.Open, l.Seats[1].Kind);
        Assert.Null(l.Seats[1].Name);
        Assert.Null(l.SeatOf(5));
    }

    [Fact]
    public void TakeSeat_MovesToAnOpenSeat()
    {
        var l = Ok(Ok(New().SetKind(3, SeatKind.Open)).Join("Mara", 5));
        l = Ok(l.TakeSeat(5, 3));
        Assert.Equal(SeatKind.Open, l.Seats[1].Kind);
        Assert.Equal("Mara", l.Seats[3].Name);
        Fails(l.TakeSeat(5, 0), "That seat is taken.");
    }

    [Fact]
    public void SetKind_Rules()
    {
        var l = Ok(New().Join("Mara", 5));
        Fails(l.SetKind(0, SeatKind.Computer), "That's the host's seat.");
        Fails(l.SetKind(1, SeatKind.Closed), "Mara sits there.");
        Fails(l.SetKind(2, SeatKind.Human), "A player takes a seat by joining.");
        var c = Ok(l.SetKind(2, SeatKind.Computer));
        Assert.Equal((SeatKind.Computer, "Computer"), (c.Seats[2].Kind, c.Seats[2].Name));
    }

    [Fact]
    public void SetTeam_RangeChecked()
    {
        var l = Ok(New().SetTeam(1, 0));
        Assert.Equal(0, l.Seats[1].Team);
        Fails(l.SetTeam(1, 8), "Teams are 1 to 8.");
    }

    [Fact]
    public void SetArmy_ValidatedAgainstTheSeatsZone()
    {
        var cards = TestData.Cards;
        var l = Ok(New().SetArmy(0, Small, cards));
        Assert.Equal(Small, l.Seats[0].Army.ToArray());
        string over = Draft.Validate(cards, ["kesh_brokenchain", "kesh_brokenchain", "warden_halveth"], Constants.ArmyPointBudget, 12)!;
        Assert.NotNull(over);
        Fails(l.SetArmy(0, ["kesh_brokenchain", "kesh_brokenchain", "warden_halveth"], cards), over);
    }

    [Fact]
    public void Ready_NeedsAnArmy()
    {
        Fails(New().SetReady(0, true, TestData.Cards), "Draft an army first.");
        var l = Ok(Ok(New().SetArmy(0, Small, TestData.Cards)).SetReady(0, true, TestData.Cards));
        Assert.True(l.Seats[0].Ready);
    }

    [Fact]
    public void MapChange_ArmiesSetting_AndSeatKinds_ClearReady()
    {
        var ready = Ok(Ok(New().SetArmy(0, Small, TestData.Cards)).SetReady(0, true, TestData.Cards));
        Assert.False(Ok(ready.SetMap("ridge2", "Ridge two", RidgeJson)).Seats[0].Ready);
        Assert.False(Ok(ready.SetArmiesShown(true)).Seats[0].Ready);
        Assert.False(Ok(ready.SetKind(2, SeatKind.Computer)).Seats[0].Ready);
        Assert.False(Ok(ready.SetArmy(0, ["warden_halveth"], TestData.Cards)).Seats[0].Ready);
        Assert.Equal("Ridge two", Ok(ready.SetMap("ridge2", "Ridge two", RidgeJson)).MapName);
    }

    [Fact]
    public void WhyNotStart_EachReasonInTurn()
    {
        var cards = TestData.Cards;
        var l = New();
        Assert.Equal("Fill or close the open seats.", l.WhyNotStart());
        l = Ok(l.Join("Mara", 5));
        l = Ok(l.SetTeam(1, 0));
        Assert.Equal("At least two teams are needed.", l.WhyNotStart());
        l = Ok(l.SetTeam(1, 1));
        Assert.Equal("Travis isn't ready.", l.WhyNotStart());
        l = Ok(Ok(l.SetArmy(0, Small, cards)).SetReady(0, true, cards));
        Assert.Equal("Mara isn't ready.", l.WhyNotStart());
        l = Ok(Ok(l.SetArmy(1, Small, cards)).SetReady(1, true, cards));
        Assert.Null(l.WhyNotStart());
    }

    [Fact]
    public void WhyNotStart_TooManySeatsForTheMap()
    {
        var l = Ok(Ok(New().Join("Mara", 5)).SetKind(2, SeatKind.Computer));
        l = Ok(l.SetMap("tiny", "Tiny", TwoZoneJson));
        Assert.Equal("Tiny has only 2 start zones.", l.WhyNotStart());
    }

    [Fact]
    public void StartZones_FollowSeatOrder_SkippingClosed()
    {
        var l = Ok(Ok(New().Join("Mara", 5)).SetKind(3, SeatKind.Computer));
        Assert.Equal(0, l.ZoneOf(0));
        Assert.Equal(1, l.ZoneOf(1));
        Assert.Null(l.ZoneOf(2));
        Assert.Equal(2, l.ZoneOf(3));
    }

    [Fact]
    public void ViewFor_HidesOtherArmiesUnlessShown()
    {
        var cards = TestData.Cards;
        var l = Ok(Ok(Ok(New().Join("Mara", 5)).SetArmy(0, Small, cards)).SetArmy(1, ["warden_halveth"], cards));
        var hidden = l.ViewFor(1).Lobby;
        Assert.Empty(hidden.Seats[0].Army);
        Assert.Equal(["warden_halveth"], hidden.Seats[1].Army.ToArray());
        var shown = Ok(l.SetArmiesShown(true)).ViewFor(1).Lobby;
        Assert.Equal(Small, shown.Seats[0].Army.ToArray());
    }

    [Fact]
    public void LobbyMessages_RoundTrip()
    {
        var l = Ok(Ok(New().Join("Mara", 5)).SetArmy(0, Small, TestData.Cards));
        var back = Assert.IsType<LobbyChanged>(Wire.Decode(Wire.Encode(new LobbyChanged(l.ViewFor(0), 0))));
        Assert.Equal(0, back.YourSeat);
        var b = back.Lobby.Lobby;
        Assert.Equal((l.MapId, l.MapName, l.BoardJson, l.ArmiesShown), (b.MapId, b.MapName, b.BoardJson, b.ArmiesShown));
        Assert.Equal(l.ZoneSizes.ToArray(), b.ZoneSizes.ToArray());
        for (int i = 0; i < l.Seats.Length; i++)
        {
            Assert.Equal(l.Seats[i] with { Army = [] }, b.Seats[i] with { Army = [] });
            Assert.Equal(l.Seats[i].Army.ToArray(), b.Seats[i].Army.ToArray());
        }
        Assert.Equal(3, Assert.IsType<TakeSeat>(Wire.Decode(Wire.Encode(new TakeSeat(3)))).Seat);
        Assert.Equal(Small, Assert.IsType<SetArmy>(Wire.Decode(Wire.Encode(new SetArmy(Small)))).CardIds);
        Assert.True(Assert.IsType<SetReady>(Wire.Decode(Wire.Encode(new SetReady(true)))).Ready);
    }

    private static readonly string[] Big = ["warden_halveth", "chainspeaker_orra", "gaol_sentinels"]; // 220 points

    [Fact]
    public void SetRules_ClearsReady()
    {
        var l = Ok(Ok(New().SetArmy(0, Small, TestData.Cards)).SetReady(0, true, TestData.Cards));
        l = Ok(l.SetRules(new MatchRules(8, 300, DraftStyle.Copies)));
        Assert.False(l.Seats[0].Ready);
        Assert.Equal(8, l.Rules.Rounds);
    }

    [Fact]
    public void SetRules_RefusesBadValues()
    {
        var bad = new MatchRules(3, 300, DraftStyle.Copies);
        Fails(New().SetRules(bad), bad.Validate()!);
        Fails(New().SetRules(new MatchRules(12, 175, DraftStyle.Copies)), new MatchRules(12, 175, DraftStyle.Copies).Validate()!);
    }

    [Fact]
    public void SetRules_ToOnePerMatch_ClearsArmies()
    {
        var l = Ok(Ok(New().Join("Mara", 5)).SetArmy(0, Small, TestData.Cards));
        l = Ok(l.SetRules(new MatchRules(12, 300, DraftStyle.OnePerArmy)));
        Assert.Equal(Small, l.Seats[0].Army.ToArray()); // other styles keep armies
        l = Ok(l.SetRules(new MatchRules(12, 300, DraftStyle.OnePerMatch)));
        Assert.All(l.Seats, s => Assert.Empty(s.Army));
    }

    [Fact]
    public void SetRules_LowerBudget_KeepsArmyButRefusesReady()
    {
        var l = Ok(New().SetArmy(0, Big, TestData.Cards));
        l = Ok(l.SetRules(new MatchRules(12, 150, DraftStyle.Copies)));
        Assert.Equal(Big, l.Seats[0].Army.ToArray());
        var (_, error) = l.SetReady(0, true, TestData.Cards);
        Assert.Contains("budget", error);
    }

    [Fact]
    public void SetArmy_UsesTheLobbysBudget()
    {
        var l = Ok(New().SetRules(new MatchRules(12, 150, DraftStyle.Copies)));
        Assert.Contains("budget is 150", l.SetArmy(0, Big, TestData.Cards).Item2);
    }

    [Fact]
    public void SetArmy_OnePerArmy_RefusesRepeat()
    {
        var l = Ok(New().SetRules(new MatchRules(12, 300, DraftStyle.OnePerArmy)));
        Assert.Contains("only once", l.SetArmy(0, ["gaol_sentinels", "gaol_sentinels"], TestData.Cards).Item2);
        Assert.Null(New().SetArmy(0, ["gaol_sentinels", "gaol_sentinels"], TestData.Cards).Item2);
    }

    [Fact]
    public void SetArmy_OnePerMatch_Refused()
    {
        var l = Ok(New().SetRules(new MatchRules(12, 300, DraftStyle.OnePerMatch)));
        Fails(l.SetArmy(0, Small, TestData.Cards), "Under one per match, armies are drafted in turns.");
    }

    [Fact]
    public void WhyNotStart_ArmyThatBreaksTheRules()
    {
        var cards = TestData.Cards;
        var l = Ok(Ok(New().SetKind(1, SeatKind.Computer)).SetArmy(1, Big, cards));
        l = Ok(Ok(l.SetArmy(0, Small, cards)).SetReady(0, true, cards));
        Assert.Null(l.WhyNotStart(cards));
        l = Ok(l.SetRules(new MatchRules(12, 200, DraftStyle.Copies)));
        l = Ok(l.SetReady(0, true, cards));
        Assert.Equal("Computer: Army costs 220, budget is 200.", l.WhyNotStart(cards));
    }

    [Fact]
    public void Lobby_RoundTripsRules()
    {
        var l = Ok(New().SetRules(new MatchRules(9, 450, DraftStyle.OnePerArmy)));
        var back = Assert.IsType<LobbyChanged>(Wire.Decode(Wire.Encode(new LobbyChanged(l.ViewFor(0), 0))));
        Assert.Equal(l.Rules, back.Lobby.Lobby.Rules);
    }

    private static readonly MatchRules TurnRules = new(12, 300, DraftStyle.OnePerMatch);

    /// <summary>Host and Mara seated, one per match.</summary>
    private static Lobby TurnLobby() => Ok(Ok(New().Join("Mara", 5)).SetRules(TurnRules));

    /// <summary>Plays the draft to its end, each seat taking its first option until it has nothing left.</summary>
    internal static Lobby PlayDraft(Lobby l)
    {
        var cards = TestData.Cards;
        while (l.TurnDraft is { Done: false } d)
        {
            int seat = d.Turn!.Value;
            var options = d.Options(seat);
            l = Ok(options.Count > 0 ? l.TurnDraftPick(seat, options[0], cards) : l.TurnDraftPass(seat, cards));
        }
        return l;
    }

    [Fact]
    public void StartTurnDraft_NeedsOnePerMatchAndSettledSeats()
    {
        var cards = TestData.Cards;
        Assert.Contains("one per match", Ok(New().Join("Mara", 5)).StartTurnDraft(cards, 1).Item2);
        Fails(Ok(New().SetRules(TurnRules)).StartTurnDraft(cards, 1), "Fill or close the open seats.");
        var l = Ok(TurnLobby().StartTurnDraft(cards, 1));
        Assert.NotNull(l.TurnDraft);
        Assert.Equal([0, 1], l.TurnDraft!.Seats.Select(s => s.Seat).Order());
        Assert.Equal(l.ZoneSizes[0], l.TurnDraft.Seats.First(s => s.Seat == 0).ZoneSize);
    }

    [Fact]
    public void TurnDraft_Done_SetsArmies()
    {
        var l = PlayDraft(Ok(TurnLobby().StartTurnDraft(TestData.Cards, 3)));
        Assert.True(l.TurnDraft!.Done);
        Assert.All(l.Seats.Where(s => s.Occupied), s => Assert.NotEmpty(s.Army));
        Assert.Empty(l.Seats[0].Army.Intersect(l.Seats[1].Army));
        Assert.Equal(l.TurnDraft.PicksOf(1).Order(), l.Seats[1].Army.Order());
    }

    [Fact]
    public void SetRules_DuringDraft_Cancels()
    {
        var l = Ok(TurnLobby().StartTurnDraft(TestData.Cards, 1));
        l = Ok(l.SetRules(TurnRules with { Rounds = 8 }));
        Assert.Null(l.TurnDraft);
        var done = PlayDraft(Ok(TurnLobby().StartTurnDraft(TestData.Cards, 1)));
        var changed = Ok(done.SetMap("ridge", "Chainridge", RidgeJson));
        Assert.Null(changed.TurnDraft);
        Assert.All(changed.Seats, s => Assert.Empty(s.Army));
    }

    [Fact]
    public void Leave_DuringDraft_CancelsAndClearsArmies()
    {
        var cards = TestData.Cards;
        var l = Ok(TurnLobby().StartTurnDraft(cards, 2));
        l = Ok(l.TurnDraftPick(l.TurnDraft!.Turn!.Value, l.TurnDraft.Options(l.TurnDraft.Turn.Value)[0], cards));
        l = Ok(l.Leave(5));
        Assert.Null(l.TurnDraft);
        Assert.All(l.Seats, s => Assert.Empty(s.Army));
        Assert.Equal(SeatKind.Open, l.Seats[1].Kind);
    }

    [Fact]
    public void WhyNotStart_OnePerMatch_NeedsFinishedDraft()
    {
        var cards = TestData.Cards;
        var l = TurnLobby();
        Assert.Equal("Draft the armies first.", l.WhyNotStart());
        Fails(l.SetReady(0, true, cards), "Draft the armies first.");
        l = Ok(l.StartTurnDraft(cards, 4));
        Assert.Equal("Draft the armies first.", l.WhyNotStart());
        l = PlayDraft(l);
        l = Ok(Ok(l.SetReady(0, true, cards)).SetReady(1, true, cards));
        Assert.Null(l.WhyNotStart(cards));
    }

    [Fact]
    public void ViewFor_OnePerMatch_ShowsEveryArmy()
    {
        var l = PlayDraft(Ok(TurnLobby().StartTurnDraft(TestData.Cards, 3)));
        Assert.NotEmpty(l.ViewFor(1).Lobby.Seats[0].Army);
    }

    [Fact]
    public void Lobby_RoundTripsTurnDraft()
    {
        var cards = TestData.Cards;
        var l = Ok(TurnLobby().StartTurnDraft(cards, 6));
        for (int i = 0; i < 3; i++)
            l = Ok(l.TurnDraftPick(l.TurnDraft!.Turn!.Value, l.TurnDraft.Options(l.TurnDraft.Turn.Value)[^1], cards));
        var back = Assert.IsType<LobbyChanged>(Wire.Decode(Wire.Encode(new LobbyChanged(l.ViewFor(1), 1)), cards)).Lobby.Lobby.TurnDraft!;
        Assert.Equal(l.TurnDraft!.Turn, back.Turn);
        Assert.Equal(l.TurnDraft.Taken.OrderBy(kv => kv.Key), back.Taken.OrderBy(kv => kv.Key));
        foreach (int seat in new[] { 0, 1 }) Assert.Equal(l.TurnDraft.PicksOf(seat).ToArray(), back.PicksOf(seat).ToArray());
        Assert.Null(Assert.IsType<LobbyChanged>(Wire.Decode(Wire.Encode(new LobbyChanged(TurnLobby().ViewFor(0), 0)))).Lobby.Lobby.TurnDraft);
        Assert.Equal("c1", Assert.IsType<DraftPick>(Wire.Decode(Wire.Encode(new DraftPick("c1")))).CardId);
        Assert.IsType<DraftPass>(Wire.Decode(Wire.Encode(new DraftPass())));
    }
}

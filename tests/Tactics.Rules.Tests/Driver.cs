using System.Text.Json;

namespace Tactics.Rules.Tests;
using static TestGames;

/// <summary>Drives a game through commands in tests.</summary>
internal static class Driver
{
    public static string U(int seat, string card) => $"{seat}:{card}";

    public static List<GameEvent> Do(ref GameState s, Command c)
    {
        var r = GameRules.Apply(s, c);
        Assert.True(r.Ok, $"{c} rejected: {r.Error}");
        s = r.State;
        return r.Events.ToList();
    }

    public static void Reject(GameState s, Command c)
    {
        var r = GameRules.Apply(s, c);
        Assert.False(r.Ok, $"{c} should have been rejected");
        Assert.NotNull(r.Error);
        Assert.Same(s, r.State);
        Assert.Empty(r.Events);
    }

    /// <summary>Submits orders: each player's three markers on the given card (per seat).</summary>
    public static List<GameEvent> AllOrders(ref GameState s, params string[][] cardsPerSeat)
    {
        var events = new List<GameEvent>();
        for (int i = 0; i < cardsPerSeat.Length; i++)
        {
            if (cardsPerSeat[i] is null) continue;
            events.AddRange(Do(ref s, new AssignOrders(P(i), cardsPerSeat[i].Select(c => U(i, c)).ToList())));
        }
        return events;
    }

    public static string[] Three(string card) => new[] { card, card, card };

    /// <summary>Ends activations until the given player is active (within the current round).</summary>
    public static List<GameEvent> EndUntilActive(ref GameState s, PlayerId p)
    {
        var events = new List<GameEvent>();
        while (s.Phase == Phase.Turns && s.ActivePlayer != p)
            events.AddRange(Do(ref s, new EndActivation(s.ActivePlayer)));
        return events;
    }

    public static string Json(IEnumerable<GameEvent> events) =>
        string.Join("\n", events.Select(e => e.GetType().Name + JsonSerializer.Serialize((object)e)));
}

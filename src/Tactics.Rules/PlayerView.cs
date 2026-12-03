using System.Collections.Immutable;

namespace Tactics.Rules;

/// <summary>What one player is allowed to see: other players' unrevealed orders are blanked, and dice can't be predicted.</summary>
public static class PlayerView
{
    public const string Hidden = "";

    public static GameState For(GameState s, PlayerId viewer)
    {
        var orders = s.Orders.ToImmutableDictionary(
            kv => kv.Key,
            kv => kv.Key == viewer
                ? kv.Value
                : kv.Value.Select((id, k) => k < s.RevealedCount.GetValueOrDefault(kv.Key) ? id : Hidden).ToImmutableArray());
        return s with { Orders = orders, Rng = new Rng(0) };
    }
}

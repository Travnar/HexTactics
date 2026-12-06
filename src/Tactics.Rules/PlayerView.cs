using System.Collections.Immutable;

namespace Tactics.Rules;

/// <summary>
/// What one player is allowed to see: opponents' unrevealed orders and Feints and every unopened coffer's face are
/// blanked, and dice can't be predicted. Teammates see each other's orders and Feints, so allies can plan together.
/// Where the face-down markers sit is open to everyone once turns begin (<see cref="FaceDown"/>).
/// </summary>
public static class PlayerView
{
    public const string Hidden = "";

    public static GameState For(GameState s, PlayerId viewer)
    {
        var orders = s.Orders.ToImmutableDictionary(
            kv => kv.Key,
            kv => s.TeamOf(kv.Key) == s.TeamOf(viewer)
                ? kv.Value
                : kv.Value.Select((id, k) => k < s.RevealedCount.GetValueOrDefault(kv.Key) ? id : Hidden).ToImmutableArray());
        var feints = s.Feints.Where(kv => s.TeamOf(kv.Key) == s.TeamOf(viewer)).ToImmutableDictionary();
        var coffers = s.Coffers.ToImmutableDictionary(kv => kv.Key, _ => CofferFace.Unknown);
        return s with { Orders = orders, Feints = feints, Coffers = coffers, Rng = new Rng(0) };
    }

    /// <summary>
    /// The units under <paramref name="owner"/>'s markers still face down this round, the Feint among them, sorted by unit id
    /// so nothing tells which is which. Empty until every order is in and turns begin.
    /// </summary>
    public static IReadOnlyList<string> FaceDown(GameState s, PlayerId owner)
    {
        if (s.Phase != Phase.Turns || !s.Orders.TryGetValue(owner, out var orders)) return Array.Empty<string>();
        var down = orders.Skip(s.RevealedCount.GetValueOrDefault(owner)).ToList();
        if (s.Feints.TryGetValue(owner, out var feint)) down.Add(feint);
        return down.OrderBy(id => id, StringComparer.Ordinal).ToList();
    }
}

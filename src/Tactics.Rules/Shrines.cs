namespace Tactics.Rules;

/// <summary>
/// Shrines (see <see cref="Shrine"/>): who holds each one, and what the held shrines give a player's team. A shrine is
/// held by the team of the figure standing on it, and only while it stands there.
/// </summary>
public static class Shrines
{
    /// <summary>The team holding the shrine on <paramref name="hex"/>, or null if it isn't a shrine or no figure stands on it.</summary>
    public static TeamId? Holder(GameState s, Hex hex)
    {
        if (!s.Board.TryGetTile(hex, out var t) || t.Shrine == Shrine.None) return null;
        return s.FigureAt(hex) is { } f ? s.TeamOf(s.OwnerOf(f)) : null;
    }

    /// <summary>How many shrines of <paramref name="kind"/> the team of <paramref name="player"/> holds.</summary>
    public static int Held(GameState s, PlayerId player, Shrine kind)
    {
        var team = s.TeamOf(player);
        return s.Figures.Values.Where(f => s.TeamOf(s.OwnerOf(f)) == team)
            .Sum(f => f.Footprint.Count(h => s.Board.TryGetTile(h, out var t) && t.Shrine == kind));
    }

    /// <summary>The shrine's dice or move points for <paramref name="player"/>'s team: <see cref="Constants.ShrineBonus"/> per shrine held.</summary>
    public static int Bonus(GameState s, PlayerId player, Shrine kind) => Held(s, player, kind) * Constants.ShrineBonus;

    /// <summary>After a figure arrives on a hex by a move or a pull: if it is alive on a shrine, its team now holds it.</summary>
    internal static GameState ClaimIfOnShrine(GameState s, int figureId, List<GameEvent> events)
    {
        if (s.Phase == Phase.GameOver || !s.Figures.TryGetValue(figureId, out var f)) return s;
        foreach (var h in f.Footprint)
            if (s.Board.TryGetTile(h, out var t) && t.Shrine != Shrine.None)
                events.Add(new ShrineClaimed(figureId, h, t.Shrine));
        return s;
    }
}

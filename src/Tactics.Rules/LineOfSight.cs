namespace Tactics.Rules;

public static class LineOfSight
{
    /// <summary>
    /// True if nothing blocks the straight line between the two hexes. An intermediate hex blocks if it holds
    /// a figure or a feature (tree, boulder, mountain peak), or its column is taller than both endpoints. Holes never block.
    /// </summary>
    public static bool Has(GameState s, Hex from, Hex to) => Has(s, from, to, -1, -1);

    /// <summary>
    /// Whether two figures can see each other: some hex of one has a clear line to some hex of the other. Neither figure
    /// blocks its own line, so a large figure's tail never hides its head.
    /// </summary>
    public static bool Between(GameState s, Figure a, Figure b) =>
        a.Footprint.Any(ha => b.Footprint.Any(hb => Has(s, ha, hb, a.Id, b.Id)));

    /// <summary>The line from one hex of <paramref name="a"/> to one of <paramref name="b"/>, ignoring both figures.</summary>
    private static bool Has(GameState s, Hex from, Hex to, int a, int b)
    {
        int eye = Math.Max(s.HeightAt(from), s.HeightAt(to));
        var line = Hex.Line(from, to);
        for (int i = 1; i < line.Count - 1; i++)
        {
            var h = line[i];
            if (s.FigureAt(h) is { } blocker && blocker.Id != a && blocker.Id != b) return false;
            if (s.Board.TryGetTile(h, out var t) && (t.Feature != Feature.None || t.Height > eye)) return false;
        }
        return true;
    }
}

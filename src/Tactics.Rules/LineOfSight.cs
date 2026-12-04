namespace Tactics.Rules;

public static class LineOfSight
{
    /// <summary>
    /// True if nothing blocks the straight line between the two hexes. An intermediate hex blocks if it holds
    /// a figure or a feature (tree, boulder, mountain peak), or its column is taller than both endpoints. Holes never block.
    /// </summary>
    public static bool Has(GameState s, Hex from, Hex to)
    {
        int eye = Math.Max(s.HeightAt(from), s.HeightAt(to));
        var line = Hex.Line(from, to);
        for (int i = 1; i < line.Count - 1; i++)
        {
            var h = line[i];
            if (s.FigureAt(h) is not null) return false;
            if (s.Board.TryGetTile(h, out var t) && (t.Feature != Feature.None || t.Height > eye)) return false;
        }
        return true;
    }
}

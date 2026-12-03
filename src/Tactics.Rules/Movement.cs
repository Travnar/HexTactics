namespace Tactics.Rules;

public static class Movement
{
    public static int StepCost(int fromHeight, int toHeight) => 1 + Math.Max(0, toHeight - fromHeight);

    /// <summary>Whether a figure may take one step (ignoring move points). A leap step ignores the Climb limit.</summary>
    public static bool CanStep(GameState s, Figure f, Hex from, Hex to, bool leapStep)
    {
        if (from.DistanceTo(to) != 1) return false;
        if (!s.Board.TryGetTile(to, out var tile)) return false;
        var occupant = s.FigureAt(to);
        if (occupant is not null && occupant.Id != f.Id && s.AreEnemies(s.OwnerOf(occupant), s.OwnerOf(f))) return false;
        int gain = tile.Height - s.HeightAt(from);
        return leapStep || gain <= s.CardOf(f).Climb;
    }

    /// <summary>
    /// Every hex the figure can end its move on, mapped to the best path there (excluding the start hex).
    /// "Best" means fewest disengage strikes, then fewest move points, then no Leap, with ties broken by lower (Q, R).
    /// With <paramref name="useLeap"/>, at most one step on the path may ignore climb cost and the Climb limit.
    /// </summary>
    public static IReadOnlyDictionary<Hex, IReadOnlyList<Hex>> Reachable(GameState s, int figureId, bool useLeap)
    {
        var f = s.Figures[figureId];
        var card = s.CardOf(f);
        int budget = card.Move;
        bool countStrikes = !Abilities.IgnoresDisengage(card);

        // Labels are (hex, leap used, move points spent); each keeps the fewest strikes found and its predecessor.
        // Steps always cost at least 1, so processing labels in order of points spent is exact.
        var start = new Node(f.Hex, false, 0);
        var strikes = new Dictionary<Node, int> { [start] = 0 };
        var prev = new Dictionary<Node, Node>();
        var byCost = new List<Node>[budget + 1];
        for (int i = 0; i <= budget; i++) byCost[i] = new List<Node>();
        byCost[0].Add(start);

        for (int c = 0; c <= budget; c++)
        {
            foreach (var node in byCost[c].OrderBy(n => n.Hex.Q).ThenBy(n => n.Hex.R).ThenBy(n => n.LeapUsed))
            {
                // Entering water ends movement.
                if (node != start && s.Board.Tiles[node.Hex].Terrain == Terrain.Water) continue;
                int fromH = s.HeightAt(node.Hex);
                foreach (var dir in Hex.Directions)
                {
                    var to = node.Hex + dir;
                    if (!s.Board.TryGetTile(to, out var tile)) continue;
                    int stepStrikes = countStrikes ? Disengage.StrikersForStep(s, f, node.Hex, to).Count : 0;
                    if (CanStep(s, f, node.Hex, to, leapStep: false))
                        Relax(new Node(to, node.LeapUsed, c + StepCost(fromH, tile.Height)), node, stepStrikes);
                    if (useLeap && !node.LeapUsed && CanStep(s, f, node.Hex, to, leapStep: true))
                        Relax(new Node(to, true, c + 1), node, stepStrikes);
                }
            }
        }

        void Relax(Node next, Node from, int stepStrikes)
        {
            if (next.Cost > budget) return;
            int total = strikes[from] + stepStrikes;
            if (strikes.TryGetValue(next, out var old)) { if (old <= total) return; }
            else byCost[next.Cost].Add(next);
            strikes[next] = total;
            prev[next] = from;
        }

        var best = new Dictionary<Hex, Node>();
        foreach (var (node, n) in strikes)
        {
            if (node.Hex == f.Hex) continue;
            var occupant = s.FigureAt(node.Hex);
            if (occupant is not null && occupant.Id != f.Id) continue; // can pass, not end
            if (!best.TryGetValue(node.Hex, out var b) || Better(node, n, b, strikes[b])) best[node.Hex] = node;
        }

        var result = new Dictionary<Hex, IReadOnlyList<Hex>>();
        foreach (var (hex, node) in best)
        {
            var path = new List<Hex>();
            for (var n = node; n != start; n = prev[n]) path.Add(n.Hex);
            path.Reverse();
            result[hex] = path;
        }
        return result;
    }

    private static bool Better(Node a, int aStrikes, Node b, int bStrikes)
    {
        if (aStrikes != bStrikes) return aStrikes < bStrikes;
        if (a.Cost != b.Cost) return a.Cost < b.Cost;
        return !a.LeapUsed && b.LeapUsed;
    }

    private readonly record struct Node(Hex Hex, bool LeapUsed, int Cost);
}

public static class Disengage
{
    /// <summary>Ids of enemy figures adjacent to <paramref name="from"/> but not to <paramref name="to"/>, ascending.</summary>
    public static IReadOnlyList<int> StrikersForStep(GameState s, Figure mover, Hex from, Hex to)
    {
        var owner = s.OwnerOf(mover);
        return s.Figures.Values
            .Where(e => e.Id != mover.Id && s.AreEnemies(s.OwnerOf(e), owner))
            .Where(e => e.Hex.DistanceTo(from) == 1 && e.Hex.DistanceTo(to) != 1)
            .Select(e => e.Id)
            .OrderBy(id => id)
            .ToList();
    }
}

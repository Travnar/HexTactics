namespace Tactics.Rules;

/// <summary>Checks that a map is playable. Works for any number of start zones.</summary>
public static class MapValidator
{
    public const int MaxSize = 24;
    public const int MinZones = 2;
    public const int MinZoneHexes = 4;

    /// <summary>Every problem with the map, in a fixed order; empty when the map is playable.</summary>
    public static IReadOnlyList<string> Problems(Board board)
    {
        var problems = new List<string>();
        var zones = board.StartZones;

        if (board.Tiles.Count > 0)
        {
            var offsets = board.Tiles.Keys.Select(h => h.ToOffsetOddR()).ToList();
            int width = offsets.Max(o => o.col) - offsets.Min(o => o.col) + 1;
            int height = offsets.Max(o => o.row) - offsets.Min(o => o.row) + 1;
            if (width > MaxSize || height > MaxSize)
                problems.Add($"Map is larger than {MaxSize}×{MaxSize}.");
        }

        if (zones.Count < MinZones)
            problems.Add($"Map needs at least {MinZones} start zones.");

        for (int i = 0; i < zones.Count; i++)
        {
            int count = zones[i].Distinct().Count();
            if (count < MinZoneHexes)
                problems.Add($"Start zone {i + 1} has only {count} hexes; it needs at least {MinZoneHexes}.");
        }

        for (int i = 0; i < zones.Count; i++)
            if (zones[i].Any(h => !board.Tiles.ContainsKey(h)))
                problems.Add($"Start zone {i + 1} includes a hex that isn't on the map.");

        for (int i = 0; i < zones.Count; i++)
        for (int j = i + 1; j < zones.Count; j++)
            if (zones[i].Intersect(zones[j]).Any())
                problems.Add($"Start zones {i + 1} and {j + 1} overlap.");

        for (int i = 0; i < zones.Count; i++)
            if (zones[i].Any(h => board.TryGetTile(h, out var t) && !IsStartable(t)))
                problems.Add($"Start zone {i + 1} includes water, lava or a tree, boulder or mountain peak.");

        if (board.Tiles.Values.Any(t => t.Shrine != Shrine.None && !IsStartable(t)))
            problems.Add("A shrine stands on water, lava or a tree, boulder or mountain peak; it must be on open ground.");

        if (board.Tiles.Values.Any(t => t.Coffer && !IsStartable(t)))
            problems.Add("A coffer stands on water, lava or a tree, boulder or mountain peak; it must be on open ground.");

        if (board.Tiles.Values.Any(t => t.Coffer && zones.Any(z => z.Contains(t.Hex))))
            problems.Add("A coffer stands in a start zone; figures would start on it unopened.");

        // Connection: every zone with an open (feature-free) hex must share an open region with the
        // first such zone. Zones with no open hex are skipped; their tile problem is already reported.
        int seed = -1;
        for (int i = 0; i < zones.Count && seed < 0; i++)
            if (zones[i].Any(h => IsOpen(board, h))) seed = i;
        if (seed >= 0)
        {
            var reached = FloodOpen(board, zones[seed]);
            for (int j = seed + 1; j < zones.Count; j++)
                if (zones[j].Any(h => IsOpen(board, h)) && !zones[j].Any(reached.Contains))
                    problems.Add($"Start zones {seed + 1} and {j + 1} aren't connected.");
        }

        return problems;
    }

    private static bool IsStartable(Tile t) =>
        t.Feature == Feature.None && t.Terrain != Terrain.Water && t.Terrain != Terrain.Lava;

    private static bool IsOpen(Board board, Hex h) => board.TryGetTile(h, out var t) && t.Feature == Feature.None;

    /// <summary>All feature-free tiles reachable from the zone's feature-free tiles, ignoring height and terrain.</summary>
    private static HashSet<Hex> FloodOpen(Board board, IReadOnlyList<Hex> seeds)
    {
        bool Open(Hex h) => IsOpen(board, h);
        var seen = new HashSet<Hex>(seeds.Where(Open));
        var queue = new Queue<Hex>(seen);
        while (queue.Count > 0)
        {
            var h = queue.Dequeue();
            foreach (var d in Hex.Directions)
            {
                var n = h + d;
                if (Open(n) && seen.Add(n)) queue.Enqueue(n);
            }
        }
        return seen;
    }
}

using System.Text.Json;

namespace Tactics.Rules;

/// <summary>
/// Loads a map from JSON. Rows are "odd-r" offset rows; "heights" holds digits 0-4 ('.' = hole),
/// "terrain" holds G/R/W, "startZones" is a list of zones, each a list of [col,row] pairs.
/// </summary>
public static class BoardLoader
{
    public const int MaxHeight = 4;

    private sealed class MapDto
    {
        public string? name { get; set; }
        public List<string>? heights { get; set; }
        public List<string>? terrain { get; set; }
        public List<List<int[]>>? startZones { get; set; }
    }

    public static Board FromJson(string json)
    {
        var dto = JsonSerializer.Deserialize<MapDto>(json) ?? throw new FormatException("Empty map.");
        var heights = dto.heights ?? throw new FormatException("Map has no heights.");
        var terrain = dto.terrain ?? throw new FormatException("Map has no terrain.");
        if (heights.Count == 0 || heights.Count != terrain.Count)
            throw new FormatException("heights and terrain must have the same non-zero number of rows.");
        int width = heights[0].Length;

        var tiles = new Dictionary<Hex, Tile>();
        for (int row = 0; row < heights.Count; row++)
        {
            if (heights[row].Length != width || terrain[row].Length != width)
                throw new FormatException($"Row {row} has the wrong length.");
            for (int col = 0; col < width; col++)
            {
                char hc = heights[row][col];
                if (hc == '.') continue;
                if (hc < '0' || hc > (char)('0' + MaxHeight))
                    throw new FormatException($"Bad height '{hc}' at ({col},{row}).");
                var t = terrain[row][col] switch
                {
                    'G' => Terrain.Ground,
                    'R' => Terrain.Rock,
                    'W' => Terrain.Water,
                    var c => throw new FormatException($"Bad terrain '{c}' at ({col},{row})."),
                };
                var hex = Hex.FromOffsetOddR(col, row);
                tiles[hex] = new Tile(hex, hc - '0', t);
            }
        }

        var zones = new List<IReadOnlyList<Hex>>();
        foreach (var zone in dto.startZones ?? new())
        {
            var list = new List<Hex>();
            foreach (var pair in zone)
            {
                if (pair.Length != 2) throw new FormatException("Start zone entries must be [col,row].");
                var hex = Hex.FromOffsetOddR(pair[0], pair[1]);
                if (!tiles.ContainsKey(hex))
                    throw new FormatException($"Start zone hex ({pair[0]},{pair[1]}) is not on the board.");
                list.Add(hex);
            }
            zones.Add(list);
        }

        return new Board(dto.name ?? "Unnamed", tiles, zones);
    }
}

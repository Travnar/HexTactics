using System.Text.Json;

namespace Tactics.Rules;

/// <summary>
/// Loads a map from JSON. Rows are "odd-r" offset rows; "heights" holds digits 0-6 ('.' = hole),
/// "terrain" holds G/R/W/L/I, the optional "features" holds ./T/B/M (none, tree, boulder, mountain), the optional
/// "shrines" holds ./E/I/W/C (none, Ember, Iron, Wind, a sealed coffer),
/// "startZones" is a list of zones, each a list of [col,row] pairs.
/// </summary>
public static class BoardLoader
{
    public const int MaxHeight = 6;

    private sealed class MapDto
    {
        public string? name { get; set; }
        public List<string>? heights { get; set; }
        public List<string>? terrain { get; set; }
        public List<string>? features { get; set; }
        public List<string>? shrines { get; set; }
        public List<List<int[]>>? startZones { get; set; }
    }

    internal static Terrain? TerrainFromLetter(char c) => c switch
    {
        'G' => Terrain.Ground,
        'R' => Terrain.Rock,
        'W' => Terrain.Water,
        'L' => Terrain.Lava,
        'I' => Terrain.Ice,
        _ => null,
    };

    internal static char TerrainLetter(Terrain t) => t switch
    {
        Terrain.Ground => 'G',
        Terrain.Rock => 'R',
        Terrain.Water => 'W',
        Terrain.Lava => 'L',
        Terrain.Ice => 'I',
        _ => throw new ArgumentOutOfRangeException(nameof(t)),
    };

    internal static Feature? FeatureFromLetter(char c) => c switch
    {
        '.' => Feature.None,
        'T' => Feature.Tree,
        'B' => Feature.Boulder,
        'M' => Feature.Mountain,
        _ => null,
    };

    internal static char FeatureLetter(Feature f) => f switch
    {
        Feature.None => '.',
        Feature.Tree => 'T',
        Feature.Boulder => 'B',
        Feature.Mountain => 'M',
        _ => throw new ArgumentOutOfRangeException(nameof(f)),
    };

    /// <summary>A sealed coffer's letter in the "shrines" rows.</summary>
    internal const char CofferLetter = 'C';

    internal static Shrine? ShrineFromLetter(char c) => c switch
    {
        '.' => Shrine.None,
        'E' => Shrine.Ember,
        'I' => Shrine.Iron,
        'W' => Shrine.Wind,
        _ => null,
    };

    internal static char ShrineLetter(Shrine s) => s switch
    {
        Shrine.None => '.',
        Shrine.Ember => 'E',
        Shrine.Iron => 'I',
        Shrine.Wind => 'W',
        _ => throw new ArgumentOutOfRangeException(nameof(s)),
    };

    public static Board FromJson(string json)
    {
        MapDto dto;
        try { dto = JsonSerializer.Deserialize<MapDto>(json) ?? throw new FormatException("Empty map."); }
        catch (JsonException e) { throw new FormatException($"Map is not valid JSON: {e.Message}", e); }
        var heights = dto.heights ?? throw new FormatException("Map has no heights.");
        var terrain = dto.terrain ?? throw new FormatException("Map has no terrain.");
        var features = dto.features;
        var shrines = dto.shrines;
        if (heights.Count == 0 || heights.Count != terrain.Count)
            throw new FormatException("heights and terrain must have the same non-zero number of rows.");
        if (features != null && features.Count != heights.Count)
            throw new FormatException("features must have the same number of rows as heights.");
        if (shrines != null && shrines.Count != heights.Count)
            throw new FormatException("shrines must have the same number of rows as heights.");
        int width = heights[0].Length;

        var tiles = new Dictionary<Hex, Tile>();
        for (int row = 0; row < heights.Count; row++)
        {
            if (heights[row] == null || terrain[row] == null || (features != null && features[row] == null)
                || (shrines != null && shrines[row] == null))
                throw new FormatException($"Row {row} is missing.");
            if (heights[row].Length != width || terrain[row].Length != width
                || (features != null && features[row].Length != width)
                || (shrines != null && shrines[row].Length != width))
                throw new FormatException($"Row {row} has the wrong length.");
            for (int col = 0; col < width; col++)
            {
                char hc = heights[row][col];
                if (hc == '.') continue;
                if (hc < '0' || hc > (char)('0' + MaxHeight))
                    throw new FormatException($"Bad height '{hc}' at ({col},{row}).");
                char tc = terrain[row][col];
                var t = TerrainFromLetter(tc) ?? throw new FormatException($"Bad terrain '{tc}' at ({col},{row}).");
                var f = Feature.None;
                if (features != null)
                {
                    char fc = features[row][col];
                    f = FeatureFromLetter(fc) ?? throw new FormatException($"Bad feature '{fc}' at ({col},{row}).");
                }
                var sh = Shrine.None;
                bool coffer = false;
                if (shrines != null)
                {
                    char sc = shrines[row][col];
                    coffer = sc == CofferLetter;
                    if (!coffer) sh = ShrineFromLetter(sc) ?? throw new FormatException($"Bad shrine '{sc}' at ({col},{row}).");
                }
                var hex = Hex.FromOffsetOddR(col, row);
                tiles[hex] = new Tile(hex, hc - '0', t, f, sh, coffer);
            }
        }

        var zones = new List<IReadOnlyList<Hex>>();
        foreach (var zone in dto.startZones ?? new())
        {
            var list = new List<Hex>();
            foreach (var pair in zone ?? new())
            {
                if (pair == null || pair.Length != 2) throw new FormatException("Start zone entries must be [col,row].");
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

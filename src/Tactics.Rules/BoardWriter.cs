using System.Text;
using System.Text.Json;

namespace Tactics.Rules;

/// <summary>
/// Writes a board as map JSON that <see cref="BoardLoader"/> reads back. The rows cover the smallest
/// odd-r offset rectangle holding every tile ('.' marks holes). Coordinates are normalized, not preserved:
/// the written rectangle starts at offset (0,0), so a reloaded board equals the original translated by
/// one axial vector (tiles and zones alike). Because an odd-r row shift is only a pure translation when it
/// is even, a board whose top tile sits on an odd row is written with one blank row above it.
/// </summary>
public static class BoardWriter
{
    public static string ToJson(Board board)
    {
        if (board.Tiles.Count == 0) throw new ArgumentException("Board has no tiles.", nameof(board));

        var offsets = board.Tiles.Keys.Select(h => h.ToOffsetOddR()).ToList();
        int minCol = offsets.Min(o => o.col), maxCol = offsets.Max(o => o.col);
        int minRow = offsets.Min(o => o.row), maxRow = offsets.Max(o => o.row);
        minRow -= minRow & 1; // keep row parity so shifting rows does not reshape the board
        int width = maxCol - minCol + 1, height = maxRow - minRow + 1;

        var heights = new List<string>();
        var terrain = new List<string>();
        var features = new List<string>();
        var shrines = new List<string>();
        for (int r = 0; r < height; r++)
        {
            var hs = new StringBuilder(width);
            var ts = new StringBuilder(width);
            var fs = new StringBuilder(width);
            var ss = new StringBuilder(width);
            for (int c = 0; c < width; c++)
            {
                if (board.TryGetTile(Hex.FromOffsetOddR(c + minCol, r + minRow), out var tile))
                {
                    hs.Append((char)('0' + tile.Height));
                    ts.Append(BoardLoader.TerrainLetter(tile.Terrain));
                    fs.Append(BoardLoader.FeatureLetter(tile.Feature));
                    ss.Append(tile.Coffer ? BoardLoader.CofferLetter : BoardLoader.ShrineLetter(tile.Shrine));
                }
                else
                {
                    hs.Append('.');
                    ts.Append('.');
                    fs.Append('.');
                    ss.Append('.');
                }
            }
            heights.Add(hs.ToString());
            terrain.Add(ts.ToString());
            features.Add(fs.ToString());
            shrines.Add(ss.ToString());
        }

        var sb = new StringBuilder();
        sb.Append("{\n");
        sb.Append(" \"name\": ").Append(JsonSerializer.Serialize(board.Name)).Append(",\n");
        AppendRows(sb, "heights", heights);
        sb.Append(",\n");
        AppendRows(sb, "terrain", terrain);
        sb.Append(",\n");
        if (board.Tiles.Values.Any(t => t.Feature != Feature.None))
        {
            AppendRows(sb, "features", features);
            sb.Append(",\n");
        }
        if (board.Tiles.Values.Any(t => t.Shrine != Shrine.None || t.Coffer))
        {
            AppendRows(sb, "shrines", shrines);
            sb.Append(",\n");
        }
        sb.Append(" \"startZones\": [");
        for (int z = 0; z < board.StartZones.Count; z++)
        {
            sb.Append(z == 0 ? "\n  [" : ",\n  [");
            var pairs = board.StartZones[z].Select(h =>
            {
                var (col, row) = h.ToOffsetOddR();
                return $"[{col - minCol},{row - minRow}]";
            });
            sb.Append(string.Join(",", pairs)).Append(']');
        }
        sb.Append(board.StartZones.Count == 0 ? "]\n" : "\n ]\n");
        sb.Append("}\n");
        return sb.ToString();
    }

    private static void AppendRows(StringBuilder sb, string key, List<string> rows)
    {
        sb.Append(" \"").Append(key).Append("\": [\n");
        for (int i = 0; i < rows.Count; i++)
            sb.Append("  \"").Append(rows[i]).Append(i + 1 < rows.Count ? "\",\n" : "\"\n");
        sb.Append(" ]");
    }
}

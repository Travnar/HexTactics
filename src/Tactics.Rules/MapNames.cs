using System.Text;

namespace Tactics.Rules;

/// <summary>
/// Turns a map's display name into the file name (without ".json") it is saved under. The result is lowercase a–z,
/// 0–9 and single '-' between parts, at most <see cref="MaxSlugLength"/> characters, so it can never hold a path
/// separator, a dot or a drive. A slug that is a built-in map id or a Windows reserved device name (con, prn, aux, nul,
/// com1–com9, lpt1–lpt9) gets "-1" added, so a saved map never overwrites or shadows a built-in one.
/// </summary>
public static class MapNames
{
    public const int MaxSlugLength = 48;
    private const string Suffix = "-1";

    private static readonly HashSet<string> Reserved = new(
        new[] { "con", "prn", "aux", "nul" }
            .Concat(Enumerable.Range(1, 9).Select(i => $"com{i}"))
            .Concat(Enumerable.Range(1, 9).Select(i => $"lpt{i}")),
        StringComparer.OrdinalIgnoreCase);

    /// <exception cref="ArgumentException">The name has no letter or digit (a–z, 0–9) in it.</exception>
    public static string Slug(string name, IReadOnlyCollection<string> builtInIds)
    {
        var sb = new StringBuilder();
        bool dash = false;
        foreach (char raw in name ?? "")
        {
            char c = char.ToLowerInvariant(raw);
            if (c is >= 'a' and <= 'z' or >= '0' and <= '9')
            {
                if (dash && sb.Length > 0) sb.Append('-');
                sb.Append(c);
                dash = false;
            }
            else dash = true;
        }
        if (sb.Length == 0) throw new ArgumentException("A map name needs at least one letter or digit.", nameof(name));

        string slug = Cap(sb.ToString(), MaxSlugLength);
        if (Reserved.Contains(slug) || builtInIds.Any(id => string.Equals(id, slug, StringComparison.OrdinalIgnoreCase)))
            slug = Cap(slug, MaxSlugLength - Suffix.Length) + Suffix;
        return slug;
    }

    /// <summary>The first <paramref name="max"/> characters, without a trailing '-'.</summary>
    private static string Cap(string slug, int max) => slug.Length <= max ? slug : slug[..max].TrimEnd('-');
}

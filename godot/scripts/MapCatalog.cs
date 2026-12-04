using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using Godot;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// One map the catalog knows: a built-in map from data/maps or a saved one from user://maps. <see cref="Board"/> is
/// null for a map that can't be played, and <see cref="Problem"/> then says why (the load error or the first validator problem).
/// </summary>
public sealed record MapEntry(string Id, string Name, bool BuiltIn, string Path, Board? Board, string? Problem)
{
    public bool Playable => Board is not null;
}

/// <summary>
/// Every map the game can play: the built-in maps in data/maps, then the user's saved maps in user://maps, each group
/// sorted by name. A map is loaded and checked with <see cref="BoardLoader"/> and <see cref="MapValidator"/>; a file that
/// fails either is listed as broken, never thrown. Ids are file names without ".json". A user map can never take a
/// built-in id: <see cref="Save"/> suffixes such a slug with "-1", and a file in user://maps with a built-in id is
/// listed as broken.
/// </summary>
public static class MapCatalog
{
    public const string DefaultId = "ridge";
    public const string UserFolder = "user://maps";

    /// <summary>The user maps folder as an absolute path.</summary>
    public static string UserDir => ProjectSettings.GlobalizePath(UserFolder);

    private static string BuiltInDir => System.IO.Path.Combine(DataPaths.Root, "maps");

    public static IReadOnlyList<MapEntry> List()
    {
        var builtIn = LoadFolder(BuiltInDir, builtIn: true, reserved: new HashSet<string>());
        var reserved = builtIn.Select(e => e.Id).ToHashSet();
        var user = LoadFolder(UserDir, builtIn: false, reserved);
        return builtIn.Concat(user).ToList();
    }

    /// <summary>The map with this id, or null if there is none (it may still be broken: check <see cref="MapEntry.Playable"/>).</summary>
    public static MapEntry? Find(string id) => List().FirstOrDefault(e => e.Id == id);

    private static List<MapEntry> LoadFolder(string dir, bool builtIn, HashSet<string> reserved)
    {
        string[] files;
        try { files = Directory.Exists(dir) ? Directory.GetFiles(dir, "*.json") : Array.Empty<string>(); }
        catch (Exception e)
        {
            GD.PrintErr($"Can't read the maps folder {dir}: {e.Message}");
            return new List<MapEntry>();
        }
        return files.Select(f => Load(f, builtIn, reserved))
            .OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(e => e.Id, StringComparer.Ordinal)
            .ToList();
    }

    private static MapEntry Load(string path, bool builtIn, HashSet<string> reserved)
    {
        string id = System.IO.Path.GetFileNameWithoutExtension(path);
        if (reserved.Contains(id))
            return new MapEntry(id, id, builtIn, path, null, "A user map can't use the same file name as a built-in map.");
        try
        {
            var board = BoardLoader.FromJson(File.ReadAllText(path));
            string name = string.IsNullOrWhiteSpace(board.Name) ? id : board.Name;
            var problems = MapValidator.Problems(board);
            return problems.Count > 0
                ? new MapEntry(id, name, builtIn, path, null, problems[0])
                : new MapEntry(id, name, builtIn, path, board, null);
        }
        catch (Exception e)
        {
            // Unreadable JSON, a bad letter, a zero-byte file, a locked file: listed as broken, never thrown.
            return new MapEntry(id, id, builtIn, path, null, e.Message);
        }
    }

    /// <summary>
    /// The file name a map called <paramref name="name"/> is saved under: lowercase a–z, 0–9 and '-', with every other
    /// run of characters turned into one '-' and no '-' at either end. Empty when nothing is left.
    /// </summary>
    public static string Slug(string name)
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
        return sb.ToString();
    }

    /// <summary>
    /// Saves <paramref name="board"/> as a user map called <paramref name="name"/>, in user://maps/&lt;slug&gt;.json
    /// (creating the folder), overwriting a user map with the same slug. A slug that is a built-in id gets "-1" added,
    /// so a built-in map is never overwritten or shadowed. The board must pass <see cref="MapValidator"/>; the written
    /// copy is rebased to offset (0,0) by <see cref="BoardWriter"/>.
    /// </summary>
    /// <exception cref="ArgumentException">The name has no letters or digits, or the board has validator problems.</exception>
    public static MapEntry Save(Board board, string name)
    {
        name = (name ?? "").Trim();
        string slug = Slug(name);
        if (slug.Length == 0) throw new ArgumentException("A map name needs at least one letter or digit.", nameof(name));
        var problems = MapValidator.Problems(board);
        if (problems.Count > 0) throw new ArgumentException(problems[0], nameof(board));

        var builtInIds = Directory.Exists(BuiltInDir)
            ? Directory.GetFiles(BuiltInDir, "*.json").Select(System.IO.Path.GetFileNameWithoutExtension).ToHashSet()
            : new HashSet<string?>();
        if (builtInIds.Contains(slug)) slug += "-1";

        string dir = System.IO.Path.GetFullPath(UserDir);
        string path = System.IO.Path.GetFullPath(System.IO.Path.Combine(dir, slug + ".json"));
        // The slug can't hold separators or dots, but check anyway: nothing is ever written outside user://maps.
        if (!string.Equals(System.IO.Path.GetDirectoryName(path), dir.TrimEnd(System.IO.Path.DirectorySeparatorChar, System.IO.Path.AltDirectorySeparatorChar), StringComparison.OrdinalIgnoreCase))
            throw new ArgumentException($"Refusing to write outside {UserFolder}.", nameof(name));

        Directory.CreateDirectory(dir);
        var named = new Board(name, board.Tiles, board.StartZones);
        string json = BoardWriter.ToJson(named);
        File.WriteAllText(path, json);
        return new MapEntry(slug, name, false, path, BoardLoader.FromJson(json), null);
    }
}

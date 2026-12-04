using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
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
/// fails either is listed as broken, never thrown; a broken user map is shown by its file name. Ids are file names
/// without ".json". A user map can never take a built-in id: <see cref="Save"/> suffixes such a slug with "-1"
/// (<see cref="MapNames.Slug"/>), and a file in user://maps with a built-in id is listed as broken.
/// </summary>
public static class MapCatalog
{
    public const string DefaultId = "ridge";
    public const string UserFolder = "user://maps";
    /// <summary>
    /// The id of a map handed from the builder to the draft screen without being saved. It holds a '*', which no slug or
    /// file name can, so it never matches a map on disk.
    /// </summary>
    public const string UnsavedId = "*builder*";

    /// <summary>The user maps folder as an absolute path.</summary>
    public static string UserDir => ProjectSettings.GlobalizePath(UserFolder);

    private static string BuiltInDir => System.IO.Path.Combine(DataPaths.Root, "maps");

    public static IReadOnlyList<MapEntry> List()
    {
        var builtIn = LoadFolder(BuiltInDir, builtIn: true, taken: new Dictionary<string, string>());
        // A user file can't take a built-in id; the built-in's display name goes into the reason.
        var taken = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        foreach (var e in builtIn) taken.TryAdd(e.Id, e.Name);
        var user = LoadFolder(UserDir, builtIn: false, taken);
        return builtIn.Concat(user).ToList();
    }

    /// <summary>The map with this id, or null if there is none (it may still be broken: check <see cref="MapEntry.Playable"/>).</summary>
    public static MapEntry? Find(string id) => List().FirstOrDefault(e => e.Id == id);

    /// <summary>The id <see cref="Save"/> would save a map called <paramref name="name"/> under (see <see cref="MapNames.Slug"/>).</summary>
    /// <exception cref="ArgumentException">The name has no letters or digits.</exception>
    public static string SlugFor(string name) => MapNames.Slug((name ?? "").Trim(), BuiltInIds());

    /// <summary>Whether user://maps already holds a map file with this id, which a save under it would overwrite.</summary>
    public static bool UserMapExists(string id) => File.Exists(System.IO.Path.Combine(UserDir, id + ".json"));

    private static List<string> BuiltInIds()
    {
        try
        {
            return Directory.Exists(BuiltInDir)
                ? Directory.GetFiles(BuiltInDir, "*.json").Select(f => System.IO.Path.GetFileNameWithoutExtension(f)).ToList()
                : new List<string>();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            throw new ArgumentException($"The built-in maps folder can't be read: {e.Message}", e);
        }
    }

    private static List<MapEntry> LoadFolder(string dir, bool builtIn, IReadOnlyDictionary<string, string> taken)
    {
        string[] files;
        try { files = Directory.Exists(dir) ? Directory.GetFiles(dir, "*.json") : Array.Empty<string>(); }
        catch (Exception e)
        {
            GD.PrintErr($"Can't read the maps folder {dir}: {e.Message}");
            return new List<MapEntry>();
        }
        return files.Select(f => Load(f, builtIn, taken))
            .OrderBy(e => e.Name, StringComparer.CurrentCultureIgnoreCase)
            .ThenBy(e => e.Id, StringComparer.Ordinal)
            .ToList();
    }

    private static MapEntry Load(string path, bool builtIn, IReadOnlyDictionary<string, string> taken)
    {
        string id = System.IO.Path.GetFileNameWithoutExtension(path);
        string file = System.IO.Path.GetFileName(path);
        if (taken.TryGetValue(id, out var builtInName))
            return new MapEntry(id, file, builtIn, path, null, $"The file name {file} is taken by the built-in map {builtInName}.");
        try
        {
            var board = BoardLoader.FromJson(File.ReadAllText(path));
            string name = string.IsNullOrWhiteSpace(board.Name) ? id : board.Name;
            var problems = MapValidator.Problems(board);
            // A broken user map is shown by its file name: its name inside may be the very thing that's wrong.
            return problems.Count > 0
                ? new MapEntry(id, builtIn ? name : file, builtIn, path, null, problems[0])
                : new MapEntry(id, name, builtIn, path, board, null);
        }
        catch (Exception e)
        {
            // Unreadable JSON, a bad letter, a zero-byte file, a locked file: listed as broken, never thrown.
            return new MapEntry(id, file, builtIn, path, null, e.Message);
        }
    }

    /// <summary>
    /// Saves <paramref name="board"/> as a user map called <paramref name="name"/>, in user://maps/&lt;slug&gt;.json
    /// (creating the folder), overwriting a user map with the same slug. The slug comes from <see cref="MapNames.Slug"/>:
    /// a built-in id or a Windows reserved name gets "-1" added, so a built-in map is never overwritten or shadowed.
    /// The board must pass <see cref="MapValidator"/>; the written copy is rebased to offset (0,0) by <see cref="BoardWriter"/>.
    /// </summary>
    /// <exception cref="ArgumentException">
    /// The only exception thrown: the name has no letters or digits, the board has validator problems, or the file
    /// can't be written (the message then says so plainly).
    /// </exception>
    public static MapEntry Save(Board board, string name)
    {
        name = (name ?? "").Trim();
        var problems = MapValidator.Problems(board);
        if (problems.Count > 0) throw new ArgumentException(problems[0], nameof(board));
        try
        {
            string slug = MapNames.Slug(name, BuiltInIds());

            string dir = System.IO.Path.GetFullPath(UserDir).TrimEnd(System.IO.Path.DirectorySeparatorChar, System.IO.Path.AltDirectorySeparatorChar);
            string path = System.IO.Path.GetFullPath(System.IO.Path.Combine(dir, slug + ".json"));
            // The slug can't hold separators or dots, but check anyway: nothing is ever written outside user://maps.
            if (!string.Equals(System.IO.Path.GetDirectoryName(path), dir, StringComparison.OrdinalIgnoreCase))
                throw new ArgumentException($"Refusing to write outside {UserFolder}.", nameof(name));

            Directory.CreateDirectory(dir);
            string json = BoardWriter.ToJson(new Board(name, board.Tiles, board.StartZones));
            File.WriteAllText(path, json);
            return new MapEntry(slug, name, false, path, BoardLoader.FromJson(json), null);
        }
        catch (ArgumentException) { throw; }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException or NotSupportedException or System.Security.SecurityException)
        {
            // PathTooLongException is an IOException.
            throw new ArgumentException($"The map couldn't be saved to {UserFolder}: {e.Message}", nameof(name), e);
        }
    }
}

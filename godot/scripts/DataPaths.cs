using System.IO;
using Godot;

namespace Tactics.Game;

/// <summary>
/// Finds the shared data/ folder: next to the executable in exported builds, or one level above the
/// Godot project in the editor.
/// </summary>
public static class DataPaths
{
    public static string Root
    {
        get
        {
            var exported = Path.Combine(Path.GetDirectoryName(OS.GetExecutablePath()) ?? "", "data");
            if (!OS.HasFeature("editor") && Directory.Exists(exported)) return exported;
            return Path.GetFullPath(Path.Combine(ProjectSettings.GlobalizePath("res://"), "..", "data"));
        }
    }

    public static string Read(params string[] parts) => File.ReadAllText(Path.Combine(Root, Path.Combine(parts)));
}

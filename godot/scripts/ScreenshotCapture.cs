using Godot;

namespace Tactics.Game;

/// <summary>
/// The --screenshot dev option: saves the viewport to <see cref="Path"/> after <see cref="Frames"/> frames and quits;
/// with Frames 0 it never quits, and F12 saves a numbered screenshot instead.
/// </summary>
public partial class ScreenshotCapture : Node
{
    public string Path { get; init; } = "";
    public int Frames { get; init; }
    private int _frame;

    public override void _Process(double delta)
    {
        if (Frames <= 0) return;
        if (++_frame < Frames) return;
        Save(Path);
        GetTree().Quit();
    }

    public override void _UnhandledInput(InputEvent e)
    {
        if (e is InputEventKey { Pressed: true, Keycode: Key.F12 })
            Save(Path.Replace(".png", $"-{++_frame}.png"));
    }

    private void Save(string path)
    {
        GetViewport().GetTexture().GetImage().SavePng(path);
        GD.Print($"Saved screenshot to {path}");
    }
}

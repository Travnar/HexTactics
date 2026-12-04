using Godot;

namespace Tactics.Game;

/// <summary>
/// The --screenshot dev option: saves the viewport to <see cref="Path"/> after <see cref="Frames"/> frames and quits;
/// with Frames 0 it never quits, and F12 saves a numbered screenshot instead. With <see cref="WaitFor"/>, frames are
/// counted only once that screen is up; with <see cref="WaitForEvent"/>, only once a rules event of that type has started
/// playing (see <see cref="OnEventPlayed"/>). It keeps running while the game is paused.
/// </summary>
public partial class ScreenshotCapture : Node
{
    public string Path { get; init; } = "";
    public int Frames { get; init; }
    /// <summary>The screen to wait for before counting frames, and the flow to read it from.</summary>
    public Screen? WaitFor { get; init; }
    public AppFlow? Flow { get; init; }
    /// <summary>A rules event type name (such as "AttackResolved") to wait for before counting frames, or null.</summary>
    public string? WaitForEvent { get; init; }
    private bool _eventSeen;
    private int _frame;
    private bool _reached;

    public override void _Ready() => ProcessMode = ProcessModeEnum.Always;

    public override void _Process(double delta)
    {
        if (Frames <= 0) return;
        if (WaitForEvent is not null && !_eventSeen) return;
        if (WaitFor is { } screen && Flow is not null && !_reached)
        {
            if (Flow.Current != screen) return;
            _reached = true;
        }
        if (++_frame < Frames) return;
        Save(Path);
        GetTree().Quit();
    }

    /// <summary>Called for every rules event as it starts playing.</summary>
    public void OnEventPlayed(Tactics.Rules.GameEvent e)
    {
        if (WaitForEvent is not null && e.GetType().Name == WaitForEvent) _eventSeen = true;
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

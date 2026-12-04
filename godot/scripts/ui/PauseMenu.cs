using System;
using Godot;

namespace Tactics.Game.UI;

/// <summary>The pause menu over a match: Resume, Restart match, Settings, Main menu and Quit.</summary>
public partial class PauseMenu : Control
{
    public event Action? ResumePressed;
    public event Action? RestartPressed;
    public event Action? SettingsPressed;
    public event Action? MainMenuPressed;
    public event Action? QuitPressed;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(320, 0) };
        box.AddThemeConstantOverride("separation", 10);
        box.AddChild(Ui.Heading("Paused"));
        box.AddChild(new Control { CustomMinimumSize = new Vector2(0, 6) });
        var resume = Ui.MenuButton("Resume", () => ResumePressed?.Invoke());
        box.AddChild(resume);
        box.AddChild(Ui.MenuButton("Restart match", () => RestartPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Settings", () => SettingsPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Main menu", () => MainMenuPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Quit", () => QuitPressed?.Invoke()));
        Ui.FillCentered(this, Ui.Panel(box), dim: true);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) resume.GrabFocus(); };
    }
}

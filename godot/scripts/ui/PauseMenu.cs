using System;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// The pause menu over a match: Resume, Restart match, Settings, Main menu and Quit. Online (<see cref="SetOnline"/>) the
/// match goes on behind it, so it offers Resume, Settings, How to play and Leave match, which asks first.
/// </summary>
public partial class PauseMenu : Control
{
    public event Action? ResumePressed;
    public event Action? RestartPressed;
    public event Action? SettingsPressed;
    public event Action? HowToPlayPressed;
    public event Action? MainMenuPressed;
    public event Action? QuitPressed;
    /// <summary>Leave match, confirmed.</summary>
    public event Action? LeaveMatchPressed;

    private Label _heading = null!;
    private Button _restart = null!, _howTo = null!, _mainMenu = null!, _quit = null!, _leave = null!;
    private ConfirmationDialog _confirm = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(320, 0) };
        box.AddThemeConstantOverride("separation", 10);
        _heading = Ui.Heading("Paused");
        box.AddChild(_heading);
        box.AddChild(new Control { CustomMinimumSize = new Vector2(0, 6) });
        var resume = Ui.MenuButton("Resume", () => ResumePressed?.Invoke());
        box.AddChild(resume);
        box.AddChild(_restart = Ui.MenuButton("Restart match", () => RestartPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Settings", () => SettingsPressed?.Invoke()));
        box.AddChild(_howTo = Ui.MenuButton("How to play", () => HowToPlayPressed?.Invoke()));
        box.AddChild(_mainMenu = Ui.MenuButton("Main menu", () => MainMenuPressed?.Invoke()));
        box.AddChild(_leave = Ui.MenuButton("Leave match", () => _confirm.PopupCentered()));
        box.AddChild(_quit = Ui.MenuButton("Quit", () => QuitPressed?.Invoke()));
        Ui.FillCentered(this, Ui.Panel(box), dim: true);
        _confirm = new ConfirmationDialog { Title = "Leave match", OkButtonText = "Leave", CancelButtonText = "Stay" };
        _confirm.Confirmed += () => LeaveMatchPressed?.Invoke();
        AddChild(_confirm);
        SetOnline(false, false);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) resume.GrabFocus(); };
    }

    /// <summary>Online the menu doesn't stop the match; leaving hands the seat to the computer, or (for the host) ends the match.</summary>
    public void SetOnline(bool online, bool host)
    {
        _heading.Text = online ? "Menu" : "Paused";
        _restart.Visible = !online;
        _howTo.Visible = online;
        _mainMenu.Visible = !online;
        _quit.Visible = !online;
        _leave.Visible = online;
        _confirm.DialogText = host
            ? "Leave the match? It ends for everyone, since you are the host."
            : "Leave the match? The computer will play your seat.";
    }
}

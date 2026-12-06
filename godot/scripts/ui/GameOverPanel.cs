using System;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// The result screen: Victory, Defeat or Draw over the final board, with <b>Rematch</b> and <b>Main menu</b>. Online the
/// host chooses Rematch or Back to lobby for everyone; the others wait for the host, or leave.
/// </summary>
public partial class GameOverPanel : Control
{
    /// <summary>Play again with the same armies and a new seed.</summary>
    public event Action? Rematch;
    public event Action? MainMenu;
    public event Action? BackToLobby;
    public event Action? LeaveMatch;

    private Label _title = null!, _waiting = null!;
    private RichTextLabel _detail = null!;
    private Button _rematch = null!, _mainMenu = null!, _backToLobby = null!, _leave = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(380, 0) };
        box.AddThemeConstantOverride("separation", 10);
        _title = Ui.Heading("", 44);
        box.AddChild(_title);
        _detail = Ui.Rich(16);
        box.AddChild(_detail);
        box.AddChild(new Control { CustomMinimumSize = new Vector2(0, 6) });
        _rematch = Ui.MenuButton("Rematch", () => Rematch?.Invoke());
        box.AddChild(_rematch);
        box.AddChild(_backToLobby = Ui.MenuButton("Back to lobby", () => BackToLobby?.Invoke()));
        _waiting = Ui.Label("Waiting for the host to choose a rematch or the lobby.", 15);
        _waiting.HorizontalAlignment = HorizontalAlignment.Center;
        box.AddChild(_waiting);
        box.AddChild(_leave = Ui.MenuButton("Leave match", () => LeaveMatch?.Invoke()));
        box.AddChild(_mainMenu = Ui.MenuButton("Main menu", () => MainMenu?.Invoke()));
        Ui.FillCentered(this, Ui.Panel(box), dim: true);
        SetOnline(false, false);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) (_rematch.Visible ? _rematch : _leave.Visible ? _leave : _mainMenu).GrabFocus(); };
        Visible = false;
    }

    /// <summary>Fills in the result. AppFlow shows the screen.</summary>
    public void SetResult(string title, string detailBbcode)
    {
        _title.Text = title;
        _detail.Text = $"[center]{detailBbcode}[/center]";
    }

    /// <summary>Offline: Rematch and Main menu. Online: the host gets Rematch and Back to lobby; the others wait, or leave.</summary>
    public void SetOnline(bool online, bool host)
    {
        _rematch.Visible = !online || host;
        _backToLobby.Visible = online && host;
        _waiting.Visible = online && !host;
        _leave.Visible = online && !host;
        _mainMenu.Visible = !online;
    }
}

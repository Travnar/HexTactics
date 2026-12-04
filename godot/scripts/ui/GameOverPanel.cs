using System;
using Godot;

namespace Tactics.Game.UI;

/// <summary>The result screen: Victory, Defeat or Draw over the final board, with <b>Rematch</b> and <b>Main menu</b>.</summary>
public partial class GameOverPanel : Control
{
    /// <summary>Play again with the same armies and a new seed.</summary>
    public event Action? Rematch;
    public event Action? MainMenu;

    private Label _title = null!;
    private RichTextLabel _detail = null!;
    private Button _rematch = null!;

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
        box.AddChild(Ui.MenuButton("Main menu", () => MainMenu?.Invoke()));
        Ui.FillCentered(this, Ui.Panel(box), dim: true);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) _rematch.GrabFocus(); };
        Visible = false;
    }

    /// <summary>Fills in the result. AppFlow shows the screen.</summary>
    public void SetResult(string title, string detailBbcode)
    {
        _title.Text = title;
        _detail.Text = $"[center]{detailBbcode}[/center]";
    }
}

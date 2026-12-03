using System;
using Godot;

namespace Tactics.Game.UI;

public partial class GameOverPanel : Control
{
    public event Action? PlayAgain;
    private Label _title = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(300, 0) };
        _title = Ui.Label("", 32);
        box.AddChild(_title);
        box.AddChild(Ui.Button("Play again", () => { Visible = false; PlayAgain?.Invoke(); }));
        AddChild(Ui.Panel(box));
        Visible = false;
    }

    public void Open(string title)
    {
        _title.Text = title;
        Visible = true;
    }
}

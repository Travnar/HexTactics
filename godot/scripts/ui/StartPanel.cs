using System;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>Title screen: pick a faction and start.</summary>
public partial class StartPanel : Control
{
    /// <summary>Raised with (human army id, computer army id).</summary>
    public event Action<string, string>? StartRequested;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(420, 0) };
        box.AddChild(Ui.Label(GameInfo.Title, 30));
        box.AddChild(Ui.Label("Prototype: you against the computer on Chainridge.", 15));
        box.AddChild(Ui.Button("Play the Ironbound", () => Start("ironbound", "unfettered")));
        box.AddChild(Ui.Button("Play the Unfettered", () => Start("unfettered", "ironbound")));
        box.AddChild(Ui.Label("Right-drag: orbit   Middle-drag or WASD: pan   Wheel: zoom", 13));
        AddChild(Ui.Panel(box));
    }

    private void Start(string human, string ai)
    {
        Visible = false;
        StartRequested?.Invoke(human, ai);
    }
}

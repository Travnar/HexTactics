using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>Title screen: draft your army and start.</summary>
public partial class StartPanel : Control
{
    /// <summary>Raised with the human's card ids.</summary>
    public event Action<IReadOnlyList<string>>? StartRequested;

    public DraftPanel Draft { get; private set; } = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(760, 0) };
        box.AddThemeConstantOverride("separation", 6);
        box.AddChild(Ui.Label(GameInfo.Title, 30));
        box.AddChild(Ui.Label($"Prototype: you against the computer on Chainridge. Draft an army of up to {Constants.ArmyPointBudget} points.", 15));
        Draft = new DraftPanel();
        Draft.StartRequested += Start;
        box.AddChild(Draft);
        box.AddChild(Ui.Label("Right-drag: orbit   Middle-drag or WASD: pan   Wheel: zoom", 13));
        // Centered on whatever size the screen is; the panel is tall, so it isn't placed by a fixed offset.
        // Only the panel itself takes the mouse, so the camera still works around it.
        MouseFilter = MouseFilterEnum.Ignore;
        var center = new CenterContainer { MouseFilter = MouseFilterEnum.Ignore };
        center.SetAnchorsPreset(LayoutPreset.FullRect);
        center.OffsetTop = 80; // clear of the status panel in the top-left corner
        center.AddChild(Ui.Panel(box));
        AddChild(center);
    }

    private void Start(IReadOnlyList<string> cardIds)
    {
        Visible = false;
        StartRequested?.Invoke(cardIds);
    }
}

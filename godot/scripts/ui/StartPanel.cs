using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>The draft screen: build your army and start, or go back to the title screen.</summary>
public partial class StartPanel : Control
{
    /// <summary>Raised with the human's card ids. The panel stays up; GameController hides it once the army is accepted.</summary>
    public event Action<IReadOnlyList<string>>? StartRequested;
    public event Action? BackPressed;

    public DraftPanel Draft { get; private set; } = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(760, 0) };
        box.AddThemeConstantOverride("separation", 6);
        box.AddChild(Ui.Heading("Draft your army"));
        box.AddChild(Ui.Label($"You against the computer on Chainridge. Draft an army of up to {Constants.ArmyPointBudget} points.", 15));
        Draft = new DraftPanel();
        Draft.StartRequested += ids => StartRequested?.Invoke(ids);
        box.AddChild(Draft);
        var footer = new HBoxContainer();
        var hint = Ui.Label("Right-drag: orbit   Middle-drag or WASD: pan   Wheel: zoom", 13);
        hint.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        hint.VerticalAlignment = VerticalAlignment.Center;
        footer.AddChild(hint);
        footer.AddChild(Ui.Button("Back", () => BackPressed?.Invoke()));
        box.AddChild(footer);
        // Centered on whatever size the screen is; the panel is tall, so it isn't placed by a fixed offset.
        // Only the panel itself takes the mouse, so the camera still works around it.
        MouseFilter = MouseFilterEnum.Ignore;
        var center = new CenterContainer { MouseFilter = MouseFilterEnum.Ignore };
        center.SetAnchorsPreset(LayoutPreset.FullRect);
        center.OffsetTop = 80; // clear of the status panel in the top-left corner
        center.AddChild(Ui.Panel(box));
        AddChild(center);
    }
}

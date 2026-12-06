using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>The draft screen: pick a map, build your army and start, or go back to the title screen.</summary>
public partial class StartPanel : Control
{
    /// <summary>Raised with the human's card ids. The panel stays up; GameController hides it once the army is accepted.</summary>
    public event Action<IReadOnlyList<string>>? StartRequested;
    public event Action? BackPressed;

    public DraftPanel Draft { get; private set; } = null!;

    private static readonly string OfflineIntro = $"You against the computer. Pick a map and draft an army of up to {Constants.ArmyPointBudget} points.";
    private Label _intro = null!;

    /// <summary>Drafting for an online lobby on <paramref name="mapName"/>, or (null) for a match against the computer.</summary>
    public void SetLobbyMode(string? mapName)
    {
        _intro.Text = mapName is null ? OfflineIntro
            : $"Draft an army of up to {Constants.ArmyPointBudget} points for {mapName}. Done takes it back to the lobby.";
        Draft.SetLobbyMode(mapName is not null);
    }

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(760, 0) };
        box.AddThemeConstantOverride("separation", 6);
        box.AddChild(Ui.Heading("Draft your army"));
        _intro = Ui.Label(OfflineIntro, 15);
        box.AddChild(_intro);
        Draft = new DraftPanel();
        Draft.StartRequested += ids => StartRequested?.Invoke(ids);
        box.AddChild(Draft);
        var footer = new HBoxContainer();
        var hint = Ui.Label("In a match, right-drag orbits the camera, middle-drag or WASD pans and the wheel zooms.", 13);
        hint.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        hint.VerticalAlignment = VerticalAlignment.Center;
        footer.AddChild(hint);
        footer.AddChild(Ui.Button("Back", () => BackPressed?.Invoke()));
        box.AddChild(footer);
        // Centered on whatever size the screen is; the panel is tall, so it isn't placed by a fixed offset.
        MouseFilter = MouseFilterEnum.Ignore;
        var center = new CenterContainer { MouseFilter = MouseFilterEnum.Ignore };
        center.SetAnchorsPreset(LayoutPreset.FullRect);
        center.AddChild(Ui.Panel(box));
        AddChild(center);
    }
}

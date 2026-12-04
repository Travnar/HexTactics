using System;
using Godot;

namespace Tactics.Game.UI;

/// <summary>The first screen: the game's name over the board, with Play, Map builder, How to play, Settings and Quit.</summary>
public partial class TitleScreen : Control
{
    public event Action? PlayPressed;
    public event Action? MapBuilderPressed;
    public event Action? HowToPlayPressed;
    public event Action? SettingsPressed;
    public event Action? QuitPressed;

    public override void _Ready()
    {
        SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Ignore;

        var box = new VBoxContainer { CustomMinimumSize = new Vector2(380, 0) };
        box.AddThemeConstantOverride("separation", 10);
        box.AddChild(Ui.Heading(ProjectSettings.GetSetting("application/config/name").AsString(), 44));
        var subtitle = Ui.Label("A hex tactics skirmish", 18);
        subtitle.HorizontalAlignment = HorizontalAlignment.Center;
        box.AddChild(subtitle);
        box.AddChild(new Control { CustomMinimumSize = new Vector2(0, 14) });
        var play = Ui.MenuButton("Play", () => PlayPressed?.Invoke());
        box.AddChild(play);
        box.AddChild(Ui.MenuButton("Map builder", () => MapBuilderPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("How to play", () => HowToPlayPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Settings", () => SettingsPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Quit", () => QuitPressed?.Invoke()));
        var opaque = UiTheme.PanelColor;
        opaque.A = 1f;
        var panel = Ui.Panel(box, opaque); // opaque, so nothing on the board shows through the title
        panel.SizeFlagsHorizontal = SizeFlags.ShrinkBegin;

        // A column down the left side, so the board stays in view while the camera circles it.
        var column = new VBoxContainer { Alignment = BoxContainer.AlignmentMode.Center, MouseFilter = MouseFilterEnum.Ignore };
        column.SetAnchorsAndOffsetsPreset(LayoutPreset.LeftWide);
        column.OffsetLeft = 90;
        column.OffsetRight = 90 + 420;
        column.AddChild(panel);
        AddChild(column);
        VisibilityChanged += () => { if (Visible && IsInsideTree()) play.GrabFocus(); };
    }
}

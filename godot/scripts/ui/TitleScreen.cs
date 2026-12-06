using System;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// The first screen: the logo over the slowly circling board, darkened at the edges, with Play, Map builder, How to
/// play, Settings and Quit (and Play online under Play) on a framed iron panel beneath it.
/// </summary>
public partial class TitleScreen : Control
{
    public event Action? PlayPressed;
    public event Action? PlayOnlinePressed;
    public event Action? MapBuilderPressed;
    public event Action? HowToPlayPressed;
    public event Action? SettingsPressed;
    public event Action? QuitPressed;

    private Label _message = null!;

    /// <summary>A line under the menu, such as why an online match ended; cleared when the title screen is left.</summary>
    public void ShowMessage(string? text)
    {
        _message.Text = text ?? "";
        _message.Visible = !string.IsNullOrEmpty(text);
    }

    /// <summary>The logo's width on a 1600-wide screen (it is 2048 x 768).</summary>
    private const float LogoWidth = 900f;

    public override void _Ready()
    {
        SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        MouseFilter = MouseFilterEnum.Ignore;

        // A dark vignette, so the logo and menu stand out from the board.
        var vignette = new TextureRect
        {
            Texture = GD.Load<Texture2D>("res://assets/ui/vignette.png"),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.Scale,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        vignette.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        AddChild(vignette);

        var column = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        column.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        column.AddThemeConstantOverride("separation", 0);
        AddChild(column);

        column.AddChild(new Control { CustomMinimumSize = new Vector2(0, 24), MouseFilter = MouseFilterEnum.Ignore });
        var logo = new TextureRect
        {
            Texture = GD.Load<Texture2D>("res://assets/ui/logo.png"),
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCentered,
            CustomMinimumSize = new Vector2(LogoWidth, LogoWidth * 768f / 2048f),
            SizeFlagsHorizontal = SizeFlags.ShrinkCenter,
            MouseFilter = MouseFilterEnum.Ignore,
            TextureFilter = TextureFilterEnum.LinearWithMipmaps, // shown well under its 2048 px, so keep it smooth
        };
        column.AddChild(logo);

        var box = new VBoxContainer { CustomMinimumSize = new Vector2(320, 0) };
        box.AddThemeConstantOverride("separation", 8);
        var play = Ui.MenuButton("Play", () => PlayPressed?.Invoke());
        box.AddChild(play);
        box.AddChild(Ui.MenuButton("Play online", () => PlayOnlinePressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Map builder", () => MapBuilderPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("How to play", () => HowToPlayPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Settings", () => SettingsPressed?.Invoke()));
        box.AddChild(Ui.MenuButton("Quit", () => QuitPressed?.Invoke()));
        var panel = Ui.Panel(box);
        panel.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        column.AddChild(panel);
        _message = Ui.Label("", 16);
        _message.HorizontalAlignment = HorizontalAlignment.Center;
        _message.AddThemeColorOverride("font_color", UiTheme.Problem);
        _message.Visible = false;
        column.AddChild(_message);

        VisibilityChanged += () =>
        {
            if (Visible && IsInsideTree()) play.GrabFocus();
            else if (!Visible) ShowMessage(null);
        };
    }
}

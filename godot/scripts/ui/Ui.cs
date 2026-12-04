using Godot;

namespace Tactics.Game.UI;

/// <summary>Small helpers for building plain UI in code.</summary>
internal static class Ui
{
    /// <summary>
    /// A panel around <paramref name="content"/>, styled by <see cref="UiTheme"/>. A <paramref name="bg"/> color gives it
    /// its own box (a die face, a draft row), which callers may adjust.
    /// </summary>
    public static PanelContainer Panel(Control content, Color? bg = null)
    {
        var panel = new PanelContainer();
        if (bg is { } color) panel.AddThemeStyleboxOverride("panel", UiTheme.Box(color));
        panel.AddChild(content);
        return panel;
    }

    public static Label Label(string text = "", int size = 16)
    {
        var l = new Label { Text = text, AutowrapMode = TextServer.AutowrapMode.WordSmart };
        l.AddThemeFontSizeOverride("font_size", size);
        return l;
    }

    public static RichTextLabel Rich(int size = 15)
    {
        var r = new RichTextLabel { BbcodeEnabled = true, FitContent = true, ScrollActive = false };
        r.AddThemeFontSizeOverride("normal_font_size", size);
        r.AddThemeFontSizeOverride("bold_font_size", size);
        return r;
    }

    public static Button Button(string text, System.Action onPressed)
    {
        var b = new Button { Text = text, CustomMinimumSize = new Vector2(140, 36) };
        // Every UI button is made here, so every press clicks (before its action, which may change the screen).
        b.Pressed += () => SoundBank.Play(Sfx.Click);
        b.Pressed += onPressed;
        return b;
    }

    /// <summary>
    /// Makes <paramref name="host"/> fill the screen with <paramref name="content"/> centered on it. With
    /// <paramref name="dim"/> the board behind is shaded and takes no clicks; without it, clicks pass around the content.
    /// </summary>
    public static void FillCentered(Control host, Control content, bool dim)
    {
        host.SetAnchorsAndOffsetsPreset(Control.LayoutPreset.FullRect);
        host.MouseFilter = dim ? Control.MouseFilterEnum.Stop : Control.MouseFilterEnum.Ignore;
        if (dim)
        {
            var shade = new ColorRect { Color = UiTheme.Dim, MouseFilter = Control.MouseFilterEnum.Ignore };
            shade.SetAnchorsAndOffsetsPreset(Control.LayoutPreset.FullRect);
            host.AddChild(shade);
        }
        var center = new CenterContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
        center.SetAnchorsAndOffsetsPreset(Control.LayoutPreset.FullRect);
        center.AddChild(content);
        host.AddChild(center);
    }

    /// <summary>A large heading in the accent color.</summary>
    public static Label Heading(string text, int size = 30)
    {
        var l = Label(text, size);
        l.AutowrapMode = TextServer.AutowrapMode.Off;
        l.HorizontalAlignment = HorizontalAlignment.Center;
        l.AddThemeColorOverride("font_color", UiTheme.Accent);
        return l;
    }

    /// <summary>A column of equally wide menu buttons.</summary>
    public static Button MenuButton(string text, System.Action onPressed)
    {
        var b = Button(text, onPressed);
        b.CustomMinimumSize = new Vector2(260, 44);
        b.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
        return b;
    }

    public static string Hex(Color c) => c.ToHtml(false);
}

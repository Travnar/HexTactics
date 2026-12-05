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

    /// <summary>
    /// EB Garamond sets smaller than a sans at the same pixel size, so body text gets this many pixels more than callers
    /// ask for (sizes were chosen for the old default font).
    /// </summary>
    public const int BodyBoost = 2;

    public static Label Label(string text = "", int size = 16)
    {
        var l = new Label { Text = text, AutowrapMode = TextServer.AutowrapMode.WordSmart };
        l.AddThemeFontSizeOverride("font_size", size + BodyBoost);
        return l;
    }

    public static RichTextLabel Rich(int size = 15)
    {
        var r = new RichTextLabel { BbcodeEnabled = true, FitContent = true, ScrollActive = false };
        r.AddThemeFontSizeOverride("normal_font_size", size + BodyBoost);
        r.AddThemeFontSizeOverride("bold_font_size", size);
        r.AddThemeFontSizeOverride("italics_font_size", size + BodyBoost);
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

    /// <summary>A large heading: Cinzel in the accent gold (see <see cref="UiTheme.StyleHeading"/>).</summary>
    public static Label Heading(string text, int size = 30)
    {
        var l = Label(text, size);
        l.AutowrapMode = TextServer.AutowrapMode.Off;
        l.HorizontalAlignment = HorizontalAlignment.Center;
        UiTheme.StyleHeading(l, size);
        return l;
    }

    /// <summary>A column of equally wide menu buttons.</summary>
    public static Button MenuButton(string text, System.Action onPressed)
    {
        var b = Button(text, onPressed);
        b.CustomMinimumSize = new Vector2(260, 46);
        b.AddThemeFontSizeOverride("font_size", 20);
        b.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
        return b;
    }

    public static string Hex(Color c) => c.ToHtml(false);

    /// <summary>Dark ink for a label on a light face (a die, a parchment chip): no outline or shadow to muddy it.</summary>
    public static void Ink(Label label)
    {
        label.AddThemeColorOverride("font_color", new Color(0.09f, 0.06f, 0.04f));
        label.AddThemeConstantOverride("outline_size", 0);
        label.AddThemeColorOverride("font_shadow_color", Colors.Transparent);
        label.AddThemeFontOverride("font", UiTheme.Display);
    }
}

using Godot;

namespace Tactics.Game.UI;

/// <summary>Small helpers for building plain UI in code.</summary>
internal static class Ui
{
    public static PanelContainer Panel(Control content, Color? bg = null)
    {
        var panel = new PanelContainer();
        var style = new StyleBoxFlat
        {
            BgColor = bg ?? new Color(0.08f, 0.09f, 0.11f, 0.88f),
            ContentMarginLeft = 12, ContentMarginRight = 12, ContentMarginTop = 10, ContentMarginBottom = 10,
            CornerRadiusTopLeft = 6, CornerRadiusTopRight = 6, CornerRadiusBottomLeft = 6, CornerRadiusBottomRight = 6,
        };
        panel.AddThemeStyleboxOverride("panel", style);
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
        b.Pressed += onPressed;
        return b;
    }

    public static string Hex(Color c) => c.ToHtml(false);
}

using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// The one look for every panel and button: dark slate panels, a gold accent (<see cref="VisualCatalog.MarkerColor"/>),
/// rounded corners, and button states. Applied once at the HUD root, so panels don't style themselves.
/// </summary>
public static class UiTheme
{
    public const int CornerRadius = 6;
    public const int FontSize = 16;

    public static readonly Color PanelColor = new(0.08f, 0.09f, 0.11f, 0.88f);
    public static readonly Color ButtonColor = new(0.17f, 0.19f, 0.23f);
    public static readonly Color ButtonHoverColor = new(0.23f, 0.26f, 0.31f);
    public static readonly Color ButtonPressedColor = new(0.12f, 0.13f, 0.16f);
    public static readonly Color ButtonDisabledColor = new(0.13f, 0.14f, 0.16f, 0.7f);
    public static readonly Color TextColor = new(0.92f, 0.92f, 0.9f);
    public static readonly Color DisabledTextColor = new(0.5f, 0.5f, 0.52f);
    /// <summary>A warning line, such as a move that ends on lava.</summary>
    public static readonly Color Warning = new(1f, 0.6f, 0.25f);
    /// <summary>A problem: a map that can't be played, or why something was refused.</summary>
    public static readonly Color Problem = new(1f, 0.55f, 0.45f);
    /// <summary>All clear, such as a map with no problems.</summary>
    public static readonly Color Good = new(0.55f, 0.9f, 0.5f);
    /// <summary>The shade laid over the board behind the pause menu and the result screen.</summary>
    public static readonly Color Dim = new(0f, 0f, 0f, 0.55f);

    public static Color Accent => VisualCatalog.MarkerColor;

    public static Theme Build()
    {
        var theme = new Theme { DefaultFontSize = FontSize };

        theme.SetStylebox("panel", "PanelContainer", Box(PanelColor, 12, 10));
        theme.SetStylebox("panel", "Panel", Box(PanelColor, 12, 10));

        foreach (var type in new[] { "Button", "CheckButton", "CheckBox" })
        {
            bool plain = type != "Button"; // toggles keep a flat background, so the switch reads clearly
            theme.SetStylebox("normal", type, plain ? Flat() : Box(ButtonColor, 14, 6, border: new Color(1, 1, 1, 0.08f)));
            theme.SetStylebox("hover", type, plain ? Flat() : Box(ButtonHoverColor, 14, 6, border: Accent));
            theme.SetStylebox("pressed", type, plain ? Flat() : Box(ButtonPressedColor, 14, 6, border: Accent));
            theme.SetStylebox("hover_pressed", type, plain ? Flat() : Box(ButtonPressedColor, 14, 6, border: Accent));
            theme.SetStylebox("disabled", type, plain ? Flat() : Box(ButtonDisabledColor, 14, 6));
            theme.SetStylebox("focus", type, Focus());
            theme.SetColor("font_color", type, TextColor);
            theme.SetColor("font_hover_color", type, Accent);
            theme.SetColor("font_pressed_color", type, Accent);
            theme.SetColor("font_hover_pressed_color", type, Accent);
            theme.SetColor("font_focus_color", type, TextColor);
            theme.SetColor("font_disabled_color", type, DisabledTextColor);
        }

        theme.SetColor("font_color", "Label", TextColor);
        theme.SetColor("default_color", "RichTextLabel", TextColor);
        return theme;
    }

    /// <summary>A rounded panel box in <paramref name="bg"/>, for the few panels that need their own color (dice faces, draft rows).</summary>
    public static StyleBoxFlat Box(Color bg, int marginX = 12, int marginY = 10, Color? border = null)
    {
        var box = new StyleBoxFlat
        {
            BgColor = bg,
            ContentMarginLeft = marginX, ContentMarginRight = marginX, ContentMarginTop = marginY, ContentMarginBottom = marginY,
            CornerRadiusTopLeft = CornerRadius, CornerRadiusTopRight = CornerRadius,
            CornerRadiusBottomLeft = CornerRadius, CornerRadiusBottomRight = CornerRadius,
        };
        if (border is { } b)
        {
            box.BorderColor = b;
            box.BorderWidthLeft = box.BorderWidthRight = box.BorderWidthTop = box.BorderWidthBottom = 1;
        }
        return box;
    }

    private static StyleBoxFlat Focus()
    {
        var box = Box(new Color(0, 0, 0, 0), 14, 6, Accent);
        box.DrawCenter = false;
        return box;
    }

    private static StyleBoxEmpty Flat() => new() { ContentMarginLeft = 4, ContentMarginRight = 4, ContentMarginTop = 4, ContentMarginBottom = 4 };
}

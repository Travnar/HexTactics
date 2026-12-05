using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// The one look for every panel and button, after the logo: early-2000s dark fantasy. Panels are framed in hammered
/// gunmetal with a tarnished-gold pin line and bronze rivets; buttons are iron plates with a bronze rim that glows
/// burnt orange on hover. Headings and buttons are set in Cinzel (Roman capitals, like the logo's subtitle), body text
/// in EB Garamond. The textures come from tools/make_ui_art.py. Applied once at the HUD root, so panels don't style
/// themselves.
/// </summary>
public static class UiTheme
{
    public const int CornerRadius = 2;
    public const int FontSize = 18;

    private const string Art = "res://assets/ui/";
    private const string Fonts = "res://assets/fonts/";

    // The palette: charcoal and gunmetal, tarnished gold and bronze, crimson and burnt orange, parchment.
    public static readonly Color Charcoal = new("16120f");
    public static readonly Color Gunmetal = new("3a3836");
    public static readonly Color TarnishedGold = new("c9a25c");
    public static readonly Color Bronze = new("8a5a2c");
    public static readonly Color Crimson = new("7c1d16");
    public static readonly Color BurntOrange = new("d66a22");
    public static readonly Color Parchment = new("e6d3ab");

    public static readonly Color PanelColor = new(0.086f, 0.071f, 0.059f, 0.94f);
    public static readonly Color ButtonColor = new("34302c");
    public static readonly Color ButtonHoverColor = new("47382c");
    public static readonly Color ButtonPressedColor = new("221f1c");
    public static readonly Color ButtonDisabledColor = new(0.14f, 0.13f, 0.12f, 0.75f);
    public static readonly Color TextColor = new("e9dfc8");
    public static readonly Color DisabledTextColor = new("7a7168");
    /// <summary>A warning line, such as a move that ends on lava.</summary>
    public static readonly Color Warning = BurntOrange.Lightened(0.15f);
    /// <summary>A problem: a map that can't be played, or why something was refused.</summary>
    public static readonly Color Problem = new("e0705a");
    /// <summary>All clear, such as a map with no problems.</summary>
    public static readonly Color Good = new("9fc27a");
    /// <summary>The shade laid over the board behind the pause menu and the result screen.</summary>
    public static readonly Color Dim = new(0.03f, 0.02f, 0.015f, 0.62f);
    /// <summary>The dark edge around light text, so it reads over the board.</summary>
    public static readonly Color TextOutline = new(0.03f, 0.02f, 0.01f, 0.9f);

    public static Color Accent => VisualCatalog.MarkerColor;

    private static Font? _body, _bodyBold, _bodyItalic, _display, _displayBold;

    /// <summary>EB Garamond, for reading.</summary>
    public static Font Body => _body ??= Weighted("EBGaramond.ttf", 500);
    /// <summary>Heavy EB Garamond, for small text over the board (figure names) where Cinzel gets too thin.</summary>
    public static Font BodyBold => _bodyBold ??= Weighted("EBGaramond.ttf", 750);
    public static Font BodyItalic => _bodyItalic ??= Weighted("EBGaramond-Italic.ttf", 500);
    /// <summary>Cinzel, for buttons and small headings.</summary>
    public static Font Display => _display ??= Weighted("Cinzel.ttf", 600);
    /// <summary>Cinzel at its heaviest, for big headings.</summary>
    public static Font DisplayBold => _displayBold ??= Weighted("Cinzel.ttf", 800);

    public static Theme Build()
    {
        var theme = new Theme { DefaultFontSize = FontSize, DefaultFont = Body };

        var panel = Frame("panel.png", 28, 18, 16);
        theme.SetStylebox("panel", "PanelContainer", panel);
        theme.SetStylebox("panel", "Panel", panel);
        theme.SetStylebox("panel", "PopupMenu", Frame("panel.png", 28, 12, 10));
        theme.SetStylebox("panel", "TooltipPanel", Box(Charcoal with { A = 0.96f }, 10, 6, Bronze));
        theme.SetColor("font_color", "TooltipLabel", TextColor);

        foreach (var type in new[] { "Button", "OptionButton", "CheckButton", "CheckBox" })
        {
            bool plain = type is "CheckButton" or "CheckBox"; // toggles keep a flat background, so the switch reads clearly
            theme.SetStylebox("normal", type, plain ? Flat() : Plate("normal"));
            theme.SetStylebox("hover", type, plain ? Flat() : Plate("hover"));
            theme.SetStylebox("pressed", type, plain ? Flat() : Plate("pressed"));
            theme.SetStylebox("hover_pressed", type, plain ? Flat() : Plate("hover"));
            theme.SetStylebox("disabled", type, plain ? Flat() : Plate("disabled"));
            theme.SetStylebox("focus", type, Focus());
            theme.SetFont("font", type, plain ? Body : Display);
            theme.SetColor("font_color", type, TextColor);
            theme.SetColor("font_hover_color", type, Accent);
            theme.SetColor("font_pressed_color", type, Accent);
            theme.SetColor("font_hover_pressed_color", type, Accent);
            theme.SetColor("font_focus_color", type, TextColor);
            theme.SetColor("font_disabled_color", type, DisabledTextColor);
            theme.SetColor("font_outline_color", type, TextOutline);
            theme.SetConstant("outline_size", type, plain ? 0 : 3);
        }

        theme.SetColor("font_color", "Label", TextColor);
        theme.SetColor("font_outline_color", "Label", TextOutline);
        theme.SetConstant("outline_size", "Label", 2);
        theme.SetColor("font_shadow_color", "Label", new Color(0, 0, 0, 0.45f));
        theme.SetConstant("shadow_offset_x", "Label", 1);
        theme.SetConstant("shadow_offset_y", "Label", 2);

        theme.SetColor("default_color", "RichTextLabel", TextColor);
        theme.SetFont("normal_font", "RichTextLabel", Body);
        theme.SetFont("bold_font", "RichTextLabel", Display);
        theme.SetFont("italics_font", "RichTextLabel", BodyItalic);
        theme.SetColor("font_outline_color", "RichTextLabel", TextOutline);
        theme.SetConstant("outline_size", "RichTextLabel", 2);

        var field = Box(new Color("0d0b09"), 10, 6, Bronze.Darkened(0.2f));
        theme.SetStylebox("normal", "LineEdit", field);
        theme.SetStylebox("focus", "LineEdit", Box(new Color("0d0b09"), 10, 6, Accent));
        theme.SetStylebox("read_only", "LineEdit", field);
        theme.SetColor("font_color", "LineEdit", TextColor);
        theme.SetColor("caret_color", "LineEdit", Accent);
        theme.SetColor("selection_color", "LineEdit", Crimson);
        theme.SetStylebox("normal", "SpinBox", field);

        theme.SetFont("font", "PopupMenu", Body);
        theme.SetColor("font_color", "PopupMenu", TextColor);
        theme.SetColor("font_hover_color", "PopupMenu", Accent);
        theme.SetColor("font_disabled_color", "PopupMenu", DisabledTextColor);
        theme.SetStylebox("hover", "PopupMenu", Box(Crimson with { A = 0.7f }, 6, 2));

        var groove = Box(new Color("0d0b09"), 0, 3, Bronze.Darkened(0.3f));
        theme.SetStylebox("slider", "HSlider", groove);
        theme.SetStylebox("grabber_area", "HSlider", Box(Bronze, 0, 3));
        theme.SetStylebox("grabber_area_highlight", "HSlider", Box(BurntOrange, 0, 3));

        foreach (var bar in new[] { "VScrollBar", "HScrollBar" })
        {
            theme.SetStylebox("scroll", bar, Box(new Color("0d0b09", 0.8f), 3, 3));
            theme.SetStylebox("grabber", bar, Box(Bronze, 3, 3));
            theme.SetStylebox("grabber_highlight", bar, Box(BurntOrange, 3, 3));
            theme.SetStylebox("grabber_pressed", bar, Box(Accent, 3, 3));
        }

        theme.SetStylebox("separator", "HSeparator", Box(Bronze.Darkened(0.35f), 0, 1));
        return theme;
    }

    /// <summary>A small box in <paramref name="bg"/>, for the few panels that need their own color (dice faces, draft rows).</summary>
    public static StyleBoxFlat Box(Color bg, int marginX = 12, int marginY = 10, Color? border = null)
    {
        var box = new StyleBoxFlat
        {
            BgColor = bg,
            ContentMarginLeft = marginX, ContentMarginRight = marginX, ContentMarginTop = marginY, ContentMarginBottom = marginY,
            CornerRadiusTopLeft = CornerRadius, CornerRadiusTopRight = CornerRadius,
            CornerRadiusBottomLeft = CornerRadius, CornerRadiusBottomRight = CornerRadius,
            BorderColor = border ?? bg.Darkened(0.55f),
            BorderWidthLeft = 1, BorderWidthRight = 1, BorderWidthTop = 1, BorderWidthBottom = 1,
        };
        return box;
    }

    /// <summary>A big heading: heavy Cinzel in the accent gold, with a dark outline and a drop shadow.</summary>
    public static void StyleHeading(Label label, int size)
    {
        label.AddThemeFontOverride("font", size >= 26 ? DisplayBold : Display);
        label.AddThemeFontSizeOverride("font_size", size);
        label.AddThemeColorOverride("font_color", Accent);
        label.AddThemeConstantOverride("outline_size", Mathf.Max(3, size / 8));
        label.AddThemeColorOverride("font_shadow_color", new Color(0, 0, 0, 0.7f));
        label.AddThemeConstantOverride("shadow_offset_y", 3);
    }

    /// <summary>A 9-slice texture frame. <paramref name="slice"/> is the art's corner size; the edges and center tile.</summary>
    private static StyleBoxTexture Frame(string file, int slice, int marginX, int marginY) => new()
    {
        Texture = GD.Load<Texture2D>(Art + file),
        TextureMarginLeft = slice, TextureMarginRight = slice, TextureMarginTop = slice, TextureMarginBottom = slice,
        AxisStretchHorizontal = StyleBoxTexture.AxisStretchMode.Tile,
        AxisStretchVertical = StyleBoxTexture.AxisStretchMode.Tile,
        ContentMarginLeft = marginX, ContentMarginRight = marginX, ContentMarginTop = marginY, ContentMarginBottom = marginY,
    };

    /// <summary>An iron button plate (button_{state}.png), stretched between its 14-pixel rims.</summary>
    private static StyleBoxTexture Plate(string state) => new()
    {
        Texture = GD.Load<Texture2D>(Art + $"button_{state}.png"),
        TextureMarginLeft = 14, TextureMarginRight = 14, TextureMarginTop = 14, TextureMarginBottom = 14,
        ContentMarginLeft = 16, ContentMarginRight = 16, ContentMarginTop = 6, ContentMarginBottom = 6,
    };

    private static StyleBoxFlat Focus()
    {
        var box = Box(new Color(0, 0, 0, 0), 14, 6, Accent);
        box.DrawCenter = false;
        return box;
    }

    private static StyleBoxEmpty Flat() => new() { ContentMarginLeft = 4, ContentMarginRight = 4, ContentMarginTop = 4, ContentMarginBottom = 4 };

    /// <summary>A variable font file at one weight (its "wght" axis).</summary>
    private static Font Weighted(string file, int weight)
    {
        var font = new FontVariation { BaseFont = GD.Load<FontFile>(Fonts + file) };
        font.VariationOpentype = new Godot.Collections.Dictionary
        {
            [TextServerManager.GetPrimaryInterface().NameToTag("wght")] = weight,
        };
        return font;
    }
}

using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// Order markers as dragged things: the drag data a chip or a marker carries (<c>{ "order_slot": int }</c>), and the gold
/// coin they are drawn as, on cards, in the marker holder and under the mouse.
/// </summary>
public static class OrderDrag
{
    private const string Key = "order_slot";

    public static Godot.Collections.Dictionary Data(int slot) => new() { [Key] = slot };

    /// <summary>The order slot this drag data carries, or null if it isn't a marker.</summary>
    public static int? SlotOf(Variant data) =>
        data.VariantType == Variant.Type.Dictionary && data.AsGodotDictionary() is var d && d.ContainsKey(Key) ? d[Key].AsInt32() : null;

    /// <summary>Styles <paramref name="coin"/> as a round marker of diameter <paramref name="d"/> with <paramref name="face"/> on it.</summary>
    public static void StyleCoin(PanelContainer coin, string face, float d, bool faceDown = false, bool glowing = false)
    {
        coin.CustomMinimumSize = new Vector2(d, d);
        var style = new StyleBoxFlat
        {
            BgColor = faceDown ? new Color("4a4440") : UiTheme.TarnishedGold,
            BorderColor = new Color("2a1d0c"),
            AntiAliasing = true,
        };
        style.SetCornerRadiusAll((int)(d / 2));
        style.SetBorderWidthAll(2);
        if (glowing) { style.ShadowColor = new Color(UiTheme.BurntOrange, 0.9f); style.ShadowSize = (int)(d * 0.35f); }
        else { style.ShadowColor = new Color(0, 0, 0, 0.6f); style.ShadowSize = 3; style.ShadowOffset = new Vector2(0, 2); }
        coin.AddThemeStyleboxOverride("panel", style);
        foreach (var child in coin.GetChildren()) { coin.RemoveChild(child); child.QueueFree(); }
        var label = new Label
        {
            Text = face, AutowrapMode = TextServer.AutowrapMode.Off, MouseFilter = Control.MouseFilterEnum.Ignore,
            HorizontalAlignment = HorizontalAlignment.Center, VerticalAlignment = VerticalAlignment.Center,
        };
        label.AddThemeFontOverride("font", UiTheme.DisplayBold);
        label.AddThemeFontSizeOverride("font_size", (int)Mathf.Max(8, d * 0.42f));
        label.AddThemeColorOverride("font_color", faceDown ? new Color("bfb4a2") : new Color("1a1209"));
        label.AddThemeConstantOverride("outline_size", 0);
        label.AddThemeColorOverride("font_shadow_color", Colors.Transparent);
        coin.AddChild(label);
    }

    /// <summary>A coin to show under the mouse while a marker is dragged.</summary>
    public static Control Preview(string face, float d)
    {
        var coin = new PanelContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
        StyleCoin(coin, face, d);
        coin.Position = new Vector2(-d / 2, -d / 2);
        var holder = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
        holder.AddChild(coin);
        return holder;
    }
}

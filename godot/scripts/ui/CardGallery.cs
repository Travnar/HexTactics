using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The --open=cards dev screen: a few real cards at each size and in each state, to check the card's look in a screenshot.
/// </summary>
public partial class CardGallery : Control
{
    private static readonly string[] Ids = ["warden_halveth", "gaol_sentinels", "ruinmaw", "sibyl_vash", "wrenna_twin_quarrels"];

    public static CardGallery Build(IReadOnlyDictionary<string, UnitCard> cards)
    {
        var g = new CardGallery { MouseFilter = MouseFilterEnum.Stop };
        g.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        var bg = new ColorRect { Color = new Color("0d0b09") };
        bg.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        g.AddChild(bg);
        var scroll = new ScrollContainer();
        scroll.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        g.AddChild(scroll);
        var margin = new MarginContainer();
        foreach (var side in new[] { "left", "top", "right", "bottom" }) margin.AddThemeConstantOverride("margin_" + side, 28);
        scroll.AddChild(margin);
        var rows = new VBoxContainer();
        rows.AddThemeConstantOverride("separation", 26);
        margin.AddChild(rows);

        var full = Row(rows);
        foreach (var id in Ids[..4]) full.AddChild(new CardView(cards[id], CardSize.Full));

        var compact = Row(rows);
        HBoxContainer small = null!;
        void Add(string id, System.Action<CardView> state, CardSize size = CardSize.Compact)
        {
            var c = new CardView(cards[id], size) { HoverPreview = true };
            (size == CardSize.Compact ? compact : small).AddChild(c);
            state(c);
        }
        Add("warden_halveth", c => { c.SetPicked(1); c.SetWounds(2); c.SetLife(3, 5); c.SetMarkers([new("I", MarkerState.Played)]); });
        Add("gaol_sentinels", c => { c.SetPicked(3); c.SetFigures(2, 3); c.SetLife(2, 3); c.SetTitle("Gaol Sentinels II"); });
        Add("ruinmaw", c => c.SetDimmed("Over budget: 330 of 300 points."));
        Add("sibyl_vash", c => { c.SetActive(true); c.SetMarkers([new("II", MarkerState.Playing), new("F", MarkerState.Pending, 3)]); });
        Add("wrenna_twin_quarrels", c => c.SetFallen(true));

        small = Row(rows);
        foreach (var id in Ids)
            Add(id, c => c.SetMarkers([new("?", MarkerState.FaceDown)]), CardSize.Small);
        return g;
    }

    private static HBoxContainer Row(VBoxContainer rows)
    {
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 24);
        rows.AddChild(row);
        return row;
    }
}

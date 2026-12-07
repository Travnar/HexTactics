using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>How much of a card shows: everything, or the title, art and stats (Compact), or the title and stat numbers (Small).</summary>
public enum CardSize { Full, Compact, Small }

/// <summary>An order marker's look on a card.</summary>
public enum MarkerState { Pending, Playing, Played, FaceDown }

/// <summary>
/// One order marker on a card: its face ("I", "II", "III", "F", or "?" face down) and look. <see cref="Slot"/> is the
/// order slot for the viewer's own markers (which can be picked up), or -1.
/// </summary>
public readonly record struct MarkerToken(string Face, MarkerState State, int Slot = -1);

/// <summary>
/// A unit card, standing upright: name and cost, the art box (empty until there is art), the type line, the stats,
/// the abilities on parchment, and the faction. The frame is dark iron edged in the faction's color
/// (<see cref="VisualCatalog.CardEdgeColor"/>). Everything scales with the card's width. Tokens (order markers, wounds,
/// a squad's figures) and states (picked, dimmed, active, fallen) are drawn over it; the card only shows them, its
/// owner decides them.
/// </summary>
public partial class CardView : Control
{
    public const float FullWidth = 280, CompactWidth = 150, SmallWidth = 100;
    /// <summary>Height over width: an upright 5 by 7 card.</summary>
    public const float Aspect = 1.4f;
    private const float LiftPixels = 16;
    private static readonly Color Iron = new("221d19");
    private static readonly Color Rim = new("6b5434");
    private static readonly Color Inset = new("120f0c");
    private static readonly Color Parchment = new("e2d0a6");
    private static readonly Color Ink = new("2a1d10");
    private static readonly Color Gold = UiTheme.TarnishedGold;
    private static readonly Color Glow = UiTheme.BurntOrange;
    private static readonly Color LifeColor = new("e7837a");
    private static readonly Color WoundColor = new("a3241a");

    public UnitCard Card { get; }
    public CardSize Format { get; }
    /// <summary>The unit this card stands for on the table; null in the draft.</summary>
    public string? UnitId { get; set; }

    /// <summary>Compact and Small cards: show the Full card beside this one after a short hover.</summary>
    public bool HoverPreview { get; set; }

    /// <summary>Full cards: a row under the abilities for special-attack buttons.</summary>
    public HBoxContainer Specials { get; } = new() { Visible = false };

    /// <summary>A left click on the card (not on one of its markers).</summary>
    public event Action? Clicked;
    /// <summary>A left click on one of the viewer's own markers: its order slot.</summary>
    public event Action<int>? MarkerClicked;
    /// <summary>One of the viewer's own markers started being dragged off this card: its order slot.</summary>
    public event Action<int>? MarkerDragged;
    /// <summary>An order marker was dropped on this card: its slot. Only while <see cref="AcceptsOrders"/>.</summary>
    public event Action<int>? OrderDropped;

    /// <summary>Whether order markers may be dropped here: your living unit's card while you place orders.</summary>
    public bool AcceptsOrders
    {
        get => _acceptsOrders;
        set { _acceptsOrders = value; if (!value) SetDropHover(false); }
    }
    private bool _acceptsOrders, _dropHover;

    private readonly float _w;
    private readonly StyleBoxFlat _outer, _inner;
    private PanelContainer _body = null!;
    private Control _overlay = null!;
    private Label _name = null!;
    private Label _lifeValue = null!;
    private HBoxContainer _figures = null!;
    private PanelContainer _wound = null!;
    private Label _woundText = null!;
    private VBoxContainer _markers = null!;
    private Label _picked = null!;
    private PanelContainer? _takenTag;
    private Label? _takenLabel;
    private ColorRect _dim = null!;
    private Control _fallen = null!;
    private TextureRect _art = null!;
    private bool _active;
    private double _hoverTime = -1;
    private CardView? _preview;

    public CardView(UnitCard card, CardSize size, float width = 0)
    {
        Card = card;
        Format = size;
        _w = width > 0 ? width : size switch { CardSize.Full => FullWidth, CardSize.Compact => CompactWidth, _ => SmallWidth };
        SizeFlagsVertical = SizeFlags.ShrinkBegin;
        MouseFilter = MouseFilterEnum.Stop;
        _outer = Box(Iron, Rim, 2, _w * 0.05f, 0);
        _inner = Box(Colors.Transparent, VisualCatalog.CardEdgeColor(card.Faction), Mathf.Max(1, (int)(_w * 0.012f)), _w * 0.04f, _w * 0.03f);
        Build();
        MouseEntered += () => { if (HoverPreview) _hoverTime = 0; };
        MouseExited += () => { _hoverTime = -1; HidePreview(); };
    }

    /// <summary>The name in the title bar (default: the card's name), such as "Gaol Sentinels II" for a second copy.</summary>
    public void SetTitle(string name)
    {
        _name.Text = name;
        UpdateMinimumSize();
    }

    /// <summary>The card's width, and at least the 5:7 height (a Full card with long rules text may be taller).</summary>
    public override Vector2 _GetMinimumSize() =>
        new(_w, Mathf.Max(_w * Aspect, _body?.GetCombinedMinimumSize().Y ?? 0));

    public override void _Ready() => UpdateMinimumSize();

    /// <summary>The Life box reads "left/total": life left for a hero, living figures for a squad.</summary>
    public void SetLife(int left, int total) => _lifeValue.Text = $"{left}/{total}";

    /// <summary>A squad's figures as dots in the art box's corner: light for living, dark for destroyed.</summary>
    public void SetFigures(int living, int total)
    {
        foreach (var child in _figures.GetChildren()) { _figures.RemoveChild(child); child.QueueFree(); }
        float d = Mathf.Max(6, _w * 0.06f);
        for (int i = 0; i < total; i++)
        {
            var dot = new Panel { CustomMinimumSize = new Vector2(d, d), MouseFilter = MouseFilterEnum.Ignore };
            dot.AddThemeStyleboxOverride("panel", Round(i < living ? UiTheme.Parchment : new Color("3b1410"), Colors.Black, d / 2));
            _figures.AddChild(dot);
        }
        _figures.Visible = total > 1;
    }

    /// <summary>A hero's wound counter: a red token with the wounds taken, hidden at 0.</summary>
    public void SetWounds(int wounds)
    {
        _woundText.Text = wounds.ToString();
        _wound.Visible = wounds > 0;
    }

    /// <summary>The order markers lying on this card, top to bottom down its left edge.</summary>
    public void SetMarkers(IReadOnlyList<MarkerToken> markers)
    {
        foreach (var child in _markers.GetChildren()) { _markers.RemoveChild(child); child.QueueFree(); }
        foreach (var m in markers) _markers.AddChild(Marker(m));
    }

    /// <summary>How many copies are in the army: a gold outline and "In army" (or "In army ×n") when any.</summary>
    public void SetPicked(int count)
    {
        _picked.Visible = count > 0;
        _picked.Text = count > 1 ? $"In army ×{count}" : "In army";
        RefreshFrame();
    }

    /// <summary>In a turn draft, the card is in another player's army: a tag with their name in their colour; null removes it.</summary>
    public void SetTakenBy(string? name, Color color)
    {
        if (name is null)
        {
            if (_takenTag is not null) _takenTag.Visible = false;
            return;
        }
        if (_takenTag is null)
        {
            _takenLabel = Text("", Mathf.Max(11, _w * 0.05f), UiTheme.DisplayBold, color);
            _takenTag = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
            _takenTag.AddChild(_takenLabel);
            _takenTag.SetAnchorsPreset(LayoutPreset.CenterTop);
            _takenTag.GrowHorizontal = GrowDirection.Both;
            _takenTag.Position = new Vector2(0, -12);
            _overlay.AddChild(_takenTag); // added after the dim, so it stays bright over it
        }
        _takenTag.AddThemeStyleboxOverride("panel", Round(new Color("1a1209"), color, 9, 8, 1));
        _takenLabel!.AddThemeColorOverride("font_color", color);
        _takenLabel.Text = $"Taken by {name}";
        _takenTag.Visible = true;
    }

    /// <summary>Darkens the card, with the reason as its tooltip; null lifts it.</summary>
    public void SetDimmed(string? reason)
    {
        _dim.Visible = reason is not null;
        TooltipText = reason ?? "";
    }

    /// <summary>The unit whose turn it is: the card lifts and glows.</summary>
    public void SetActive(bool on)
    {
        if (_active == on) return;
        _active = on;
        RefreshFrame();
    }

    /// <summary>Every figure of the unit is destroyed: a dark "FALLEN" overlay.</summary>
    public void SetFallen(bool on) => _fallen.Visible = on;

    public bool Picked => _picked.Visible;
    /// <summary>The name on the "Taken by" tag, or null when there is none.</summary>
    public string? TakenBy => _takenTag is { Visible: true } ? _takenLabel!.Text["Taken by ".Length..] : null;
    public bool Dimmed => _dim.Visible;
    public bool Active => _active;
    public bool Fallen => _fallen.Visible;
    /// <summary>The slots of your own markers on the card, top to bottom.</summary>
    public IReadOnlyList<int> MarkerSlots =>
        _markers.GetChildren().OfType<Control>().Select(c => (int)c.GetMeta("slot")).Where(s => s >= 0).ToList();

    /// <summary>Clicks your marker in <paramref name="slot"/>, as the mouse would (for match scripts).</summary>
    public void ClickMarker(int slot) => MarkerClicked?.Invoke(slot);

    /// <summary>The faces of the markers on the card, top to bottom.</summary>
    public IReadOnlyList<string> MarkerFaces =>
        _markers.GetChildren().OfType<Control>().Select(c => (string)c.GetMeta("face")).ToList();

    /// <summary>"Unique Human Warden" or "Common Ashborn Raider": whether it can be drafted again, then its kin and calling.</summary>
    public static string TypeLine(UnitCard card) =>
        $"{(card.Unique ? "Unique" : "Common")} {card.Kin} {card.Calling}".Replace("  ", " ").Trim();

    /// <summary>The type line with what the unit is: "· Hero" or "· Squad of 3".</summary>
    public static string FullTypeLine(UnitCard card) =>
        TypeLine(card) + (card.Kind == UnitKind.Squad ? $" · Squad of {card.FigureCount}" : " · Hero");

    /// <summary>The card's abilities as BBCode, one "[b]Name.[/b] text" paragraph each, or "No abilities." for a plain card.</summary>
    public static string AbilityLines(UnitCard card) =>
        card.Abilities.Length == 0 ? "[i]No abilities.[/i]" : string.Join("\n", card.Abilities.Select(a => $"[b]{a.Name}.[/b] {a.Text}"));

    /// <summary>Whether this card takes a marker dropped with this drag data: the same answer the mouse gets.</summary>
    public bool CanDropOrder(Variant data) => _CanDropData(Vector2.Zero, data);

    /// <summary>Drops a marker here as the mouse would, if <see cref="CanDropOrder"/> allows it; whether it did.</summary>
    public bool DropOrder(Variant data)
    {
        if (!_CanDropData(Vector2.Zero, data)) return false;
        _DropData(Vector2.Zero, data);
        return true;
    }

    public override bool _CanDropData(Vector2 atPosition, Variant data)
    {
        bool ok = AcceptsOrders && OrderDrag.SlotOf(data) is not null;
        SetDropHover(ok);
        return ok;
    }

    public override void _DropData(Vector2 atPosition, Variant data)
    {
        SetDropHover(false);
        if (OrderDrag.SlotOf(data) is int slot) OrderDropped?.Invoke(slot);
    }

    public override void _Notification(int what)
    {
        if (what is (int)NotificationDragEnd or (int)NotificationMouseExit) SetDropHover(false);
    }

    /// <summary>A gold outline while a marker hovers over a card that takes it.</summary>
    private void SetDropHover(bool on)
    {
        if (_dropHover == on) return;
        _dropHover = on;
        RefreshFrame();
    }

    public override void _GuiInput(InputEvent e)
    {
        if (e is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left }) return;
        AcceptEvent();
        Clicked?.Invoke();
    }

    public override void _Process(double delta)
    {
        if (_hoverTime < 0 || _preview is not null) return;
        _hoverTime += delta;
        if (_hoverTime >= Pacing.CardPreviewDelay) ShowPreview();
    }

    public override void _ExitTree() => HidePreview();

    private void ShowPreview()
    {
        _preview = new CardView(Card, CardSize.Full) { TopLevel = true, MouseFilter = MouseFilterEnum.Ignore, ZIndex = 50 };
        _preview.SetTitle(_name.Text);
        AddChild(_preview);
        var screen = GetViewportRect().Size;
        var size = _preview.GetCombinedMinimumSize();
        var rect = GetGlobalRect();
        // Beside the card on whichever side has room, kept on screen.
        float x = rect.End.X + 8 + size.X <= screen.X ? rect.End.X + 8 : rect.Position.X - 8 - size.X;
        float y = Mathf.Clamp(rect.Position.Y + rect.Size.Y / 2 - size.Y / 2, 4, Mathf.Max(4, screen.Y - size.Y - 4));
        _preview.GlobalPosition = new Vector2(Mathf.Max(4, x), y);
    }

    private void HidePreview()
    {
        if (_preview is null) return;
        _preview.QueueFree();
        _preview = null;
    }

    private void RefreshFrame()
    {
        _outer.BorderColor = _dropHover ? UiTheme.Accent : _active ? Glow : Picked ? Gold : Rim;
        int border = _dropHover ? 4 : _active || Picked ? 3 : 2;
        _outer.BorderWidthLeft = _outer.BorderWidthRight = _outer.BorderWidthTop = _outer.BorderWidthBottom = border;
        _outer.ShadowColor = _active ? new Color(Glow, 0.65f) : new Color(0, 0, 0, 0.55f);
        _outer.ShadowSize = _active ? (int)(_w * 0.08f) : 4;
        // Lifted by moving the card's content up within its own space, so rows don't jump.
        float lift = _active ? -LiftPixels : 0;
        foreach (var layer in new[] { _body, _overlay }) { layer.OffsetTop = lift; layer.OffsetBottom = lift; }
    }

    private void Build()
    {
        _body = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        _body.AddThemeStyleboxOverride("panel", _outer);
        _body.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        AddChild(_body);
        var frame = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        frame.AddThemeStyleboxOverride("panel", _inner);
        _body.AddChild(frame);
        var root = _overlay = new Control { MouseFilter = MouseFilterEnum.Ignore };
        root.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        var box = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        box.AddThemeConstantOverride("separation", (int)Mathf.Max(2, _w * 0.02f));
        frame.AddChild(box);

        box.AddChild(TitleBar());
        box.AddChild(ArtBox());
        if (Format == CardSize.Full)
        {
            var type = Text(FullTypeLine(Card), _w * 0.047f, UiTheme.BodyItalic, new Color("cdbb95"));
            type.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
            type.ClipText = true;
            box.AddChild(Centered(type));
        }
        box.AddChild(StatRow());
        if (Format == CardSize.Full)
        {
            box.AddChild(AbilityBox());
            Specials.AddThemeConstantOverride("separation", 6);
            box.AddChild(Specials);
            var foot = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
            var faction = Text(Card.Faction, _w * 0.04f, UiTheme.Body, new Color("9d8e72"));
            faction.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            foot.AddChild(faction);
            foot.AddChild(Text($"Climb {Card.Climb}", _w * 0.04f, UiTheme.Body, new Color("9d8e72")));
            box.AddChild(foot);
        }

        // Overlays, over the whole card.
        _markers = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        _markers.AddThemeConstantOverride("separation", (int)(_w * 0.02f));
        _markers.SetAnchorsPreset(LayoutPreset.TopLeft);
        _markers.Position = new Vector2(-_w * 0.08f, _w * 0.28f);
        root.AddChild(_markers);

        _picked = Text("In army", Mathf.Max(11, _w * 0.05f), UiTheme.DisplayBold, new Color("1a1209"));
        _picked.Visible = false;
        var tag = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        tag.AddThemeStyleboxOverride("panel", Round(Gold, new Color("3d2b14"), 9, 8, 1));
        tag.AddChild(_picked);
        tag.SetAnchorsPreset(LayoutPreset.CenterTop);
        tag.GrowHorizontal = GrowDirection.Both;
        tag.Position = new Vector2(0, -12);
        _picked.VisibilityChanged += () => tag.Visible = _picked.Visible;
        tag.Visible = false;
        root.AddChild(tag);

        _dim = new ColorRect { Color = new Color(0.03f, 0.02f, 0.015f, 0.6f), MouseFilter = MouseFilterEnum.Ignore, Visible = false };
        _dim.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        root.AddChild(_dim);

        var fallen = new ColorRect { Color = new Color(0.03f, 0.024f, 0.02f, 0.74f), MouseFilter = MouseFilterEnum.Ignore };
        fallen.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        var word = Text("FALLEN", Mathf.Max(11, _w * 0.09f), UiTheme.DisplayBold, new Color("c9584c"));
        word.SetAnchorsAndOffsetsPreset(LayoutPreset.Center);
        word.GrowHorizontal = GrowDirection.Both;
        word.GrowVertical = GrowDirection.Both;
        fallen.AddChild(word);
        fallen.Visible = false;
        _fallen = fallen;
        root.AddChild(fallen);
        AddChild(root);
    }

    private Control TitleBar()
    {
        var bar = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        bar.AddThemeStyleboxOverride("panel", Box(new Color("231e1a"), new Color("5a4630"), 1, 4, _w * 0.03f, _w * 0.015f));
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row.AddThemeConstantOverride("separation", 4);
        bar.AddChild(row);
        _name = Text(Card.Name, Mathf.Max(9, _w * (Format == CardSize.Full ? 0.062f : 0.075f)), UiTheme.DisplayBold, UiTheme.Parchment);
        _name.AutowrapMode = TextServer.AutowrapMode.Word; // never splits a word; a long one ends in "…"
        _name.MaxLinesVisible = 2;
        _name.TextOverrunBehavior = TextServer.OverrunBehavior.TrimEllipsis;
        _name.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        _name.VerticalAlignment = VerticalAlignment.Center;
        _name.CustomMinimumSize = new Vector2(0, _name.GetThemeFontSize("font_size") * 2.3f);
        row.AddChild(_name);
        if (Format != CardSize.Small)
        {
            float d = _w * (Format == CardSize.Full ? 0.15f : 0.2f);
            var coin = new PanelContainer { CustomMinimumSize = new Vector2(d, d), MouseFilter = MouseFilterEnum.Ignore, SizeFlagsVertical = SizeFlags.ShrinkCenter };
            coin.AddThemeStyleboxOverride("panel", Round(Gold, new Color("3d2b14"), d / 2));
            var points = Text(Card.Points.ToString(), d * 0.42f, UiTheme.DisplayBold, new Color("1a1209"));
            points.HorizontalAlignment = HorizontalAlignment.Center;
            points.VerticalAlignment = VerticalAlignment.Center;
            coin.AddChild(points);
            row.AddChild(coin);
        }
        return bar;
    }

    private Control ArtBox()
    {
        var art = new Control { MouseFilter = MouseFilterEnum.Ignore, SizeFlagsVertical = SizeFlags.ExpandFill, ClipContents = true };
        art.CustomMinimumSize = new Vector2(0, Format == CardSize.Small ? _w * 0.25f : _w * 0.3f);
        var edge = VisualCatalog.CardEdgeColor(Card.Faction);
        var gradient = new Gradient { Colors = [Inset.Lerp(edge, 0.45f), Inset], Offsets = [0f, 1f] };
        var shade = new TextureRect
        {
            Texture = new GradientTexture2D { Gradient = gradient, Fill = GradientTexture2D.FillEnum.Radial, FillFrom = new Vector2(0.5f, 0.3f), FillTo = new Vector2(1.1f, 1.1f) },
            ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize, StretchMode = TextureRect.StretchModeEnum.Scale, MouseFilter = MouseFilterEnum.Ignore,
        };
        shade.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        art.AddChild(shade);
        _art = new TextureRect
        {
            Texture = VisualCatalog.CardArt(Card.Id), ExpandMode = TextureRect.ExpandModeEnum.IgnoreSize,
            StretchMode = TextureRect.StretchModeEnum.KeepAspectCovered, MouseFilter = MouseFilterEnum.Ignore,
        };
        _art.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        art.AddChild(_art);
        var rim = new Panel { MouseFilter = MouseFilterEnum.Ignore };
        var rimStyle = Box(Colors.Transparent, new Color("5a4630"), 1, 3, 0);
        rimStyle.DrawCenter = false;
        rim.AddThemeStyleboxOverride("panel", rimStyle);
        rim.SetAnchorsAndOffsetsPreset(LayoutPreset.FullRect);
        art.AddChild(rim);

        _figures = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Visible = false };
        _figures.AddThemeConstantOverride("separation", 3);
        _figures.SetAnchorsPreset(LayoutPreset.TopRight);
        _figures.GrowHorizontal = GrowDirection.Begin;
        _figures.Position = new Vector2(-6, 5);
        art.AddChild(_figures);

        float d = Mathf.Max(16, _w * 0.17f);
        _wound = new PanelContainer { CustomMinimumSize = new Vector2(d, d), MouseFilter = MouseFilterEnum.Ignore, Visible = false };
        _wound.AddThemeStyleboxOverride("panel", Round(WoundColor, new Color("250604"), d / 2));
        _woundText = Text("0", d * 0.5f, UiTheme.DisplayBold, new Color("ffd9cc"));
        _woundText.HorizontalAlignment = HorizontalAlignment.Center;
        _woundText.VerticalAlignment = VerticalAlignment.Center;
        _wound.AddChild(_woundText);
        _wound.SetAnchorsPreset(LayoutPreset.BottomRight);
        _wound.GrowHorizontal = GrowDirection.Begin;
        _wound.GrowVertical = GrowDirection.Begin;
        _wound.Position = new Vector2(-d - 6, -d - 6);
        art.AddChild(_wound);
        return art;
    }

    private Control StatRow()
    {
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row.AddThemeConstantOverride("separation", (int)Mathf.Max(2, _w * 0.012f));
        _lifeValue = Stat(row, "Life", Card.Kind == UnitKind.Squad ? Card.FigureCount.ToString() : Card.Life.ToString(), LifeColor);
        Stat(row, "Move", Card.Move.ToString(), UiTheme.Parchment);
        Stat(row, "Range", Card.Range.ToString(), UiTheme.Parchment);
        Stat(row, "Atk", Card.Attack.ToString(), UiTheme.Parchment);
        Stat(row, "Def", Card.Defense.ToString(), UiTheme.Parchment);
        return row;
    }

    private Label Stat(HBoxContainer row, string caption, string value, Color color)
    {
        var cell = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        cell.AddThemeStyleboxOverride("panel", Box(Inset, new Color("4a3a28"), 1, 3, 0, 1));
        var col = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        col.AddThemeConstantOverride("separation", -2);
        var number = Text(value, Mathf.Max(10, _w * (Format == CardSize.Full ? 0.07f : 0.085f)), UiTheme.DisplayBold, color);
        number.HorizontalAlignment = HorizontalAlignment.Center;
        col.AddChild(number);
        if (Format == CardSize.Full)
        {
            var label = Text(caption.ToUpperInvariant(), _w * 0.034f, UiTheme.Body, new Color("a89878"));
            label.HorizontalAlignment = HorizontalAlignment.Center;
            col.AddChild(label);
        }
        cell.AddChild(col);
        cell.TooltipText = caption;
        row.AddChild(cell);
        return number;
    }

    private Control AbilityBox()
    {
        var panel = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        panel.AddThemeStyleboxOverride("panel", Box(Parchment, Rim, 1, 3, _w * 0.035f, _w * 0.022f));
        var text = new RichTextLabel { BbcodeEnabled = true, FitContent = true, ScrollActive = false, MouseFilter = MouseFilterEnum.Ignore };
        int size = (int)Mathf.Max(10, _w * 0.047f);
        text.AddThemeFontSizeOverride("normal_font_size", size);
        text.AddThemeFontSizeOverride("bold_font_size", size - 1);
        text.AddThemeFontSizeOverride("italics_font_size", size);
        text.AddThemeFontOverride("bold_font", UiTheme.DisplayBold);
        text.AddThemeColorOverride("default_color", Ink);
        text.AddThemeConstantOverride("outline_size", 0);
        text.AddThemeColorOverride("font_shadow_color", Colors.Transparent);
        text.Text = AbilityLines(Card);
        text.CustomMinimumSize = new Vector2(0, _w * 0.2f);
        panel.AddChild(text);
        return panel;
    }

    private Control Marker(MarkerToken m)
    {
        float d = Mathf.Max(18, _w * 0.26f);
        bool down = m.State == MarkerState.FaceDown;
        var coin = m.Slot >= 0 ? new DraggableCoin(m.Slot, d) : new PanelContainer();
        OrderDrag.StyleCoin(coin, m.Face, d, down, m.State == MarkerState.Playing);
        coin.MouseFilter = m.Slot >= 0 ? MouseFilterEnum.Stop : MouseFilterEnum.Ignore;
        if (m.State == MarkerState.Played) coin.Modulate = new Color(1, 1, 1, 0.35f);
        coin.SetMeta("face", m.Face);
        coin.SetMeta("slot", m.Slot);
        if (coin is DraggableCoin drag)
        {
            drag.MouseDefaultCursorShape = CursorShape.PointingHand;
            drag.TooltipText = "Drag it to another of your cards, or off to take it back. Click to pick it up.";
            int slot = m.Slot;
            drag.Clicked += () => MarkerClicked?.Invoke(slot);
            drag.DragStarted += () => MarkerDragged?.Invoke(slot);
        }
        return coin;
    }

    /// <summary>One of your markers on a card: click to pick it up, or drag it to another card.</summary>
    private partial class DraggableCoin : PanelContainer
    {
        public event Action? Clicked;
        public event Action? DragStarted;
        private readonly int _slot;
        private readonly float _d;

        public DraggableCoin(int slot, float d) { _slot = slot; _d = d; }

        public override Variant _GetDragData(Vector2 atPosition)
        {
            SetDragPreview(OrderDrag.Preview(GetMeta("face").AsString(), Mathf.Max(_d, 40)));
            DragStarted?.Invoke();
            return OrderDrag.Data(_slot);
        }

        public override void _GuiInput(InputEvent e)
        {
            // On release, so a press that turns into a drag isn't also a click.
            if (e is not InputEventMouseButton { Pressed: false, ButtonIndex: MouseButton.Left }) return;
            AcceptEvent();
            Clicked?.Invoke();
        }
    }

    private static Control Centered(Label l)
    {
        l.HorizontalAlignment = HorizontalAlignment.Center;
        return l;
    }

    /// <summary>A label in one of the theme's fonts at a pixel size, with no outline (cards are drawn on dark or light faces).</summary>
    private static Label Text(string text, float size, Font font, Color color)
    {
        var l = new Label { Text = text, AutowrapMode = TextServer.AutowrapMode.Off, MouseFilter = MouseFilterEnum.Ignore };
        l.AddThemeFontOverride("font", font);
        l.AddThemeFontSizeOverride("font_size", (int)Mathf.Max(8, size));
        l.AddThemeColorOverride("font_color", color);
        l.AddThemeConstantOverride("outline_size", 0);
        l.AddThemeColorOverride("font_shadow_color", Colors.Transparent);
        return l;
    }

    private static StyleBoxFlat Box(Color bg, Color border, int borderWidth, float radius, float marginX, float marginY = -1)
    {
        int r = (int)radius;
        if (marginY < 0) marginY = marginX;
        return new StyleBoxFlat
        {
            BgColor = bg, BorderColor = border,
            BorderWidthLeft = borderWidth, BorderWidthRight = borderWidth, BorderWidthTop = borderWidth, BorderWidthBottom = borderWidth,
            CornerRadiusTopLeft = r, CornerRadiusTopRight = r, CornerRadiusBottomLeft = r, CornerRadiusBottomRight = r,
            ContentMarginLeft = marginX, ContentMarginRight = marginX, ContentMarginTop = marginY, ContentMarginBottom = marginY,
        };
    }

    private static StyleBoxFlat Round(Color bg, Color border, float radius, float marginX = 0, float marginY = 0) =>
        Box(bg, border, 1, radius, marginX, marginY);
}

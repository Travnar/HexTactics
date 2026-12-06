using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;
using System.Text;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Every player's units, one section per player in seat order: each unit's life as pips per figure (filled for life
/// left, hollow for wounds, a dim ✕ once the figure is destroyed) and its orders. Your own orders all show
/// (gold until played); other players' orders show only once revealed, read through <see cref="PlayerView.For"/>.
/// The order being played is bold and underlined, played orders are faded. Scrolls when taller than the room left above
/// the unit card. Clicking a unit raises <see cref="UnitClicked"/>; GameController decides what that does.
/// </summary>
public partial class RosterPanel : PanelContainer
{
    public const float ContentWidth = 280;
    /// <summary>Room kept free under the roster for the unit card, which sits at the bottom left.</summary>
    public float BottomReserve { get; set; } = 210;
    private const int ScrollBarRoom = 14;

    public event Action<string>? UnitClicked;

    private ScrollContainer _scroll = null!;
    private VBoxContainer _list = null!;
    private MarginContainer _pad = null!; // keeps the rows clear of the scroll bar when it shows

    // What the order numerals are drawn from: each player's visible orders (null entries are hidden or unplaced),
    // the turn order and the turn being played. Playback moves the turn on ahead of the settled state (ShowTurn).
    private readonly Dictionary<PlayerId, string?[]> _orders = new();
    // The viewer's own Feint and their allies' (shown as ×; allies' orders show like the viewer's own), and every enemy's
    // markers still face down (shown as ?, one per marker;
    // where they sit is open to all once turns begin, which is which is not). Kept as each player's true orders, Feint and
    // revealed count, so playback can turn markers up ahead of the settled state; only the counts are ever drawn.
    private PlayerId _viewer;
    private string? _ownFeint;
    private readonly Dictionary<PlayerId, string> _allyFeints = new();
    private readonly Dictionary<PlayerId, (ImmutableArray<string> Orders, string? Feint, int Revealed)> _hidden = new();
    private readonly List<(Unit Unit, RichTextLabel Marks)> _marks = new();
    private IReadOnlyList<PlayerId> _turnOrder = Array.Empty<PlayerId>();
    private bool _turns;
    private int _turnIndex = -1;
    private bool _playing;

    public override void _Ready()
    {
        _scroll = new ScrollContainer { HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 1);
        _pad = new MarginContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        _pad.AddChild(_list);
        _scroll.AddChild(_pad);
        AddChild(_scroll);
        Visible = false;
    }

    public override void _Process(double delta)
    {
        if (!Visible) return;
        // As tall as the list, up to the room left on screen; the scroll container takes the rest.
        float margins = GetThemeStylebox("panel").GetMinimumSize().Y;
        float room = GetViewportRect().Size.Y - GlobalPosition.Y - BottomReserve - margins;
        float want = _list.GetCombinedMinimumSize().Y;
        var size = new Vector2(ContentWidth, Mathf.Max(40f, Mathf.Min(want, room)));
        if (_scroll.CustomMinimumSize != size) _scroll.CustomMinimumSize = size;
        int pad = want > size.Y ? ScrollBarRoom : 0;
        if (_pad.GetThemeConstant("margin_right") != pad) _pad.AddThemeConstantOverride("margin_right", pad);
    }

    public void Clear()
    {
        foreach (var child in _list.GetChildren()) { _list.RemoveChild(child); child.QueueFree(); }
        _orders.Clear();
        _hidden.Clear();
        _ownFeint = null;
        _allyFeints.Clear();
        _marks.Clear();
        Visible = false;
    }

    /// <summary>
    /// Rebuilds the roster as <paramref name="viewer"/> may see it. <paramref name="draft"/> is the viewer's orders still
    /// being placed (unit id per slot, null if empty), shown until they are committed.
    /// </summary>
    public void Refresh(GameState state, PlayerId viewer, Func<PlayerId, string> playerName, IReadOnlyList<string?>? draft = null)
    {
        Clear();
        Visible = true;
        var view = PlayerView.For(state, viewer);
        _turnOrder = state.TurnOrder;
        _turns = state.Phase == Phase.Turns;
        _turnIndex = state.TurnIndex;
        _playing = state.Current is not null;
        _viewer = viewer;
        _ownFeint = state.Feints.GetValueOrDefault(viewer) ?? (draft is not null && draft.Count > Constants.OrdersPerRound ? draft[Constants.OrdersPerRound] : null);
        foreach (var (p, feint) in view.Feints)
            if (p != viewer) _allyFeints[p] = feint;
        if (_turns) KeepHidden(state);
        foreach (var slot in state.Players)
        {
            var p = slot.Id;
            _list.AddChild(Header(state, p, playerName(p), view.Orders.ContainsKey(p)));
            if (view.Orders.TryGetValue(p, out var committed))
                _orders[p] = committed.Select(id => id == PlayerView.Hidden ? null : id).ToArray();
            else if (p == viewer && draft is not null)
                _orders[p] = draft.Take(Constants.OrdersPerRound).ToArray();
            foreach (var unit in state.Units.Values.Where(u => u.Owner == p).OrderBy(u => u.FigureIds.Min()))
                _list.AddChild(Row(state, unit, own: p == viewer));
        }
        RedrawOrders();
    }

    /// <summary>Initiative was just rolled in playback: this round's turn order, nothing played yet.</summary>
    public void ShowInitiative(IReadOnlyList<PlayerId> turnOrder, GameState state)
    {
        KeepHidden(state);
        foreach (var p in _hidden.Keys.ToList()) _hidden[p] = _hidden[p] with { Revealed = 0 };
        _turnOrder = turnOrder;
        _turns = true;
        _turnIndex = -1;
        _playing = false;
        RedrawOrders();
    }

    /// <summary>
    /// A turn just started (or was skipped, <paramref name="playing"/> false) in playback: its order is revealed and
    /// marked as playing, and the ones before it as played. Life is left alone until the state settles.
    /// </summary>
    public void ShowTurn(PlayerId player, int orderIndex, string unitId, bool playing)
    {
        int seat = IndexOf(player);
        if (!_turns || seat < 0) return;
        if (!_orders.TryGetValue(player, out var orders)) _orders[player] = orders = new string?[Constants.OrdersPerRound];
        if (orderIndex < orders.Length) orders[orderIndex] = unitId;
        if (_hidden.TryGetValue(player, out var h)) _hidden[player] = h with { Revealed = Math.Max(h.Revealed, orderIndex + 1) };
        _turnIndex = orderIndex * _turnOrder.Count + seat;
        _playing = playing;
        RedrawOrders();
    }

    /// <summary>Takes every other player's orders and Feint this round from the true state (see <see cref="_hidden"/>).</summary>
    private void KeepHidden(GameState state)
    {
        _hidden.Clear();
        foreach (var (p, orders) in state.Orders)
            if (p != _viewer && state.AreEnemies(p, _viewer))
                _hidden[p] = (orders, state.Feints.GetValueOrDefault(p), state.RevealedCount.GetValueOrDefault(p));
    }

    private int IndexOf(PlayerId p)
    {
        for (int i = 0; i < _turnOrder.Count; i++) if (_turnOrder[i] == p) return i;
        return -1;
    }

    private void RedrawOrders()
    {
        foreach (var (unit, marks) in _marks) marks.Text = Orders(unit);
    }

    private static Control Header(GameState s, PlayerId p, string name, bool ordersSet)
    {
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row.AddThemeConstantOverride("separation", 8);
        var title = Ui.Label($"■ {name}", 16);
        title.AutowrapMode = TextServer.AutowrapMode.Off;
        title.AddThemeColorOverride("font_color", VisualCatalog.PlayerColor(p.Index));
        row.AddChild(title);
        string note = s.IsEliminated(p) ? "eliminated"
            : s.Phase == Phase.AssignOrders ? (ordersSet ? "orders set" : "choosing orders")
            : "";
        var status = Ui.Label(note, 13);
        status.AutowrapMode = TextServer.AutowrapMode.Off;
        status.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        status.ClipText = true; // the note gives way before the panel widens
        status.AddThemeColorOverride("font_color", UiTheme.DisabledTextColor);
        row.AddChild(status);
        var life = Ui.Label($"Life {s.RemainingLife(p)}", 14);
        life.AutowrapMode = TextServer.AutowrapMode.Off;
        row.AddChild(life);
        foreach (var child in row.GetChildren()) ((Control)child).MouseFilter = MouseFilterEnum.Ignore;
        var box = new MarginContainer { MouseFilter = MouseFilterEnum.Ignore };
        box.AddThemeConstantOverride("margin_top", 6);
        box.AddChild(row);
        return box;
    }

    private Control Row(GameState s, Unit unit, bool own)
    {
        var card = s.Cards[unit.CardId];
        bool alive = s.LivingFigures(unit).Any();
        var line = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        line.AddThemeConstantOverride("separation", 6);

        var name = Ui.Label(Hud.ShortName(s, unit.Id), 14);
        name.AutowrapMode = TextServer.AutowrapMode.Off;
        name.ClipText = true;
        name.CustomMinimumSize = new Vector2(92, 0);
        if (!alive) name.AddThemeColorOverride("font_color", UiTheme.DisabledTextColor);
        line.AddChild(name);

        var pips = Rich(Pips(s, unit, card));
        pips.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        line.AddChild(pips);

        var marks = Rich("");
        marks.CustomMinimumSize = new Vector2(56, 0);
        line.AddChild(marks);
        _marks.Add((unit, marks));

        var row = new PanelContainer { TooltipText = card.Name };
        var idle = new StyleBoxEmpty { ContentMarginLeft = 6, ContentMarginRight = 6, ContentMarginTop = 1, ContentMarginBottom = 1 };
        row.AddThemeStyleboxOverride("panel", idle);
        row.AddChild(line);
        if (alive)
        {
            var hover = UiTheme.Box(UiTheme.ButtonHoverColor, 6, 1);
            row.MouseDefaultCursorShape = own ? CursorShape.PointingHand : CursorShape.Arrow;
            row.MouseEntered += () => row.AddThemeStyleboxOverride("panel", hover);
            row.MouseExited += () => row.AddThemeStyleboxOverride("panel", idle);
            string id = unit.Id;
            row.GuiInput += e =>
            {
                if (e is not InputEventMouseButton { Pressed: true, ButtonIndex: MouseButton.Left }) return;
                row.AcceptEvent();
                UnitClicked?.Invoke(id);
            };
        }
        return row;
    }

    private static RichTextLabel Rich(string bbcode)
    {
        var r = Ui.Rich(14);
        r.AutowrapMode = TextServer.AutowrapMode.Off;
        r.MouseFilter = MouseFilterEnum.Ignore;
        r.Text = bbcode;
        return r;
    }

    /// <summary>One group of pips per figure: filled for life left, hollow for wounds, a single dim ✕ if destroyed.</summary>
    private static string Pips(GameState s, Unit unit, UnitCard card)
    {
        string full = Ui.Hex(UiTheme.TextColor), lost = Ui.Hex(UiTheme.DisabledTextColor);
        var groups = unit.FigureIds.Select(id => s.Figures.TryGetValue(id, out var f)
            ? $"[color=#{full}]{new string('●', card.Life - f.Wounds)}[/color][color=#{lost}]{new string('○', f.Wounds)}[/color]"
            : $"[color=#{lost}]✕[/color]");
        return string.Join(" ", groups);
    }

    /// <summary>The numerals of the orders on this unit that may be shown: pending in gold, playing bold and underlined, played faded.</summary>
    private string Orders(Unit unit)
    {
        var sb = new StringBuilder("[right]");
        if (_turns && _hidden.TryGetValue(unit.Owner, out var hidden))
        {
            int down = hidden.Orders.Skip(hidden.Revealed).Count(id => id == unit.Id) + (hidden.Feint == unit.Id ? 1 : 0);
            for (int i = 0; i < down; i++) sb.Append($"[color=#{Ui.Hex(UiTheme.TextColor)}]?[/color] ");
        }
        bool feint = unit.Owner == _viewer ? _ownFeint == unit.Id : _allyFeints.GetValueOrDefault(unit.Owner) == unit.Id;
        if (feint) sb.Append($"[color=#{Ui.Hex(UiTheme.DisabledTextColor)}]{Hud.FeintMark}[/color] ");
        if (!_orders.TryGetValue(unit.Owner, out var orders)) return sb.Append("[/right]").ToString();
        int seat = IndexOf(unit.Owner);
        for (int k = 0; k < orders.Length; k++)
        {
            if (orders[k] != unit.Id) continue;
            int turn = k * _turnOrder.Count + seat;
            bool turns = _turns && seat >= 0;
            bool playing = turns && turn == _turnIndex && _playing;
            bool played = turns && (turn < _turnIndex || turn == _turnIndex && !_playing);
            string n = Hud.Numeral(k);
            if (playing) sb.Append($"[b][u][color=#{Ui.Hex(Colors.White)}]{n}[/color][/u][/b] ");
            else if (played) sb.Append($"[color=#{Ui.Hex(UiTheme.DisabledTextColor)}]{n}[/color] ");
            else sb.Append($"[color=#{Ui.Hex(UiTheme.Accent)}]{n}[/color] ");
        }
        return sb.Append("[/right]").ToString();
    }
}

using System;
using System.Collections.Generic;
using System.Collections.Immutable;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Every player's army cards on the table. This control is the left column under the status panel: one group per other
/// player, headed with their name and life, holding Small cards. Your own cards lie along the bottom-left edge in
/// <see cref="YourRow"/>, which the HUD places. Each card carries its unit's order markers, wounds, figures and fallen
/// state. Your own and allies' markers show their faces (Feint as F); enemy markers still down show "?", read through
/// <see cref="PlayerView.For"/> and the revealed counts. The marker being played glows and lifts its card; played
/// markers fade. Clicking a card raises <see cref="UnitClicked"/>; GameController decides what that does.
/// </summary>
public partial class CardTable : PanelContainer
{
    private const int PerLine = 4;
    private const float OtherWidth = 100, OtherWidthTight = 80;
    private const int ScrollBarRoom = 14;

    public event Action<string>? UnitClicked;
    /// <summary>An order marker was dropped on one of your cards: (slot, unit id).</summary>
    public event Action<int, string>? OrderDropped;
    /// <summary>One of your markers on a card was clicked: its slot, to pick it up.</summary>
    public event Action<int>? MarkerPicked;
    /// <summary>One of your markers was dragged off a card and dropped where nothing takes it: its slot, to take it back.</summary>
    public event Action<int>? MarkerDragMissed;

    /// <summary>Whether you are placing orders: your living units' cards then take dropped markers.</summary>
    public bool OrdersOpen
    {
        get => _ordersOpen;
        set
        {
            _ordersOpen = value;
            foreach (var (unit, card) in _cards.Values) card.AcceptsOrders = TakesOrders(unit, card);
        }
    }
    private bool _ordersOpen;
    private int? _draggingSlot; // one of your markers being dragged off a card

    /// <summary>Your cards along the bottom-left edge, with the label above them. The HUD adds it to the screen.</summary>
    public Control YourRow => _yourRow;

    private readonly VBoxContainer _yourRow = new() { MouseFilter = MouseFilterEnum.Ignore, Visible = false };
    private readonly Label _yourLabel = Ui.Label("", 16);
    private readonly HBoxContainer _yourCards = new() { MouseFilter = MouseFilterEnum.Ignore };
    private ScrollContainer _scroll = null!;
    private VBoxContainer _list = null!;
    private MarginContainer _pad = null!; // keeps the cards clear of the scroll bar when it shows
    private float _otherWidth = OtherWidth;

    private readonly Dictionary<string, (Unit Unit, CardView Card)> _cards = new();

    // What the markers are drawn from: each player's visible orders (null entries are hidden or unplaced), the turn order
    // and the turn being played. Playback moves the turn on ahead of the settled state (ShowTurn).
    private readonly Dictionary<PlayerId, string?[]> _orders = new();
    // The viewer's own Feint and their allies' (allies' orders show like the viewer's own), and every enemy's markers still
    // face down (one ? per marker; where they sit is open to all once turns begin, which is which is not). Kept as each
    // player's true orders, Feint and revealed count, so playback can turn markers up ahead of the settled state; only the
    // counts are ever drawn.
    private PlayerId _viewer;
    private string? _ownFeint;
    private readonly Dictionary<PlayerId, string> _allyFeints = new();
    private readonly Dictionary<PlayerId, (ImmutableArray<string> Orders, string? Feint, int Revealed)> _hidden = new();
    private IReadOnlyList<PlayerId> _turnOrder = Array.Empty<PlayerId>();
    private bool _turns;
    private int _turnIndex = -1;
    private bool _playing;

    public CardTable()
    {
        _yourLabel.AutowrapMode = TextServer.AutowrapMode.Off;
        _yourLabel.MouseFilter = MouseFilterEnum.Ignore;
        _yourCards.AddThemeConstantOverride("separation", 8);
        _yourRow.AddThemeConstantOverride("separation", 20); // room for the active card's lift
        _yourRow.AddChild(_yourLabel);
        _yourRow.AddChild(_yourCards);
    }

    public override void _Ready()
    {
        _scroll = new ScrollContainer { HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled };
        _list = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _list.AddThemeConstantOverride("separation", 6);
        _pad = new MarginContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        _pad.AddChild(_list);
        _scroll.AddChild(_pad);
        AddChild(_scroll);
        Visible = false;
    }

    public override void _Notification(int what)
    {
        // Drag end reaches every node, so this hears it even if the card the marker came from was rebuilt meanwhile.
        if (what != (int)NotificationDragEnd || _draggingSlot is not int slot) return;
        _draggingSlot = null;
        if (!GetViewport().GuiIsDragSuccessful()) MarkerDragMissed?.Invoke(slot);
    }

    private bool TakesOrders(Unit unit, CardView card) => _ordersOpen && unit.Owner == _viewer && !card.Fallen;

    public override void _Process(double delta)
    {
        if (!Visible) return;
        // As tall as the groups, up to the room left above your row; the scroll container takes the rest.
        float want = _list.GetCombinedMinimumSize().Y;
        var size = new Vector2(_list.GetCombinedMinimumSize().X, Mathf.Max(40f, Mathf.Min(want, Room())));
        int pad = want > size.Y ? ScrollBarRoom : 0;
        size.X += pad;
        if (_scroll.CustomMinimumSize != size) _scroll.CustomMinimumSize = size;
        if (_pad.GetThemeConstant("margin_right") != pad) _pad.AddThemeConstantOverride("margin_right", pad);
    }

    /// <summary>The height the groups may take: from this column's top down to just above your row.</summary>
    private float Room()
    {
        float margins = GetThemeStylebox("panel").GetMinimumSize().Y;
        float rowTop = _yourRow.Visible && _yourRow.IsInsideTree() ? _yourRow.GlobalPosition.Y : GetViewportRect().Size.Y;
        return rowTop - 12 - GlobalPosition.Y - margins;
    }

    public void Clear()
    {
        foreach (var child in _list.GetChildren()) { _list.RemoveChild(child); child.QueueFree(); }
        foreach (var child in _yourCards.GetChildren()) { _yourCards.RemoveChild(child); child.QueueFree(); }
        _cards.Clear();
        _orders.Clear();
        _hidden.Clear();
        _ownFeint = null;
        _allyFeints.Clear();
        Visible = false;
        _yourRow.Visible = false;
    }

    /// <summary>Your own cards along the bottom edge.</summary>
    public IEnumerable<CardView> YourCards() => _yourCards.GetChildren().OfType<CardView>();

    /// <summary>The table card of this unit, or null.</summary>
    public CardView? CardFor(string unitId) => _cards.TryGetValue(unitId, out var c) ? c.Card : null;

    /// <summary>
    /// Lays every player's cards out as <paramref name="viewer"/> may see them. <paramref name="draft"/> is the viewer's
    /// orders still being placed (unit id per slot, null if empty), shown until they are committed.
    /// </summary>
    public void Refresh(GameState state, PlayerId viewer, Func<PlayerId, string> playerName, IReadOnlyList<string?>? draft = null)
    {
        float room = Room(); // before Clear hides your row
        Clear();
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

        _otherWidth = OthersHeight(state, viewer, OtherWidth) > room || !FitsWide(state, viewer, OtherWidth) ? OtherWidthTight : OtherWidth;
        foreach (var slot in state.Players)
        {
            var p = slot.Id;
            if (view.Orders.TryGetValue(p, out var committed))
                _orders[p] = committed.Select(id => id == PlayerView.Hidden ? null : id).ToArray();
            else if (p == viewer && draft is not null)
                _orders[p] = draft.Take(Constants.OrdersPerRound).ToArray();
            var units = state.Units.Values.Where(u => u.Owner == p).OrderBy(u => u.FigureIds.Min()).ToList();
            if (p == viewer) LayYourRow(state, units);
            else LayGroup(state, p, playerName(p), units);
        }
        Visible = _list.GetChildCount() > 0;
        _yourRow.Visible = _yourCards.GetChildCount() > 0;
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
        foreach (var (unit, card) in _cards.Values)
        {
            var markers = Markers(unit);
            card.SetMarkers(markers);
            card.SetActive(markers.Any(m => m.State == MarkerState.Playing));
        }
    }

    private void LayYourRow(GameState s, List<Unit> units)
    {
        _yourLabel.Text = $"■ Your army · {s.RemainingLife(_viewer)} life";
        _yourLabel.AddThemeColorOverride("font_color", VisualCatalog.PlayerColor(_viewer.Index));
        // A little smaller on short screens, so the board keeps its middle.
        float width = Mathf.Clamp(GetViewportRect().Size.Y * 0.15f, 96, 140);
        foreach (var unit in units) _yourCards.AddChild(NewCard(s, unit, CardSize.Compact, width));
    }

    private void LayGroup(GameState s, PlayerId p, string name, List<Unit> units)
    {
        bool ally = !s.AreEnemies(p, _viewer);
        var title = Ui.Label($"■ {name}{(ally ? " (ally)" : "")} · {s.RemainingLife(p)} life", 15);
        title.AutowrapMode = TextServer.AutowrapMode.Off;
        title.MouseFilter = MouseFilterEnum.Ignore;
        title.AddThemeColorOverride("font_color", VisualCatalog.PlayerColor(p.Index));
        _list.AddChild(title);
        var grid = new GridContainer { Columns = PerLine, MouseFilter = MouseFilterEnum.Ignore };
        grid.AddThemeConstantOverride("h_separation", 6);
        grid.AddThemeConstantOverride("v_separation", 6);
        foreach (var unit in units) grid.AddChild(NewCard(s, unit, CardSize.Small, _otherWidth));
        _list.AddChild(grid);
    }

    /// <summary>How far right the column may reach on screen (where the centred dice tray and panels begin). The HUD sets it.</summary>
    public Func<float> RightLimit { get; set; } = () => float.MaxValue;

    /// <summary>Whether the widest group, with cards this wide, ends before <see cref="RightLimit"/>.</summary>
    private bool FitsWide(GameState s, PlayerId viewer, float width)
    {
        int perLine = Math.Min(PerLine, s.Players.Where(p => p.Id != viewer)
            .Select(p => s.Units.Values.Count(u => u.Owner == p.Id)).DefaultIfEmpty(0).Max());
        float margins = GetThemeStylebox("panel").GetMinimumSize().X;
        return GlobalPosition.X + margins + perLine * width + (perLine - 1) * 6 + ScrollBarRoom <= RightLimit();
    }

    /// <summary>About how tall the other players' groups are with cards this wide.</summary>
    private static float OthersHeight(GameState s, PlayerId viewer, float width) =>
        s.Players.Where(p => p.Id != viewer)
            .Sum(p => 24 + Mathf.CeilToInt(s.Units.Values.Count(u => u.Owner == p.Id) / (float)PerLine) * (width * CardView.Aspect + 6));

    private CardView NewCard(GameState s, Unit unit, CardSize size, float width)
    {
        var card = new CardView(s.Cards[unit.CardId], size, width) { UnitId = unit.Id, HoverPreview = true };
        CardTokens.Show(card, s, unit);
        string id = unit.Id;
        card.Clicked += () => UnitClicked?.Invoke(id);
        card.OrderDropped += slot => OrderDropped?.Invoke(slot, id);
        card.MarkerClicked += slot => MarkerPicked?.Invoke(slot);
        card.MarkerDragged += slot => _draggingSlot = slot;
        card.AcceptsOrders = TakesOrders(unit, card);
        _cards[unit.Id] = (unit, card);
        return card;
    }

    /// <summary>
    /// The markers on this unit that may be shown, in slot order: its orders (pending, playing or played), then the Feint
    /// for your own and allies', then one face-down marker per enemy order or Feint still down. Your own carry their slot.
    /// </summary>
    private List<MarkerToken> Markers(Unit unit)
    {
        var markers = new List<MarkerToken>();
        bool own = unit.Owner == _viewer;
        if (_orders.TryGetValue(unit.Owner, out var orders))
        {
            int seat = IndexOf(unit.Owner);
            bool turns = _turns && seat >= 0;
            for (int k = 0; k < orders.Length; k++)
            {
                if (orders[k] != unit.Id) continue;
                int turn = k * _turnOrder.Count + seat;
                var state = turns && turn == _turnIndex && _playing ? MarkerState.Playing
                    : turns && (turn < _turnIndex || turn == _turnIndex && !_playing) ? MarkerState.Played
                    : MarkerState.Pending;
                markers.Add(new MarkerToken(Hud.Numeral(k), state, own ? k : -1));
            }
        }
        bool feint = own ? _ownFeint == unit.Id : _allyFeints.GetValueOrDefault(unit.Owner) == unit.Id;
        if (feint) markers.Add(new MarkerToken(Hud.FeintMark, MarkerState.Pending, own ? Constants.OrdersPerRound : -1));
        if (_turns && _hidden.TryGetValue(unit.Owner, out var hidden))
        {
            int down = hidden.Orders.Skip(hidden.Revealed).Count(id => id == unit.Id) + (hidden.Feint == unit.Id ? 1 : 0);
            for (int i = 0; i < down; i++) markers.Add(new MarkerToken("?", MarkerState.FaceDown));
        }
        return markers;
    }
}

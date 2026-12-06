using System;
using System.Collections.Generic;
using System.Linq;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The human's orders and their floating markers ("I · III") over the figures. Holds this round's <see cref="Draft"/>:
/// orders placed with the tray, then kept as markers until revealed, taken off in step with the banners as they play out.
/// Allies' orders and Feint (which the rules let teammates see) show the same way over their figures, tagged with the
/// ally's name.
/// </summary>
public sealed class OrderMarkers
{
    private readonly IReadOnlyDictionary<int, FigureView> _figures;
    private readonly Hud _hud;
    private readonly Func<PlayerId> _seat;
    private PlayerId _human => _seat();
    private readonly Func<GameState> _state;
    private readonly Action<Command> _submit;

    public OrderMarkers(IReadOnlyDictionary<int, FigureView> figures, Hud hud, Func<PlayerId> human, Func<GameState> state, Action<Command> submit)
    {
        _figures = figures;
        _hud = hud;
        _seat = human;
        _state = state;
        _submit = submit;
    }

    private GameState State => _state();

    /// <summary>The human's orders this round, or null when none are placed.</summary>
    public OrderDraft? Draft { get; set; }

    /// <summary>The short name an ally's markers are tagged with.</summary>
    public Func<PlayerId, string> AllyTag { get; set; } = p => $"P{p.Index + 1}";

    // Each ally's orders this round (unit id per slot, null once its turn has started in playback) and their Feint.
    private readonly Dictionary<PlayerId, (string?[] Orders, string? Feint)> _allies = new();

    /// <summary>Called when the human places, moves or picks up an order while assigning (the table shows the draft).</summary>
    public Action? DraftChanged { get; set; }

    /// <summary>Opens the tray with nothing placed (or with this round's draft, if a submit was rejected).</summary>
    public void OpenOrderTray()
    {
        Draft ??= new OrderDraft(Constants.OrdersPerRound + 1); // I, II, III and the Feint
        _hud.Dice.Dismiss();
        _hud.Orders.Open(Draft, State.Round);
        _hud.SetMessage("Drag an order onto one of your cards, or pick one and click a card or figure.");
        RefreshMarkers();
        DraftChanged?.Invoke();
    }

    public bool OrderTrayOpen => Draft is not null && _hud.Orders.Visible && State.Phase == Phase.AssignOrders;

    public void OnChipPressed(int slot)
    {
        if (!OrderTrayOpen) return;
        Draft!.Pick(slot);
        _hud.Orders.Refresh();
        RefreshMarkers();
        DraftChanged?.Invoke();
    }

    /// <summary>A marker dropped on your unit's card: it goes on the unit's first living figure, as a click there would place it.</summary>
    public void PlaceOnUnit(int slot, string unitId)
    {
        if (!OrderTrayOpen || !State.Units.TryGetValue(unitId, out var unit) || unit.Owner != _human) return;
        var first = State.LivingFigures(unit).FirstOrDefault();
        if (first is null) return;
        Draft!.Pick(slot);
        Place(first);
    }

    /// <summary>A marker dragged off a card and let go where nothing takes it: it comes off.</summary>
    public void DragEndedUnplaced(int slot)
    {
        if (!OrderTrayOpen) return;
        Draft!.Remove(slot);
        _hud.SetMessage("Drag an order onto one of your cards, or pick one and click a card or figure.");
        _hud.Orders.Refresh();
        RefreshMarkers();
        DraftChanged?.Invoke();
    }

    public void OnOrdersConfirmed()
    {
        // The tray hides itself before raising Confirmed.
        if (Draft is not { Complete: true } || State.Phase != Phase.AssignOrders || State.Orders.ContainsKey(_human)) return;
        var ids = Draft.UnitIds();
        _submit(new AssignOrders(_human, ids.Take(Constants.OrdersPerRound).ToList(), ids[Constants.OrdersPerRound]));
    }

    /// <summary>A click on a figure or card while the tray is open: its card opens, and if it's yours it takes the picked order.</summary>
    public void ClickWhileAssigning(int figureId)
    {
        var fig = State.Figures[figureId];
        _hud.Card.ShowFigure(State, fig);
        if (State.Units[fig.UnitId].Owner != _human) return;
        Place(fig);
    }

    /// <summary>Puts the picked marker (or the next empty one) on your figure, then redraws the tray, markers and table.</summary>
    private void Place(Figure fig)
    {
        int figureId = fig.Id;
        if (!Draft!.PlaceOn(fig.UnitId, figureId))
        {
            _hud.SetMessage("Every order is placed. Pick one up to move it, or confirm.");
            return;
        }
        _hud.SetMessage(Draft.Complete ? "All orders placed. Confirm, or drag one to another card." : "Drag an order onto one of your cards, or pick one and click a card or figure.");
        _hud.Orders.Refresh();
        RefreshMarkers();
        DraftChanged?.Invoke();
    }

    /// <summary>Picks up orders allies have set since (from the settled state) and redraws every marker.</summary>
    public void RefreshAllies()
    {
        if (State.Phase is Phase.AssignOrders or Phase.Turns)
            foreach (var (p, orders) in State.Orders)
            {
                if (p == _human || State.AreEnemies(p, _human) || _allies.ContainsKey(p)) continue;
                int revealed = State.RevealedCount.GetValueOrDefault(p);
                _allies[p] = (orders.Select((id, k) => k < revealed ? null : id).ToArray(), State.Feints.GetValueOrDefault(p));
            }
        RefreshMarkers();
    }

    /// <summary>Shows the human's order markers over the figures they sit on, and allies' over the first figure of each of their units.</summary>
    public void RefreshMarkers()
    {
        foreach (var (id, view) in _figures)
        {
            string own = Draft is null ? "" : string.Join(" · ", Draft.SlotsOnFigure(id).Select(Hud.MarkerLabel));
            string ally = AllyMarkers(id);
            view.SetMarkers(own.Length > 0 && ally.Length > 0 ? $"{own}  {ally}" : own + ally);
        }
    }

    private string AllyMarkers(int figureId)
    {
        if (_allies.Count == 0 || State.Units.Values.FirstOrDefault(u => u.FigureIds.Contains(figureId)) is not { } unit) return "";
        if (!_allies.TryGetValue(unit.Owner, out var a)) return "";
        // On the unit's first figure still shown on the board.
        int? first = unit.FigureIds.Where(id => _figures.TryGetValue(id, out var v) && v.Visible).Cast<int?>().FirstOrDefault();
        if (first != figureId) return "";
        var slots = Enumerable.Range(0, a.Orders.Length).Where(k => a.Orders[k] == unit.Id).ToList();
        if (a.Feint == unit.Id) slots.Add(Constants.OrdersPerRound);
        return slots.Count == 0 ? "" : $"{AllyTag(unit.Owner)}: {string.Join(" · ", slots.Select(Hud.MarkerLabel))}";
    }

    /// <summary>Takes markers off as their orders play out, in step with the banners.</summary>
    public void OnEventPlayed(GameEvent e)
    {
        if (OnAllyEvent(e)) RefreshMarkers();
        if (Draft is null) return;
        switch (e)
        {
            case TurnStarted t when t.Player == _human:
                Draft.Remove(t.OrderIndex);
                break;
            case TurnSkipped t when t.Player == _human:
                Draft.Remove(t.OrderIndex);
                break;
            case RoundEnded:
                Draft = null;
                break;
            case FigureDestroyed d:
                MoveMarkersOff(d.FigureId);
                break;
            default:
                return;
        }
        RefreshMarkers();
    }

    /// <summary>Allies' markers come off as their turns start, and all go at the end of the round; true if any changed.</summary>
    private bool OnAllyEvent(GameEvent e)
    {
        switch (e)
        {
            case TurnStarted t when _allies.TryGetValue(t.Player, out var a) && t.OrderIndex < a.Orders.Length:
                a.Orders[t.OrderIndex] = null;
                return true;
            case TurnSkipped t when _allies.TryGetValue(t.Player, out var a) && t.OrderIndex < a.Orders.Length:
                a.Orders[t.OrderIndex] = null;
                return true;
            case RoundEnded when _allies.Count > 0:
                _allies.Clear();
                return true;
            case FigureDestroyed when _allies.Count > 0:
                return true;
            default:
                return false;
        }
    }

    /// <summary>Forgets allies' orders (a new match).</summary>
    public void ClearAllies() => _allies.Clear();

    /// <summary>A squad figure holding markers is destroyed: its unit keeps the orders, so they move to a figure still standing.</summary>
    public void MoveMarkersOff(int deadFigureId)
    {
        var slots = Draft!.SlotsOnFigure(deadFigureId).ToList();
        if (slots.Count == 0) return;
        var unitId = Draft[slots[0]]!.Value.UnitId;
        // The state is already final for the whole batch; a figure still shown on the board is alive at this point of playback.
        int? heir = State.Units.TryGetValue(unitId, out var unit)
            ? unit.FigureIds.Where(id => id != deadFigureId && _figures.TryGetValue(id, out var v) && v.Visible).Cast<int?>().FirstOrDefault()
            : null;
        if (heir is not int to) return; // the unit is wiped out: the markers go when its turns are skipped
        foreach (var slot in slots)
        {
            Draft.Pick(slot);
            Draft.PlaceOn(unitId, to);
        }
    }
}

using System;
using System.Collections.Generic;
using System.Linq;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The human's orders and their floating markers ("I · III") over the figures. Holds this round's <see cref="Draft"/>:
/// orders placed with the tray, then kept as markers until revealed, taken off in step with the banners as they play out.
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

    /// <summary>Called when the human places, moves or picks up an order while assigning (the roster shows the draft).</summary>
    public Action? DraftChanged { get; set; }

    /// <summary>Opens the tray with nothing placed (or with this round's draft, if a submit was rejected).</summary>
    public void OpenOrderTray()
    {
        Draft ??= new OrderDraft(Constants.OrdersPerRound + 1); // I, II, III and the Feint
        _hud.Dice.Dismiss();
        _hud.Orders.Open(Draft);
        _hud.SetMessage("Pick an order, then click one of your figures to give it that order.");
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

    public void OnOrdersConfirmed()
    {
        // The tray hides itself before raising Confirmed.
        if (Draft is not { Complete: true } || State.Phase != Phase.AssignOrders || State.Orders.ContainsKey(_human)) return;
        var ids = Draft.UnitIds();
        _submit(new AssignOrders(_human, ids.Take(Constants.OrdersPerRound).ToList(), ids[Constants.OrdersPerRound]));
    }

    /// <summary>A click on the board while the tray is open: your figure takes an order, any other just shows its card.</summary>
    public void ClickWhileAssigning(int figureId)
    {
        var fig = State.Figures[figureId];
        if (State.Units[fig.UnitId].Owner != _human)
        {
            _hud.Card.ShowFigure(State, fig);
            return;
        }
        if (!Draft!.PlaceOn(fig.UnitId, figureId))
        {
            _hud.SetMessage("Every order is placed. Pick one up to move it, or confirm.");
            return;
        }
        _hud.SetMessage(Draft.Complete ? "All orders placed. Confirm, or pick one up to move it." : "Pick an order, then click one of your figures to give it that order.");
        _hud.Orders.Refresh();
        RefreshMarkers();
        DraftChanged?.Invoke();
    }

    /// <summary>Shows the human's order markers over the figures they sit on.</summary>
    public void RefreshMarkers()
    {
        foreach (var (id, view) in _figures)
            view.SetMarkers(Draft is null ? "" : string.Join(" · ", Draft.SlotsOnFigure(id).Select(Hud.MarkerLabel)));
    }

    /// <summary>Takes markers off as their orders play out, in step with the banners.</summary>
    public void OnEventPlayed(GameEvent e)
    {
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

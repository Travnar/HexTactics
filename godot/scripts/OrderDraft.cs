using System;
using System.Collections.Generic;
using System.Linq;

namespace Tactics.Game;

/// <summary>
/// The human's orders as they place them: which figure each order slot (I, II, III) sits on, and which chip is
/// picked up. Plain C#, no Godot types. After the orders are committed it keeps the markers until each is revealed.
/// </summary>
public sealed class OrderDraft
{
    private readonly (string UnitId, int FigureId)?[] _slots;

    public OrderDraft(int slots)
    {
        if (slots <= 0) throw new ArgumentOutOfRangeException(nameof(slots));
        _slots = new (string, int)?[slots];
    }

    public int Slots => _slots.Length;

    /// <summary>The chip in hand, placed on the next figure clicked.</summary>
    public int? Picked { get; private set; }

    public (string UnitId, int FigureId)? this[int slot] => _slots[slot];

    public bool Complete => _slots.All(s => s is not null);

    /// <summary>Picks up a chip; picking a placed chip takes it off its figure.</summary>
    public void Pick(int slot)
    {
        _slots[slot] = null;
        Picked = slot;
    }

    /// <summary>
    /// Places the picked chip, or the lowest empty slot when nothing is picked, on the figure, then clears the pick.
    /// Returns false when every slot is full and nothing is picked.
    /// </summary>
    public bool PlaceOn(string unitId, int figureId)
    {
        int slot = Picked ?? Array.FindIndex(_slots, s => s is null);
        if (slot < 0) return false;
        _slots[slot] = (unitId, figureId);
        Picked = null;
        return true;
    }

    /// <summary>Takes a slot's marker off the board (its order was revealed or skipped).</summary>
    public void Remove(int slot)
    {
        _slots[slot] = null;
        if (Picked == slot) Picked = null;
    }

    /// <summary>The unit for each slot in order. Valid only when <see cref="Complete"/>.</summary>
    public IReadOnlyList<string> UnitIds()
    {
        if (!Complete) throw new InvalidOperationException("Not every order is placed.");
        return _slots.Select(s => s!.Value.UnitId).ToList();
    }

    /// <summary>The slots placed on a figure, lowest first.</summary>
    public IEnumerable<int> SlotsOnFigure(int figureId)
    {
        for (int i = 0; i < _slots.Length; i++)
            if (_slots[i] is { } s && s.FigureId == figureId) yield return i;
    }
}

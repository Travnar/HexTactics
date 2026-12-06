using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The large card: a unit's full <see cref="CardView"/>, docked at the right edge under the log, with a ✕ to put it away.
/// Clicking a figure or a card opens it (<see cref="ShowFigure"/>); clicking another unit replaces it; Esc or ✕ closes it.
/// Board clicks never close it, since clicking an empty hex is how a figure moves. For your selected figure it also shows
/// a button for each special attack it can use now (<see cref="SetSpecials"/>), under the card's abilities.
/// </summary>
public partial class UnitCardPanel : Control
{
    /// <summary>A special attack button was pressed: the ability id.</summary>
    public event Action<string>? SpecialPressed;

    private CardView? _card;
    private Button _close = null!;

    /// <summary>The unit the card shows, or null when it's put away.</summary>
    public string? UnitId => Visible ? _card?.UnitId : null;

    public override void _Ready()
    {
        MouseFilter = MouseFilterEnum.Ignore;
        _close = Ui.Button("✕", () => Visible = false);
        _close.CustomMinimumSize = new Vector2(30, 30);
        _close.TooltipText = "Put the card away (Esc)";
        _close.ZIndex = 1;
        AddChild(_close);
        Visible = false;
    }

    /// <summary>Shows a button per (ability id, name), or hides the row when there are none.</summary>
    public void SetSpecials(IEnumerable<(string Id, string Name)> specials)
    {
        if (_card is null) return;
        var row = _card.Specials;
        foreach (var child in row.GetChildren()) { row.RemoveChild(child); child.QueueFree(); }
        foreach (var (id, name) in specials)
        {
            var button = Ui.Button(name, () => SpecialPressed?.Invoke(id));
            button.TooltipText = "Use this instead of attacking: then click where to aim it.";
            button.CustomMinimumSize = new Vector2(0, 32);
            button.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            row.AddChild(button);
        }
        row.Visible = row.GetChildCount() > 0;
        _card.UpdateMinimumSize();
    }

    /// <summary>Opens the card of <paramref name="f"/>'s unit, with its life and wounds as they stand.</summary>
    public void ShowFigure(GameState s, Figure f)
    {
        var unit = s.Units[f.UnitId];
        if (_card?.UnitId != unit.Id)
        {
            _card?.QueueFree();
            _card = new CardView(s.CardOf(f), CardSize.Full) { UnitId = unit.Id };
            AddChild(_card);
            MoveChild(_close, -1);
            _close.Position = new Vector2(CardView.FullWidth - 18, -12);
        }
        else SetSpecials(Array.Empty<(string, string)>());
        Refresh(s);
        Visible = true;
        Callable.From(Dock).CallDeferred();
    }

    /// <summary>Right edge, its foot just above the End activation button.</summary>
    private void Dock()
    {
        if (_card is null) return;
        float h = _card.GetCombinedMinimumSize().Y;
        OffsetLeft = OffsetRight = -CardView.FullWidth - 30; // offsets, not Position: they count from the bottom-right anchor
        OffsetTop = OffsetBottom = -h - BottomGap;
    }

    private const float BottomGap = 62;

    /// <summary>Re-reads the shown unit's life, wounds and figures from <paramref name="s"/>.</summary>
    public void Refresh(GameState s)
    {
        if (_card?.UnitId is not { } id || !s.Units.TryGetValue(id, out var unit)) return;
        CardTokens.Show(_card, s, unit);
    }

    /// <summary>Puts the card away if it's out; whether it was.</summary>
    public bool CloseIfOpen()
    {
        if (!Visible) return false;
        Visible = false;
        return true;
    }
}

/// <summary>A table or large card's title, life, wounds, figures and fallen state, read from a unit as it stands.</summary>
public static class CardTokens
{
    public static void Show(CardView card, GameState s, Unit unit)
    {
        var c = s.Cards[unit.CardId];
        var living = s.LivingFigures(unit).ToList();
        card.SetTitle(Hud.UnitCardName(s, unit));
        if (c.Kind == UnitKind.Squad)
        {
            card.SetFigures(living.Count, c.FigureCount);
            card.SetLife(living.Count, c.FigureCount);
            card.SetWounds(0);
        }
        else
        {
            int wounds = living.Count > 0 ? living[0].Wounds : c.Life;
            card.SetLife(c.Life - wounds, c.Life);
            card.SetWounds(living.Count > 0 ? wounds : 0);
        }
        card.SetFallen(living.Count == 0);
    }
}

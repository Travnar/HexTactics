using System;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The order chips I, II and III, and the Feint, which is never revealed. Pressing a chip raises <see cref="ChipPressed"/> (GameController picks it up in the
/// <see cref="OrderDraft"/>); clicking one of your figures places it. <b>Confirm orders</b> is enabled once every chip is placed.
/// </summary>
public partial class OrderTray : Control
{
    public event Action<int>? ChipPressed;
    public event Action? Confirmed;

    /// <summary>A unit's short name for a placed chip.</summary>
    public Func<string, string> UnitName { get; set; } = id => id;

    private HBoxContainer _chipRow = null!;
    private Button[] _chips = Array.Empty<Button>();
    private Button _confirm = null!;
    private OrderDraft? _draft;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(460, 0) };
        box.AddThemeConstantOverride("separation", 8);
        var title = Ui.Label("Assign your orders", 20);
        title.HorizontalAlignment = HorizontalAlignment.Center;
        box.AddChild(title);
        var hint = Ui.Label($"Pick an order, then click one of your figures. A unit can take more than one. The Feint is never revealed: put it where it keeps them guessing.", 14);
        hint.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        hint.HorizontalAlignment = HorizontalAlignment.Center;
        box.AddChild(hint);
        _chipRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _chipRow.AddThemeConstantOverride("separation", 10);
        box.AddChild(_chipRow);
        var confirmRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _confirm = Ui.Button("Confirm orders", () =>
        {
            if (_draft is not { Complete: true }) return;
            Visible = false;
            Confirmed?.Invoke();
        });
        confirmRow.AddChild(_confirm);
        box.AddChild(confirmRow);
        AddChild(Ui.Panel(box));
        Visible = false;
    }

    public void Open(OrderDraft draft)
    {
        _draft = draft;
        if (_chips.Length != draft.Slots)
        {
            foreach (var c in _chips) c.QueueFree();
            _chips = new Button[draft.Slots];
            for (int i = 0; i < _chips.Length; i++)
            {
                int slot = i;
                _chips[i] = Ui.Button("", () => ChipPressed?.Invoke(slot));
                if (i >= Constants.OrdersPerRound) _chips[i].TooltipText = "The Feint: never revealed, it does nothing but keep your opponents guessing.";
                _chips[i].CustomMinimumSize = new Vector2(130, 40);
                _chipRow.AddChild(_chips[i]);
            }
        }
        Refresh();
        Visible = true;
    }

    /// <summary>Redraws the chips from the draft: the picked one highlighted, placed ones with their unit's name.</summary>
    public void Refresh()
    {
        if (_draft is null) return;
        for (int i = 0; i < _chips.Length; i++)
        {
            var placed = _draft[i];
            _chips[i].Text = placed is { } p ? $"{ChipName(i)}: {UnitName(p.UnitId)}" : ChipName(i);
            _chips[i].Modulate = _draft.Picked == i ? VisualCatalog.MarkerColor : Colors.White;
        }
        _confirm.Disabled = !_draft.Complete;
    }

    private static string ChipName(int slot) => slot >= Constants.OrdersPerRound ? "Feint" : Hud.Numeral(slot);

    public void Close() => Visible = false;
}

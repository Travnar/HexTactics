using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>Lets the human place Order markers I, II and III on their units.</summary>
public partial class OrderDialog : Control
{
    public event Action<IReadOnlyList<string>>? Confirmed;

    private readonly OptionButton[] _slots = new OptionButton[Constants.OrdersPerRound];
    private readonly List<string> _unitIds = new();

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(440, 0) };
        box.AddChild(Ui.Label("Assign your orders", 20));
        box.AddChild(Ui.Label("Each marker activates that unit on your 1st, 2nd and 3rd turn this round. A unit can take more than one.", 14));
        string[] numerals = { "I", "II", "III" };
        for (int i = 0; i < _slots.Length; i++)
        {
            var row = new HBoxContainer();
            var label = Ui.Label($"Order {numerals[i]}", 16);
            label.AutowrapMode = TextServer.AutowrapMode.Off;
            label.CustomMinimumSize = new Vector2(90, 0);
            row.AddChild(label);
            _slots[i] = new OptionButton { CustomMinimumSize = new Vector2(240, 32) };
            row.AddChild(_slots[i]);
            box.AddChild(row);
        }
        box.AddChild(Ui.Button("Confirm orders", () =>
        {
            var chosen = _slots.Select(s => _unitIds[s.Selected]).ToList();
            Visible = false;
            Confirmed?.Invoke(chosen);
        }));
        var panel = Ui.Panel(box);
        AddChild(panel);
        Visible = false;
    }

    public void Open(GameState s, PlayerId me)
    {
        _unitIds.Clear();
        var units = s.Units.Values.Where(u => u.Owner == me && s.LivingFigures(u).Any()).OrderBy(u => u.Id).ToList();
        foreach (var slot in _slots) slot.Clear();
        foreach (var u in units)
        {
            _unitIds.Add(u.Id);
            foreach (var slot in _slots) slot.AddItem(s.Cards[u.CardId].Name);
        }
        for (int i = 0; i < _slots.Length; i++) _slots[i].Selected = Math.Min(i, units.Count - 1);
        Visible = true;
    }
}

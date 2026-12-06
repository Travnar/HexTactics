using System;
using System.Collections.Generic;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// Shows the initiative roll as a player moment: one d20 per player, in their colour, shaking in the hand; a click on the
/// dice or <b>Roll for initiative</b> throws them all, each player's number shows as their die lands, then the turn
/// order and a <b>Begin</b> button. The rolls are already decided by the rules.
/// Tied players are re-rolled by the rules, but only first rolls are shown; the turn order line is authoritative.
/// </summary>
public partial class InitiativePanel : Control
{
    private VBoxContainer _rows = null!;
    private Button _roll = null!;
    private Label _order = null!;
    private Button _begin = null!;

    private DiceStage _stage = null!;
    private readonly List<(Label Value, Die3D Die, int Roll)> _dice = new();
    private int _generation;
    private Action? _done;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(360, 0) };
        box.AddThemeConstantOverride("separation", 8);
        var title = Ui.Label("Initiative", 24);
        title.HorizontalAlignment = HorizontalAlignment.Center;
        _stage = new DiceStage(new Vector2(360, 130), 3.6f, new Color("2b1d18"));
        _stage.Clicked += OnRollPressed;
        _rows = new VBoxContainer();
        _rows.AddThemeConstantOverride("separation", 6);
        _roll = Ui.Button("Roll for initiative", OnRollPressed);
        _roll.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        _order = Ui.Label("", 17);
        _order.HorizontalAlignment = HorizontalAlignment.Center;
        _begin = Ui.Button("Begin", OnBeginPressed);
        _begin.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        box.AddChild(title);
        box.AddChild(_stage);
        box.AddChild(_rows);
        box.AddChild(_roll);
        box.AddChild(_order);
        box.AddChild(_begin);
        AddChild(Ui.Panel(box));
        Visible = false;
    }

    /// <summary>
    /// Shows one row per player with an unrolled d20, waits for <b>Roll for initiative</b>, reveals the rolls,
    /// then shows the turn order and waits for <b>Begin</b>, which calls <paramref name="done"/> once.
    /// </summary>
    public void Open(IReadOnlyList<(string Name, Color Color, int Roll)> rows, IReadOnlyList<string> turnOrder, Action done)
    {
        _generation++;
        _done = done;
        _dice.Clear();
        _stage.Clear();
        foreach (var child in _rows.GetChildren()) { _rows.RemoveChild(child); child.QueueFree(); }
        foreach (var (name, color, roll) in rows)
        {
            var row = new HBoxContainer();
            row.AddThemeConstantOverride("separation", 10);
            var label = Ui.Label(name, 17);
            label.AutowrapMode = TextServer.AutowrapMode.Off;
            label.VerticalAlignment = VerticalAlignment.Center;
            label.SizeFlagsHorizontal = SizeFlags.ExpandFill;
            label.AddThemeColorOverride("font_color", color);
            var value = Ui.Label("–", 18);
            value.AutowrapMode = TextServer.AutowrapMode.Off;
            value.HorizontalAlignment = HorizontalAlignment.Right;
            value.CustomMinimumSize = new Vector2(36, 0);
            var caption = Ui.Label("d20", 13);
            caption.AutowrapMode = TextServer.AutowrapMode.Off;
            caption.VerticalAlignment = VerticalAlignment.Center;
            caption.AddThemeColorOverride("font_color", new Color("999999"));
            row.AddChild(label);
            row.AddChild(caption);
            row.AddChild(value);
            _rows.AddChild(row);
            var die = _stage.Add(Die3D.D20(color.Darkened(0.25f)));
            _dice.Add((value, die, roll));
        }
        float size = Mathf.Min(1.1f, (_stage.WorldWidth - 1) / Mathf.Max(1, _dice.Count) / 1.6f);
        for (int i = 0; i < _dice.Count; i++)
        {
            var die = _dice[i].Die;
            die.Size = size * 0.8f;
            _stage.Hold(die, new Vector3(HandX(i), 1.4f, 0));
        }
        _order.Text = "Turn order: " + string.Join(", ", turnOrder);
        _order.Visible = false;
        _begin.Visible = false;
        _roll.Visible = true;
        Visible = true;
        _roll.GrabFocus();
    }

    /// <summary>Hides the panel and drops the pending roll; its <c>done</c> is never called.</summary>
    public void Abort()
    {
        _generation++;
        _done = null;
        _stage.Clear();
        Visible = false;
    }

    private void OnRollPressed()
    {
        if (!_roll.Visible) return;
        _roll.Visible = false;
        int gen = _generation;
        int left = _dice.Count;
        for (int i = 0; i < _dice.Count; i++)
        {
            var (value, die, roll) = _dice[i];
            die.Size = die.Size / 0.8f;
            var to = new Vector3(SlotX(i), die.RestHeight, (float)GD.RandRange(-0.25, 0.25));
            _stage.Throw(die, Die3D.D20Index(roll), Vector3.Zero, to, Pacing.Scaled(0.08f) * i, () =>
            {
                if (gen != _generation) return;
                value.Text = roll.ToString();
                if (--left > 0) return;
                _order.Visible = true;
                _begin.Visible = true;
                _begin.GrabFocus();
            });
        }
        SoundBank.Play(Sfx.Dice);
    }

    // Where die i of the row lands, spread evenly across the table, and where it waits in the hand before that.
    private float SlotX(int i) => (i - (_dice.Count - 1) / 2f) * Mathf.Min(1.6f, (_stage.WorldWidth - 1) / Mathf.Max(1, _dice.Count));
    private float HandX(int i) => -_stage.WorldWidth / 2 + 0.9f + i * 0.7f;

    private void OnBeginPressed()
    {
        var done = _done;
        if (done is null) return;
        _done = null;
        Visible = false;
        done();
    }
}

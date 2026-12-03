using System;
using System.Collections.Generic;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// Shows the initiative roll as a player moment: one d20 per player showing "?", a <b>Roll for initiative</b> button,
/// then the rolls one at a time, the turn order and a <b>Begin</b> button. The rolls are already decided by the rules.
/// Tied players are re-rolled by the rules, but only first rolls are shown; the turn order line is authoritative.
/// </summary>
public partial class InitiativePanel : Control
{
    /// <summary>Playback speed multiplier, set by the <see cref="EventPlayer"/>.</summary>
    public float Speed { get; set; } = 1f;

    private VBoxContainer _rows = null!;
    private Button _roll = null!;
    private Label _order = null!;
    private Button _begin = null!;

    private readonly List<(Label Die, int Roll)> _dice = new();
    private int _generation;
    private Action? _done;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(360, 0) };
        box.AddThemeConstantOverride("separation", 8);
        var title = Ui.Label("Initiative", 24);
        title.HorizontalAlignment = HorizontalAlignment.Center;
        _rows = new VBoxContainer();
        _rows.AddThemeConstantOverride("separation", 6);
        _roll = Ui.Button("Roll for initiative", OnRollPressed);
        _roll.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        _order = Ui.Label("", 17);
        _order.HorizontalAlignment = HorizontalAlignment.Center;
        _begin = Ui.Button("Begin", OnBeginPressed);
        _begin.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        box.AddChild(title);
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
            var (die, panel) = Die();
            var caption = Ui.Label("d20", 13);
            caption.AutowrapMode = TextServer.AutowrapMode.Off;
            caption.VerticalAlignment = VerticalAlignment.Center;
            caption.AddThemeColorOverride("font_color", new Color("999999"));
            row.AddChild(label);
            row.AddChild(caption);
            row.AddChild(panel);
            _rows.AddChild(row);
            _dice.Add((die, roll));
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
        Visible = false;
    }

    private void OnRollPressed()
    {
        if (!_roll.Visible) return;
        _roll.Visible = false;
        Reveal(_generation, 0);
    }

    private void Reveal(int gen, int index)
    {
        if (gen != _generation) return;
        if (index >= _dice.Count)
        {
            _order.Visible = true;
            _begin.Visible = true;
            _begin.GrabFocus();
            return;
        }
        var (die, roll) = _dice[index];
        die.Text = roll.ToString();
        GetTree().CreateTimer(Pacing.DieReveal / Speed).Timeout += () => Reveal(gen, index + 1);
    }

    private void OnBeginPressed()
    {
        var done = _done;
        if (done is null) return;
        _done = null;
        Visible = false;
        done();
    }

    private static (Label Die, PanelContainer Panel) Die()
    {
        var label = Ui.Label("?", 18);
        label.AutowrapMode = TextServer.AutowrapMode.Off;
        label.HorizontalAlignment = HorizontalAlignment.Center;
        label.AddThemeColorOverride("font_color", new Color(0.08f, 0.09f, 0.11f));
        var panel = Ui.Panel(label, new Color("e8e2d0"));
        var style = (StyleBoxFlat)panel.GetThemeStylebox("panel");
        style.ContentMarginLeft = style.ContentMarginRight = 8;
        style.ContentMarginTop = style.ContentMarginBottom = 4;
        panel.CustomMinimumSize = new Vector2(56, 0);
        return (label, panel);
    }
}

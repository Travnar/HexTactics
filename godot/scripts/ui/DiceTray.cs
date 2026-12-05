using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Reveals a dice roll one die at a time. When a human figure defends, it waits on a <b>Roll defense</b> button
/// before showing the defense dice. The result is already decided by the rules; this only chooses when you see it.
/// </summary>
public partial class DiceTray : Control
{
    private RichTextLabel _title = null!;
    private HBoxContainer _attackRow = null!;
    private HBoxContainer _defenseRow = null!;
    private Button _rollDefense = null!;
    private RichTextLabel _result = null!;

    private int _generation;
    private Action? _done;
    private Action? _onRollDefense;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(420, 0) };
        box.AddThemeConstantOverride("separation", 6);
        _title = Ui.Rich(18);
        _attackRow = new HBoxContainer();
        _defenseRow = new HBoxContainer();
        _rollDefense = Ui.Button("Roll defense", OnRollDefensePressed);
        _rollDefense.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        _result = Ui.Rich(18);
        box.AddChild(_title);
        box.AddChild(_attackRow);
        box.AddChild(_defenseRow);
        box.AddChild(_rollDefense);
        box.AddChild(_result);
        var panel = Ui.Panel(box);
        AddChild(panel);
        // Only the Roll defense button takes clicks; the rest lets them through to the board.
        foreach (var c in new Control[] { this, panel, box, _title, _attackRow, _defenseRow, _result })
            c.MouseFilter = MouseFilterEnum.Ignore;
        Visible = false;
    }

    /// <summary>The color of a face. Faces that don't count for this roll (a Shield on attack, a Blade on defense) are grey.</summary>
    public static Color FaceColor(DieFace f, bool attack) => f switch
    {
        DieFace.Blade when attack => new Color("d8644a"),   // blood-red iron
        DieFace.Shield when !attack => new Color("86a2c4"), // cold steel blue
        DieFace.Crest => new Color("d6af5e"),               // tarnished gold
        _ => new Color("6e675f"),                           // dull gunmetal
    };

    /// <summary>A face as colored BBCode text.</summary>
    public static string Face(DieFace f, bool attack) => $"[color=#{Ui.Hex(FaceColor(f, attack))}]{f}[/color]";

    /// <summary>
    /// Reveals the attack dice, then (after the Roll defense click if <paramref name="waitForDefenseClick"/>) the defense dice,
    /// shows the wounds, holds, and calls <paramref name="done"/> once.
    /// </summary>
    public void Play(string title, IReadOnlyList<DieFace> attack, IReadOnlyList<DieFace>? defense, int wounds, bool waitForDefenseClick, Action done)
    {
        int gen = ++_generation;
        _done = done;
        _onRollDefense = null;
        _title.Text = $"[b]{title}[/b]";
        _result.Text = "";
        _rollDefense.Visible = false;
        ClearRow(_attackRow, "Attack:");
        ClearRow(_defenseRow, "Defense:");
        if (defense is null) _defenseRow.AddChild(RowLabel("No defense roll"));
        Visible = true;

        Reveal(gen, _attackRow, attack, true, () =>
        {
            _attackRow.AddChild(RowLabel(Count(Dice.Blades(attack), "hit")));
            if (defense is null) { Finish(gen, wounds); return; }
            void RevealDefense() => Reveal(gen, _defenseRow, defense, false, () =>
            {
                _defenseRow.AddChild(RowLabel(Count(Dice.Shields(defense), "block")));
                Finish(gen, wounds);
            });
            if (!waitForDefenseClick) { RevealDefense(); return; }
            _onRollDefense = RevealDefense;
            _rollDefense.Visible = true;
            _rollDefense.GrabFocus();
        });
    }

    /// <summary>Hides the tray once its roll has finished; a roll still playing is left alone.</summary>
    public void Dismiss()
    {
        if (_done is null && _onRollDefense is null) Visible = false;
    }

    /// <summary>Hides the tray and drops the pending roll; its <c>done</c> is never called.</summary>
    public void Abort()
    {
        _generation++;
        _done = null;
        _onRollDefense = null;
        _rollDefense.Visible = false;
        Visible = false;
    }

    private void OnRollDefensePressed()
    {
        var next = _onRollDefense;
        if (next is null) return;
        _onRollDefense = null;
        _rollDefense.Visible = false;
        next();
    }

    private void Reveal(int gen, HBoxContainer row, IReadOnlyList<DieFace> faces, bool attack, Action then, int index = 0)
    {
        if (gen != _generation) return;
        if (index >= faces.Count) { then(); return; }
        row.AddChild(Die(faces[index], attack));
        SoundBank.Play(Sfx.Dice);
        Wait(gen, Pacing.DieReveal, () => Reveal(gen, row, faces, attack, then, index + 1));
    }

    private void Finish(int gen, int wounds)
    {
        _result.Text = wounds > 0 ? $"[color=#ff7060][b]{wounds} wound{(wounds == 1 ? "" : "s")}[/b][/color]" : "No damage";
        Wait(gen, Pacing.ResultHold, () =>
        {
            var done = _done;
            _done = null;
            done?.Invoke();
        });
    }

    private void Wait(int gen, float seconds, Action then) =>
        GetTree().CreateTimer(seconds, processAlways: false).Timeout += () => { if (gen == _generation) then(); };

    private static void ClearRow(HBoxContainer row, string caption)
    {
        foreach (var child in row.GetChildren()) { row.RemoveChild(child); child.QueueFree(); }
        var label = RowLabel(caption);
        label.CustomMinimumSize = new Vector2(80, 0);
        row.AddChild(label);
    }

    private static string Count(int n, string noun) => $"({n} {noun}{(n == 1 ? "" : "s")})";

    private static Label RowLabel(string text)
    {
        var label = Ui.Label(text, 16);
        label.MouseFilter = MouseFilterEnum.Ignore;
        label.AutowrapMode = TextServer.AutowrapMode.Off;
        label.VerticalAlignment = VerticalAlignment.Center;
        return label;
    }

    private static PanelContainer Die(DieFace f, bool attack)
    {
        var label = Ui.Label(f.ToString(), 15);
        label.AutowrapMode = TextServer.AutowrapMode.Off;
        label.HorizontalAlignment = HorizontalAlignment.Center;
        Ui.Ink(label);
        label.MouseFilter = MouseFilterEnum.Ignore;
        var panel = Ui.Panel(label, FaceColor(f, attack));
        panel.MouseFilter = MouseFilterEnum.Ignore;
        var style = (StyleBoxFlat)panel.GetThemeStylebox("panel");
        style.ContentMarginLeft = style.ContentMarginRight = 8;
        style.ContentMarginTop = style.ContentMarginBottom = 4;
        panel.CustomMinimumSize = new Vector2(64, 0);
        return panel;
    }
}

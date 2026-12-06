using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Shows a roll as real dice thrown onto a little table (<see cref="DiceStage"/>): the attack dice from the left into the
/// back row, the defense dice from the right into the front row. When a human figure defends, its dice shake in the hand
/// until you click them or <b>Roll defense</b>. Dice whose face doesn't count for their roll grey out once they settle.
/// The result is already decided by the rules; this only chooses how you see it.
/// </summary>
public partial class DiceTray : Control
{
    private RichTextLabel _title = null!;
    private DiceStage _stage = null!;
    private Label _attackLine = null!;
    private Label _defenseLine = null!;
    private Button _rollDefense = null!;
    private RichTextLabel _result = null!;
    private Control _panel = null!;

    private int _generation;
    private Action? _done;
    private Action? _onRollDefense;

    /// <summary>The tray's height on screen, so the HUD can stand its foot where it wants.</summary>
    public float PanelHeight => _panel.Size.Y;

    private const float BackRow = -0.7f, FrontRow = 0.85f, Slot = 1.3f;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(420, 0) };
        box.AddThemeConstantOverride("separation", 6);
        _title = Ui.Rich(18);
        _stage = new DiceStage(new Vector2(420, 150), 4.2f, new Color("2b1d18"));
        _stage.Clicked += OnRollDefensePressed;
        _attackLine = RowLabel("");
        _defenseLine = RowLabel("");
        _rollDefense = Ui.Button("Roll defense", OnRollDefensePressed);
        _rollDefense.SizeFlagsHorizontal = SizeFlags.ShrinkCenter;
        _result = Ui.Rich(18);
        box.AddChild(_title);
        box.AddChild(_stage);
        box.AddChild(_attackLine);
        box.AddChild(_defenseLine);
        box.AddChild(_rollDefense);
        box.AddChild(_result);
        _panel = Ui.Panel(box);
        AddChild(_panel);
        // Only the Roll defense button and dice in the hand take clicks; the rest lets them through to the board.
        foreach (var c in new Control[] { this, _panel, box, _title, _attackLine, _defenseLine, _result })
            c.MouseFilter = MouseFilterEnum.Ignore;
        Visible = false;
    }

    /// <summary>
    /// Throws the attack dice, then (after a click on the dice or Roll defense if <paramref name="waitForDefenseClick"/>)
    /// the defense dice, shows the wounds, holds, and calls <paramref name="done"/> once.
    /// </summary>
    public void Play(string title, IReadOnlyList<DieFace> attack, IReadOnlyList<DieFace>? defense, int wounds, bool waitForDefenseClick, Action done)
    {
        int gen = Begin(title, done);
        _attackLine.Text = "Attack";
        _defenseLine.Text = defense is null ? "No defense roll" : "Defense";

        var attackDice = Lay(attack);
        var defenseDice = defense is null ? new List<Die3D>() : Lay(defense);
        if (defense is not null && waitForDefenseClick) HoldInHand(defenseDice);

        ThrowRow(gen, attackDice, attack, BackRow, fromLeft: true, () =>
        {
            Grey(attackDice, attack, attack: true);
            _attackLine.Text = $"Attack: {Count(Dice.Blades(attack), "hit")}";
            if (defense is null) { Finish(gen, WoundsText(wounds)); return; }
            void ThrowDefense() => ThrowRow(gen, defenseDice, defense, FrontRow, fromLeft: false, () =>
            {
                Grey(defenseDice, defense, attack: false);
                _defenseLine.Text = $"Defense: {Count(Dice.Shields(defense), "block")}";
                Finish(gen, WoundsText(wounds));
            });
            if (!waitForDefenseClick) { ThrowDefense(); return; }
            _onRollDefense = ThrowDefense;
            _rollDefense.Visible = true;
            _rollDefense.GrabFocus();
        });
    }

    /// <summary>Throws the omen d20 for an ability that needs <paramref name="needed"/> or more, shows whether it held, and calls <paramref name="done"/>.</summary>
    public void PlayOmen(string title, int roll, int needed, bool success, Action done)
    {
        int gen = Begin(title, done);
        _attackLine.Text = $"The omen die: needs {needed} or more";
        _defenseLine.Text = "";
        var die = Die3D.D20(VisualCatalog.OmenColor.Darkened(0.35f));
        die.Size = 1.5f;
        float x = -_stage.WorldWidth / 2 - 1;
        _stage.Throw(die, Die3D.D20Index(roll), new Vector3(x, 2.4f, 0.2f), new Vector3(0, die.RestHeight, 0.1f), 0, () =>
        {
            if (gen != _generation) return;
            string verdict = success ? $"[color=#{Ui.Hex(VisualCatalog.OmenColor)}][b]{roll}: it holds[/b][/color]" : $"[b]{roll}: it fails[/b]";
            Finish(gen, verdict);
        });
        SoundBank.Play(Sfx.Dice);
    }

    private int Begin(string title, Action done)
    {
        int gen = ++_generation;
        _done = done;
        _onRollDefense = null;
        _title.Text = $"[b]{title}[/b]";
        _result.Text = "";
        _rollDefense.Visible = false;
        _stage.Clear();
        Visible = true;
        return gen;
    }

    private static string WoundsText(int wounds) =>
        wounds > 0 ? $"[color=#ff7060][b]{wounds} wound{(wounds == 1 ? "" : "s")}[/b][/color]" : "No damage";

    private List<Die3D> Lay(IReadOnlyList<DieFace> faces)
    {
        var dice = new List<Die3D>();
        for (int i = 0; i < faces.Count; i++) dice.Add(_stage.Add(Die3D.D6()));
        return dice;
    }

    private float RowSpacing(int count) => count <= 1 ? Slot : Mathf.Min(Slot, (_stage.WorldWidth - 1.2f) / count);

    private Vector3 SlotAt(int i, int count, float row, Die3D die)
    {
        float spacing = RowSpacing(count);
        float x = (i - (count - 1) / 2f) * spacing;
        return new Vector3(x, die.RestHeight, row);
    }

    // Dice waiting in the defender's hand, bunched at the right of the front row.
    private void HoldInHand(List<Die3D> dice)
    {
        float right = _stage.WorldWidth / 2 - 0.9f;
        for (int i = 0; i < dice.Count; i++)
        {
            dice[i].Size = Mathf.Min(dice[i].Size, 0.75f);
            _stage.Hold(dice[i], new Vector3(right - i % 3 * 0.75f, 0.9f, FrontRow - 0.35f + i / 3 * 0.6f));
        }
    }

    private void ThrowRow(int gen, List<Die3D> dice, IReadOnlyList<DieFace> faces, float row, bool fromLeft, Action then)
    {
        if (gen != _generation) return;
        if (dice.Count == 0) { then(); return; }
        float edge = _stage.WorldWidth / 2 + 1;
        int left = dice.Count;
        float size = Mathf.Min(1, RowSpacing(dice.Count) / Slot);
        for (int i = 0; i < dice.Count; i++)
        {
            dice[i].Size = size;
            var to = SlotAt(i, dice.Count, row, dice[i]);
            var from = new Vector3(fromLeft ? -edge : edge, 2.2f + (float)GD.RandRange(0, 0.6), row + (float)GD.RandRange(-0.5, 0.5));
            _stage.Throw(dice[i], Die3D.D6Index(faces[i]), from, to, Pacing.Scaled(0.06f) * i, () =>
            {
                if (gen == _generation && --left == 0) then();
            });
        }
        SoundBank.Play(Sfx.Dice);
    }

    private static void Grey(List<Die3D> dice, IReadOnlyList<DieFace> faces, bool attack)
    {
        for (int i = 0; i < dice.Count; i++)
            dice[i].SetDim(!(attack ? faces[i] is DieFace.Blade or DieFace.Crest : faces[i] is DieFace.Shield or DieFace.Crest));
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
        _stage.Clear();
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

    private void Finish(int gen, string result)
    {
        _result.Text = result;
        Wait(gen, Pacing.ResultHold, () =>
        {
            var done = _done;
            _done = null;
            done?.Invoke();
        });
    }

    private void Wait(int gen, float seconds, Action then) =>
        GetTree().CreateTimer(seconds, processAlways: false).Timeout += () => { if (gen == _generation) then(); };

    private static string Count(int n, string noun) => $"{n} {noun}{(n == 1 ? "" : "s")}";

    private static Label RowLabel(string text)
    {
        var label = Ui.Label(text, 16);
        label.MouseFilter = MouseFilterEnum.Ignore;
        label.AutowrapMode = TextServer.AutowrapMode.Off;
        label.VerticalAlignment = VerticalAlignment.Center;
        return label;
    }
}

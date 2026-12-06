using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Previews an attack before anything is rolled: the attack and defense dice with each source listed,
/// the expected wounds and the chance to destroy the target. <b>Roll</b> raises <see cref="Rolled"/>;
/// <b>Cancel</b> (or <see cref="Cancel"/>, which GameController calls on Esc) raises <see cref="Cancelled"/>.
/// </summary>
public partial class AttackPanel : Control
{
    public event Action? Rolled;
    public event Action? Cancelled;

    public bool IsOpen => Visible;

    private Label _title = null!;
    private Label _attack = null!;
    private Label _defense = null!;
    private Label _odds = null!;
    private Button _roll = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(380, 0) };
        box.AddThemeConstantOverride("separation", 8);
        _title = Ui.Label("", 20);
        _title.HorizontalAlignment = HorizontalAlignment.Center;
        _attack = Ui.Label("", 16);
        _defense = Ui.Label("", 16);
        _odds = Ui.Label("", 16);
        _odds.HorizontalAlignment = HorizontalAlignment.Center;
        var buttons = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        buttons.AddThemeConstantOverride("separation", 12);
        _roll = Ui.Button("Roll", OnRollPressed);
        buttons.AddChild(_roll);
        buttons.AddChild(Ui.Button("Cancel", Cancel));
        box.AddChild(_title);
        box.AddChild(_attack);
        box.AddChild(_defense);
        box.AddChild(_odds);
        box.AddChild(buttons);
        AddChild(Ui.Panel(box));
        Visible = false;
    }

    public void Open(string attacker, string target, IReadOnlyList<DiceModifier> attack, IReadOnlyList<DiceModifier> defense, double expected, double kill)
    {
        _title.Text = $"{Capitalize(attacker)} attacks {target}";
        _attack.Text = $"Attack dice: {attack.Sum(m => m.Dice)}\n" + string.Join("\n", attack.Select(m => "  " + Describe(m, "Attack")));
        _defense.Text = $"Defense dice: {Math.Max(0, defense.Sum(m => m.Dice))}\n" + string.Join("\n", defense.Select(m => "  " + Describe(m, "Defense")));
        _odds.Text = string.Format(CultureInfo.InvariantCulture, "Expected wounds {0:0.0} · {1:0}% to destroy", expected, kill * 100);
        Visible = true;
        _roll.GrabFocus();
    }

    /// <summary>Closes the panel and raises <see cref="Cancelled"/>. Does nothing when it's already closed.</summary>
    public void Cancel()
    {
        if (!Visible) return;
        Visible = false;
        Cancelled?.Invoke();
    }

    /// <summary>Hides the panel without raising any event, for example when a new game starts.</summary>
    public void Close() => Visible = false;

    private void OnRollPressed()
    {
        if (!Visible) return;
        Visible = false;
        Rolled?.Invoke();
    }

    private static string Describe(DiceModifier m, string stat) => m.Kind switch
    {
        ModifierKind.Base => $"{stat} {m.Dice}",
        ModifierKind.HigherGround => $"Higher ground {Signed(m.Dice)}",
        ModifierKind.Behind => $"From behind {Signed(m.Dice)}",
        ModifierKind.Ability => $"{m.AbilityName} {Signed(m.Dice)}",
        ModifierKind.Terrain => $"On ice {Signed(m.Dice)}",
        ModifierKind.Shrine => $"{VisualCatalog.ShrineName(m.Shrine)} {Signed(m.Dice)}",
        _ => $"{m.Kind} {Signed(m.Dice)}",
    };

    private static string Signed(int n) => n >= 0 ? $"+{n}" : n.ToString(CultureInfo.InvariantCulture);

    private static string Capitalize(string s) => s.Length == 0 ? s : char.ToUpperInvariant(s[0]) + s[1..];
}

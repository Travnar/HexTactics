using System;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The Match settings screen before the draft against the computer: rounds, army points and the draft style, opened
/// on the defaults each time. <b>Continue</b> raises <see cref="Continued"/> with the chosen rules; <b>Back</b> returns
/// to the title screen.
/// </summary>
public partial class MatchSettingsPanel : Control
{
    public event Action<MatchRules>? Continued;
    public event Action? BackPressed;

    private MatchRulesEditor _editor = null!;
    private Button _continue = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(560, 0) };
        box.AddThemeConstantOverride("separation", 14);
        box.AddChild(Ui.Heading("Match settings"));
        var intro = Ui.Label("Choose how this match is played. The defaults play the standard game.", 15);
        intro.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        box.AddChild(intro);
        _editor = new MatchRulesEditor();
        box.AddChild(_editor);
        var buttons = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        buttons.AddThemeConstantOverride("separation", 16);
        buttons.AddChild(Ui.Button("Back", () => BackPressed?.Invoke()));
        _continue = Ui.Button("Continue", () => Continued?.Invoke(_editor.Rules));
        buttons.AddChild(_continue);
        box.AddChild(buttons);
        Ui.FillCentered(this, Ui.Panel(box), dim: true);
        Visible = false;
    }

    /// <summary>Shows <paramref name="current"/> in the steppers and choices.</summary>
    public void Open(MatchRules current)
    {
        _editor.Rules = current;
        _continue.CallDeferred(Control.MethodName.GrabFocus);
    }
}

/// <summary>
/// Rounds and army points as steppers (− value +), clamped to <see cref="MatchRules"/>' ranges, and the three draft
/// styles as choices, each with a line saying what it means. Read-only shows the values without the controls.
/// Used by the Match settings screen and the online lobby.
/// </summary>
public partial class MatchRulesEditor : VBoxContainer
{
    /// <summary>The player changed a value (not raised when <see cref="Rules"/> is set from code).</summary>
    public event Action<MatchRules>? Changed;

    private MatchRules _rules = MatchRules.Default;
    private Label _rounds = null!, _points = null!, _styleNote = null!;
    private Button _roundsDown = null!, _roundsUp = null!, _pointsDown = null!, _pointsUp = null!;
    private readonly Button[] _styles = new Button[3];
    private bool _readOnly;

    public static string StyleName(DraftStyle s) => s switch
    {
        DraftStyle.Copies => "Copies allowed",
        DraftStyle.OnePerArmy => "One per army",
        _ => "One per match",
    };

    public static string StyleText(DraftStyle s) => s switch
    {
        DraftStyle.Copies => "A hero once per army; a squad as often as your points allow.",
        DraftStyle.OnePerArmy => "Nothing repeats within an army, squads included.",
        _ => "Each card goes to one army only: players take turns picking.",
    };

    public MatchRules Rules
    {
        get => _rules;
        set { _rules = value; Refresh(); }
    }

    /// <summary>Shows the values with no way to change them (an online player who isn't the host).</summary>
    public bool ReadOnly
    {
        get => _readOnly;
        set { _readOnly = value; Refresh(); }
    }

    public MatchRulesEditor()
    {
        AddThemeConstantOverride("separation", 10);
        AddChild(Stepper("Rounds", out _roundsDown, out _rounds, out _roundsUp,
            d => _rules with { Rounds = Math.Clamp(_rules.Rounds + d, MatchRules.MinRounds, MatchRules.MaxRounds) }));
        AddChild(Stepper("Army points", out _pointsDown, out _points, out _pointsUp,
            d => _rules with { ArmyPoints = Math.Clamp(_rules.ArmyPoints + d * MatchRules.PointStep, MatchRules.MinPoints, MatchRules.MaxPoints) }));
        var styleRow = new HBoxContainer();
        styleRow.AddThemeConstantOverride("separation", 8);
        var caption = Ui.Label("Draft", 17);
        caption.CustomMinimumSize = new Vector2(130, 0);
        styleRow.AddChild(caption);
        var group = new ButtonGroup();
        foreach (var style in new[] { DraftStyle.Copies, DraftStyle.OnePerArmy, DraftStyle.OnePerMatch })
        {
            var s = style;
            var b = Ui.Button(StyleName(s), () => Set(_rules with { DraftStyle = s }));
            b.ToggleMode = true;
            b.ButtonGroup = group;
            b.TooltipText = StyleText(s);
            _styles[(int)s] = b;
            styleRow.AddChild(b);
        }
        AddChild(styleRow);
        _styleNote = Ui.Label("", 14);
        _styleNote.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        AddChild(_styleNote);
        Refresh();
    }

    private HBoxContainer Stepper(string name, out Button down, out Label value, out Button up, Func<int, MatchRules> step)
    {
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 8);
        var caption = Ui.Label(name, 17);
        caption.CustomMinimumSize = new Vector2(130, 0);
        row.AddChild(caption);
        down = Ui.Button("−", () => Set(step(-1)));
        down.CustomMinimumSize = new Vector2(40, 0);
        value = Ui.Label("", 18);
        value.CustomMinimumSize = new Vector2(60, 0);
        value.HorizontalAlignment = HorizontalAlignment.Center;
        up = Ui.Button("+", () => Set(step(1)));
        up.CustomMinimumSize = new Vector2(40, 0);
        row.AddChild(down);
        row.AddChild(value);
        row.AddChild(up);
        return row;
    }

    private void Set(MatchRules next)
    {
        if (_readOnly || next == _rules) { Refresh(); return; }
        _rules = next;
        Refresh();
        Changed?.Invoke(_rules);
    }

    private void Refresh()
    {
        if (_rounds is null) return;
        _rounds.Text = _rules.Rounds.ToString();
        _points.Text = _rules.ArmyPoints.ToString();
        _roundsDown.Disabled = _readOnly || _rules.Rounds <= MatchRules.MinRounds;
        _roundsUp.Disabled = _readOnly || _rules.Rounds >= MatchRules.MaxRounds;
        _pointsDown.Disabled = _readOnly || _rules.ArmyPoints <= MatchRules.MinPoints;
        _pointsUp.Disabled = _readOnly || _rules.ArmyPoints >= MatchRules.MaxPoints;
        foreach (var b in new[] { _roundsDown, _roundsUp, _pointsDown, _pointsUp }) b.Visible = !_readOnly;
        for (int i = 0; i < _styles.Length; i++)
        {
            _styles[i].SetPressedNoSignal(i == (int)_rules.DraftStyle);
            _styles[i].Disabled = _readOnly && i != (int)_rules.DraftStyle;
        }
        _styleNote.Text = StyleText(_rules.DraftStyle);
    }
}

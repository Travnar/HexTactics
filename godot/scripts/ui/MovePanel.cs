using System;
using Godot;

namespace Tactics.Game.UI;

/// <summary>
/// Describes the move to the hovered or chosen hex: its cost, any disengage strikes, and whether it uses Leap, with a
/// warning line under it when the move ends on lava.
/// <b>Move</b> raises <see cref="MovePressed"/>; the <b>Use Leap</b> toggle (shown only when both routes exist)
/// raises <see cref="LeapToggled"/>.
/// </summary>
public partial class MovePanel : Control
{
    public event Action? MovePressed;
    public event Action<bool>? LeapToggled;

    private Label _text = null!;

    /// <summary>What the panel says about the previewed move (for dev scripts).</summary>
    public string Text => _text.Text;
    private Label _warning = null!;
    private CheckButton _leap = null!;
    private Button _move = null!;

    public override void _Ready()
    {
        var box = new VBoxContainer { CustomMinimumSize = new Vector2(400, 0) };
        box.AddThemeConstantOverride("separation", 8);
        _text = Ui.Label("", 16);
        _text.HorizontalAlignment = HorizontalAlignment.Center;
        _warning = Ui.Label("", 16);
        _warning.HorizontalAlignment = HorizontalAlignment.Center;
        _warning.AddThemeColorOverride("font_color", UiTheme.Warning);
        var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 12);
        _leap = new CheckButton { Text = "Use Leap" };
        _leap.Toggled += on => { SoundBank.Play(Sfx.Click); LeapToggled?.Invoke(on); };
        _move = Ui.Button("Move", () => { if (Visible && !_move.Disabled) MovePressed?.Invoke(); });
        row.AddChild(_leap);
        row.AddChild(_move);
        box.AddChild(_text);
        box.AddChild(_warning);
        box.AddChild(row);
        AddChild(Ui.Panel(box));
        Visible = false;
    }

    /// <summary>
    /// Shows <paramref name="text"/>, the Use Leap toggle when <paramref name="leapChoice"/> is set (on if
    /// <paramref name="leapOn"/>), and the Move button, active only when the destination is <paramref name="pinned"/>.
    /// A <paramref name="warning"/> (such as the move ending on lava) shows on its own line, in the warning color.
    /// </summary>
    public void Show(string text, bool leapChoice, bool leapOn, bool pinned = false, string? warning = null)
    {
        _text.Text = text;
        _warning.Text = warning ?? "";
        _warning.Visible = warning is not null;
        _leap.Visible = leapChoice;
        _leap.SetPressedNoSignal(leapOn);
        _move.Disabled = !pinned;
        Visible = true;
    }

    /// <summary>Hides the panel without raising any event.</summary>
    public new void Hide() => Visible = false;
}

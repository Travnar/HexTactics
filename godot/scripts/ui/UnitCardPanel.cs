using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// Shows one unit card: name, types, stats, life left and abilities. For your selected figure it also shows a button
/// for each special attack it can use now (<see cref="SetSpecials"/>).
/// </summary>
public partial class UnitCardPanel : Control
{
    private RichTextLabel _text = null!;
    private HBoxContainer _specials = null!;

    /// <summary>A special attack button was pressed: the ability id.</summary>
    public event Action<string>? SpecialPressed;

    public override void _Ready()
    {
        _text = Ui.Rich(15);
        _text.CustomMinimumSize = new Vector2(300, 0);
        _specials = new HBoxContainer { Visible = false };
        _specials.AddThemeConstantOverride("separation", 8);
        var box = new VBoxContainer();
        box.AddChild(_text);
        box.AddChild(_specials);
        AddChild(Ui.Panel(box));
        Visible = false;
    }

    /// <summary>Shows a button per (ability id, name), or hides the row when there are none.</summary>
    public void SetSpecials(IEnumerable<(string Id, string Name)> specials)
    {
        foreach (var child in _specials.GetChildren()) { _specials.RemoveChild(child); child.QueueFree(); }
        foreach (var (id, name) in specials)
        {
            var button = Ui.Button(name, () => SpecialPressed?.Invoke(id));
            button.TooltipText = "Use this special attack instead of attacking: then click where to aim it.";
            _specials.AddChild(button);
        }
        _specials.Visible = _specials.GetChildCount() > 0;
    }

    public void ShowFigure(GameState s, Figure f)
    {
        SetSpecials(Array.Empty<(string, string)>());
        var card = s.CardOf(f);
        var unit = s.Units[f.UnitId];
        var color = Ui.Hex(VisualCatalog.PlayerColor(unit.Owner.Index));
        string life = card.Kind == UnitKind.Squad
            ? $"{s.LivingFigures(unit).Count()} of {card.FigureCount} figures"
            : $"{card.Life - f.Wounds} / {card.Life}";
        _text.Text =
            $"[b][color=#{color}]{card.Name}[/color][/b]  [i]{card.Faction} {card.Kind}[/i]\n" +
            TypeLine(card) + "\n" +
            $"Life {life}\n" +
            $"Move {card.Move}   Range {card.Range}   Climb {card.Climb}\n" +
            $"Attack {card.Attack}   Defense {card.Defense}\n" +
            AbilityLines(card);
        Visible = true;
    }

    /// <summary>"Unique Human Warden" or "Common Ashborn Raider": whether it can be drafted again, then its kin and calling.</summary>
    public static string TypeLine(UnitCard card) =>
        $"[i]{(card.Unique ? "Unique" : "Common")} {card.Kin} {card.Calling}[/i]".Replace("  ", " ");

    /// <summary>The card's abilities as BBCode, one "[b]Name:[/b] text" line each, or "No abilities." for a plain card.</summary>
    public static string AbilityLines(UnitCard card) =>
        card.Abilities.Length == 0 ? "[i]No abilities.[/i]" : string.Join("\n", card.Abilities.Select(a => $"[b]{a.Name}:[/b] {a.Text}"));
}

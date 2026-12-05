using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>Shows one unit card: name, stats, life left and ability.</summary>
public partial class UnitCardPanel : Control
{
    private RichTextLabel _text = null!;

    public override void _Ready()
    {
        _text = Ui.Rich(15);
        _text.CustomMinimumSize = new Vector2(300, 0);
        AddChild(Ui.Panel(_text));
        Visible = false;
    }

    public void ShowFigure(GameState s, Figure f)
    {
        var card = s.CardOf(f);
        var unit = s.Units[f.UnitId];
        var color = Ui.Hex(VisualCatalog.PlayerColor(unit.Owner.Index));
        string life = card.Kind == UnitKind.Squad
            ? $"{s.LivingFigures(unit).Count()} of {card.FigureCount} figures"
            : $"{card.Life - f.Wounds} / {card.Life}";
        _text.Text =
            $"[b][color=#{color}]{card.Name}[/color][/b]  [i]{card.Faction} {card.Kind}[/i]\n" +
            $"Life {life}\n" +
            $"Move {card.Move}   Range {card.Range}   Climb {card.Climb}\n" +
            $"Attack {card.Attack}   Defense {card.Defense}\n" +
            AbilityLines(card);
        Visible = true;
    }

    /// <summary>The card's abilities as BBCode, one "[b]Name:[/b] text" line each, or "No abilities." for a plain card.</summary>
    public static string AbilityLines(UnitCard card) =>
        card.Abilities.Length == 0 ? "[i]No abilities.[/i]" : string.Join("\n", card.Abilities.Select(a => $"[b]{a.Name}:[/b] {a.Text}"));
}

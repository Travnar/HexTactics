using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>Shows the last dice roll.</summary>
public partial class DiceTray : Control
{
    private RichTextLabel _text = null!;

    public override void _Ready()
    {
        _text = Ui.Rich(18);
        _text.CustomMinimumSize = new Vector2(420, 0);
        AddChild(Ui.Panel(_text));
        Visible = false;
    }

    /// <summary>A face as text. Faces that don't count for this roll (a Shield on attack, a Blade on defense) are greyed.</summary>
    public static string Face(DieFace f, bool attack) => f switch
    {
        DieFace.Blade when attack => "[color=#ff7060]Blade[/color]",
        DieFace.Shield when !attack => "[color=#70a0ff]Shield[/color]",
        DieFace.Crest => "[color=#ffd060]Crest[/color]",
        _ => $"[color=#777777]{f}[/color]",
    };

    public void ShowAttack(string title, IReadOnlyList<DieFace> attack, IReadOnlyList<DieFace>? defense, int wounds)
    {
        _text.Text = $"[b]{title}[/b]\n" +
                     $"Attack: {string.Join(" ", attack.Select(f => Face(f, true)))}  ({Dice.Blades(attack)} hits)\n" +
                     (defense is null ? "No defense roll\n" : $"Defense: {string.Join(" ", defense.Select(f => Face(f, false)))}  ({Dice.Shields(defense)} blocks)\n") +
                     (wounds > 0 ? $"[color=#ff7060][b]{wounds} wound{(wounds == 1 ? "" : "s")}[/b][/color]" : "No damage");
        Visible = true;
    }
}

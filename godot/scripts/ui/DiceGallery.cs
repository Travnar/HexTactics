using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// The --open=dice dev view: a combat roll with every face (your defense waiting in the hand until clicked), an omen roll
/// and a four-player initiative roll, side by side, for looking at the dice without playing to them.
/// </summary>
public static class DiceGallery
{
    public static Control Build()
    {
        var root = new Control { MouseFilter = Control.MouseFilterEnum.Ignore };
        root.SetAnchorsPreset(Control.LayoutPreset.FullRect);
        var row = new HBoxContainer { Position = new Vector2(40, 60) };
        row.AddThemeConstantOverride("separation", 24);
        root.AddChild(row);

        var combat = new DiceTray();
        var omen = new DiceTray();
        var initiative = new InitiativePanel();
        foreach (var c in new Control[] { combat, omen, initiative })
        {
            c.CustomMinimumSize = new Vector2(c is InitiativePanel ? 380 : 440, 420);
            row.AddChild(c);
        }
        root.Ready += () =>
        {
            void Combat() => combat.Play("Ruinmaw attacks Master Grell",
                new[] { DieFace.Blade, DieFace.Blade, DieFace.Shield, DieFace.Crest, DieFace.Blank },
                new[] { DieFace.Shield, DieFace.Shield, DieFace.Crest, DieFace.Blade }, 0, waitForDefenseClick: true, Combat);
            Combat();
            void Omen() => omen.PlayOmen("Sibyl Vash: Hex of Rust", 17, 12, true, Omen);
            Omen();
            initiative.Open(new List<(string, Color, int)>
            {
                ("You", VisualCatalog.PlayerColor(0), 14), ("Player 2 (AI)", VisualCatalog.PlayerColor(1), 20),
                ("Player 3 (AI)", VisualCatalog.PlayerColor(2), 6), ("Player 4 (AI)", VisualCatalog.PlayerColor(3), 9),
            }, new[] { "Player 2 (AI)", "You", "Player 4 (AI)", "Player 3 (AI)" }, () => { });
            // Press the waiting buttons after a moment, as a player would, so a screenshot can catch both moments.
            root.GetTree().CreateTimer(2.0).Timeout += () => { Press(initiative, "Roll for initiative"); Press(combat, "Roll defense"); };
        };
        return root;
    }

    private static void Press(Node under, string text)
    {
        foreach (var child in under.FindChildren("*", nameof(Button), owned: false))
            if (child is Button { Visible: true } b && b.Text == text) b.EmitSignal(BaseButton.SignalName.Pressed);
    }
}

using System;
using System.Collections.Generic;
using Godot;
using Tactics.Rules;

namespace Tactics.Game.UI;

/// <summary>
/// This round's turns in initiative order as chips ("P1 · I"), each in its player's color: everyone's Order I, then
/// Order II, then Order III. The turn being played is outlined in gold, finished turns are faded. Hidden until
/// initiative is rolled. Wraps onto more rows when there are many players.
/// </summary>
public partial class TurnStrip : HFlowContainer
{
    private const int ChipFontSize = 13;

    private readonly List<(PlayerId Player, int Order, PanelContainer Chip, Label Label)> _chips = new();

    public override void _Ready()
    {
        AddThemeConstantOverride("h_separation", 4);
        AddThemeConstantOverride("v_separation", 4);
        MouseFilter = MouseFilterEnum.Ignore;
        Visible = false;
    }

    /// <summary>Rebuilds the chips from <paramref name="state"/>; <paramref name="playerName"/> gives each chip's short player name.</summary>
    public void Refresh(GameState state, Func<PlayerId, string> playerName)
    {
        if (state.Phase != Phase.Turns) { Visible = false; return; }
        Build(state.TurnOrder, playerName);
        Mark(state.TurnIndex);
    }

    /// <summary>Initiative was just rolled: the new round's chips, none played yet.</summary>
    public void Build(IReadOnlyList<PlayerId> turnOrder, Func<PlayerId, string> playerName)
    {
        foreach (var (_, _, chip, _) in _chips) { RemoveChild(chip); chip.QueueFree(); }
        _chips.Clear();
        for (int t = 0; t < turnOrder.Count * Constants.OrdersPerRound; t++)
        {
            var p = turnOrder[t % turnOrder.Count];
            int order = t / turnOrder.Count;
            var label = Ui.Label($"{playerName(p)} · {Hud.Numeral(order)}", ChipFontSize);
            label.AutowrapMode = TextServer.AutowrapMode.Off;
            label.MouseFilter = MouseFilterEnum.Ignore;
            var chip = Ui.Panel(label);
            chip.MouseFilter = MouseFilterEnum.Ignore;
            AddChild(chip);
            _chips.Add((p, order, chip, label));
        }
        Mark(-1);
        Visible = true;
    }

    /// <summary>A turn just started (or was skipped) in playback: moves the highlight to it.</summary>
    public void ShowTurn(PlayerId player, int orderIndex)
    {
        int index = _chips.FindIndex(c => c.Player == player && c.Order == orderIndex);
        if (index >= 0) Mark(index);
    }

    private void Mark(int current)
    {
        for (int i = 0; i < _chips.Count; i++)
        {
            var (p, _, chip, label) = _chips[i];
            var color = VisualCatalog.PlayerColor(p.Index);
            bool now = i == current;
            chip.AddThemeStyleboxOverride("panel", UiTheme.Box(color.Darkened(0.45f), 6, 2, now ? UiTheme.Accent : color));
            if (now) label.AddThemeColorOverride("font_color", UiTheme.Accent);
            else label.RemoveThemeColorOverride("font_color");
            chip.Modulate = new Color(1, 1, 1, i < current ? VisualCatalog.SpentAlpha : 1f);
        }
    }
}

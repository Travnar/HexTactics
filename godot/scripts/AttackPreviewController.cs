using System;
using System.Linq;
using Tactics.Ai;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// The attack panel's preview: clicking a red target opens it with the dice and odds, and nothing is submitted until
/// Roll. Cancel (or Esc) closes it and keeps the attacker selected.
/// </summary>
public sealed class AttackPreviewController
{
    private readonly Hud _hud;
    private readonly Func<GameState> _state;
    private readonly Func<int?> _selected;
    private readonly Func<bool> _canAct;
    private readonly Action<int> _select;
    private readonly Action<Command> _submit;
    private readonly Func<int, string> _figureName;

    private AttackFigure? _pendingAttack;

    /// <param name="selected">The selected figure, if any.</param>
    /// <param name="canAct">Whether the human may act now.</param>
    /// <param name="select">Selects a figure again, showing its card and highlights.</param>
    public AttackPreviewController(Hud hud, Func<GameState> state, Func<int?> selected, Func<bool> canAct,
        Action<int> select, Action<Command> submit, Func<int, string> figureName)
    {
        _hud = hud;
        _state = state;
        _selected = selected;
        _canAct = canAct;
        _select = select;
        _submit = submit;
        _figureName = figureName;
    }

    /// <summary>Forgets the previewed attack and hides the panel without raising Cancelled.</summary>
    public void Close()
    {
        _pendingAttack = null;
        _hud.Attack.Close();
    }

    /// <summary>Opens the attack panel for <paramref name="attack"/>; nothing is submitted until Roll.</summary>
    public void PreviewAttack(AttackFigure attack)
    {
        var state = _state();
        var attacker = state.Figures[attack.AttackerId];
        var target = state.Figures[attack.TargetId];
        var atk = Combat.AttackModifiers(state, attacker, target);
        var def = Combat.DefenseModifiers(state, attacker, target);
        var (expected, kill) = Odds.Against(Combat.AttackDice(state, attacker, target), Combat.DefenseDice(state, attacker, target),
            state.CardOf(target).Life - target.Wounds);
        _pendingAttack = attack;
        _hud.Attack.Open(_figureName(attack.AttackerId), _figureName(attack.TargetId), atk, def, expected, kill);
    }

    public void OnAttackRolled()
    {
        var attack = _pendingAttack;
        _pendingAttack = null;
        if (attack is not null && _canAct()) _submit(attack);
    }

    public void OnAttackCancelled()
    {
        _pendingAttack = null;
        if (_selected() is int sel && _canAct()) _select(sel); // keep the attacker selected
    }
}

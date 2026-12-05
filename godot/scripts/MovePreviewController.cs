using System;
using System.Collections.Generic;
using System.Linq;
using Godot;
using Tactics.Game.UI;
using Tactics.Rules;

namespace Tactics.Game;

/// <summary>
/// Previews the selected figure's moves: hovering a blue hex paints its path and describes it in the move panel, a
/// first click pins it and a second click (or the panel's Move button) moves there. Owns the Use Leap toggle, which
/// applies to the previewed hex only.
/// </summary>
public sealed class MovePreviewController
{
    private readonly BoardView _board;
    private readonly Hud _hud;
    private readonly PlayerId _human;
    private readonly Func<GameState> _state;
    private readonly Func<int?> _selected;
    private readonly Func<bool> _canAct;
    private readonly Func<IReadOnlyList<Command>> _legal;
    private readonly Action<int> _showSelection;
    private readonly Action<Command> _submit;
    private readonly Func<int, string> _figureName;
    private readonly Func<Vector2, Node?> _pick;

    private MoveFigure? _pendingMove; // a destination chosen with one click, moved to with a second
    private Hex? _previewHex;         // the hex the move panel describes, pinned or hovered
    private bool _useLeap;            // the Use Leap toggle, for the previewed hex only

    /// <param name="selected">The selected figure, if any.</param>
    /// <param name="canAct">Whether the human may act now.</param>
    /// <param name="legal">The human's legal commands (empty when they can't act).</param>
    /// <param name="showSelection">Highlights the selected figure, its moves and its targets.</param>
    /// <param name="pick">The node under a screen position.</param>
    public MovePreviewController(BoardView board, Hud hud, PlayerId human, Func<GameState> state, Func<int?> selected,
        Func<bool> canAct, Func<IReadOnlyList<Command>> legal, Action<int> showSelection, Action<Command> submit,
        Func<int, string> figureName, Func<Vector2, Node?> pick)
    {
        _board = board;
        _hud = hud;
        _human = human;
        _state = state;
        _selected = selected;
        _canAct = canAct;
        _legal = legal;
        _showSelection = showSelection;
        _submit = submit;
        _figureName = figureName;
        _pick = pick;
    }

    private GameState State => _state();

    /// <summary>Whether a destination is pinned, waiting for a second click or Move.</summary>
    public bool IsPinned => _pendingMove is not null;

    /// <summary>Forgets any pinned or hovered destination and hides the move panel (highlights are left alone).</summary>
    public void ClearMovePreview()
    {
        _pendingMove = null;
        _previewHex = null;
        _useLeap = false;
        _hud.Move.Hide();
    }

    /// <summary>Unpins the destination and goes back to showing just the selection.</summary>
    public void UnpinMove()
    {
        ClearMovePreview();
        if (_selected() is int sel && _canAct()) _showSelection(sel);
    }

    /// <summary>
    /// The routes to <paramref name="hex"/> if it's a legal (blue) destination for the figure: the plain route, and the
    /// Leap route for figures that have Leap when it differs from the plain one. Null if the hex isn't a legal destination.
    /// </summary>
    private (MovePreview? Plain, MovePreview? Leap)? MoveRoutes(int figureId, Hex hex)
    {
        if (!_legal().Any(c => c is MoveFigure m && m.FigureId == figureId && m.Destination == hex)) return null;
        var plain = Movement.Preview(State, figureId, hex, useLeap: false);
        var leap = Abilities.HasLeap(State.CardOf(State.Figures[figureId])) ? Movement.Preview(State, figureId, hex, useLeap: true) : null;
        // Leap routes include every plain route; only offer Leap as a choice when it changes the move.
        if (plain is not null && leap is not null && SameRoute(plain, leap)) leap = null;
        return plain is null && leap is null ? null : (plain, leap);
    }

    private static bool SameRoute(MovePreview a, MovePreview b) =>
        a.Cost == b.Cost && a.Path.SequenceEqual(b.Path) && a.Strikers.SequenceEqual(b.Strikers);

    /// <summary>
    /// Paints the path to <paramref name="hex"/> and describes it in the move panel; pinned, the panel's Move button is
    /// active. Returns the route shown, or null (showing just the selection) if the hex isn't a legal destination.
    /// </summary>
    private MovePreview? ShowMovePreview(int figureId, Hex hex, bool pinned)
    {
        bool newHex = _previewHex != hex;
        _previewHex = hex;
        if (MoveRoutes(figureId, hex) is not { } routes)
        {
            if (newHex) _useLeap = false;
            _hud.Move.Hide();
            _showSelection(figureId);
            return null;
        }
        var (plain, leap) = routes;
        bool choice = plain is not null && leap is not null;
        // For each new hex the toggle starts on only if Leap avoids some disengage strikes.
        if (newHex) _useLeap = choice && leap!.Strikers.Count < plain!.Strikers.Count;
        var shown = plain is null || (choice && _useLeap) ? leap! : plain;
        _showSelection(figureId);
        _board.Highlight(shown.Path, VisualCatalog.PathHighlight);
        _hud.Move.Show(MoveText(figureId, shown, leapOnly: plain is null), choice, _useLeap, pinned, LavaWarning(shown));
        return shown;
    }

    /// <summary>The move panel's warning when the move ends on lava, as the rules report it, or null.</summary>
    public static string? LavaWarning(MovePreview p) =>
        p.EndsOnLava ? $"Ends on lava: {Constants.LavaWounds} wound{(Constants.LavaWounds == 1 ? "" : "s")}" : null;

    private string MoveText(int figureId, MovePreview p, bool leapOnly)
    {
        var text = $"Cost {p.Cost} of {Movement.MovePoints(State, State.Figures[figureId])}";
        foreach (var striker in p.Strikers) text += $" · disengage strike from {_figureName(striker)}";
        if (p.FallDice > 0) text += $" · hard landing: {p.FallDice} fall {(p.FallDice == 1 ? "die" : "dice")}";
        if (leapOnly) text += " · uses Leap";
        if (Abilities.Flies(State.CardOf(State.Figures[figureId]))) text += " · flying";
        return text;
    }

    /// <summary>Hovering previews a destination, unless one is pinned.</summary>
    public void OnHover(Vector2 screen)
    {
        if (_selected() is not int sel || _pendingMove is not null || !_canAct()) return;
        var hit = _pick(screen);
        Hex? hex = hit is null ? null : FigureView.FigureOf(hit) is int fid && State.Figures.TryGetValue(fid, out var fig) ? fig.Hex : BoardView.HexOf(hit);
        if (hex == _previewHex) return;
        if (hex is Hex h && MoveRoutes(sel, h) is not null)
        {
            ShowMovePreview(sel, h, pinned: false);
            return;
        }
        _previewHex = hex;
        _useLeap = false;
        if (_hud.Move.Visible) // leaving a blue hex: drop its path
        {
            _hud.Move.Hide();
            _showSelection(sel);
        }
    }

    /// <summary>The first click on a blue hex pins it; a second click on the same hex moves there.</summary>
    public void ClickDestination(int figureId, Hex hex)
    {
        if (_pendingMove is { } pending && pending.Destination == hex)
        {
            _submit(pending);
            return;
        }
        if (MoveRoutes(figureId, hex) is null) return; // not a blue hex
        _pendingMove = null;
        if (ShowMovePreview(figureId, hex, pinned: true) is { } shown)
            _pendingMove = new MoveFigure(_human, figureId, hex, shown.UseLeap);
    }

    public void OnMovePressed()
    {
        if (_pendingMove is { } move && _canAct()) _submit(move);
    }

    public void OnLeapToggled(bool on)
    {
        _useLeap = on;
        if (_selected() is not int sel || _previewHex is not Hex hex || !_canAct()) return;
        bool pinned = _pendingMove is not null;
        var shown = ShowMovePreview(sel, hex, pinned);
        if (pinned) _pendingMove = shown is null ? null : new MoveFigure(_human, sel, hex, shown.UseLeap);
    }
}
